let video;
let handPose;
let hands = [];

let modelReady = false;
let cameraReady = false;

const CAM_W = 640;
const CAM_H = 480;

// Comprimento das mangas
const MIN_LENGTH = 0.2;
const MAX_LENGTH = 1.0;

let leftLength = 1.0;
let rightLength = 1.0;

// Larguras independentes das mangas.
const MIN_WIDTH = 0.70;
const MIN_BODY_WIDTH = 0.90;
const MAX_BODY_WIDTH = 1.5;
const MAX_WIDTH = 1.5;
// Variação da distância entre as mãos (píxeis na câmara de 640px).
// Menor valor = gesto mais sensível.
const WIDTH_DISTANCE_PIXELS = 100;
const WIDTH_SMOOTHING = 0.85;
let leftWidth = 1.0;
let rightWidth = 1.0;
let bodyWidth = 1.0;
let bodyWidthPoint = null;
let leftWidthPoint = null;
let rightWidthPoint = null;

let bodyLength = 1.0;

const MIN_BODY_LENGTH = 0.55;

let bodyAxis = null;
let bodyEnd = null;

// Interação
const GRAB_RADIUS = 65;
const PINCH_CLOSE = 0.30;
const PINCH_OPEN = 0.45;
const MOVEMENT_SMOOTHING = 0.65;

let activeSleeve = null;
let isDragging = false;
let grabOffset = 0;

// Estados: idle, length, widthPending, widthActive, waitRelease.
let gestureMode = "idle";
let primaryHandId = null;
let secondaryHandId = null;
let initialDistance = 0;
let initialWidth = 1;
let handTracks = [];
let nextHandId = 1;

let leftAxis = null;
let rightAxis = null;

let leftEnd = null;
let rightEnd = null;

let statusMessage = "A preparar a experiência...";

function preload() {
  handPose = ml5.handPose({
    maxHands: 2
  });
}

function setup() {

  const canvas = createCanvas(windowWidth, windowHeight);

  canvas.id("interaction-canvas");
  canvas.parent(document.body);

  canvas.elt.style.position = "fixed";
  canvas.elt.style.top = "0";
  canvas.elt.style.left = "0";
  canvas.elt.style.zIndex = "30";
  canvas.elt.style.pointerEvents = "none";

  pixelDensity(1);

  statusMessage = "A iniciar a câmara...";

  video = createCapture(VIDEO, () => {

    cameraReady = true;

    handPose.detectStart(video, gotHands);

    modelReady = true;

    statusMessage =
      "Uma mão para o comprimento. Duas mãos para a largura.";

    console.log("Deteção de mãos iniciada!");
  });

  video.size(CAM_W, CAM_H);
  video.hide();
}

function gotHands(results) {
  hands = results || [];
}

// =================================
// CICLO PRINCIPAL
// =================================

function draw() {

  clear();

  updateSleevePositions();

  if (modelReady && cameraReady) {
    processHand();
  }

  updateSleevePositions();

  drawSleeveIndicators();
  drawHandTracking();
  drawInstructions();
}

// =================================
// POSIÇÃO DAS MANGAS 3D
// =================================

function updateSleevePositions() {

  if (!window.obterEixoManga) return;

  leftAxis = window.obterEixoManga("left");
  rightAxis = window.obterEixoManga("right");

  if (leftAxis) {

    leftEnd = {
      x: lerp(
        leftAxis.inicio.x,
        leftAxis.fim.x,
        leftLength
      ),
      y: lerp(
        leftAxis.inicio.y,
        leftAxis.fim.y,
        leftLength
      )
    };
  }

  if (rightAxis) {

    rightEnd = {
      x: lerp(
        rightAxis.inicio.x,
        rightAxis.fim.x,
        rightLength
      ),
      y: lerp(
        rightAxis.inicio.y,
        rightAxis.fim.y,
        rightLength
      )
    };
  }

  // Indicadores de largura seguem o centro da manga visível.
  leftWidthPoint = getWidthPoint(leftAxis, leftEnd);
  rightWidthPoint = getWidthPoint(rightAxis, rightEnd);

  // O ponto acompanha diretamente a linha de corte 3D.
  bodyAxis = window.obterEixoTronco?.(bodyLength) || null;
  bodyEnd = bodyAxis ? bodyAxis.atual : null;
  bodyWidthPoint = bodyAxis?.largura || null;

}

