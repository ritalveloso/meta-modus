const WELCOME_DURATION = 7000;
const FADE_DURATION = 800;

const content = document.querySelector(".welcome-content");

setTimeout(() => {
    content.classList.add("fade-out");
    setTimeout(() => {
        window.location.href = "inicio.html";
    }, FADE_DURATION);
}, WELCOME_DURATION);