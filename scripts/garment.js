import * as THREE from "three";

const comprimentoEsquerda = { value: 1.0 };
const comprimentoDireita = { value: 1.0 };
const comprimentoTronco = { value: 1.0 };

// 1 = largura original. 1.5 = até mais 50% de expansão radial.
const larguraEsquerda = { value: 1.0 };
const larguraDireita = { value: 1.0 };
const MIN_LARGURA = 0.70;
const larguraTronco = { value: 1.0 };
const MIN_LARGURA_TRONCO = 0.90;
const MAX_LARGURA_TRONCO = 1.5;
const MAX_LARGURA = 1.5;

export function prepararCamisola(mesh) {
    const geometry = mesh.geometry;
    const positions = geometry.attributes.position;
    const skinIndex = geometry.attributes.skinIndex;
    const skinWeight = geometry.attributes.skinWeight;

    if (!mesh.isSkinnedMesh || !skinIndex || !skinWeight) {
        console.error("A camisola não tem os dados do esqueleto.");
        return;
    }

    mesh.updateWorldMatrix(true, false);
    const bones = mesh.skeleton.bones;

    function encontrarOsso(nome) {
        return bones.find(bone => bone.name.toLowerCase().endsWith(nome));
    }

    const mangas = ["l", "r"].map(lado => {
        const ombro = encontrarOsso("upperarm_" + lado);
        const pulso = encontrarOsso("hand_" + lado);

        if (!ombro || !pulso) {
            throw new Error("Ossos da manga não encontrados: " + lado);
        }

        const inicio = ombro.getWorldPosition(new THREE.Vector3());
        const fim = pulso.getWorldPosition(new THREE.Vector3());

        const cotovelo = encontrarOsso("lowerarm_" + lado)
            || encontrarOsso("forearm_" + lado);

        return {
            lado,
            inicio,
            fim,
            cotovelo: cotovelo
                ? cotovelo.getWorldPosition(new THREE.Vector3())
                : null,
            pesos: new Float32Array(positions.count),
            eixo: fim.clone().sub(inicio).normalize(),
            valores: new Float32Array(positions.count),
            max: 0
        };
    });

    const ponto = new THREE.Vector3();

    for (let i = 0; i < positions.count; i++) {
        ponto.fromBufferAttribute(positions, i);
        mesh.localToWorld(ponto);

        mangas.forEach(manga => {
            let pesoBraco = 0;
            for (let j = 0; j < 4; j++) {
                const indice = skinIndex.array[i * 4 + j];
                const peso = skinWeight.array[i * 4 + j];
                const nome = bones[indice]?.name.toLowerCase() || "";

                if (
                    nome.endsWith("_" + manga.lado) &&
                    /upperarm|lowerarm|forearm|hand/.test(nome)
                ) {
                    pesoBraco += peso;
                }
            }

            manga.pesos[i] = pesoBraco;
            if (pesoBraco < 0.5) return;
            const distancia = ponto.clone().sub(manga.inicio).dot(manga.eixo);
            manga.valores[i] = Math.max(0, distancia);
            manga.max = Math.max(manga.max, distancia);
        });
    }

    const dadosMangas = new Float32Array(positions.count * 2);
    for (let i = 0; i < positions.count; i++) {
        dadosMangas[i * 2] =
            mangas[0].valores[i] / Math.max(mangas[0].max, 0.00001);
        dadosMangas[i * 2 + 1] =
            mangas[1].valores[i] / Math.max(mangas[1].max, 0.00001);
    }

    geometry.setAttribute(
        "sleevePosition",
        new THREE.BufferAttribute(dadosMangas, 2)
    );

    // NOVO: preparar a direção de expansão de cada vértice da manga.
    // O cálculo é feito uma só vez; o shader aplica a largura na GPU.
    prepararLarguraMangas(mesh, mangas);

    const dadosTronco = new Float32Array(positions.count);
    const verticesTronco = [];
    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < positions.count; i++) {
        let pesoBraco = 0;
        for (let j = 0; j < 4; j++) {
            const indice = skinIndex.array[i * 4 + j];
            const peso = skinWeight.array[i * 4 + j];
            const nome = bones[indice]?.name.toLowerCase() || "";
            if (/upperarm|lowerarm|forearm|hand/.test(nome)) {
                pesoBraco += peso;
            }
        }

        // Excluir as mangas, tal como no corte original.
        if (pesoBraco >= 0.5) continue;

        ponto.fromBufferAttribute(positions, i);
        mesh.localToWorld(ponto);

        verticesTronco.push({ index: i, y: ponto.y });
        minY = Math.min(minY, ponto.y);
        maxY = Math.max(maxY, ponto.y);
        minX = Math.min(minX, ponto.x);
        maxX = Math.max(maxX, ponto.x);
        minZ = Math.min(minZ, ponto.z);
        maxZ = Math.max(maxZ, ponto.z);
    }

    const alturaTronco = Math.max(maxY - minY, 0.00001);
    verticesTronco.forEach(vertex => {
        dadosTronco[vertex.index] = (maxY - vertex.y) / alturaTronco;
    });

    geometry.setAttribute(
        "bodyPosition",
        new THREE.BufferAttribute(dadosTronco, 1)
    );

    // Preparar a expansão horizontal e em profundidade do tronco.
    // Mantém a altura dos vértices e suaviza a ligação aos ombros/mangas.
    prepararLarguraTronco(mesh, mangas, minY, maxY, minX, maxX, minZ, maxZ);

    // NOVO: guardar a secção central da geometria uma única vez.
    // Os valores em cada segmento são os mesmos usados pelo shader.
    if (verticesTronco.length) {
        mesh.userData.seccaoTronco = prepararSeccaoTronco(
            mesh, dadosTronco, (minX + maxX) / 2, (minZ + maxZ) / 2
        );
    }

    function prepararMaterial(original) {
        const material = original.clone();
        material.side = THREE.DoubleSide;

        material.onBeforeCompile = shader => {
            shader.uniforms.comprimentoEsquerda = comprimentoEsquerda;
            shader.uniforms.comprimentoDireita = comprimentoDireita;
            shader.uniforms.comprimentoTronco = comprimentoTronco;
            shader.uniforms.larguraEsquerda = larguraEsquerda;
            shader.uniforms.larguraDireita = larguraDireita;
            shader.uniforms.larguraTronco = larguraTronco;

            shader.vertexShader = `
                attribute vec2 sleevePosition;
                attribute float bodyPosition;
                attribute vec3 mangaOffsetEsquerda;
                attribute vec3 mangaOffsetDireita;
                attribute vec3 troncoOffset;
                uniform float larguraTronco;
                uniform float larguraEsquerda;
                uniform float larguraDireita;
                varying vec2 vSleevePosition;
                varying float vBodyPosition;
            ` + shader.vertexShader;

            shader.vertexShader = shader.vertexShader.replace(
                "#include <begin_vertex>",
                `
                #include <begin_vertex>

                // Expansão radial, sem alterar os valores usados no corte.
                transformed += mangaOffsetEsquerda * (larguraEsquerda - 1.0);
                transformed += mangaOffsetDireita * (larguraDireita - 1.0);
                transformed += troncoOffset * (larguraTronco - 1.0);

                vSleevePosition = sleevePosition;
                vBodyPosition = bodyPosition;
                `
            );

            shader.fragmentShader = `
                uniform float comprimentoEsquerda;
                uniform float comprimentoDireita;
                uniform float comprimentoTronco;
                varying vec2 vSleevePosition;
                varying float vBodyPosition;
            ` + shader.fragmentShader;

            shader.fragmentShader = shader.fragmentShader.replace(
                "#include <clipping_planes_fragment>",
                `
                #include <clipping_planes_fragment>
                if (vSleevePosition.x > comprimentoEsquerda) discard;
                if (vSleevePosition.y > comprimentoDireita) discard;
                if (vBodyPosition > comprimentoTronco) discard;
                `
            );
        };

        material.customProgramCacheKey = () => "garment-cut-width-body-v4";
        material.needsUpdate = true;
        return material;
    }

    mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(prepararMaterial)
        : prepararMaterial(mesh.material);

    console.log("Corte progressivo das mangas e tronco preparado!");
}

