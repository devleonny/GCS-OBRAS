// ALMANAQUE CFTV (menu "Almanaque CFTV", 05/12/2026): material de estudo sobre CFTV, das câmeras
// ao orçamento. O item do menu só aparece para os usuários de soUsuarios (js/esquema_botoes.js).
//
// Aqui: a tela (índice, busca, capítulos), os desenhos em SVG e as calculadoras.
// O texto dos capítulos e o glossário ficam em js/almanaque_cftv_conteudo.js (ALM_CAPITULOS, ALM_GLOSSARIO).
// Atenção: o site é estático e estes arquivos são públicos: nada de dado interno aqui. Os capítulos
// com restrito: true vêm do servidor (POST /almanaque-cftv/restrito, gcs SCRIPTS/almanaque_cftv.js), que
// confere o usuário; esconder o menu não protege nada sozinho.

// restritos: html por capítulo (do servidor); restritosErro: mensagem quando o servidor recusa ou falha.
const estadoAlmanaque = { capitulo: null, indiceBusca: null, restritos: null, restritosErro: null }
let almContadorFig = 0

function telaAlmanaqueCFTV() {
    tela.innerHTML = `
        <div class="alm">
            <nav class="alm-indice" aria-label="Capítulos do almanaque">
                <div class="alm-marca">
                    <img src="imagens/almanaque_cftv.svg" alt="">
                    <div><b>Almanaque CFTV</b><span>do básico ao orçamento</span></div>
                </div>
                <input type="search" class="alm-busca" placeholder="Pesquisar (ex.: PoE, balun, RJ45)…"
                    oninput="almPesquisar(this.value)" aria-label="Pesquisar no almanaque">
                <div class="alm-indice-lista">
                    <div class="alm-resultados" id="almResultados" hidden></div>
                    <div id="almCapitulos">
                        ${ALM_CAPITULOS.map((c, i) => `
                            <button type="button" class="alm-cap-botao" data-cap="${c.id}" onclick="almAbrir('${c.id}')">
                                <span class="alm-cap-num">${i + 1}</span><span>${c.titulo}</span>
                            </button>`).join('')}
                    </div>
                </div>
            </nav>
            <div class="alm-rolagem" id="almRolagem">
                <article class="alm-conteudo selecionavel" id="almConteudo"></article>
            </div>
        </div>`

    const salvo = localStorage.getItem('almanaqueCapitulo')
    almAbrir(ALM_CAPITULOS.some(c => c.id === salvo) ? salvo : ALM_CAPITULOS[0].id)
    almCarregarRestritos()
}

// Capítulos internos: pede ao servidor uma vez por tela aberta; se o capítulo aberto for um deles, redesenha.
async function almCarregarRestritos() {
    estadoAlmanaque.restritos = null
    estadoAlmanaque.restritosErro = null
    try {
        const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
        const resposta = await fetch(`${api}/almanaque-cftv/restrito`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: '{}'
        })
        const retorno = await resposta.json().catch(() => ({}))
        if (!resposta.ok) throw new Error(retorno.mensagem || 'Falha ao falar com o servidor.')
        estadoAlmanaque.restritos = retorno.capitulos || {}
    } catch (err) {
        estadoAlmanaque.restritosErro = err.message || 'Falha ao falar com o servidor.'
    }
    estadoAlmanaque.indiceBusca = null
    const aberto = ALM_CAPITULOS.find(c => c.id === estadoAlmanaque.capitulo)
    if (aberto?.restrito && document.getElementById('almConteudo')) almAbrir(aberto.id)
}

function almRestrito(id) {
    const html = estadoAlmanaque.restritos?.[id]
    if (html) return html
    const texto = estadoAlmanaque.restritosErro
        ? `Este capítulo não pôde ser carregado: ${almAttr(estadoAlmanaque.restritosErro)}`
        : estadoAlmanaque.restritos ? 'Este capítulo não está disponível.' : 'Carregando…'
    return `<p class="alm-restrito">${texto}</p>`
}

function almAbrir(id, termo = '') {
    const indice = ALM_CAPITULOS.findIndex(c => c.id === id)
    if (indice < 0) return
    const cap = ALM_CAPITULOS[indice]
    estadoAlmanaque.capitulo = id
    localStorage.setItem('almanaqueCapitulo', id)

    const anterior = ALM_CAPITULOS[indice - 1]
    const proximo = ALM_CAPITULOS[indice + 1]
    const artigo = document.getElementById('almConteudo')
    if (!artigo) return

    artigo.innerHTML = `
        <header class="alm-cap-topo">
            <small>Capítulo ${indice + 1} de ${ALM_CAPITULOS.length}</small>
            <h2>${cap.titulo}</h2>
            <p>${cap.resumo}</p>
        </header>
        ${cap.html()}
        <nav class="alm-navegacao">
            ${anterior ? `<button type="button" onclick="almAbrir('${anterior.id}')">‹ ${anterior.titulo}</button>` : '<span></span>'}
            ${proximo ? `<button type="button" onclick="almAbrir('${proximo.id}')">${proximo.titulo} ›</button>` : ''}
        </nav>`

    document.querySelectorAll('.alm-cap-botao').forEach(b => b.classList.toggle('ativo', b.dataset.cap === id))
    // Capítulo aberto visível no índice, quando a lista rola sozinha (tela deitada; no celular a página rola inteira).
    const lista = document.querySelector('.alm-indice-lista')
    if (lista && lista.scrollHeight > lista.clientHeight) {
        const botao = lista.querySelector(`[data-cap="${id}"]`)
        if (botao && (botao.offsetTop < lista.scrollTop || botao.offsetTop + botao.offsetHeight > lista.scrollTop + lista.clientHeight))
            lista.scrollTop = botao.offsetTop - lista.clientHeight / 2
    }
    almIniciarCalculadoras(artigo)

    const marcado = termo ? almMarcarTermo(artigo, termo) : null
    if (marcado) marcado.scrollIntoView({ block: 'center' })
    else document.getElementById('almRolagem')?.scrollTo(0, 0)
}

// ---------------------------------------------------------------- busca

function almSemTags(html) {
    return html
        .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
}

function almNormalizar(texto) {
    return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function almPesquisar(termo) {
    const caixa = document.getElementById('almResultados')
    const t = almNormalizar(termo.trim())
    if (t.length < 2) {
        caixa.hidden = true
        caixa.innerHTML = ''
        return
    }
    if (!estadoAlmanaque.indiceBusca)
        estadoAlmanaque.indiceBusca = ALM_CAPITULOS.map(c => ({ id: c.id, titulo: c.titulo, texto: almNormalizar(c.titulo + ' ' + almSemTags(c.html())) }))

    const achados = estadoAlmanaque.indiceBusca
        .map(c => ({ ...c, vezes: c.texto.split(t).length - 1 }))
        .filter(c => c.vezes > 0)
        .sort((a, b) => b.vezes - a.vezes)

    caixa.hidden = false
    caixa.innerHTML = achados.length
        ? `<small>${achados.length} capítulo(s) com "${almAttr(termo.trim())}"</small>` + achados.map(c => `
            <button type="button" class="alm-cap-botao" onclick="almAbrir('${c.id}', ${almAttr(JSON.stringify(termo.trim()))})">
                <span class="alm-cap-num">${c.vezes}×</span><span>${c.titulo}</span>
            </button>`).join('')
        : '<small>Nada encontrado.</small>'
}

// Destaca o termo nos textos do capítulo (fora dos desenhos) e devolve o primeiro destaque.
function almMarcarTermo(raiz, termo) {
    const t = almNormalizar(termo)
    if (!t) return null
    const nos = []
    const andarilho = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
        acceptNode: no => no.parentElement.closest('svg, script, style, button, select, option, textarea')
            ? NodeFilter.FILTER_REJECT
            : almNormalizar(no.nodeValue).includes(t) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
    })
    while (andarilho.nextNode()) nos.push(andarilho.currentNode)

    let primeiro = null
    for (const no of nos) {
        const original = no.nodeValue
        const normal = almNormalizar(original)
        const pedacos = document.createDocumentFragment()
        let pos = 0
        let achou = normal.indexOf(t)
        while (achou >= 0) {
            pedacos.append(original.slice(pos, achou))
            const marca = document.createElement('mark')
            marca.className = 'alm-marcado'
            marca.textContent = original.slice(achou, achou + t.length)
            pedacos.append(marca)
            primeiro ||= marca
            pos = achou + t.length
            achou = normal.indexOf(t, pos)
        }
        pedacos.append(original.slice(pos))
        no.replaceWith(pedacos)
    }
    return primeiro
}