// =================================
// PROJETAR A MÃO NO EIXO DO BRAÇO
// =================================

function projectOnAxis(x, y, axis) {

  const dx = axis.fim.x - axis.inicio.x;
  const dy = axis.fim.y - axis.inicio.y;

  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared < 1) return 1;

  const t = (
    (x - axis.inicio.x) * dx +
    (y - axis.inicio.y) * dy
  ) / lengthSquared;

  // Mangas: 0 a 1. Tronco: 0.55 a 1.
  return lerp(axis.min ?? 0, axis.max ?? 1, t);
}

// Eixo horizontal da largura, orientado para fora do corpo.
function getWidthPoint(axis, end) {
  if (!axis || !end) return null;
  return {
    x: lerp(axis.inicio.x, end.x, 0.45),
    y: lerp(axis.inicio.y, end.y, 0.45)
  };
}

function isWidthControl(id) {
  return id === "widthLeft" || id === "widthRight" || id === "widthBody";
}

// =================================
// DETEÇÃO E IDENTIDADE DAS DUAS MÃOS
// =================================

function readHand(hand) {
  const thumb = getHandPoint(hand, "thumb_tip", 4);
  const index = getHandPoint(hand, "index_finger_tip", 8);
  const palmA = getHandPoint(hand, "index_finger_mcp", 5);
  const palmB = getHandPoint(hand, "pinky_mcp", 17);
  if (!thumb || !index || !palmA || !palmB) return null;

  const palmWidth = dist(palmA.x, palmA.y, palmB.x, palmB.y);
  if (palmWidth < 1) return null;

  const rawX = (thumb.x + index.x) / 2;
  const rawY = (thumb.y + index.y) / 2;
  const wrist = getHandPoint(hand, "wrist", 0) || { x: rawX, y: rawY };
  const handedness = typeof hand.handedness === "string"
    ? hand.handedness : hand.handedness?.label;

  return {
    thumb, index, rawX, rawY, wrist, handedness,
    x: map(rawX, 0, CAM_W, width, 0),
    y: map(rawY, 0, CAM_H, 0, height),
    ratio: dist(thumb.x, thumb.y, index.x, index.y) / palmWidth
  };
}

function updateHandTracks() {
  const current = hands.slice(0, 2).map(readHand).filter(Boolean);
  const previous = handTracks;
  const matches = [];
  for (let i = 0; i < current.length; i++) {
    for (let j = 0; j < previous.length; j++) {
      const a = current[i], b = previous[j];
      const distance = dist(a.wrist.x, a.wrist.y, b.wrist.x, b.wrist.y);
      // A etiqueta da mão ajuda, mas não é obrigatória.
      const penalty = a.handedness && b.handedness &&
        a.handedness !== b.handedness ? 90 : 0;
      if (distance < 150) matches.push({ i, j, score: distance + penalty });
    }
  }

  matches.sort((a, b) => a.score - b.score);
  const usedCurrent = new Set();
  const usedPrevious = new Set();
  for (const match of matches) {
    if (usedCurrent.has(match.i) || usedPrevious.has(match.j)) continue;
    const a = current[match.i], b = previous[match.j];
    a.id = b.id;
    a.wasPinching = b.pinching;
    usedCurrent.add(match.i);
    usedPrevious.add(match.j);
  }

  for (const a of current) {
    if (a.id === undefined) {
      a.id = nextHandId++;
      a.wasPinching = false;
    }
    a.pinching = a.wasPinching
      ? a.ratio <= PINCH_OPEN
      : a.ratio < PINCH_CLOSE;
  }
  handTracks = current;
}