// Expansão radial em torno do eixo do braço, com transição no ombro.
function prepararLarguraMangas(mesh, mangas) {
    const pos = mesh.geometry.attributes.position;
    const ponto = new THREE.Vector3();
    const radial = new THREE.Vector3();
    const candidato = new THREE.Vector3();
    const centro = new THREE.Vector3();
    const inversa = new THREE.Matrix3().setFromMatrix4(
        mesh.matrixWorld.clone().invert()
    );

    for (const manga of mangas) {
        const offsets = new Float32Array(pos.count * 3);
        const pontos = manga.cotovelo
            ? [manga.inicio, manga.cotovelo, manga.fim]
            : [manga.inicio, manga.fim];

        const segmentos = [];
        for (let j = 0; j + 1 < pontos.length; j++) {
            const direcao = pontos[j + 1].clone().sub(pontos[j]);
            const comprimento = direcao.length();
            if (comprimento > 1e-8) {
                segmentos.push({
                    inicio: pontos[j],
                    direcao: direcao.divideScalar(comprimento),
                    comprimento
                });
            }
        }

        for (let i = 0; i < pos.count; i++) {
            const peso = manga.pesos[i];
            if (peso < 0.5 || !segmentos.length) continue;

            // Evitar que a expansão de uma manga deforme o tronco.
            const influencia = THREE.MathUtils.smoothstep(peso, 0.5, 0.85);
            const longitudinal = manga.valores[i] / Math.max(manga.max, 1e-8);
            const transicao = THREE.MathUtils.smoothstep(longitudinal, 0, 0.18);
            if (influencia * transicao <= 0) continue;

            ponto.fromBufferAttribute(pos, i);
            mesh.localToWorld(ponto);

            // Escolher o segmento do braço mais próximo (braço ou antebraço).
            let melhor = null;
            let menorDistancia = Infinity;
            let melhorProjecao = 0;
            for (const segmento of segmentos) {
                const projecao = candidato.copy(ponto)
                    .sub(segmento.inicio).dot(segmento.direcao);
                centro.copy(segmento.inicio).addScaledVector(
                    segmento.direcao,
                    THREE.MathUtils.clamp(projecao, 0, segmento.comprimento)
                );
                const distancia = centro.distanceToSquared(ponto);
                if (distancia < menorDistancia) {
                    menorDistancia = distancia;
                    melhor = segmento;
                    melhorProjecao = projecao;
                }
            }

            // Usar o eixo infinito do segmento escolhido: a expansão
            // é perpendicular ao braço e não desloca a manga em comprimento.
            centro.copy(melhor.inicio).addScaledVector(
                melhor.direcao, melhorProjecao
            );
            radial.copy(ponto).sub(centro)
                .multiplyScalar(influencia * transicao)
                .applyMatrix3(inversa);

            offsets[i * 3] = radial.x;
            offsets[i * 3 + 1] = radial.y;
            offsets[i * 3 + 2] = radial.z;
        }

        const nome = manga.lado === "l"
            ? "mangaOffsetEsquerda" : "mangaOffsetDireita";
        mesh.geometry.setAttribute(nome, new THREE.BufferAttribute(offsets, 3));
    }
}

