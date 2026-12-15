import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

import {
    prepararCamisola,
    alterarMangaEsquerda,
    alterarMangaDireita
} from "./garment.js";

const container = document.getElementById("scene-container");

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
    45,
    container.clientWidth / container.clientHeight,
    0.1,
    100
);

camera.position.set(0, 0.6, 2.3);
camera.lookAt(0, 0.6, 0);

const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true
});

renderer.setSize(
    container.clientWidth,
    container.clientHeight
);

renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, 2)
);

// Fundo transparente
renderer.setClearColor(0x000000, 0);

container.appendChild(renderer.domElement);

// Luz ambiente
const ambientLight = new THREE.AmbientLight(
    0xffffff,
    1.2
);

scene.add(ambientLight);

// Luz principal
const directionalLight = new THREE.DirectionalLight(
    0xffffff,
    2
);

directionalLight.position.set(3, 5, 5);

scene.add(directionalLight);

// =================================
// 6. MODELO HUMANO 3D
// =================================

const loader = new GLTFLoader();
const dracoLoader = new DRACOLoader();

dracoLoader.setDecoderPath(
    'https://www.gstatic.com/draco/versioned/decoders/1.5.7/'
);

loader.setDRACOLoader(dracoLoader);

let manequim;

loader.load(
    "../modelos/manequim_camisola_corte.glb",

    function (gltf) {

        manequim = gltf.scene;
        console.log("Conteúdo do GLB:", manequim);

        manequim.traverse((object) => {

            console.log(object.name, object.type);

            if (object.isMesh) {
                console.log("Malha encontrada:", object.name);
            }

            if (object.isSkinnedMesh) {
                console.log("Malha com esqueleto:", object.name);
                console.log("Número de ossos:", object.skeleton.bones.length);
            }

            if (
                object.isSkinnedMesh &&
                object.name.toLowerCase().includes("camisola_corte")
            ) {
                prepararCamisola(object);
            }

        });

        scene.add(manequim);

        // Calcular as dimensões do modelo
        const box = new THREE.Box3().setFromObject(manequim);

        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());

        // Ajustar a altura do modelo
        const scale = 2.8 / size.y;

        manequim.scale.multiplyScalar(scale);

        // Centrar o modelo
        manequim.position.sub(center.multiplyScalar(scale));
        manequim.position.y -= 0.3;

        console.log("Modelo humano carregado!");
    },

    undefined,

    function (error) {
        console.error("Erro ao carregar o modelo:", error);
    }
);

// =================================
// 7. ANIMAÇÃO
// =================================

function animate() {

    requestAnimationFrame(animate);

    renderer.render(scene, camera);
}

animate();

// =================================
// 8. REDIMENSIONAR JANELA
// =================================

window.addEventListener("resize", () => {

    const width = container.clientWidth;
    const height = container.clientHeight;

    camera.aspect = width / height;

    camera.updateProjectionMatrix();

    renderer.setSize(width, height);

});

window.mangaEsquerda = alterarMangaEsquerda;
window.mangaDireita = alterarMangaDireita;

window.obterEixoManga = function (lado) {

    if (!manequim) return null;

    let camisola = null;

    manequim.traverse(object => {
        if (
            object.isSkinnedMesh &&
            object.name.toLowerCase().includes("camisola_corte")
        ) {
            camisola = object;
        }
    });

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

    function projetar(osso) {

        const pos = osso.getWorldPosition(
            new THREE.Vector3()
        );

        pos.project(camera);

        return {
            x: rect.left + (pos.x + 1) / 2 * rect.width,
            y: rect.top + (1 - pos.y) / 2 * rect.height
        };
    }

    return {
        inicio: projetar(ombro),
        fim: projetar(pulso)
    };
};


console.log("Cena 3D criada com sucesso!");