function trackedHand(id) {
  return handTracks.find(hand => hand.id === id);
}

function currentWidth(id) {
  if (id === "widthBody") return bodyWidth;
  return id === "widthLeft" ? leftWidth : rightWidth;
}

function handDistance(a, b) {
  // Coordenadas da câmara: não depende do tamanho ou formato da janela.
  return dist(a.rawX, a.rawY, b.rawX, b.rawY);
}

function startWidth(a, b) {
  primaryHandId = a.id;
  secondaryHandId = b.id;
  initialDistance = handDistance(a, b);
  initialWidth = currentWidth(activeSleeve);
  gestureMode = "widthActive";
  isDragging = true;
  statusMessage = "Afasta as mãos para alargar ou aproxima-as para ajustar.";
}

function finishGesture(message) {
  activeSleeve = null;
  primaryHandId = null;
  secondaryHandId = null;
  isDragging = false;
  gestureMode = "waitRelease";
  statusMessage = message;
}

// =================================
// PROCESSAR OS GESTOS
// =================================

function processHand() {
  updateHandTracks();
  const pinching = handTracks.filter(hand => hand.pinching);

  // Depois de confirmar, as duas mãos têm de largar antes de outro gesto.
  if (gestureMode === "waitRelease") {
    if (pinching.length === 0) gestureMode = "idle";
    return;
  }

  if (gestureMode === "widthPending") {
    const first = trackedHand(primaryHandId);
    if (!first?.pinching) {
      finishGesture("Seleção largada. Podes escolher outra zona.");
      return;
    }
    const second = pinching.find(hand => hand.id !== first.id);
    if (second) startWidth(first, second);
    return;
  }

  if (gestureMode === "widthActive") {
    const first = trackedHand(primaryHandId);
    const second = trackedHand(secondaryHandId);
    if (!first?.pinching || !second?.pinching) {
      finishGesture("Largura fixada! Podes continuar a criar.");
      return;
    }

    const delta = handDistance(first, second) - initialDistance;
    const minWidth = activeSleeve === "widthBody" ? MIN_BODY_WIDTH : MIN_WIDTH;
    const maxWidth = activeSleeve === "widthBody" ? MAX_BODY_WIDTH : MAX_WIDTH;
    const target = constrain(
      initialWidth + delta * (maxWidth - minWidth) / WIDTH_DISTANCE_PIXELS,
      minWidth, maxWidth
    );
    if (activeSleeve === "widthLeft") {
      leftWidth = lerp(leftWidth, target, WIDTH_SMOOTHING);
      window.larguraMangaEsquerda?.(leftWidth);
    } else if (activeSleeve === "widthRight") {
      rightWidth = lerp(rightWidth, target, WIDTH_SMOOTHING);
      window.larguraMangaDireita?.(rightWidth);
    } else if (activeSleeve === "widthBody") {
      bodyWidth = lerp(bodyWidth, target, WIDTH_SMOOTHING);
      window.larguraTronco?.(bodyWidth);
    }
    return;
  }

  if (gestureMode === "length") {
    const hand = trackedHand(primaryHandId);
    if (!hand?.pinching) {
      finishGesture("Comprimento fixado! Podes continuar a criar.");
      return;
    }

    const axis = activeSleeve === "left" ? leftAxis
      : activeSleeve === "right" ? rightAxis : bodyAxis;
    if (!axis) return;

    const minLength = activeSleeve === "body" ? MIN_BODY_LENGTH : MIN_LENGTH;
    const target = constrain(
      projectOnAxis(hand.x, hand.y, axis) + grabOffset,
      minLength, MAX_LENGTH
    );

    if (activeSleeve === "left") {
      leftLength = lerp(leftLength, target, MOVEMENT_SMOOTHING);
      window.mangaEsquerda?.(leftLength);
    } else if (activeSleeve === "right") {
      rightLength = lerp(rightLength, target, MOVEMENT_SMOOTHING);
      window.mangaDireita?.(rightLength);
    } else {
      bodyLength = lerp(bodyLength, target, MOVEMENT_SMOOTHING);
      window.comprimentoTronco?.(bodyLength);
    }
    return;
  }

  // Só um novo gesto de pinça pode selecionar um indicador.
  const newPinches = pinching.filter(hand => !hand.wasPinching);
  if (!newPinches.length) return;

  const options = [
    { id: "left", point: leftEnd, axis: leftAxis, value: leftLength },
    { id: "right", point: rightEnd, axis: rightAxis, value: rightLength },
    { id: "body", point: bodyEnd, axis: bodyAxis, value: bodyLength },
    { id: "widthLeft", point: leftWidthPoint },
    { id: "widthRight", point: rightWidthPoint },
    { id: "widthBody", point: bodyWidthPoint }
  ];

  let closest = null;
  let closestDistance = GRAB_RADIUS;
  for (const hand of newPinches) {
    for (const option of options) {
      if (!option.point) continue;
      if (!isWidthControl(option.id) && (!option.axis || pinching.length > 1)) continue;
      const distance = dist(hand.x, hand.y, option.point.x, option.point.y);
      if (distance < closestDistance) {
        closest = { option, hand };
        closestDistance = distance;
      }
    }
  }
  if (!closest) return;

  const { option, hand } = closest;
  activeSleeve = option.id;
  primaryHandId = hand.id;

  if (isWidthControl(activeSleeve)) {
    const second = pinching.find(other => other.id !== hand.id);
    if (second) {
      startWidth(hand, second);
    } else {
      gestureMode = "widthPending";
      statusMessage = "Mantém a pinça e junta os dedos da outra mão.";
    }
  } else {
    gestureMode = "length";
    isDragging = true;
    grabOffset = option.value - projectOnAxis(hand.x, hand.y, option.axis);
    statusMessage = activeSleeve === "body"
      ? "Arrasta para cima ou para baixo."
      : "Arrasta para alongar ou encurtar a manga.";
  }
}