// Deformação radial na secção horizontal X/Z do tronco.
function prepararLarguraTronco(mesh, mangas, minY, maxY, minX, maxX, minZ, maxZ) {
    const pos = mesh.geometry.attributes.position;
    const offsets = new Float32Array(pos.count * 3);
    const centroX = (minX + maxX) / 2;
    const centroZ = (minZ + maxZ) / 2;
    const altura = Math.max(maxY - minY, 1e-8);
    const p = new THREE.Vector3();
    const deslocamento = new THREE.Vector3();
    const inversa = new THREE.Matrix3().setFromMatrix4(
        mesh.matrixWorld.clone().invert()
    );

    if (Number.isFinite(centroX) && Number.isFinite(centroZ) &&
        Number.isFinite(altura) && Number.isFinite(maxY)) {
        for (let i = 0; i < pos.count; i++) {
            const pesoBraco = mangas[0].pesos[i] + mangas[1].pesos[i];
            // Não deslocar a manga: apenas a zona de transição ao tronco.
            const influencia = 1 - THREE.MathUtils.smoothstep(pesoBraco, 0.15, 0.5);
            if (influencia <= 0) continue;

            p.fromBufferAttribute(pos, i);
            mesh.localToWorld(p);
            const longitudinal = (maxY - p.y) / altura;
            // Gola e ombros mantêm a forma; expansão aumenta rumo à bainha.
            const transicao = THREE.MathUtils.smoothstep(longitudinal, 0.08, 0.42);
            const peso = influencia * transicao;

            deslocamento.set(
                (p.x - centroX) * peso,
                0,
                (p.z - centroZ) * peso
            ).applyMatrix3(inversa);

            offsets[i * 3] = deslocamento.x;
            offsets[i * 3 + 1] = deslocamento.y;
            offsets[i * 3 + 2] = deslocamento.z;
        }
    }

    mesh.geometry.setAttribute("troncoOffset", new THREE.BufferAttribute(offsets, 3));
}

