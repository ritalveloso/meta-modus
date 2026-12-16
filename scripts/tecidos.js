import * as THREE from "three";

// Os caminhos são relativos a scripts/tecidos.js, não à página HTML.
// Cada imagem de cor é obrigatória. Normal e roughness são opcionais.
// Quando tiveres os respetivos mapas, troca null pelo nome do ficheiro.
export const TECIDOS = {
    algodao: {
        nome: "Algodão",
        cor: "../tecidos/algodao/cor.jpg",
        normal: null, // "../tecidos/algodao/normal.jpg"
        roughness: null, // "../tecidos/algodao/roughness.jpg"
        repeticao: 4,
        rugosidade: 0.9
    },
    linho: {
        nome: "Linho",
        cor: "../tecidos/linho/cor.jpg",
        normal: null, // "../tecidos/linho/normal.jpg"
        roughness: null, // "../tecidos/linho/roughness.jpg"
        repeticao: 4,
        rugosidade: 0.95
    },
    malha: {
        nome: "Malha",
        cor: "../tecidos/malha/cor.jpg",
        normal: null, // "../tecidos/malha/normal.jpg"
        roughness: null, // "../tecidos/malha/roughness.jpg"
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

export function criarGestorTecidos() {
    const loader = new THREE.TextureLoader();
    const cache = new Map();
    let pedidoAtual = 0;

    async function carregarMapa(caminho, repeticao, cor = false) {
        if (!caminho) return null;
        const url = new URL(caminho, import.meta.url).href;
        const textura = await loader.loadAsync(url);

        // Alinhar a orientação com as coordenadas UV do GLB.
        textura.flipY = false;
        textura.wrapS = THREE.RepeatWrapping;
        textura.wrapT = THREE.RepeatWrapping;
        textura.repeat.set(repeticao, repeticao);
        textura.colorSpace = cor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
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
            material.color.set(0xffffff);
            if (material.normalScale) material.normalScale.set(1, 1);
            material.needsUpdate = true;
        }

        return true;
    }

    return { selecionar };
}