import * as THREE from "three";

// Os caminhos são relativos a scripts/tecidos.js, não à página HTML.
// Cada imagem de cor é obrigatória. Normal e roughness são opcionais.
// Quando tiveres os respetivos mapas, troca null pelo nome do ficheiro.
export const TECIDOS = {
    algodao: {
        nome: "Algodão",
        cor: "../tecidos/algodao/cor.png",
        normal: null, // "../tecidos/algodao/normal.png"
        roughness: null, // "../tecidos/algodao/roughness.png"
        repeticao: 4,
        rugosidade: 0.9
    },
    linho: {
        nome: "Linho",
        cor: "../tecidos/linho/cor.png",
        normal: null, // "../tecidos/linho/normal.png"
        roughness: null, // "../tecidos/linho/roughness.png"
        repeticao: 4,
        rugosidade: 0.95
    },
    malha: {
        nome: "Malha",
        cor: "../tecidos/malha/cor.png",
        normal: null, // "../tecidos/malha/normal.png"
        roughness: null, // "../tecidos/malha/roughness.png"
        repeticao: 4,
        rugosidade: 0.9
    }
};

export function obterCatalogoTecidos() {
    return Object.fromEntries(Object.entries(TECIDOS).map(([id, tecido]) => [
        id, {
            nome: tecido.nome,
            imagem: new URL(tecido.cor, import.meta.url).href
        }
    ]));
}

function normalizarTextura(textura) {

    const imagem = textura.image;

    const canvas = document.createElement("canvas");

    canvas.width = imagem.width;
    canvas.height = imagem.height;

    const ctx = canvas.getContext("2d");

    ctx.drawImage(imagem, 0, 0);

    const imageData = ctx.getImageData(
        0, 0, canvas.width, canvas.height
    );

    const pixels = imageData.data;

    let soma = 0;

    // Calcular a luminosidade média
    for (let i = 0; i < pixels.length; i += 4) {

        soma += (
            pixels[i] +
            pixels[i + 1] +
            pixels[i + 2]
        ) / 3;
    }

    const media = soma / (pixels.length / 4);

    // CONFIGURAÇÃO DA TEXTURA
    const LUMINOSIDADE = 238;
    const CONTRASTE = 0.65;

    // Uniformizar a luminosidade
    for (let i = 0; i < pixels.length; i += 4) {

        const cinzento = (
            pixels[i] +
            pixels[i + 1] +
            pixels[i + 2]
        ) / 3;

        const valor = Math.max(
            0,
            Math.min(
                255,
                LUMINOSIDADE +
                (cinzento - media) * CONTRASTE
            )
        );

        pixels[i] = valor;
        pixels[i + 1] = valor;
        pixels[i + 2] = valor;
    }

    ctx.putImageData(imageData, 0, 0);

    textura.image = canvas;
    textura.needsUpdate = true;

    return textura;
}

export function criarGestorTecidos() {
    const loader = new THREE.TextureLoader();
    const cache = new Map();
    let pedidoAtual = 0;
    let corAtual = "#FFFDF2"; // Cor inicial (off-white)

    async function carregarMapa(caminho, repeticao, cor = false) {

    if (!caminho) return null;

    const url = new URL(caminho, import.meta.url).href;

    const textura = await loader.loadAsync(url);

    // Normalizar apenas a textura de cor
    if (cor) {
        normalizarTextura(textura);
    }

    textura.flipY = false;

    textura.wrapS = THREE.RepeatWrapping;
    textura.wrapT = THREE.RepeatWrapping;

    textura.repeat.set(repeticao, repeticao);

    textura.colorSpace = cor
        ? THREE.SRGBColorSpace
        : THREE.NoColorSpace;

    textura.needsUpdate = true;

    return textura;
}

    async function carregarTecido(id) {
        if (!Object.hasOwn(TECIDOS, id)) {
            throw new Error("Tecido desconhecido: " + id);
        }

        if (!cache.has(id)) {
            const conf = TECIDOS[id];
            const pedido = Promise.allSettled([
                carregarMapa(conf.cor, conf.repeticao, true),
                carregarMapa(conf.normal, conf.repeticao),
                carregarMapa(conf.roughness, conf.repeticao)
            ]).then(resultados => {
                const erro = resultados.find(r => r.status === "rejected");
                if (erro) {
                    // Limpar mapas incompletos; o material anterior mantém-se.
                    resultados.forEach(r => {
                        if (r.status === "fulfilled") r.value?.dispose();
                    });
                    throw erro.reason;
                }
                const [cor, normal, roughness] = resultados.map(r => r.value);
                return { cor, normal, roughness, conf };
            }).catch(error => {
                cache.delete(id);
                throw error;
            });
            cache.set(id, pedido);
        }
        return cache.get(id);
    }

    async function selecionar(malhas, id) {
        const pedido = ++pedidoAtual;
        if (!malhas.length) throw new Error("A camisola ainda não carregou.");

        const mapas = await carregarTecido(id);
        // Se o utilizador escolheu outro tecido enquanto carregava, ignorar este.
        if (pedido !== pedidoAtual) return false;

        const materiais = new Set();
        for (const mesh of malhas) {
            if (!mesh.geometry.attributes.uv) {
                throw new Error("A camisola não tem coordenadas UV.");
            }
            const lista = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            lista.forEach(material => materiais.add(material));
        }

        for (const material of materiais) {
            // Alterar o material existente, mantendo onBeforeCompile,
            // os uniforms do corte e da deformação e a ligação ao esqueleto.
            material.map = mapas.cor;
            material.normalMap = mapas.normal;
            material.roughnessMap = mapas.roughness;
            material.metalnessMap = null;
            material.metalness = 0;
            material.roughness = mapas.roughness ? 1 : mapas.conf.rugosidade;
            material.color.set(corAtual);
            if (material.normalScale) material.normalScale.set(1, 1);
            material.needsUpdate = true;
        }

        return true;
    }

    function alterarCor(malhas, cor) {

    if (!malhas.length) return false;

    // Validar o código HEX
    if (!/^#[0-9A-Fa-f]{6}$/.test(cor)) {
        return false;
    }

    // Guardar a cor escolhida
    corAtual = cor;

    const materiais = new Set();

    for (const mesh of malhas) {

        const lista = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];

        lista.forEach(material => materiais.add(material));
    }

    // Aplicar a cor mantendo a textura existente
    for (const material of materiais) {

        material.color.set(corAtual);
    }

    return true;
}

return { selecionar, alterarCor };
}