// Calcular no CPU a mesma deformação que o shader aplica no GPU.
// Assim os indicadores seguem a superfície mesmo quando a largura muda.
function obterVerticeDeformado(mesh, indice, destino) {
    mesh.getVertexPosition(indice, destino);
    const attrs = mesh.geometry.attributes;
    const offset = new THREE.Vector3();
    const temporario = new THREE.Vector3();

    for (const [nome, valor] of [
        ["mangaOffsetEsquerda", larguraEsquerda.value],
        ["mangaOffsetDireita", larguraDireita.value],
        ["troncoOffset", larguraTronco.value]
    ]) {
        const attr = attrs[nome];
        if (!attr || valor === 1) continue;
        temporario.fromBufferAttribute(attr, indice);
        offset.addScaledVector(temporario, valor - 1);
    }

    if (offset.lengthSq() > 0) {
        // A deformação precede o skinning no shader.
        // Aplicar apenas a componente linear do skinning ao deslocamento.
        const zero = mesh.applyBoneTransform(indice, new THREE.Vector3());
        mesh.applyBoneTransform(indice, offset);
        destino.add(offset.sub(zero));
    }

    return destino;
}

// Interseção dos triângulos com o plano central da camisola.
// Cada extremidade guarda o valor bodyPosition e as referências
// aos vértices, para podermos obter o ponto 3D real durante a interação.
function prepararSeccaoTronco(mesh, valores, centroX, centroZ) {
    const pos = mesh.geometry.attributes.position;
    const index = mesh.geometry.index;
    const quantidade = index ? index.count : pos.count;
    const xs = new Float64Array(pos.count);
    const zs = new Float64Array(pos.count);
    const p = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i);
        mesh.localToWorld(p);
        xs[i] = p.x;
        zs[i] = p.z;
    }

    const segmentos = [];

    function pontoAresta(a, b, t) {
        return {
            a, b, t,
            valor: THREE.MathUtils.lerp(valores[a], valores[b], t),
            z: THREE.MathUtils.lerp(zs[a], zs[b], t)
        };
    }

    for (let i = 0; i + 2 < quantidade; i += 3) {
        const ids = [
            index ? index.getX(i) : i,
            index ? index.getX(i + 1) : i + 1,
            index ? index.getX(i + 2) : i + 2
        ];
        // Incluir também a zona central para o indicador da largura.
        if (Math.max(...ids.map(id => valores[id])) < 0.25) continue;
        if (ids.every(id => xs[id] > centroX) ||
            ids.every(id => xs[id] < centroX)) continue;

        const cortes = [];
        for (let j = 0; j < 3; j++) {
            const a = ids[j], b = ids[(j + 1) % 3];
            const da = xs[a] - centroX;
            const db = xs[b] - centroX;

            if (da === 0) cortes.push(pontoAresta(a, b, 0));
            if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
                cortes.push(pontoAresta(a, b, da / (da - db)));
            }
        }
        // Se a secção coincide com uma aresta, os dois vértices
        // são incluídos naturalmente.
        for (let a = 0; a < cortes.length; a++) {
            for (let b = a + 1; b < cortes.length; b++) {
                segmentos.push({ a: cortes[a], b: cortes[b] });
            }
        }
    }

    // A câmara atual vê o modelo de +Z.
    // Privilegiar a superfície frontal e evitar o lado de trás da roupa.
    const frente = segmentos.filter(s => (s.a.z + s.b.z) / 2 >= centroZ);
    return frente.length ? frente : segmentos;
}

