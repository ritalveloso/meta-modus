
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
let isPinching = false;
let isDragging = false;

let grabOffset = 0;

let thumbTip = null;
let indexTip = null;

let leftAxis = null;
let rightAxis = null;

let leftEnd = null;
let rightEnd = null;

let statusMessage = "A preparar a experiência...";

function preload() {
  handPose = ml5.handPose({
    maxHands: 1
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
      "Junta o polegar e o indicador para moldar a peça.";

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

  if (modelReady && cameraReady && hands.length > 0) {

    processHand();

  } else {

    thumbTip = null;
    indexTip = null;

    if (isDragging) {
      statusMessage = "Comprimento fixado.";
    }

    isDragging = false;
    isPinching = false;
    activeSleeve = null;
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

  // O ponto acompanha diretamente a linha de corte 3D.
  bodyAxis = window.obterEixoTronco?.(bodyLength) || null;
  bodyEnd = bodyAxis ? bodyAxis.atual : null;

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

// =================================
// PROCESSAR A MÃO
// =================================

function processHand() {

  const hand = hands[0];

  thumbTip = getHandPoint(hand, "thumb_tip", 4);
  indexTip = getHandPoint(hand, "index_finger_tip", 8);

  const indexMCP = getHandPoint(
    hand, "index_finger_mcp", 5
  );

  const pinkyMCP = getHandPoint(
    hand, "pinky_mcp", 17
  );

  if (!thumbTip || !indexTip || !indexMCP || !pinkyMCP) {
    isDragging = false;
    isPinching = false;
    activeSleeve = null;
    return;
  }

  const fingerDistance = dist(
    thumbTip.x,
    thumbTip.y,
    indexTip.x,
    indexTip.y
  );

  const palmWidth = dist(
    indexMCP.x,
    indexMCP.y,
    pinkyMCP.x,
    pinkyMCP.y
  );

  if (palmWidth < 1) return;

  const pinchRatio = fingerDistance / palmWidth;

  const pinchX = (thumbTip.x + indexTip.x) / 2;
  const pinchY = (thumbTip.y + indexTip.y) / 2;

  // Coordenadas espelhadas
  const handX = map(pinchX, 0, CAM_W, width, 0);
  const handY = map(pinchY, 0, CAM_H, 0, height);

  const wasPinching = isPinching;

  if (!isPinching && pinchRatio < PINCH_CLOSE) {

    isPinching = true;

  } else if (isPinching && pinchRatio > PINCH_OPEN) {

    isPinching = false;
  }

  // Agarrar um ponto de comprimento
  if (isPinching && !wasPinching && !isDragging) {

    const options = [
      {
        id: "left",
        point: leftEnd,
        axis: leftAxis,
        length: leftLength
      },
      {
        id: "right",
        point: rightEnd,
        axis: rightAxis,
        length: rightLength
      },
      {
        id: "body",
        point: bodyEnd,
        axis: bodyAxis,
        length: bodyLength
      }
    ];

    let closest = null;
    let closestDistance = GRAB_RADIUS;

    for (const option of options) {

      if (!option.point || !option.axis) continue;

      const distance = dist(
        handX,
        handY,
        option.point.x,
        option.point.y
      );

      if (distance < closestDistance) {

        closest = option;
        closestDistance = distance;
      }
    }

    if (closest) {

      activeSleeve = closest.id;

      grabOffset = closest.length -
        projectOnAxis(handX, handY, closest.axis);

      isDragging = true;

      statusMessage = activeSleeve === "body"
        ? "Peça agarrada! Ajusta o comprimento."
        : "Manga agarrada! Ajusta o comprimento.";
    }
  }

  // Arrastar o tecido
  if (isDragging && isPinching && activeSleeve) {

    const axis =
      activeSleeve === "left" ? leftAxis :
        activeSleeve === "right" ? rightAxis :
          bodyAxis;

    if (!axis) return;

    const minLength = activeSleeve === "body"
      ? MIN_BODY_LENGTH
      : MIN_LENGTH;

    let targetLength =
      projectOnAxis(handX, handY, axis) + grabOffset;

    targetLength = constrain(
      targetLength,
      minLength,
      MAX_LENGTH
    );

    if (activeSleeve === "left") {

      leftLength = lerp(
        leftLength,
        targetLength,
        MOVEMENT_SMOOTHING
      );

      window.mangaEsquerda?.(leftLength);

    } else if (activeSleeve === "right") {

      rightLength = lerp(
        rightLength,
        targetLength,
        MOVEMENT_SMOOTHING
      );

      window.mangaDireita?.(rightLength);

    } else if (activeSleeve === "body") {

      bodyLength = lerp(
        bodyLength,
        targetLength,
        MOVEMENT_SMOOTHING
      );

      window.comprimentoTronco?.(bodyLength);
    }

    statusMessage = activeSleeve === "body"
      ? "Arrasta para cima ou para baixo."
      : "Arrasta para alongar ou encurtar a manga.";
  }

  // Largar o tecido
  if (!isPinching && isDragging) {

    isDragging = false;
    activeSleeve = null;

    statusMessage =
      "Comprimento fixado! Podes continuar a criar.";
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
  drawWidthPoint(
    lerp(leftAxis.inicio.x, leftEnd.x, 0.45),
    lerp(leftAxis.inicio.y, leftEnd.y, 0.45)
  );

  // Largura da manga direita
  drawWidthPoint(
    lerp(rightAxis.inicio.x, rightEnd.x, 0.45),
    lerp(rightAxis.inicio.y, rightEnd.y, 0.45)
  );

  // Largura do tronco
  drawWidthPoint(
    centerX,
    centerY + 150
  );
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

function drawWidthPoint(x, y) {

  push();

  translate(x, y);

  rectMode(CENTER);

  noFill();
  stroke("#2E043F");
  strokeWeight(2);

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

  if (!thumbTip || !indexTip) return;

  const thumbX = map(thumbTip.x, 0, CAM_W, width, 0);
  const thumbY = map(thumbTip.y, 0, CAM_H, 0, height);

  const indexX = map(indexTip.x, 0, CAM_W, width, 0);
  const indexY = map(indexTip.y, 0, CAM_H, 0, height);

  stroke(isPinching ? "#A711E2" : "#888888");
  strokeWeight(3);

  line(thumbX, thumbY, indexX, indexY);

  noStroke();

  fill("#E64B75");
  circle(thumbX, thumbY, 15);

  fill("#421CEB");
  circle(indexX, indexY, 15);

  if (isPinching) {

    fill("#A711E2");

    circle(
      (thumbX + indexX) / 2,
      (thumbY + indexY) / 2,
      12
    );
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

  window.mangaEsquerda?.(1);
  window.mangaDireita?.(1);
  window.comprimentoTronco?.(1);

  isDragging = false;
  isPinching = false;
  activeSleeve = null;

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