// =================================
// OBTER PONTOS DA MÃO
// =================================

function getHandPoint(hand, pointName, fallbackIndex) {

  if (hand[pointName]) {
    return hand[pointName];
  }

  if (hand.keypoints) {

    const namedPoint = hand.keypoints.find(
      point => point.name === pointName
    );

    if (namedPoint) return namedPoint;

    if (hand.keypoints[fallbackIndex]) {
      return hand.keypoints[fallbackIndex];
    }
  }

  if (hand.landmarks && hand.landmarks[fallbackIndex]) {

    const point = hand.landmarks[fallbackIndex];

    return {
      x: point[0],
      y: point[1]
    };
  }

  return null;
}

// =================================
// INDICADORES DAS MANGAS
// =================================

function drawSleeveIndicators() {

  // Comprimento das mangas
  drawSleevePoint(leftEnd, "left");
  drawSleevePoint(rightEnd, "right");

  if (!leftAxis || !rightAxis) return;

  // Centro dos ombros
  const centerX =
    (leftAxis.inicio.x + rightAxis.inicio.x) / 2;

  const centerY =
    (leftAxis.inicio.y + rightAxis.inicio.y) / 2;

  // Referência para as dimensões do tronco
  const shoulderWidth = dist(
    leftAxis.inicio.x,
    leftAxis.inicio.y,
    rightAxis.inicio.x,
    rightAxis.inicio.y
  );

  // Comprimento do tronco
  drawSleevePoint(bodyEnd, "body");

  // Largura da manga esquerda
  if (leftWidthPoint) {
    drawWidthPoint(leftWidthPoint.x, leftWidthPoint.y, "widthLeft");
  }

  // Largura da manga direita
  if (rightWidthPoint) {
    drawWidthPoint(rightWidthPoint.x, rightWidthPoint.y, "widthRight");
  }

  // Largura do tronco: acompanha o tecido e fica ativa com duas mãos.
  if (bodyWidthPoint) {
    drawWidthPoint(bodyWidthPoint.x, bodyWidthPoint.y, "widthBody");
  }
}

