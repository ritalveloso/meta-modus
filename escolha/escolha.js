import {
    FaceDetector,
    FilesetResolver
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs";

const CENTER_MARGIN = 0.08;
const SELECTION_TIME = 2000; //em ms
const RESET_TIME = 600; //em ms

const CONTINUE_PAGE = "../camisola/camisola.html";
const NEW_PAGE = "../nova/nova.html";

const continueCard = document.getElementById("continue-card");
const newCard = document.getElementById("new-card");

const continueBorder = document.getElementById("continue-progress");
const newBorder = document.getElementById("new-progress");

let video;
let faceDetector;

let continueProgress = 0;
let newProgress = 0;

let activeOption = null;
let completed = false;

let lastVideoTime = -1;
let lastFrameTime = 0;

async function init() {
    try {
        const vision = await FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm"
        );
        faceDetector = await FaceDetector.createFromOptions(
            vision,
            {
                baseOptions: {
                    modelAssetPath:
                        "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
                    delegate: "CPU"
                },
                runningMode: "VIDEO",
                minDetectionConfidence: 0.5
            }
        );
        video = document.createElement("video");
        video.autoplay = true;
        video.muted = true;
        video.playsInline = true;
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
                width: { ideal: 640 },
                height: { ideal: 480 },
                facingMode: "user"
            }
        });
        video.srcObject = stream;
        await video.play();
        console.log("Câmara pronta!");
        requestAnimationFrame(animate);
    } catch (error) {
        console.error("Erro ao iniciar a câmara:", error);
    }
}

function detectPosition() {
    if (!faceDetector || !video || video.readyState < 2) {
        activeOption = null;
        return;
    }
    if (video.currentTime === lastVideoTime) {
        return;
    }
    lastVideoTime = video.currentTime;
    const results = faceDetector.detectForVideo(
        video,
        performance.now()
    );
    const faces = results.detections || [];
    if (faces.length === 0) {
        activeOption = null;
        return;
    }
    let largestFace = faces[0];
    for (const face of faces) {
        if (
            face.boundingBox.width >
            largestFace.boundingBox.width
        ) {
            largestFace = face;
        }
    }
    const box = largestFace.boundingBox;
    const faceCenterX =
        box.originX + box.width / 2;

    const normalizedX =
        1 - faceCenterX / video.videoWidth;
    if (normalizedX < 0.5 - CENTER_MARGIN) {
        activeOption = "continue";
    }

    else if (normalizedX > 0.5 + CENTER_MARGIN) {
        activeOption = "new";
    }
    else {
        activeOption = null;
    }
}

function updateProgress(deltaTime) {
    const increase = deltaTime / SELECTION_TIME;
    const decrease = deltaTime / RESET_TIME;

    if (activeOption === "continue") {
        continueProgress += increase;
        newProgress -= decrease;
    }
    else if (activeOption === "new") {
        newProgress += increase;
        continueProgress -= decrease;
    }
    else {
        continueProgress -= decrease;
        newProgress -= decrease;
    }
    continueProgress = Math.max(
        0,
        Math.min(1, continueProgress)
    );
    newProgress = Math.max(
        0,
        Math.min(1, newProgress)
    );
}

function updateBorders() {
    continueBorder.style.strokeDashoffset =
        100 * (1 - continueProgress);

    newBorder.style.strokeDashoffset =
        100 * (1 - newProgress);
}

function checkCompletion() {
    if (completed) return;
    if (
        activeOption === "continue" &&
        continueProgress >= 1
    ) {
        selectOption("continue");
    }
    else if (
        activeOption === "new" &&
        newProgress >= 1
    ) {
        selectOption("new");
    }
}

function selectOption(option) {
    if (completed) return;
    completed = true;
    let destination;
    if (option === "continue") {
        continueProgress = 1;
        newProgress = 0;
        continueCard.classList.add("selected");
        destination = CONTINUE_PAGE;
    } else {
        newProgress = 1;
        continueProgress = 0;
        newCard.classList.add("selected");
        destination = NEW_PAGE;
    }
    updateBorders();
    sessionStorage.setItem("creationMode", option);
    if (video && video.srcObject) {
        video.srcObject.getTracks().forEach(track => {
            track.stop();
        });
    }
    setTimeout(() => {
        window.location.href = destination;
    }, 150);
}

function animate(currentTime) {
    if (completed) return;
    if (lastFrameTime === 0) {
        lastFrameTime = currentTime;
    }
    const deltaTime = Math.min(
        currentTime - lastFrameTime,
        100
    );
    lastFrameTime = currentTime;
    detectPosition();
    updateProgress(deltaTime);
    updateBorders();
    checkCompletion();
    if (!completed) {
        requestAnimationFrame(animate);
    }
}

continueCard.addEventListener("click", () => {
    selectOption("continue");
});
newCard.addEventListener("click", () => {
    selectOption("new");
});

init();