function almAttr(texto) {
    return String(texto ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ---------------------------------------------------------------- peças dos desenhos

const ALM_CABOS = {
    dados: { cor: 'var(--alm-dados)', traco: '', largura: 3, nome: 'Cabo de rede UTP (dados; com PoE, também energia)' },
    coax: { cor: 'var(--alm-coax)', traco: '', largura: 4, nome: 'Coaxial (vídeo analógico)' },
    fibra: { cor: 'var(--alm-fibra)', traco: '10 5', largura: 3, nome: 'Fibra óptica' },
    energia: { cor: 'var(--alm-energia)', traco: '2 5', largura: 3, nome: 'Energia (fonte 12 V / tomada)' },
    video: { cor: '#6a4ce2', traco: '', largura: 3, nome: 'HDMI / VGA (até o monitor)' },
    internet: { cor: '#7d8a82', traco: '5 5', largura: 2, nome: 'Internet' }
}

// Figura: viewBox fixo, cresce com a largura da tela. "ALMSETA" no corpo vira o id da ponta de seta.
function almFig(largura, altura, corpo, legenda = '', cabos = []) {
    const id = `almSeta${++almContadorFig}`
    return `
        <figure class="alm-fig">
            <svg viewBox="0 0 ${largura} ${altura}" role="img" aria-label="${almAttr(legenda)}">
                <defs>
                    <marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M0 0 10 5 0 10z" fill="#4f5d55"/>
                    </marker>
                </defs>
                ${corpo.replaceAll('ALMSETA', id)}
            </svg>
            ${cabos.length ? almLegendaCabos(cabos) : ''}
            ${legenda ? `<figcaption>${legenda}</figcaption>` : ''}
        </figure>`
}

function almLegendaCabos(tipos) {
    return `<div class="alm-legenda">${tipos.map(t => {
        const c = ALM_CABOS[t]
        return `<span><svg width="34" height="10" aria-hidden="true"><line x1="1" y1="5" x2="33" y2="5"
            style="stroke:${c.cor};stroke-width:${c.largura};stroke-dasharray:${c.traco || 'none'}"/></svg>${c.nome}</span>`
    }).join('')}</div>`
}

function almTxt(x, y, texto, { t = 12, p = 400, c = '#4f5d55', a = 'middle', halo = false } = {}) {
    return `<text x="${x}" y="${y}" font-size="${t}" font-weight="${p}" fill="${c}" text-anchor="${a}"
        ${halo ? 'stroke="#fbfcfb" stroke-width="4" paint-order="stroke" stroke-linejoin="round"' : ''}>${texto}</text>`
}

function almCaixa(x, y, w, h, titulo, sub = '', { fundo = '#ffffff', borda = '#9fb0a6', cor = '#1d2a22' } = {}) {
    const linhas = sub ? sub.split('\n') : []
    const topo = y + h / 2 - (linhas.length * 13) / 2 + 4
    return `
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fundo}" stroke="${borda}" stroke-width="1.5"/>
        ${almTxt(x + w / 2, topo, titulo, { t: 13, p: 700, c: cor })}
        ${linhas.map((l, i) => almTxt(x + w / 2, topo + 15 + i * 13, l, { t: 11 })).join('')}`
}

function almCabo(pontos, tipo, rotulo = '', rx = null, ry = null, { a = 'middle' } = {}) {
    const c = ALM_CABOS[tipo]
    const linha = `<polyline points="${pontos.map(p => p.join(',')).join(' ')}" fill="none"
        style="stroke:${c.cor};stroke-width:${c.largura};stroke-dasharray:${c.traco || 'none'};stroke-linejoin:round;stroke-linecap:round"/>`
    return linha + (rotulo ? almTxt(rx, ry, rotulo, { t: 11, c: '#1d2a22', a, halo: true }) : '')
}

function almSeta(x1, y1, x2, y2) {
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#4f5d55" stroke-width="2" marker-end="url(#ALMSETA)"/>`
}

// Ícones de câmera, desenhados numa caixa de 60 × 44.
function almCam(tipo, x, y, escala = 1) {
    const traco = 'stroke="#55645b" stroke-width="1.5"'
    const lente = (cx, cy, r = 5) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#1d2a22"/><circle cx="${cx + r * .3}" cy="${cy - r * .3}" r="${r * .28}" fill="#8fc0ff"/>`
    const desenhos = {
        dome: `<rect x="10" y="6" width="40" height="7" rx="3" fill="#dfe6e2" ${traco}/>
               <path d="M14 13a16 16 0 0 0 32 0z" fill="#fff" ${traco}/>${lente(30, 20)}`,
        bullet: `<path d="M8 4v14h10" fill="none" stroke="#55645b" stroke-width="3"/><rect x="3" y="2" width="11" height="5" rx="1" fill="#dfe6e2" ${traco}/>
                 <rect x="16" y="13" width="36" height="17" rx="5" fill="#fff" ${traco}/>
                 <path d="M14 11h42v5H14z" fill="#dfe6e2" ${traco}/><ellipse cx="52" cy="21.5" rx="3.5" ry="7" fill="#1d2a22"/>`,
        turret: `<ellipse cx="30" cy="34" rx="20" ry="6" fill="#dfe6e2" ${traco}/><circle cx="30" cy="22" r="13" fill="#fff" ${traco}/>${lente(33, 22)}`,
        ptz: `<rect x="26" y="0" width="8" height="8" fill="#dfe6e2" ${traco}/><rect x="14" y="8" width="32" height="9" rx="3" fill="#fff" ${traco}/>
              <path d="M15 17a15 15 0 0 0 30 0z" fill="#3f4d45" ${traco}/>${lente(30, 24, 4)}`,
        fisheye: `<ellipse cx="30" cy="22" rx="26" ry="9" fill="#fff" ${traco}/><ellipse cx="30" cy="20" rx="9" ry="5" fill="#1d2a22"/><circle cx="32" cy="18.5" r="1.4" fill="#8fc0ff"/>`,
        corporal: `<rect x="18" y="4" width="24" height="36" rx="5" fill="#2f3a34" ${traco}/>${lente(30, 16, 6)}<rect x="24" y="30" width="12" height="4" rx="2" fill="#e04545"/>`,
        contador: `<rect x="6" y="12" width="48" height="18" rx="5" fill="#fff" ${traco}/>${lente(20, 21, 4.5)}${lente(40, 21, 4.5)}`,
        cubo: `<rect x="16" y="6" width="28" height="26" rx="6" fill="#fff" ${traco}/>${lente(30, 18, 6)}<rect x="22" y="34" width="16" height="5" rx="2" fill="#dfe6e2" ${traco}/>`
    }
    return `<g transform="translate(${x} ${y}) scale(${escala})">${desenhos[tipo] || desenhos.dome}</g>`
}

function almCamCartao(tipo) {
    return `<svg viewBox="-4 -4 68 52" aria-hidden="true">${almCam(tipo, 0, 0)}</svg>`
}

// Conectores (cartões do capítulo de cabeamento), numa caixa de 120 × 80.
function almConector(tipo) {
    const traco = 'stroke="#55645b" stroke-width="1.5"'
    const contatos = (n, x0, larg) => Array.from({ length: n }, (_, i) =>
        `<rect x="${x0 + i * (larg / n) + 1}" y="16" width="${larg / n - 2}" height="9" fill="#d4a92a"/>`).join('')
    const d = {
        rj45: `<rect x="38" y="12" width="44" height="40" rx="3" fill="#eef3f6" ${traco}/>${contatos(8, 41, 38)}
               <path d="M50 52h20l-4 10h-12z" fill="#dfe6e2" ${traco}/><rect x="54" y="62" width="12" height="16" fill="#257de0"/>`,
        rj11: `<rect x="44" y="18" width="32" height="32" rx="3" fill="#eef3f6" ${traco}/>
               ${[0, 1, 2, 3, 4, 5].map(i => `<rect x="${47 + i * 4.4}" y="21" width="3" height="8" fill="${i === 0 || i === 5 ? '#c6ccd0' : '#d4a92a'}"/>`).join('')}
               <rect x="54" y="50" width="12" height="22" fill="#b9bfc3"/>`,
        rj12: `<rect x="44" y="18" width="32" height="32" rx="3" fill="#eef3f6" ${traco}/>
               ${[0, 1, 2, 3, 4, 5].map(i => `<rect x="${47 + i * 4.4}" y="21" width="3" height="8" fill="#d4a92a"/>`).join('')}
               <rect x="54" y="50" width="12" height="22" fill="#b9bfc3"/>`,
        bnc: `<circle cx="60" cy="34" r="20" fill="#d9dee1" ${traco}/><circle cx="60" cy="34" r="12" fill="#fff" ${traco}/>
              <circle cx="60" cy="34" r="3" fill="#d4a92a"/><rect x="36" y="31" width="6" height="6" fill="#b9bfc3"/><rect x="78" y="31" width="6" height="6" fill="#b9bfc3"/>
              <rect x="56" y="54" width="8" height="22" fill="#f47230"/>`,
        p4: `<rect x="20" y="26" width="46" height="18" rx="4" fill="#2f3a34"/><rect x="66" y="29" width="26" height="12" fill="#c6ccd0" ${traco}/>
             <circle cx="92" cy="35" r="2.5" fill="#55645b"/><path d="M20 35H4" stroke="#2f3a34" stroke-width="5"/>
             ${almTxt(43, 62, '12 V  +  −', { t: 10 })}`,
        sc: `<rect x="40" y="16" width="40" height="34" rx="3" fill="#2f7fd6" ${traco}/><rect x="52" y="8" width="16" height="10" fill="#fff" ${traco}/>
             <circle cx="60" cy="12" r="2" fill="#1d2a22"/><rect x="56" y="50" width="8" height="24" fill="#f2c200"/>`,
        lc: `<rect x="46" y="20" width="28" height="26" rx="3" fill="#2f7fd6" ${traco}/><path d="M50 20l4-10h12l4 10" fill="#2f7fd6" ${traco}/>
             <rect x="56" y="8" width="8" height="8" fill="#fff" ${traco}/><rect x="56" y="46" width="8" height="28" fill="#f2c200"/>`,
        keystone: `<rect x="38" y="10" width="44" height="56" rx="4" fill="#fff" ${traco}/><rect x="46" y="20" width="28" height="22" rx="2" fill="#1d2a22"/>
                   ${contatos(8, 48, 24).replaceAll('y="16"', 'y="22"').replaceAll('height="9"', 'height="5"')}
                   <rect x="44" y="48" width="32" height="12" fill="#e9ecea" ${traco}/>`
    }
    return `<svg viewBox="0 0 120 80" aria-hidden="true">${d[tipo] || ''}</svg>`
}

// ---------------------------------------------------------------- figuras

function almFigCadeia() {
    const etapas = [
        ['1. Captura', 'câmeras'],
        ['2. Transmissão', 'cabos, balun,\nPoE, fibra'],
        ['3. Gravação', 'DVR / NVR + HD'],
        ['4. Visualização', 'monitor, mesa,\nvideowall'],
        ['5. Acesso remoto', 'internet, app,\nnuvem']
    ]
    const corpo = etapas.map(([t, s], i) => {
        const x = 15 + i * 180
        return almCaixa(x, 30, 150, 80, t, s, { fundo: i === 2 ? '#eef6f0' : '#fff' }) + (i < 4 ? almSeta(x + 152, 70, x + 178, 70) : '')
    }).join('')
    return almFig(910, 140, corpo + almTxt(455, 132, 'Todo sistema de CFTV, do menor ao maior, é esta mesma cadeia. O que muda é a tecnologia de cada elo.', { t: 12 }),
        'A cadeia do CFTV: cada capítulo deste almanaque aprofunda um desses elos.')
}

function almFigAnalogico() {
    let c = ''
    c += almCam('bullet', 20, 30) + almTxt(4, 92, 'Câmera HD analógica', { t: 11, a: 'start' })
    c += almCam('dome', 20, 130) + almTxt(4, 190, 'Câmera HD analógica', { t: 11, a: 'start' })
    c += almCam('dome', 20, 230) + almTxt(4, 290, 'Câmera HD analógica', { t: 11, a: 'start' })
    // 1: coaxial direto
    c += almCabo([[82, 52], [560, 52], [560, 110]], 'coax', 'Coaxial + conector BNC', 320, 46)
    // 2: UTP com balun nas pontas
    c += almCaixa(95, 140, 54, 30, 'balun', '', { fundo: '#fff4ec', borda: '#f47230' })
    c += almCaixa(470, 140, 54, 30, 'balun', '', { fundo: '#fff4ec', borda: '#f47230' })
    c += almCabo([[149, 155], [470, 155]], 'dados', 'Cabo UTP (1 par leva o vídeo)', 310, 149)
    c += almCabo([[524, 155], [560, 155]], 'coax')
    // 3: power balun
    c += almCabo([[82, 255], [470, 255], [470, 200], [560, 200]], 'dados', 'UTP: vídeo + energia (power balun)', 280, 249)
    // Fonte
    c += almCaixa(230, 290, 150, 46, 'Fonte 12 V', 'energia das câmeras', { fundo: '#fff8e6', borda: '#c98a00' })
    c += almCabo([[305, 290], [305, 270]], 'energia') + almCabo([[230, 313], [60, 313], [60, 292]], 'energia')
    c += almCabo([[380, 313], [420, 313], [420, 170], [524, 170]], 'energia')
    // DVR
    c += almCaixa(560, 95, 160, 130, 'DVR / XVR', 'recebe o vídeo analógico,\ncomprime e grava')
    c += `<rect x="600" y="190" width="80" height="24" rx="4" fill="#eef6f0" stroke="#356443"/>` + almTxt(640, 206, 'HD (disco)', { t: 11, c: '#356443', p: 600 })
    c += almCaixa(770, 60, 120, 50, 'Monitor', 'HDMI / VGA')
    c += almCaixa(770, 205, 120, 50, 'Roteador', 'internet / app')
    c += almCabo([[720, 120], [745, 120], [745, 85], [770, 85]], 'video')
    c += almCabo([[720, 190], [745, 190], [745, 230], [770, 230]], 'dados')
    return almFig(910, 350, c, 'Sistema analógico (HD-CVI / HD-TVI / AHD, o "Multi HD" da Intelbras): cada câmera tem o próprio cabo até o DVR, e a energia vem de uma fonte separada ou de um power balun.', ['coax', 'dados', 'energia', 'video'])
}

function almFigIpPequeno() {
    let c = ''
    const tipos = ['dome', 'dome', 'bullet', 'turret']
    tipos.forEach((t, i) => {
        const y = 20 + i * 72
        c += almCam(t, 20, y) + almTxt(50, y + 58, `Câmera IP ${i + 1}`, { t: 11 })
        c += almCabo([[84, y + 22], [300, y + 22], [300, 100 + i * 24], [480, 100 + i * 24]], 'dados')
    })
    c += almTxt(280, 14, 'Um cabo UTP por câmera: vídeo + energia (PoE)', { t: 12, p: 600, c: '#1d2a22' })
    c += almCaixa(480, 80, 170, 130, 'NVR com PoE', '4, 8 ou 16 portas PoE\natrás do aparelho\n+ HD dentro')
    c += almCaixa(730, 50, 150, 50, 'Monitor', 'HDMI')
    c += almCaixa(730, 190, 150, 50, 'Roteador', 'internet / app')
    c += almCabo([[650, 110], [690, 110], [690, 75], [730, 75]], 'video')
    c += almCabo([[650, 180], [690, 180], [690, 215], [730, 215]], 'dados')
    c += almTxt(650, 290, 'Limite: 100 m de cabo entre cada câmera e o NVR', { t: 11, a: 'middle' })
    return almFig(910, 305, c, 'Sistema IP pequeno (loja com até ~8 câmeras): o NVR já tem portas PoE e alimenta as câmeras pelo próprio cabo de rede. Sem fonte, sem balun.', ['dados', 'video'])
}

function almFigIpRack() {
    let c = ''
    ;[0, 1, 2, 3].forEach(i => {
        const y = 25 + i * 75
        c += almCam(i === 3 ? 'ptz' : i % 2 ? 'bullet' : 'dome', 15, y)
        c += almCabo([[78, y + 22], [200, y + 22], [200, 62 + i * 6], [340, 62 + i * 6]], 'dados')
    })
    c += almTxt(205, 345, 'até 100 m por cabo', { t: 11 })
    // Rack
    c += `<rect x="330" y="20" width="250" height="320" rx="6" fill="#f3f5f4" stroke="#55645b" stroke-width="2"/>`
    c += almTxt(455, 14, 'Rack', { t: 12, p: 700, c: '#1d2a22' })
    c += almCaixa(345, 40, 220, 44, 'Patch panel', 'onde os cabos das câmeras terminam')
    c += almCaixa(345, 104, 220, 44, 'Switch PoE', 'alimenta e liga as câmeras')
    c += almCaixa(345, 168, 220, 50, 'NVR + HDs', 'grava (sem PoE: só 1 cabo de rede)')
    c += almCaixa(345, 270, 220, 50, 'Nobreak', 'segura tudo se faltar energia', { fundo: '#fff8e6', borda: '#c98a00' })
    c += almCabo([[455, 84], [455, 104]], 'dados') + almTxt(500, 98, 'patch cords', { t: 10 })
    c += almCabo([[455, 148], [455, 168]], 'dados')
    c += almCabo([[455, 270], [455, 244], [380, 244], [380, 218]], 'energia')
    // Saídas
    c += almCaixa(670, 30, 220, 50, 'Roteador / ONT', 'internet da loja')
    c += almCaixa(670, 110, 220, 50, 'Monitor / mesa', 'visualização local')
    c += almCabo([[565, 120], [620, 120], [620, 55], [670, 55]], 'dados')
    c += almCabo([[565, 190], [630, 190], [630, 135], [670, 135]], 'video')
    // Fibra até outro prédio
    c += almCaixa(670, 220, 220, 70, 'Switch PoE remoto', 'no galpão / outro prédio\n+ câmeras de lá')
    c += almCabo([[565, 126], [600, 126], [600, 255], [670, 255]], 'fibra', 'fibra (centenas de m a km)', 780, 312, { a: 'middle' })
    c += almTxt(588, 140, 'SFP', { t: 10, p: 700, c: '#00a888', halo: true }) + almTxt(650, 248, 'SFP', { t: 10, p: 700, c: '#00a888', halo: true })
    return almFig(910, 360, c, 'Sistema IP médio/grande: os cabos chegam a um rack, o switch PoE alimenta as câmeras e o NVR só grava. Para passar de 100 m, por exemplo até outro prédio, usa-se fibra com módulos SFP.', ['dados', 'fibra', 'energia', 'video'])
}

function almFigPoe() {
    let c = ''
    c += almTxt(20, 24, 'A) Switch sem PoE + injetor', { t: 13, p: 700, c: '#1d2a22', a: 'start' })
    c += almCaixa(20, 40, 150, 56, 'Switch comum', 'ou porta do NVR sem PoE')
    c += almCabo([[170, 68], [360, 68]], 'dados', 'só dados', 265, 60)
    c += almCaixa(360, 40, 150, 56, 'Injetor PoE', 'soma a energia ao cabo', { fundo: '#fff8e6', borda: '#c98a00' })
    c += almCabo([[435, 96], [435, 130]], 'energia') + almTxt(435, 145, 'tomada', { t: 11 })
    c += almCabo([[510, 68], [760, 68]], 'dados', 'dados + energia (até 100 m)', 635, 60)
    c += almCam('dome', 770, 46) + almTxt(800, 106, 'Câmera IP', { t: 11 })
    c += almTxt(20, 184, 'B) Switch PoE (ou NVR com PoE)', { t: 13, p: 700, c: '#1d2a22', a: 'start' })
    c += almCaixa(20, 200, 150, 56, 'Switch PoE', 'energia sai da porta')
    c += almCabo([[170, 228], [760, 228]], 'dados', 'dados + energia no mesmo cabo', 465, 220)
    c += almCam('dome', 770, 206) + almTxt(800, 266, 'Câmera IP', { t: 11 })
    return almFig(900, 280, c, 'PoE (Power over Ethernet): a câmera recebe energia pelo mesmo cabo de rede. O injetor é a solução ponto a ponto; o switch PoE resolve várias câmeras de uma vez.', ['dados', 'energia'])
}

function almFigDistancias() {
    const escala = m => 150 + m * 2.2  // metros → x
    let c = ''
    const linha = (y, titulo, partes) => {
        c += almTxt(10, y + 5, titulo, { t: 12, p: 700, c: '#1d2a22', a: 'start' })
        partes.forEach(p => { c += p })
    }
    // régua
    c += `<line x1="${escala(0)}" y1="22" x2="${escala(320)}" y2="22" stroke="#9fb0a6"/>`
    ;[0, 50, 100, 150, 200, 250, 300].forEach(m => {
        c += `<line x1="${escala(m)}" y1="18" x2="${escala(m)}" y2="26" stroke="#9fb0a6"/>` + almTxt(escala(m), 14, `${m} m`, { t: 10 })
    })
    linha(60, 'UTP direto', [almCabo([[escala(0), 60], [escala(100), 60]], 'dados', '100 m (90 m de lance + 10 m de cordões)', escala(50), 52),
        `<line x1="${escala(100)}" y1="48" x2="${escala(100)}" y2="72" stroke="#b42f2f" stroke-width="2"/>`, almTxt(escala(100) + 6, 76, 'limite', { t: 10, c: '#b42f2f', a: 'start' })])
    linha(115, 'Extensor PoE', [almCabo([[escala(0), 115], [escala(100), 115]], 'dados'),
        `<rect x="${escala(100) - 8}" y="107" width="16" height="16" rx="3" fill="#fff8e6" stroke="#c98a00"/>`,
        almCabo([[escala(100) + 8, 115], [escala(190), 115]], 'dados', '+ ~100 m a cada extensor', escala(150), 107)])
    linha(170, 'Coaxial (HD analógico)', [almCabo([[escala(0), 170], [escala(300), 170]], 'coax', 'centenas de metros (ver manual da câmera / DVR)', escala(150), 162)])
    linha(225, 'Fibra óptica', [almCabo([[escala(0), 225], [escala(320), 225]], 'fibra', 'monomodo: vários km  ·  multimodo: centenas de m', escala(160), 217)])
    return almFig(890, 250, c, 'Quanto cada meio alcança, aproximadamente. Passou de 100 m em cabo de rede: extensor PoE, fibra ou outro switch no meio do caminho.', ['dados', 'coax', 'fibra'])
}

function almFigRj45() {
    const cores = { BV: ['#fff', '#2e9e4f'], V: ['#2e9e4f'], BL: ['#fff', '#f08a24'], L: ['#f08a24'], Az: ['#2a6fdb'], BAz: ['#fff', '#2a6fdb'], BM: ['#fff', '#8a5a2b'], M: ['#8a5a2b'] }
    const nomes = { BV: 'branco-verde', V: 'verde', BL: 'branco-laranja', L: 'laranja', Az: 'azul', BAz: 'branco-azul', BM: 'branco-marrom', M: 'marrom' }
    const padroes = {
        'T568A': ['BV', 'V', 'BL', 'Az', 'BAz', 'L', 'BM', 'M'],
        'T568B': ['BL', 'L', 'BV', 'Az', 'BAz', 'V', 'BM', 'M']
    }
    let c = ''
    Object.entries(padroes).forEach(([nome, fios], k) => {
        const x0 = 40 + k * 440
        c += almTxt(x0 + 170, 22, nome, { t: 15, p: 700, c: '#1d2a22' })
        c += `<rect x="${x0 + 40}" y="36" width="260" height="150" rx="10" fill="#eef3f6" stroke="#55645b" stroke-width="2"/>`
        c += `<rect x="${x0 + 140}" y="186" width="60" height="18" fill="#dfe6e2" stroke="#55645b"/>`
        fios.forEach((f, i) => {
            const x = x0 + 56 + i * 29
            const [base, listra] = cores[f]
            c += `<rect x="${x}" y="70" width="20" height="150" fill="${base}" stroke="#55645b" stroke-width=".8"/>`
            if (listra) c += `<rect x="${x + 7}" y="70" width="6" height="150" fill="${listra}"/>`
            c += `<rect x="${x + 2}" y="44" width="16" height="16" fill="#d4a92a"/>`
            c += almTxt(x + 10, 240, String(i + 1), { t: 12, p: 700, c: '#1d2a22' })
            c += `<text x="${x + 10}" y="252" font-size="9.5" fill="#4f5d55" text-anchor="end" transform="rotate(-55 ${x + 10} 252)">${nomes[f]}</text>`
        })
    })
    c += almTxt(450, 345, 'Conector visto por cima: contatos dourados virados para você, trava (lingueta) por baixo e cabo saindo para baixo. Pino 1 à esquerda.', { t: 11.5 })
    return almFig(900, 360, c, 'Sequência de cores do RJ45. Cabo direto = mesmo padrão nas duas pontas (é o que se usa em CFTV). A diferença entre A e B é só a troca dos pares verde e laranja.')
}

function almFigLentes() {
    const ox = 70, oy = 262, raio = 330
    const lentes = [[2.8, '#84b9f3'], [3.6, '#519ced'], [6, '#2370cd'], [12, '#0e3d7e']]
    let c = ''
    lentes.forEach(([f, cor], i) => {
        const ang = 2 * Math.atan(5.37 / (2 * f))
        const r = raio - i * 45
        const x = ox + r * Math.cos(ang / 2), y1 = oy - r * Math.sin(ang / 2), y2 = oy + r * Math.sin(ang / 2)
        c += `<path d="M${ox} ${oy} L${x.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x.toFixed(1)} ${y2.toFixed(1)} Z" fill="${cor}" fill-opacity=".16" stroke="${cor}" stroke-width="2"/>`
        c += almTxt(x - 10, y1 - 6, `${f} mm ≈ ${Math.round(ang * 180 / Math.PI)}°`, { t: 12, p: 700, c: '#1d2a22', a: 'end', halo: true })
    })
    c += almCam('bullet', ox - 62, oy - 22)
    c += almTxt(470, 200, 'Lente curta (mm menor) = ângulo aberto, vê muito, mas com pouco detalhe ao longe.', { t: 11.5, a: 'start' })
    c += almTxt(470, 220, 'Lente longa (mm maior) = ângulo fechado, alcança longe, mas cobre uma faixa estreita.', { t: 11.5, a: 'start' })
    return almFig(980, 520, c, 'Ângulo de visão horizontal pela conta da lente, para sensor de 1/2,7". Os datasheets costumam informar alguns graus a mais (ex.: ~100° na de 2,8 mm), por causa da distorção da lente real: vale o do datasheet.')
}

function almFigDori() {
    const zonas = [
        ['Identificar', '250 px/m', 'reconhece quem é a pessoa', '#1757ac', 4],
        ['Reconhecer', '125 px/m', 'reconhece alguém conhecido', '#2370cd', 8],
        ['Observar', '63 px/m', 'vê roupas, ações', '#519ced', 16],
        ['Detectar', '25 px/m', 'percebe que há uma pessoa', '#9dc8f7', 40]
    ]
    const x = d => 90 + Math.sqrt(d / 40) * 760
    let c = '', antes = 0
    zonas.forEach(([nome, ppm, desc, cor, dist], i) => {
        const x1 = x(antes), x2 = x(dist)
        const meia = d => 12 + d * 3.3
        c += `<path d="M${x1} ${170 - meia(antes)} L${x2} ${170 - meia(dist)} L${x2} ${170 + meia(dist)} L${x1} ${170 + meia(antes)} Z" fill="${cor}" stroke="#fff" stroke-width="2"/>`
        const cx = (x1 + x2) / 2
        c += almTxt(cx, 52, nome, { t: 13, p: 700, c: '#1d2a22', halo: true })
        c += almTxt(cx, 68, ppm, { t: 11, halo: true })
        c += almTxt(cx, 300 + (i % 2) * 14, desc, { t: 11 })
        c += almTxt(x2, 330, `${dist} m`, { t: 11, p: 700, c: '#1d2a22' })
        antes = dist
    })
    c += almCam('bullet', 22, 150)
    return almFig(900, 345, c, 'DORI (norma IEC 62676-4): quanto detalhe a câmera entrega em cada distância. As distâncias são de exemplo, para uma câmera de 2 MP com lente de 2,8 mm. Use a calculadora abaixo para outras.')
}

function almFigAltura() {
    let c = ''
    c += `<line x1="40" y1="300" x2="860" y2="300" stroke="#55645b" stroke-width="2"/>`
    c += `<rect x="30" y="40" width="14" height="260" fill="#dfe6e2" stroke="#55645b"/>`
    // câmera boa (2,7 m)
    c += almCam('bullet', 44, 92, .9)
    c += `<path d="M95 112 L560 170 L560 300 L95 140Z" fill="#2370cd" fill-opacity=".12" stroke="#2370cd" stroke-dasharray="4 4"/>`
    // pessoa
    c += `<circle cx="520" cy="178" r="13" fill="#4f5d55"/><rect x="507" y="194" width="26" height="62" rx="9" fill="#4f5d55"/><rect x="510" y="256" width="9" height="44" fill="#4f5d55"/><rect x="521" y="256" width="9" height="44" fill="#4f5d55"/>`
    c += almTxt(150, 80, 'altura ideal: 2,2 a 3 m', { t: 12, p: 700, c: '#1d2a22', a: 'start' })
    c += almTxt(560, 110, 'ângulo vertical até o rosto: até ~15–20°', { t: 12, a: 'start' })
    c += almTxt(560, 128, '= rosto de frente, identificável', { t: 12, a: 'start' })
    // câmera ruim (teto alto)
    c += almCam('dome', 250, 20, .8) + `<line x1="274" y1="56" x2="510" y2="176" stroke="#b42f2f" stroke-width="2" stroke-dasharray="5 4"/>`
    c += almTxt(320, 30, 'câmera alta demais: só topo da cabeça e boné', { t: 12, c: '#b42f2f', a: 'start' })
    // contraluz
    c += `<rect x="790" y="150" width="70" height="150" fill="#fff3c4" stroke="#c98a00"/>` + almTxt(825, 140, 'porta / vitrine', { t: 11 })
    c += almTxt(700, 325, 'luz de fundo forte → silhueta: use WDR', { t: 11, c: '#1d2a22' })
    return almFig(900, 340, c, 'Altura e ângulo mandam no resultado: rosto se identifica de frente, não de cima. Câmera virada para uma porta clara precisa de WDR (ou mudar de lugar).')
}

function almFigRack() {
    const u = 24, x = 300, topo = 30
    const itens = [
        [1, 'Patch panel 24 portas', '#ffffff'],
        [1, 'Organizador de cabos', '#eef1ef'],
        [1, 'Switch PoE 24 portas', '#e8f0fb'],
        [1, 'Organizador de cabos', '#eef1ef'],
        [2, 'Bandeja com NVR', '#eef6f0'],
        [1, 'Tampa cega', '#f6f8f7'],
        [1, 'Régua de tomadas', '#fff8e6'],
        [2, 'Nobreak de rack', '#fff8e6'],
        [2, '(livre para crescer)', '#ffffff']
    ]
    let c = `<rect x="${x - 16}" y="${topo - 10}" width="${292}" height="${12 * u + 20}" rx="6" fill="#2f3a34"/>`
    let pos = 0
    itens.forEach(([alt, nome, cor]) => {
        const y = topo + pos * u
        c += `<rect x="${x}" y="${y + 1}" width="260" height="${alt * u - 2}" rx="3" fill="${cor}" stroke="#9fb0a6"/>`
        c += almTxt(x + 130, y + (alt * u) / 2 + 4, nome, { t: 11.5, p: 600, c: '#1d2a22' })
        pos += alt
    })
    for (let i = 0; i < 12; i++) c += almTxt(x - 24, topo + i * u + 16, `${12 - i}U`, { t: 9.5, c: '#4f5d55', a: 'end' })
    c += almTxt(620, 60, '1U = 44,45 mm de altura', { t: 12, a: 'start', c: '#1d2a22', p: 600 })
    c += almTxt(620, 80, 'Largura padrão: 19 polegadas', { t: 12, a: 'start' })
    c += almTxt(620, 110, 'Rack de parede: 5U a 16U (lojas)', { t: 12, a: 'start' })
    c += almTxt(620, 130, 'Rack de piso: 24U a 44U (CPDs)', { t: 12, a: 'start' })
    c += almTxt(620, 160, 'Profundidade: confira o NVR e o', { t: 12, a: 'start' })
    c += almTxt(620, 176, 'nobreak antes de escolher o rack', { t: 12, a: 'start' })
    c += almTxt(620, 206, 'Deixe ~20% de espaço livre', { t: 12, a: 'start' })
    c += almTxt(620, 226, 'e ventilação (NVR e switch esquentam)', { t: 12, a: 'start' })
    c += almTxt(30, 60, 'Cada item ocupa', { t: 12, a: 'start' }) + almTxt(30, 76, 'um número de "U"', { t: 12, a: 'start' })
    return almFig(900, 340, c, 'Exemplo de rack de parede de 12U de uma loja: de cima para baixo, os cabos chegam, se organizam, passam pelo switch e terminam no gravador; a energia fica embaixo.')
}

function almFigRemoto() {
    let c = ''
    c += almCaixa(20, 110, 140, 60, 'NVR / DVR', 'na loja')
    c += almCaixa(210, 110, 140, 60, 'Roteador', 'internet da loja')
    c += almCabo([[160, 140], [210, 140]], 'dados')
    c += `<ellipse cx="480" cy="140" rx="90" ry="52" fill="#f3f5f4" stroke="#9fb0a6" stroke-width="1.5"/>` + almTxt(480, 136, 'Internet', { t: 13, p: 700, c: '#1d2a22' }) + almTxt(480, 152, '(upload da loja)', { t: 11 })
    c += almCabo([[350, 140], [390, 140]], 'internet')
    c += almCaixa(400, 10, 160, 56, 'Nuvem do fabricante', 'P2P: Intelbras Cloud,\nHik-Connect, DMSS', { fundo: '#e8f0fb', borda: '#2a78d6' })
    c += almCabo([[480, 88], [480, 66]], 'internet')
    c += almCaixa(640, 40, 150, 56, 'Celular', 'app do fabricante')
    c += almCaixa(640, 180, 150, 56, 'Computador', 'software / navegador')
    c += almCabo([[570, 130], [610, 130], [610, 68], [640, 68]], 'internet')
    c += almCabo([[570, 150], [610, 150], [610, 208], [640, 208]], 'internet')
    c += almTxt(255, 205, 'Jeito antigo: abrir portas no roteador', { t: 11, c: '#b42f2f', a: 'middle' })
    c += almTxt(255, 220, '+ DDNS/IP fixo (exposto à internet)', { t: 11, c: '#b42f2f', a: 'middle' })
    c += almTxt(255, 248, 'Jeito atual: P2P pela nuvem, sem abrir porta', { t: 11, c: '#006300', p: 600, a: 'middle' })
    return almFig(820, 270, c, 'Acesso remoto: no P2P, o gravador se conecta sozinho à nuvem do fabricante e o app encontra o gravador pelo número de série. A qualidade depende do upload da internet da loja.', ['dados', 'internet'])
}

function almFigFluxoProjeto() {
    const etapas = [
        ['Pedido', 'cliente / loja'], ['Levantamento', 'visita, fotos,\nmedidas'], ['Projeto', 'planta (AutoCAD),\ncâmeras e rotas'],
        ['Lista de materiais', 'quantidades\n(BOQ)'], ['Orçamento', 'materiais +\nmão de obra'],
        ['Aprovação', 'pedido / OS'], ['Execução', 'infra, cabos,\ninstalação'], ['Configuração', 'NVR, rede,\nacesso remoto'], ['Entrega', 'testes, treino,\nas built']
    ]
    let c = ''
    etapas.forEach(([t, s], i) => {
        const linha = i < 5 ? 0 : 1
        const col = linha === 0 ? i : 8 - i
        const x = 15 + col * 178, y = 20 + linha * 130
        c += almCaixa(x, y, 150, 84, t, s, { fundo: i === 4 ? '#e8f0fb' : '#fff', borda: i === 4 ? '#2a78d6' : '#9fb0a6' })
        if (i < 4) c += almSeta(x + 152, y + 42, x + 176, y + 42)
        if (i === 4) c += almSeta(x + 75, y + 86, x + 75, y + 128)
        if (i > 4 && i < 8) c += almSeta(x - 2, y + 42, x - 26, y + 42)
    })
    return almFig(910, 240, c, 'Do pedido à entrega. O setor de orçamentos trabalha nos passos 2 a 5; a planta do AutoCAD é a base de tudo o que vem depois.')
}

function almFigPlanta() {
    let c = ''
    const W = 860, H = 430
    // paredes
    c += `<rect x="20" y="20" width="${W - 40}" height="${H - 60}" fill="#fff" stroke="#1d2a22" stroke-width="4"/>`
    c += `<rect x="380" y="${H - 44}" width="100" height="8" fill="#fbfcfb"/>` + almTxt(430, H - 14, 'ENTRADA', { t: 12, p: 700, c: '#1d2a22' })
    // ambientes
    c += `<line x1="20" y1="120" x2="260" y2="120" stroke="#1d2a22" stroke-width="3"/><line x1="260" y1="20" x2="260" y2="120" stroke="#1d2a22" stroke-width="3"/>`
    c += almTxt(140, 50, 'ESTOQUE', { t: 12, p: 700, c: '#7d8a82' })
    c += `<line x1="660" y1="20" x2="660" y2="110" stroke="#1d2a22" stroke-width="3"/><line x1="660" y1="110" x2="${W - 20}" y2="110" stroke="#1d2a22" stroke-width="3"/>`
    c += almTxt(715, 45, 'ESCRITÓRIO', { t: 12, p: 700, c: '#7d8a82' })
    // gôndolas
    for (let i = 0; i < 4; i++) c += `<rect x="${310 + i * 80}" y="150" width="26" height="140" fill="#e9ecea" stroke="#9fb0a6"/>`
    c += almTxt(440, 140, 'SALÃO DE VENDAS (gôndolas)', { t: 11, p: 700, c: '#7d8a82' })
    // caixas
    for (let i = 0; i < 3; i++) c += `<rect x="${560 + i * 80}" y="300" width="50" height="26" fill="#f6efe2" stroke="#c98a00"/>` + almTxt(585 + i * 80, 317, `caixa ${i + 1}`, { t: 9.5 })
    // rack
    c += `<rect x="790" y="35" width="40" height="40" fill="#2f3a34"/>` + almTxt(810, 92, 'RACK', { t: 11, p: 700, c: '#1d2a22' })
    // câmeras com cone (cam: x, y, ângulo do eixo, abertura, alcance, rótulo)
    const cams = [
        [430, 250, 90, 70, 125, 'C1 entrada (rosto)'],
        [585, 340, -90, 70, 40, 'C2'], [665, 340, -90, 70, 40, 'C3'], [745, 340, -90, 70, 40, 'C4'],
        [290, 40, 70, 90, 150, 'C5 corredores'], [600, 40, 110, 90, 150, 'C6 corredores'],
        [40, 40, 35, 80, 120, 'C7 estoque'], [800, 130, 150, 80, 110, 'C8 fundo/salão']
    ]
    cams.forEach(([x, y, eixo, ab, alc, rot]) => {
        const a1 = (eixo - ab / 2) * Math.PI / 180, a2 = (eixo + ab / 2) * Math.PI / 180
        c += `<path d="M${x} ${y} L${(x + alc * Math.cos(a1)).toFixed(1)} ${(y + alc * Math.sin(a1)).toFixed(1)} A${alc} ${alc} 0 0 1 ${(x + alc * Math.cos(a2)).toFixed(1)} ${(y + alc * Math.sin(a2)).toFixed(1)} Z" fill="#2a78d6" fill-opacity=".13" stroke="#2a78d6" stroke-opacity=".5"/>`
        c += `<circle cx="${x}" cy="${y}" r="7" fill="#2a78d6" stroke="#fff" stroke-width="2"/>`
        const direita = x > 700, embaixo = y > 300
        c += almTxt(x + (embaixo ? 0 : direita ? -12 : 12), y + (y < 100 ? 26 : embaixo ? 22 : -12), rot, { t: 10, c: '#1d2a22', p: 600, a: embaixo ? 'middle' : direita ? 'end' : 'start', halo: true })
    })
    // rotas de cabo (pelo forro)
    c += almCabo([[430, 250], [480, 250], [480, 290], [832, 290], [832, 55]], 'dados')
    c += almCabo([[585, 340], [585, 290]], 'dados') + almCabo([[665, 340], [665, 290]], 'dados') + almCabo([[745, 340], [745, 290]], 'dados')
    c += almCabo([[290, 40], [290, 28], [810, 28], [810, 35]], 'dados') + almCabo([[600, 40], [600, 28]], 'dados')
    c += almCabo([[40, 40], [40, 28], [290, 28]], 'dados') + almCabo([[800, 130], [832, 130]], 'dados')
    c += almTxt(560, 24, 'eletrocalha / eletroduto pelo forro', { t: 10, c: '#1d2a22', halo: true })
    return almFig(W, H, c, 'Exemplo simplificado de planta de loja, como a do AutoCAD do setor de orçamentos: cada câmera tem um objetivo, um cone de visão e uma rota de cabo até o rack. As metragens dessas rotas viram o cabo e o eletroduto do orçamento.', ['dados'])
}

function almFigFibra() {
    let c = ''
    const cabo = (y, titulo, nucleo, sub, zigue) => {
        c += almTxt(20, y - 34, titulo, { t: 13, p: 700, c: '#1d2a22', a: 'start' })
        c += `<rect x="20" y="${y - 22}" width="560" height="44" rx="22" fill="#f2c200" fill-opacity=".25" stroke="#c98a00"/>`
        c += `<rect x="20" y="${y - nucleo / 2}" width="560" height="${nucleo}" fill="#00a888" fill-opacity=".25"/>`
        c += zigue
            ? `<polyline points="30,${y} ${Array.from({ length: 11 }, (_, i) => `${80 + i * 48},${y + (i % 2 ? -nucleo / 2 + 2 : nucleo / 2 - 2)}`).join(' ')}" fill="none" stroke="#e04545" stroke-width="2"/>`
            : `<line x1="30" y1="${y}" x2="575" y2="${y}" stroke="#e04545" stroke-width="2"/>`
        c += almTxt(600, y - 4, sub[0], { t: 11.5, a: 'start' }) + almTxt(600, y + 12, sub[1], { t: 11.5, a: 'start' })
    }
    cabo(70, 'Monomodo (SM) — capa amarela', 6, ['núcleo fino (9 µm), luz em linha reta', 'alcança km: entre prédios, condomínios'], false)
    cabo(170, 'Multimodo (MM) — capa laranja/aqua', 26, ['núcleo grosso (50 ou 62,5 µm), luz "quica"', 'curtas distâncias (centenas de m)'], true)
    c += almTxt(20, 250, 'Par WDM numa fibra só (os SFP "A" e "B" dos orçamentos)', { t: 13, p: 700, c: '#1d2a22', a: 'start' })
    c += almCaixa(20, 265, 150, 56, 'SFP lado A', 'transmite numa cor\nde luz, recebe na outra', { fundo: '#e8faf5', borda: '#00a888' })
    c += almCaixa(430, 265, 150, 56, 'SFP lado B', 'o inverso do A', { fundo: '#e8faf5', borda: '#00a888' })
    c += almCabo([[170, 293], [430, 293]], 'fibra', '1 fibra, duas direções', 300, 285)
    c += almTxt(600, 290, 'Sempre em par: um A numa ponta,', { t: 11.5, a: 'start' }) + almTxt(600, 306, 'um B na outra. Dois A não conversam.', { t: 11.5, a: 'start' })
    return almFig(900, 340, c, 'Os dois tipos de fibra (desenho fora de escala) e o par de módulos WDM, que permite usar uma fibra só para ida e volta.', ['fibra'])
}

// ---------------------------------------------------------------- calculadoras

function almCalcDori() {
    return `
        <div class="alm-calc" data-alm-calc="dori">
            <div class="alm-calc-titulo">🧮 Calculadora de lente e alcance (DORI)</div>
            <div class="alm-calc-campos">
                <label>Resolução
                    <select data-campo="px">
                        <option value="1280">1 MP (720p)</option>
                        <option value="1920" selected>2 MP (1080p)</option>
                        <option value="2560">4 MP</option>
                        <option value="2880">5 MP</option>
                        <option value="3840">8 MP (4K)</option>
                    </select>
                </label>
                <label>Lente (mm)
                    <select data-campo="f">
                        ${[2.8, 3.6, 4, 6, 8, 12].map(f => `<option value="${f}" ${f === 2.8 ? 'selected' : ''}>${String(f).replace('.', ',')} mm</option>`).join('')}
                    </select>
                </label>
                <label>Sensor
                    <select data-campo="sw">
                        <option value="5.37" selected>1/2,7"</option>
                        <option value="5.12">1/2,8"</option>
                        <option value="4.8">1/3"</option>
                        <option value="6.4">1/1,8"</option>
                    </select>
                </label>
                <label>Distância de interesse (m)
                    <input type="number" data-campo="d" value="6" min="1" max="200" step="1">
                </label>
            </div>
            <div class="alm-calc-saida" data-saida></div>
            <div class="alm-calc-nota">Estimativa geométrica. Na prática, a lente distorce as bordas (o datasheet costuma dar um ângulo um pouco maior) e a iluminação muda tudo: confirme no datasheet ou na calculadora do fabricante.</div>
        </div>`
}

function almCalcArmazenamento() {
    return `
        <div class="alm-calc" data-alm-calc="hd">
            <div class="alm-calc-titulo">🧮 Calculadora de HD (dias de gravação)</div>
            <div class="alm-calc-campos">
                <label>Câmeras <input type="number" data-campo="n" value="8" min="1" max="512"></label>
                <label>Resolução
                    <select data-campo="res">
                        <option value="1">1 MP</option>
                        <option value="2" selected>2 MP</option>
                        <option value="4">4 MP</option>
                        <option value="8">8 MP (4K)</option>
                    </select>
                </label>
                <label>Compressão
                    <select data-campo="codec">
                        <option value="265" selected>H.265</option>
                        <option value="264">H.264</option>
                    </select>
                </label>
                <label>Horas gravando por dia <input type="number" data-campo="h" value="24" min="1" max="24"></label>
                <label>Dias guardados <input type="number" data-campo="dias" value="30" min="1" max="365"></label>
            </div>
            <div class="alm-calc-saida" data-saida></div>
            <div class="alm-calc-nota">Taxas médias usadas: 1 MP 2/1 Mbps, 2 MP 4/2 Mbps, 4 MP 6/3,5 Mbps, 8 MP 12/6 Mbps (H.264/H.265), a 15 quadros por segundo.
                Gravação só por movimento economiza bastante, mas é imprevisível: para orçar, conte gravação contínua.</div>
        </div>`
}

function almCalcPoe() {
    return `
        <div class="alm-calc" data-alm-calc="poe">
            <div class="alm-calc-titulo">🧮 Calculadora de PoE (cabe no switch?)</div>
            <div class="alm-calc-campos">
                <label>Câmeras <input type="number" data-campo="n" value="16" min="1" max="64"></label>
                <label>Consumo por câmera (W) <input type="number" data-campo="w" value="6" min="1" max="60" step="0.5"></label>
                <label>Orçamento PoE do switch / NVR (W)
                    <select data-campo="orc">
                        ${[[36, '36 W (NVR 4 portas)'], [53, '53 W (NVR 8 portas)'], [60, '60 W'], [120, '120 W'], [190, '190 W'], [230, '230 W'], [370, '370 W']]
                            .map(([v, t]) => `<option value="${v}" ${v === 230 ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                </label>
            </div>
            <div class="alm-calc-saida" data-saida></div>
            <div class="alm-calc-nota">O consumo está no datasheet de cada câmera ("máx."). À noite, com o infravermelho ligado, ele sobe. Regra prática: não passe de 80% do orçamento PoE.</div>
        </div>`
}

function almIniciarCalculadoras(raiz) {
    raiz.querySelectorAll('[data-alm-calc]').forEach(calc => {
        const atualizar = () => almCalcular(calc)
        calc.addEventListener('input', atualizar)
        atualizar()
    })
}

function almNum(n, casas = 1) {
    return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas })
}

function almCalcular(calc) {
    const v = campo => Number(calc.querySelector(`[data-campo="${campo}"]`)?.value) || 0
    const saida = calc.querySelector('[data-saida]')
    const caixa = (rotulo, valor) => `<div class="alm-calc-num"><small>${rotulo}</small><b>${valor}</b></div>`
    const tipo = calc.dataset.almCalc
    // Campo apagado ou zerado: pede o valor em vez de mostrar NaN / Infinity.
    const faltando = { dori: ['d'], hd: ['n', 'h', 'dias'], poe: ['n', 'w'] }[tipo] || []
    const vazio = faltando.filter(c => v(c) <= 0)
    if (vazio.length) {
        const nomes = vazio.map(c => calc.querySelector(`[data-campo="${c}"]`)?.closest('label')?.firstChild?.textContent.trim()).filter(Boolean)
        saida.innerHTML = `<div class="alm-calc-num"><small>Falta preencher</small><b>${almAttr(nomes.join(', ') || 'os campos')}</b></div>`
        return
    }

    if (tipo === 'dori') {
        const px = v('px'), f = v('f'), sw = v('sw'), d = v('d')
        const ang = 2 * Math.atan(sw / (2 * f)) * 180 / Math.PI
        const ate = ppm => (px * f) / (ppm * sw)
        const largura = d * sw / f
        const ppmD = largura ? px / largura : 0
        const nivel = ppmD >= 250 ? 'Identificar' : ppmD >= 125 ? 'Reconhecer' : ppmD >= 63 ? 'Observar' : ppmD >= 25 ? 'Detectar' : 'abaixo de detectar'
        saida.innerHTML =
            caixa('Ângulo horizontal', `${almNum(ang, 0)}°`) +
            caixa('Identificar até', `${almNum(ate(250))} m`) +
            caixa('Reconhecer até', `${almNum(ate(125))} m`) +
            caixa('Observar até', `${almNum(ate(63))} m`) +
            caixa('Detectar até', `${almNum(ate(25))} m`) +
            caixa(`Largura da cena a ${almNum(d)} m`, `${almNum(largura)} m`) +
            caixa(`Detalhe a ${almNum(d)} m`, `${almNum(ppmD, 0)} px/m · ${nivel}`)
    }

    if (tipo === 'hd') {
        const taxas = { 1: [2, 1], 2: [4, 2], 4: [6, 3.5], 8: [12, 6] }
        const mbps = taxas[v('res')][v('codec') === 265 ? 1 : 0]
        const n = v('n'), h = v('h'), dias = v('dias')
        const banda = n * mbps
        const tb = banda * 3600 * h * dias / 8 / 1e6
        const tamanhos = [1, 2, 4, 6, 8, 10, 12]
        const util = tb * 1.1  // ~10% de folga: o HD "de 4 TB" entrega um pouco menos
        const um = tamanhos.find(t => t >= util)
        const sugestao = um ? `1 HD de ${um} TB` : `${Math.ceil(util / 12)} HDs de 12 TB`
        saida.innerHTML =
            caixa('Taxa por câmera', `${almNum(mbps)} Mbps`) +
            caixa('Banda chegando no gravador', `${almNum(banda)} Mbps`) +
            caixa('Espaço necessário', `${almNum(tb, 2)} TB`) +
            caixa('Sugestão', sugestao) +
            caixa('Por dia', `${almNum(tb / dias * 1000, 0)} GB`)
    }

    if (tipo === 'poe') {
        const total = v('n') * v('w'), orc = v('orc')
        const uso = orc ? total / orc * 100 : 0
        const situacao = uso <= 80 ? '✔ cabe com folga' : uso <= 100 ? '⚠ no limite' : '✖ não cabe'
        saida.innerHTML =
            caixa('Consumo total', `${almNum(total)} W`) +
            caixa('Uso do orçamento PoE', `${almNum(uso, 0)}%`) +
            caixa('Situação', situacao) +
            caixa('Máximo recomendado (80%)', `${Math.floor(orc * 0.8 / v('w'))} câmeras`)
    }
}