function drawSleevePoint(point, side) {

  if (!point) return;

  push();

  const selected = activeSleeve === side;

  noFill();

  stroke(selected ? "#421CEB" : "#2E043F");
  strokeWeight(selected ? 3 : 2);

  circle(point.x, point.y, selected ? 34 : 24);

  noStroke();
  fill(selected ? "#421CEB" : "#2E043F");

  circle(point.x, point.y, 7);

  pop();
}

function drawWidthPoint(x, y, id = null) {

  push();

  translate(x, y);

  rectMode(CENTER);

  const selected = id !== null && activeSleeve === id;
  noFill();
  stroke(selected ? "#421CEB" : "#2E043F");
  strokeWeight(selected ? 3 : 2);

  // Retângulo exterior
  rect(0, 0, 32, 26, 4);

  // Linha horizontal
  line(-11, 0, 11, 0);

  // Seta esquerda
  line(-11, 0, -5, -6);
  line(-11, 0, -5, 6);

  // Seta direita
  line(11, 0, 5, -6);
  line(11, 0, 5, 6);

  pop();
}

// =================================
// INTERFACE
// =================================

function drawInstructions() {
  const status = document.getElementById("gesture-status");
  if (status && status.textContent !== statusMessage) {
    status.textContent = statusMessage;
  }
}

// =================================
// FEEDBACK DA MÃO
// =================================

function drawHandTracking() {
  // Linha entre as duas pinças quando a largura está a ser controlada.
  if (gestureMode === "widthActive") {
    const a = trackedHand(primaryHandId);
    const b = trackedHand(secondaryHandId);
    if (a && b) {
      stroke("#421CEB");
      strokeWeight(3);
      line(a.x, a.y, b.x, b.y);
    }
  }

  for (const hand of handTracks) {
    const thumbX = map(hand.thumb.x, 0, CAM_W, width, 0);
    const thumbY = map(hand.thumb.y, 0, CAM_H, 0, height);
    const indexX = map(hand.index.x, 0, CAM_W, width, 0);
    const indexY = map(hand.index.y, 0, CAM_H, 0, height);

    stroke(hand.pinching ? "#A711E2" : "#888888");
    strokeWeight(3);
    line(thumbX, thumbY, indexX, indexY);
    noStroke();
    fill("#E64B75");
    circle(thumbX, thumbY, 15);
    fill("#421CEB");
    circle(indexX, indexY, 15);

    if (hand.pinching) {
      fill("#A711E2");
      circle(hand.x, hand.y, 12);
    }
  }
}

// =================================
// REDIMENSIONAMENTO
// =================================

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

// =================================
// RESET
// =================================

function resetPiece() {

  leftLength = 1.0;
  rightLength = 1.0;
  bodyLength = 1.0;
  leftWidth = 1.0;
  rightWidth = 1.0;
  bodyWidth = 1.0;

  window.larguraTronco?.(1);
  window.larguraMangaEsquerda?.(1);
  window.larguraMangaDireita?.(1);
  window.mangaEsquerda?.(1);
  window.mangaDireita?.(1);
  window.comprimentoTronco?.(1);

  isDragging = false;
  activeSleeve = null;
  primaryHandId = null;
  secondaryHandId = null;
  gestureMode = "waitRelease";

  statusMessage = "Peça reiniciada.";
}

function keyPressed() {
  if (key === "r" || key === "R") resetPiece();
}

document.getElementById("reset-piece").addEventListener("click", resetPiece);

// Seleção visual dos menus; materiais 3D serão ligados na próxima etapa.
for (const selector of [".fabric-option", ".color-option"]) {
  const options = document.querySelectorAll(selector);
  options.forEach(option => option.addEventListener("click", () => {
    options.forEach(item => {
      item.classList.toggle("selected", item === option);
      item.setAttribute("aria-pressed", String(item === option));
    });
  }));
}