// Obter o ponto da bainha para um valor de comprimento.
// Se a bainha original for irregular, usa a extremidade central
// frontal mais próxima quando esse comprimento não cruza a secção.
export function obterPontoTronco(mesh, comprimento = comprimentoTronco.value) {
    const segmentos = mesh.userData.seccaoTronco;
    if (!segmentos?.length) return null;

    let melhor = null;
    let menorErro = Infinity;
    let maiorZ = -Infinity;

    for (const { a, b } of segmentos) {
        const diferenca = b.valor - a.valor;
        const t = Math.abs(diferenca) > 1e-8
            ? THREE.MathUtils.clamp((comprimento - a.valor) / diferenca, 0, 1)
            : (a.z >= b.z ? 0 : 1);
        const valor = THREE.MathUtils.lerp(a.valor, b.valor, t);
        const erro = Math.abs(valor - comprimento);
        const z = THREE.MathUtils.lerp(a.z, b.z, t);
        if (erro < menorErro - 1e-7 ||
            (Math.abs(erro - menorErro) <= 1e-7 && z > maiorZ)) {
            melhor = { a, b, t };
            menorErro = erro;
            maiorZ = z;
        }
    }

    if (!melhor) return null;
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    // getVertexPosition inclui as transformações da malha com esqueleto.
    function calcular(e) {
        obterVerticeDeformado(mesh, e.a, p);
        obterVerticeDeformado(mesh, e.b, q);
        return p.clone().lerp(q, e.t);
    }

    const inicio = calcular(melhor.a);
    const fim = calcular(melhor.b);
    return mesh.localToWorld(inicio.lerp(fim, melhor.t));
}

export function alterarMangaEsquerda(valor) {
    comprimentoEsquerda.value = THREE.MathUtils.clamp(valor, 0.2, 1);
}

export function alterarMangaDireita(valor) {
    comprimentoDireita.value = THREE.MathUtils.clamp(valor, 0.2, 1);
}

export function alterarComprimentoTronco(valor) {
    comprimentoTronco.value = THREE.MathUtils.clamp(valor, 0.55, 1);
}


// Controlos independentes das larguras.
export function alterarLarguraMangaEsquerda(valor) {
    larguraEsquerda.value = THREE.MathUtils.clamp(valor, MIN_LARGURA, MAX_LARGURA);
}

export function alterarLarguraMangaDireita(valor) {
    larguraDireita.value = THREE.MathUtils.clamp(valor, MIN_LARGURA, MAX_LARGURA);
}


// Largura do tronco, independente do comprimento e das mangas.
export function alterarLarguraTronco(valor) {
    larguraTronco.value = THREE.MathUtils.clamp(
        valor, MIN_LARGURA_TRONCO, MAX_LARGURA_TRONCO
    );
}