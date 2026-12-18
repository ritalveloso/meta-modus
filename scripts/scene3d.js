import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { criarGestorTecidos, obterCatalogoTecidos } from "./tecidos.js";

import {
    prepararCamisola,
    alterarMangaEsquerda,
    alterarMangaDireita,
    alterarComprimentoTronco,
    alterarLarguraMangaEsquerda,
    alterarLarguraMangaDireita,
    alterarLarguraTronco,
    obterPontoTronco
} from "./garment.js";

const container = document.getElementById("scene-container");
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
    45, container.clientWidth / container.clientHeight, 0.1, 100
);
camera.position.set(0, 0.6, 2.3);
camera.lookAt(0, 0.6, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.setPixelRatio(1);
renderer.setClearColor(0x000000, 0);
container.appendChild(renderer.domElement);

const ambientLight = new THREE.AmbientLight(0xffffff, 1.2);
scene.add(ambientLight);

const directionalLight = new THREE.DirectionalLight(0xffffff, 2);
directionalLight.position.set(3, 5, 5);
scene.add(directionalLight);

const loader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath(
    "https://www.gstatic.com/draco/versioned/decoders/1.5.7/"
);
loader.setDRACOLoader(dracoLoader);

let manequim;
let camisola;
const malhasCamisola = [];
const gestorTecidos = criarGestorTecidos();

window.catalogoTecidos = obterCatalogoTecidos();
window.alterarTecido = id => 
    gestorTecidos.selecionar(malhasCamisola, id);

window.alterarCor = cor =>
    gestorTecidos.alterarCor(malhasCamisola, cor);

loader.load(
    "../modelos/manequim_camisola_corte.glb",
    function (gltf) {
        manequim = gltf.scene;
        console.log("Conteúdo do GLB:", manequim);
        manequim.updateMatrixWorld(true);

        manequim.traverse(object => {
            console.log(object.name, object.type);
            if (object.isMesh) {
                console.log("Malha encontrada:", object.name);
            }
            if (object.isSkinnedMesh) {
                console.log("Malha com esqueleto:", object.name);
                console.log("Número de ossos:", object.skeleton.bones.length);
            }
            if (object.isSkinnedMesh &&
                object.name.toLowerCase().includes("camisola_corte")) {
                prepararCamisola(object);
                // Guardar a referência para evitar procurar a malha em cada frame.
                camisola = object;
                malhasCamisola.push(object);
            }
        });

        scene.add(manequim);
        const box = new THREE.Box3().setFromObject(manequim);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const scale = 2.8 / size.y;
        manequim.scale.multiplyScalar(scale);
        manequim.position.sub(center.multiplyScalar(scale));
        manequim.position.y -= 0.3;
        manequim.updateMatrixWorld(true);

        console.log("Modelo humano carregado!");
        if (malhasCamisola.length) {
            document.dispatchEvent(new Event("camisola-pronta"));
        }
    },
    undefined,
    function (error) {
        console.error("Erro ao carregar o modelo:", error);
    }
);

function animate() {
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
}
animate();

window.addEventListener("resize", () => {
    const width = container.clientWidth;
    const height = container.clientHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
});

window.mangaEsquerda = alterarMangaEsquerda;
window.mangaDireita = alterarMangaDireita;
window.comprimentoTronco = alterarComprimentoTronco;
window.larguraMangaEsquerda = alterarLarguraMangaEsquerda;
window.larguraMangaDireita = alterarLarguraMangaDireita;
window.larguraTronco = alterarLarguraTronco;

function projetarPonto(pos, rect) {
    pos.project(camera);
    return {
        x: rect.left + (pos.x + 1) / 2 * rect.width,
        y: rect.top + (1 - pos.y) / 2 * rect.height
    };
}

window.obterEixoManga = function (lado) {
    if (!camisola) return null;
    const bones = camisola.skeleton.bones;
    const suffix = lado === "left" ? "l" : "r";

    const ombro = bones.find(bone =>
        bone.name.toLowerCase().endsWith("upperarm_" + suffix)
    );
    const pulso = bones.find(bone =>
        bone.name.toLowerCase().endsWith("hand_" + suffix)
    );

    if (!ombro || !pulso) return null;
    const rect = renderer.domElement.getBoundingClientRect();

    return {
        inicio: projetarPonto(ombro.getWorldPosition(new THREE.Vector3()), rect),
        fim: projetarPonto(pulso.getWorldPosition(new THREE.Vector3()), rect)
    };
};

// NOVO: projetar a bainha real e os limites possíveis do gesto.
window.obterEixoTronco = function (comprimento) {
    if (!camisola) return null;
    const inicio = obterPontoTronco(camisola, 0.55);
    const fim = obterPontoTronco(camisola, 1);
    const atual = obterPontoTronco(camisola, comprimento);
    // Indicador no centro da parte visível do tronco.
    const largura = obterPontoTronco(camisola, comprimento * 0.55);

    if (!inicio || !fim || !atual) return null;
    const rect = renderer.domElement.getBoundingClientRect();

    return {
        inicio: projetarPonto(inicio, rect),
        fim: projetarPonto(fim, rect),
        atual: projetarPonto(atual, rect),
        largura: largura ? projetarPonto(largura, rect) : null,
        min: 0.55,
        max: 1
    };
};

console.log("Cena 3D criada com sucesso!");