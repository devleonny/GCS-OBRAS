// Assistente GCS (gcs: SCRIPTS/assistente.js): chat de adm, diretoria e financeiro (chave assistente.usar).
// Consulta, gera Excel e propõe alterações; só grava depois do Confirmar, pelas mesmas rotas das telas.
const chatGCS = { aberto: false, conversa: null, turnos: [], situacao: null, usuario: null, timer: null, enviando: false }

async function apiChatGCS(rota, corpo = {}, arquivo = false) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
    const r = await fetch(`${api}/assistente/${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    if (arquivo && r.ok) return r.blob()
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.mensagem || `Falha (${r.status})`)
    return j
}

const escChatGCS = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Markdown mínimo, sempre sobre texto já escapado (nada do que vem do servidor vira HTML; sem links nem imagens).
function markdownChatGCS(textoBruto) {
    const linha = t => t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
    const saida = []
    let lista = false, tabela = []
    const fecharLista = () => { if (lista) saida.push('</ul>'); lista = false }
    const fecharTabela = () => {
        if (!tabela.length) return
        const celulas = t => t.trim().replace(/^\||\|$/g, '').split('|').map(c => linha(c.trim()))
        const corpo = tabela.filter(t => !/^[\s|:-]+$/.test(t)).map(celulas)
        saida.push(`<div class="chatgcs-tabela"><table>${corpo.map((l, i) =>
            `<tr>${l.map(c => i ? `<td>${c}</td>` : `<th>${c}</th>`).join('')}</tr>`).join('')}</table></div>`)
        tabela = []
    }
    for (const l of escChatGCS(textoBruto).split('\n')) {
        if (/^\s*\|.*\|\s*$/.test(l)) { fecharLista(); tabela.push(l); continue }
        fecharTabela()
        const item = l.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/)
        if (item) {
            if (!lista) saida.push('<ul>')
            lista = true
            saida.push(`<li>${linha(item[1])}</li>`)
            continue
        }
        fecharLista()
        const titulo = l.match(/^#{1,4}\s+(.*)/)
        if (titulo) saida.push(`<b>${linha(titulo[1])}</b>`)
        else if (l.trim()) saida.push(`<p>${linha(l)}</p>`)
    }
    fecharLista()
    fecharTabela()
    return saida.join('')
}

// Gecê, o mascote: cabeça de robô de obra em pixel art. Cada parte é um mapa de pixels e o contorno escuro é calculado em volta dela.
// A animação é quadro a quadro, nas classes gece-* de css/assistente_gcs.css.
const GECE = (() => {
    const COR = { K: '#14201a', W: '#f7f9f8', G: '#cfd8d2', Y: '#f2c230', O: '#d99a0e', S: '#0d1d16', E: '#7de3a0', D: '#2b3631',
        T: '#e4f2dc', C: '#c5dccb', N: '#356443', B: '#1a4dff', L: '#4fd67a', M: '#b12425', P: '#ff6b9a', R: '#ff5a4f', A: '#6ec1ff', Z: '#dfe7e2' }
    const nova = () => new Map()
    const pinta = (m, x, y, c) => m.set(x + ',' + y, c)
    const ret = (m, x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pinta(m, x, y, c) }
    const retR = (m, x0, y0, x1, y1, r, c) => {
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const dx = x < x0 + r ? x0 + r - x : x > x1 - r ? x - (x1 - r) : 0
            const dy = y < y0 + r ? y0 + r - y : y > y1 - r ? y - (y1 - r) : 0
            if (dx * dx + dy * dy <= r * r) pinta(m, x, y, c)
        }
    }
    const disco = (m, cx, cy, r, c) => { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) pinta(m, x, y, c) }
    const linha = (m, x0, y0, x1, y1, esp, c) => {
        const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2, a = Math.floor(esp / 2)
        for (let i = 0; i <= n; i++) {
            const x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n)
            ret(m, x - a, y - a, x - a + esp - 1, y - a + esp - 1, c)
        }
    }
    const pts = (m, lista, c) => lista.forEach(([x, y]) => pinta(m, x, y, c))
    const svg = (m, contorno = true, classe = '') => {
        const porCor = {}
        const add = (k, c) => { const [x, y] = k.split(',').map(Number); (porCor[c] ||= []).push(`M${x} ${y}h1v1h-1z`) }
        if (contorno) for (const k of m.keys()) {
            const [x, y] = k.split(',').map(Number)
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = (x + dx) + ',' + (y + dy); if (!m.has(v)) add(v, 'K') }
        }
        for (const [k, c] of m) add(k, c)
        return `<g${classe ? ` class="${classe}"` : ''}>` + Object.entries(porCor).map(([c, d]) => `<path fill="${COR[c]}" d="${d.join('')}"/>`).join('') + '</g>'
    }

    // Cabeça: fones, rosto com a tela e capacete
    const base = nova()
    ret(base, 6, 15, 7, 20, 'Y'); ret(base, 32, 15, 33, 20, 'Y')
    retR(base, 8, 12, 31, 25, 3, 'W'); ret(base, 10, 25, 29, 25, 'G')
    retR(base, 11, 14, 28, 23, 2, 'S')
    for (let y = 2; y <= 11; y++) for (let x = 5; x <= 34; x++) if (((x - 19.5) / 13.5) ** 2 + ((y - 11) / 9) ** 2 <= 1) pinta(base, x, y, 'Y')
    ret(base, 19, 3, 20, 10, 'O'); ret(base, 5, 11, 34, 12, 'O')
    // Duas faixas laterais acompanhando a curva, que param antes da aba (só a do meio vai até a frente)
    pts(base, [[15, 3], [14, 4], [14, 5], [13, 6], [13, 7], [13, 8], [24, 3], [25, 4], [25, 5], [26, 6], [26, 7], [26, 8]], 'O')
    pts(base, [[11, 5], [10, 6], [9, 7]], 'W')   // brilho

    // Rostos na tela (x 12..27, y 15..22) e efeitos em volta da cabeça, que vazam para fora da moldura redonda. O <svg> leva todos; o atributo data-humor
    // diz qual aparece (css/assistente_gcs.css). Trocar o humor é só trocar o atributo.
    const mapa = desenho => { const m = nova(); desenho(m); return m }
    const sorriso = m => pts(m, [[17, 20], [22, 20], [18, 21], [19, 21], [20, 21], [21, 21]], 'E')
    const careta = (m, c = 'E') => pts(m, [[17, 22], [22, 22], [18, 21], [19, 21], [20, 21], [21, 21]], c)
    const anel = (m, x0, y0, x1, y1, c) => { ret(m, x0, y0, x1, y1, c); for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) m.delete(x + ',' + y) }
    const coracao = (m, x, y, c) => ['##.##', '#####', '.###.', '..#..'].forEach((l, i) => [...l].forEach((ch, j) => { if (ch === '#') pinta(m, x + j, y + i, c) }))
    const coracaoP = (m, x, y, c) => ['#.#', '###', '.#.'].forEach((l, i) => [...l].forEach((ch, j) => { if (ch === '#') pinta(m, x + j, y + i, c) }))
    const letraZ = (m, x, y) => ['####', '..#.', '.#..', '####'].forEach((l, i) => [...l].forEach((ch, j) => { if (ch === '#') pinta(m, x + j, y + i, 'Z') }))
    const so = (m, classe) => svg(m, false, classe)
    const piscando = (abertos, fechados) => so(abertos, 'gece-abertos') + so(fechados, 'gece-fechados')

    const ROSTOS = {
        // Olhos que seguem o mouse (o grupo gece-olhar anda 1 pixel para o lado em que o mouse está)
        neutro: `<g class="gece-olhar">${piscando(mapa(m => { ret(m, 14, 16, 15, 18, 'E'); ret(m, 23, 16, 24, 18, 'E') }),
            mapa(m => { ret(m, 13, 18, 16, 18, 'E'); ret(m, 22, 18, 25, 18, 'E') }))}</g>${so(mapa(sorriso))}`,
        feliz: piscando(mapa(m => pts(m, [[15, 16], [14, 17], [16, 17], [13, 18], [17, 18], [24, 16], [23, 17], [25, 17], [22, 18], [26, 18]], 'E')),
            mapa(m => { ret(m, 13, 18, 17, 18, 'E'); ret(m, 22, 18, 26, 18, 'E') })) + so(mapa(sorriso)),
        apaixonado: so(mapa(m => { coracao(m, 13, 15, 'P'); coracao(m, 22, 15, 'P') }), 'gece-batida') + so(mapa(sorriso)) +
            so(mapa(m => coracaoP(m, 33, 1, 'P')), 'gece-sobe') + so(mapa(m => coracaoP(m, 1, 0, 'P')), 'gece-sobe gece-atraso'),
        // Os olhos vão fechando (abertos, meio, abertos de novo, meio, fechados), depois ronca e saem os Z.
        sono: so(mapa(m => { ret(m, 14, 16, 15, 18, 'E'); ret(m, 23, 16, 24, 18, 'E') }), 'gece-sono-a') +
            so(mapa(m => { ret(m, 13, 18, 16, 18, 'E'); ret(m, 14, 17, 15, 17, 'E'); ret(m, 22, 18, 25, 18, 'E'); ret(m, 23, 17, 24, 17, 'E') }), 'gece-sono-b') +
            so(mapa(m => { pts(m, [[13, 18], [14, 19], [15, 19], [16, 18], [22, 18], [23, 19], [24, 19], [25, 18]], 'E') }), 'gece-sono-c') +
            so(mapa(m => ret(m, 19, 21, 20, 21, 'E')), 'gece-boca-a') + so(mapa(m => anel(m, 18, 20, 21, 22, 'E')), 'gece-boca-b') +
            svg(mapa(m => letraZ(m, 29, 3)), true, 'gece-z1') + svg(mapa(m => letraZ(m, 35, -4)), true, 'gece-z2'),
        bravo: so(mapa(m => {
            pts(m, [[13, 15], [14, 15], [15, 16], [16, 16], [17, 17], [26, 15], [25, 15], [24, 16], [23, 16], [22, 17]], 'R')
            ret(m, 14, 18, 16, 19, 'R'); ret(m, 23, 18, 25, 19, 'R'); careta(m, 'R')
        })) + so(mapa(m => pts(m, [[34, -1], [35, -1], [34, 0], [37, -1], [38, -1], [38, 0], [34, 2], [34, 3], [35, 3], [38, 2], [37, 3], [38, 3]], 'R')), 'gece-pisca'),
        surpreso: so(mapa(m => { anel(m, 13, 15, 16, 18, 'E'); anel(m, 23, 15, 26, 18, 'E'); anel(m, 18, 20, 21, 22, 'E') })) +
            so(mapa(m => { ret(m, 37, -5, 38, -1, 'Y'); ret(m, 37, 1, 38, 2, 'Y') }), 'gece-pisca'),
        triste: so(mapa(m => {
            pts(m, [[13, 16], [14, 15], [15, 15], [26, 16], [25, 15], [24, 15]], 'E')
            ret(m, 14, 17, 15, 18, 'E'); ret(m, 24, 17, 25, 18, 'E'); careta(m)
        })) + so(mapa(m => ret(m, 14, 19, 14, 20, 'A')), 'gece-lagrima'),
        pensando: [13, 19, 25].map(x => so(mapa(m => ret(m, x, 18, x + 1, 19, 'E')), 'gece-ponto')).join(''),
        comemorando: so(mapa(m => {
            for (const cx of [14, 25]) pts(m, [[cx, 15], [cx - 1, 16], [cx, 16], [cx + 1, 16], [cx, 17]], 'Y')
            ret(m, 17, 19, 22, 22, 'E'); ret(m, 18, 20, 21, 21, 'S')
        })) + so(mapa(m => { pinta(m, 1, -2, 'P'); pinta(m, 36, -4, 'L'); pinta(m, 41, 7, 'Y'); pinta(m, -2, 9, 'A'); pinta(m, 20, -6, 'P') }), 'gece-confete') +
            so(mapa(m => { pinta(m, 8, -5, 'Y'); pinta(m, 31, -3, 'P'); pinta(m, -1, 2, 'L'); pinta(m, 41, 0, 'A'); pinta(m, 27, -7, 'Y') }), 'gece-confete gece-atraso')
    }
    const rostos = Object.entries(ROSTOS).map(([h, s]) => `<g class="gece-rosto gece-r-${h}">${s}</g>`).join('')

    const svgCabeca = svg(base)
    const humorValido = h => ROSTOS[h] ? h : 'neutro'

    return {
        HUMORES: Object.keys(ROSTOS),
        // A cabeça do Gecê, no balão, nos avatares e grande na conversa vazia. Os olhos seguem o mouse (data-olha).
        icone: (humor = 'neutro') => `<svg class="gece" data-humor="${humorValido(humor)}" data-olha viewBox="3 -2 34 34" aria-hidden="true"><g class="gece-tudo">${svgCabeca}${rostos}</g></svg>`
    }
})()

// Vida do Gecê no balão e no cabeçalho do chat. Humor de fundo: olha para o mouse (neutro), fica feliz com o mouse em cima,
// dorme com a página parada (3 min; 1 min das 22h às 6h) e cochila de vez em quando, pensa enquanto a resposta não vem e
// fica surpreso quando ela chega com o chat fechado. Por cima, reações passageiras: bravo quando cutucado ou com o mouse
// numa pendência da tela inicial, apaixonado com elogio, comemora o que foi gravado e fica triste com erro.
// Dentro do chat ele não reage a clique: a cara de cada resposta vem do que ela trouxe (humorDaRespostaGece).
const proximoCochiloGece = () => Date.now() + (10 + Math.random() * 15) * 60e3   // a cada 10 a 25 minutos
const vidaGece = { reacao: null, ate: 0, ultimo: Date.now(), cliques: [], quadro: 0, perto: false, novidade: false,
    cochiloAte: 0, proximoCochilo: proximoCochiloGece() }

function dormeEmGece() {
    const hora = new Date().getHours()
    return hora >= 22 || hora < 6 ? 60e3 : 180e3
}

function humorDeFundoGece() {
    if (chatGCS.turnos?.some(t => t.situacao === 'PENSANDO')) return 'pensando'
    if (vidaGece.novidade) return 'surpreso'
    if (Date.now() - vidaGece.ultimo > dormeEmGece() || Date.now() < vidaGece.cochiloAte) return 'sono'
    return vidaGece.perto ? 'feliz' : 'neutro'
}

function aplicarGece() {
    // Hora do cochilo (de 20 a 45 s), menos com o chat aberto: aí fica para a próxima.
    if (Date.now() >= vidaGece.proximoCochilo) {
        if (!chatGCS.aberto) vidaGece.cochiloAte = Date.now() + (20 + Math.random() * 25) * 1e3
        vidaGece.proximoCochilo = proximoCochiloGece()
    }
    const humor = vidaGece.reacao && Date.now() < vidaGece.ate ? vidaGece.reacao : humorDeFundoGece()
    for (const svg of document.querySelectorAll('#botaoChatGCS .gece, #painelChatGCS header .gece'))
        if (svg.dataset.humor !== humor) svg.dataset.humor = humor
    document.getElementById('botaoChatGCS')?.classList.toggle('novidade', vidaGece.novidade)
}
setInterval(() => { if (document.getElementById('botaoChatGCS')) aplicarGece() }, 1000)

// Pulinho: a classe sai e volta para a animação recomeçar.
function pularGece(svg) {
    svg.classList.remove('gece-pulando')
    void svg.getBBox?.()
    svg.classList.add('gece-pulando')
}

function reagirGece(humor, ms = 2500) {
    Object.assign(vidaGece, { reacao: humor, ate: Date.now() + ms })
    aplicarGece()
    document.querySelectorAll('#botaoChatGCS .gece, #painelChatGCS header .gece').forEach(pularGece)
}

// Balão: 4 cliques em 2 segundos e ele fica bravo. Abrir o chat tira o aviso de resposta nova.
function cutucarGece() {
    const agora = Date.now()
    vidaGece.cliques = [...vidaGece.cliques.filter(t => agora - t < 2000), agora]
    vidaGece.novidade = false
    if (vidaGece.cliques.length >= 4) { vidaGece.cliques = []; reagirGece('bravo') }
    else aplicarGece()
}

function atividadeGece() {
    const dormia = Date.now() - vidaGece.ultimo > dormeEmGece()
    vidaGece.ultimo = Date.now()
    if (dormia && document.getElementById('botaoChatGCS')) reagirGece('surpreso', 1200)   // acordou com susto
}
document.addEventListener('keydown', atividadeGece, true)
document.addEventListener('pointerdown', atividadeGece, true)

// Os olhos seguem o mouse (1 pixel para o lado dele); com o mouse em cima do balão, fica feliz.
document.addEventListener('pointermove', e => {
    atividadeGece()
    if (vidaGece.quadro) return
    vidaGece.quadro = requestAnimationFrame(() => {
        vidaGece.quadro = 0
        const passo = v => Math.abs(v) < 24 ? 0 : Math.sign(v)
        for (const svg of document.querySelectorAll('#botaoChatGCS .gece, #painelChatGCS .gece')) {
            const r = svg.getBoundingClientRect()
            if (!r.width) continue
            const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
            for (const g of svg.querySelectorAll('.gece-olhar')) g.style.transform = `translate(${passo(dx)}px, ${passo(dy)}px)`
        }
        const balao = document.getElementById('botaoChatGCS')
        if (!balao) return
        const r = balao.getBoundingClientRect()
        const perto = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < r.width * .75
        if (perto !== vidaGece.perto) {
            vidaGece.perto = perto
            // Mouse no balão acorda do cochilo.
            if (perto && Date.now() < vidaGece.cochiloAte) { vidaGece.cochiloAte = 0; reagirGece('surpreso', 1200) }
            else aplicarGece()
        }
    })
}, { passive: true })

// Mouse numa pendência da tela inicial (os cartões .pendencia-card, central_chamados.js): fica bravo.
document.addEventListener('pointerover', e => {
    const cartao = e.target.closest?.('.pendencia-card')
    if (!cartao || cartao.contains(e.relatedTarget) || !document.getElementById('botaoChatGCS')) return
    reagirGece('bravo', 1800)
}, { passive: true })

const ELOGIO_GECE = /obrigad|valeu|vlw|amei|adorei|perfeit|[oó]tim[oa]|excelente|parab[eé]ns|muito bom|show|top|incr[ií]vel|maravilh|❤|😍|🥰/i
const SEM_RESPOSTA_GECE = /n[aã]o (encontrei|achei|consegui|sei|tenho|posso|h[aá])|infelizmente|desculp|sugest[aã]o de melhoria/i

// A cara do Gecê em cada resposta, pelo que ela trouxe.
function humorDaRespostaGece(t) {
    const acoes = t.acoes || []
    if (t.situacao === 'PENSANDO') return 'pensando'
    if (t.situacao === 'ERRO' || acoes.some(a => a.situacao === 'EXECUTADA' && a.resultado?.falhas)) return 'triste'
    if (acoes.some(a => a.situacao === 'EXECUTADA')) return 'comemorando'
    if (acoes.some(a => a.situacao === 'PENDENTE' || a.situacao === 'EXECUTANDO')) return 'neutro'   // olhando, esperando o Confirmar
    if (ELOGIO_GECE.test(t.pergunta || '')) return 'apaixonado'
    if (SEM_RESPOSTA_GECE.test(t.resposta || '')) return 'triste'
    if (t.relatorios?.length) return 'comemorando'
    return 'feliz'
}

// Balão flutuante embaixo, à direita (chamado ao montar o cabeçalho, websocket.js).
// Sem a chave da API, só o adm vê (é ele quem liga).
async function iniciarBotaoChatGCS() {
    // Outra pessoa entrou nesta página: nada da conversa anterior fica.
    if (chatGCS.usuario !== acesso?.usuario) {
        fecharChatGCS()
        Object.assign(chatGCS, { usuario: acesso?.usuario, conversa: null, turnos: [], situacao: null })
    }
    const usuario = chatGCS.usuario
    const tirar = () => document.getElementById('botaoChatGCS')?.remove()
    // Todos da equipe interna usam o Gecê: com assistente.usar, o modo de dados; sem, só o almanaque (o servidor decide).
    if (!acesso?.usuario || acesso.permissao === 'cliente') return tirar()
    let situacao
    try { situacao = await apiChatGCS('situacao') } catch (e) { return /bloqueado|equipe interna/.test(e.message) ? tirar() : undefined }
    if (usuario !== chatGCS.usuario) return
    chatGCS.situacao = situacao
    tirar()
    if (!situacao.pronto && !situacao.adm) return
    document.body.insertAdjacentHTML('beforeend', `<button type="button" id="botaoChatGCS" class="chatgcs-balao" title="Gecê, o assistente do GCS" aria-label="Gecê, o assistente do GCS" onclick="cutucarGece(); alternarChatGCS()">${GECE.icone()}</button>`)
    aplicarGece()
}

async function alternarChatGCS() {
    if (chatGCS.aberto) return fecharChatGCS()
    chatGCS.aberto = true
    document.getElementById('painelChatGCS')?.remove()
    document.body.insertAdjacentHTML('beforeend', `
        <aside id="painelChatGCS" class="chatgcs" aria-label="Assistente GCS">
            <header>
                <span class="chatgcs-avatar">${GECE.icone()}</span><b>Gecê</b>
                <select id="conversasChatGCS" aria-label="Conversas" onchange="abrirConversaChatGCS(this.value)"></select>
                <button type="button" id="excluirChatGCS" title="Excluir esta conversa" onclick="excluirConversaChatGCS()">Excluir</button>
                <button type="button" id="configChatGCS" class="chatgcs-engrenagem" hidden aria-label="Ajustes" onclick="configurarChatGCS()">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.2 2.2M16.9 16.9l2.2 2.2M4.9 19.1l2.2-2.2M16.9 7.1l2.2-2.2"/><circle cx="12" cy="12" r="7"/></svg><span></span></button>
                <button type="button" title="Fechar" aria-label="Fechar" onclick="fecharChatGCS()">✕</button>
            </header>
            <div class="chatgcs-mensagens" id="mensagensChatGCS" aria-live="polite"></div>
            <form onsubmit="enviarChatGCS(event)">
                <textarea id="textoChatGCS" rows="1" maxlength="8000" placeholder="${chatGCS.situacao?.modo === 'almanaque' ? 'Pergunte como fazer algo no GCS...' : 'Pergunte ou peça uma alteração...'}" oninput="ajustarCampoChatGCS()"
                    onkeydown="if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) enviarChatGCS(event)"></textarea>
                <button type="submit" id="botaoEnviarChatGCS" title="Enviar (Enter)" aria-label="Enviar" disabled>
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
            </form>
        </aside>`)
    aplicarGece()
    await atualizarSituacaoChatGCS()
    if (chatGCS.conversa) await carregarConversaChatGCS()
    else desenharChatGCS()
    document.getElementById('textoChatGCS')?.focus()
}

// O campo cresce com o texto (até 6 linhas, depois rola) e o botão só acende com algo escrito.
function ajustarCampoChatGCS() {
    const campo = document.getElementById('textoChatGCS')
    if (!campo) return
    campo.style.height = 'auto'
    campo.style.height = Math.min(campo.scrollHeight, 140) + 'px'
    const botao = document.getElementById('botaoEnviarChatGCS')
    if (botao) botao.disabled = !campo.value.trim()
}

function fecharChatGCS() {
    chatGCS.aberto = false
    clearTimeout(chatGCS.timer)
    document.getElementById('painelChatGCS')?.remove()
    // Resposta a caminho: continua acompanhando de longe, para o balão avisar quando ela chegar.
    if (chatGCS.conversa && chatGCS.turnos.some(t => t.situacao === 'PENSANDO')) chatGCS.timer = setTimeout(carregarConversaChatGCS, 3000)
}

async function atualizarSituacaoChatGCS() {
    try { chatGCS.situacao = await apiChatGCS('situacao') } catch (e) { return popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) }) }
    const s = chatGCS.situacao
    const seletor = document.getElementById('conversasChatGCS')
    if (!seletor) return
    seletor.innerHTML = `<option value="">Nova conversa</option>${s.conversas.map(c =>
        `<option value="${escChatGCS(c.id)}" ${c.id === chatGCS.conversa ? 'selected' : ''}>${escChatGCS(c.titulo)}</option>`).join('')}`
    const ajustes = document.getElementById('configChatGCS')
    ajustes.hidden = !s.adm
    if (s.adm) {
        ajustes.querySelector('span').textContent = pctCreditoGece(s.credito)
        ajustes.title = `Ajustes · crédito restante (estimado): ${pctCreditoGece(s.credito) || 'informe o crédito'}`
    }
    document.getElementById('excluirChatGCS').hidden = !chatGCS.conversa
}

async function abrirConversaChatGCS(id) {
    chatGCS.conversa = id || null
    chatGCS.turnos = []
    clearTimeout(chatGCS.timer)
    document.getElementById('excluirChatGCS').hidden = !id
    if (id) await carregarConversaChatGCS()
    else desenharChatGCS()
}

async function carregarConversaChatGCS() {
    clearTimeout(chatGCS.timer)
    const id = chatGCS.conversa
    if (!id) return
    let espera = 1200
    try {
        const { turnos } = await apiChatGCS('conversa', { id })
        if (id !== chatGCS.conversa) return
        const antes = JSON.stringify(chatGCS.turnos)
        const pensando = new Set(chatGCS.turnos.filter(t => t.situacao === 'PENSANDO').map(t => t.id))
        const gravando = new Set(chatGCS.turnos.flatMap(t => t.acoes || []).filter(a => a.situacao === 'EXECUTANDO').map(a => a.id))
        chatGCS.turnos = turnos
        if (JSON.stringify(turnos) !== antes) desenharChatGCS()
        // O Gecê reage ao que terminou: resposta (surpreso no balão se o chat está fechado), erro, gravação.
        for (const t of turnos) {
            if (pensando.has(t.id) && t.situacao !== 'PENSANDO') {
                if (t.situacao === 'ERRO') reagirGece('triste', 3000)
                else if (!chatGCS.aberto) vidaGece.novidade = true
                else reagirGece(humorDaRespostaGece(t), 2500)
            }
            for (const a of t.acoes || []) if (gravando.has(a.id) && a.situacao !== 'EXECUTANDO')
                reagirGece(a.situacao === 'EXECUTADA' && !a.resultado?.falhas ? 'comemorando' : 'triste', 3000)
        }
        aplicarGece()
    } catch (e) {
        if (/não encontrada/.test(e.message)) { chatGCS.conversa = null; chatGCS.turnos = []; return desenharChatGCS() }
        espera = 5000
    }
    if (id === chatGCS.conversa && chatGCS.turnos.some(t => t.situacao === 'PENSANDO' || t.acoes?.some(a => a.situacao === 'EXECUTANDO')))
        chatGCS.timer = setTimeout(carregarConversaChatGCS, chatGCS.aberto ? espera : Math.max(espera, 3000))
}

const valorChatGCS = v => v == null || v === '' ? '<i>vazio</i>' : escChatGCS(v)

function propostaChatGCS(a) {
    const r = a.resultado
    const falhas = (r?.linhas || []).filter(l => !l.ok)
    const itens = a.itens || []
    const rodape = {
        PENDENTE: `<div class="chatgcs-acoes"><button type="button" onclick="descartarChatGCS('${a.id}')">Descartar</button><button type="button" class="sim" onclick="confirmarChatGCS('${a.id}')">Confirmar ${itens.length > 1 ? `${itens.length} alterações` : 'alteração'}</button></div>`,
        EXECUTANDO: `<em>Gravando... ${r ? `${r.feitos + r.falhas} de ${itens.length}` : ''}</em>`,
        EXECUTADA: `<em>${r?.feitos || 0} gravada(s)${falhas.length ? `, ${falhas.length} não` : ''}.</em>`,
        INTERROMPIDA: '<em>O servidor reiniciou durante a gravação. Confira os registros antes de repetir.</em>',
        DESCARTADA: '<em>Descartada.</em>',
        VENCIDA: '<em>Proposta vencida (30 minutos). Peça de novo.</em>'
    }[a.situacao] || ''
    return `
        <div class="chatgcs-proposta ${itens.some(i => i.grave) ? 'grave' : ''}">
            <b>${escChatGCS(a.resumo)}</b>
            <div class="chatgcs-itens">${itens.map(i => `
                <div><span>${escChatGCS(i.rotulo)}</span>${(i.mudancas || []).map(m =>
        `<small>${escChatGCS(m.campo)}: <s>${valorChatGCS(m.antes)}</s> → <strong>${valorChatGCS(m.depois)}</strong></small>`).join('')}</div>`).join('')}
            </div>
            ${rodape}
            ${falhas.length ? `<ul>${falhas.map(l => `<li>${escChatGCS(l.rotulo)}: ${escChatGCS(l.motivo)}</li>`).join('')}</ul>` : ''}
        </div>`
}

function desenharChatGCS() {
    const alvo = document.getElementById('mensagensChatGCS')
    if (!alvo) return
    if (!chatGCS.turnos.length) {
        alvo.innerHTML = `<div class="chatgcs-vazio"><div class="chatgcs-gece">${GECE.icone()}</div><b>Oi! Sou o Gecê.</b><br>${chatGCS.situacao?.pronto === false
            ? 'O Gecê ainda não está ligado: falta a chave da API no servidor.'
            : chatGCS.situacao?.modo === 'almanaque'
                ? 'Pergunte como fazer qualquer coisa no GCS: onde fica, como faz, o que um status quer dizer. Se eu não souber, a dúvida vira uma sugestão de melhoria.'
                : 'Tire dúvidas de uso, consulte os dados, peça relatórios em Excel ou alterações, uma ou várias de uma vez. Nada é gravado sem o seu Confirmar.'}</div>`
        return
    }
    const noFim = alvo.scrollHeight - alvo.scrollTop - alvo.clientHeight < 120
    alvo.innerHTML = chatGCS.turnos.map(t => `
        <div class="chatgcs-eu">${escChatGCS(t.pergunta)}</div>
        <div class="chatgcs-ele"><span class="chatgcs-avatar">${GECE.icone(humorDaRespostaGece(t))}</span><div class="chatgcs-texto">
            ${t.situacao === 'PENSANDO' ? `<em>${escChatGCS(t.passo || 'Pensando')}...</em>` : ''}
            ${t.situacao === 'ERRO' ? `<em class="erro">${escChatGCS(t.erro)}</em>` : ''}
            ${t.resposta ? markdownChatGCS(t.resposta) : ''}
            ${(t.relatorios || []).map((r, i) => `<button type="button" class="chatgcs-excel" onclick="baixarChatGCS('${t.id}', ${i})">Baixar Excel: ${escChatGCS(r.titulo)} (${Number(r.total) || 0})</button>`).join('')}
            ${(t.acoes || []).map(propostaChatGCS).join('')}
        </div></div>`).join('')
    if (noFim || chatGCS.enviando) alvo.scrollTop = alvo.scrollHeight
}

async function enviarChatGCS(evento) {
    evento?.preventDefault()
    const campo = document.getElementById('textoChatGCS')
    const pergunta = campo?.value.trim()
    if (!pergunta || chatGCS.enviando || chatGCS.turnos.some(t => t.situacao === 'PENSANDO')) return
    chatGCS.enviando = true
    const turno = crypto.randomUUID()
    campo.value = ''
    ajustarCampoChatGCS()
    const daConversa = chatGCS.conversa
    chatGCS.turnos = [...chatGCS.turnos, { id: turno, pergunta, situacao: 'PENSANDO', acoes: [], relatorios: [] }]
    desenharChatGCS()
    if (ELOGIO_GECE.test(pergunta)) reagirGece('apaixonado', 3500)
    else aplicarGece()
    try {
        const { conversa } = await apiChatGCS('enviar', { turno, conversa: daConversa, pergunta })
        // A pessoa pode ter trocado de conversa enquanto o envio ia.
        if (chatGCS.conversa === daConversa) {
            chatGCS.conversa = conversa
            if (!daConversa) atualizarSituacaoChatGCS()
            carregarConversaChatGCS()
        }
    } catch (e) {
        chatGCS.turnos = chatGCS.turnos.filter(t => t.id !== turno)
        desenharChatGCS()
        const atual = document.getElementById('textoChatGCS')
        if (atual && !atual.value) atual.value = pergunta
        ajustarCampoChatGCS()
        reagirGece('triste', 3000)
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    } finally {
        chatGCS.enviando = false
    }
}

async function confirmarChatGCS(id) {
    const acao = chatGCS.turnos.flatMap(t => t.acoes || []).find(a => a.id === id)
    if (!acao || acao.situacao !== 'PENDENTE') return
    const n = acao.itens?.length || 0
    // Dinheiro, exclusão, etapa ou muitos registros: pergunta mais uma vez.
    if ((acao.itens?.some(i => i.grave) || n > 10)
        && !await confirmarPopup({ titulo: 'Assistente GCS', mensagem: `Gravar ${n} alteração(ões) em seu nome?<br><small>${escChatGCS(acao.resumo)}</small>` })) return
    acao.situacao = 'EXECUTANDO'
    desenharChatGCS()
    try {
        const { ok } = await apiChatGCS('confirmar', { id })
        if (!ok) popup({ titulo: 'Assistente GCS', mensagem: 'Esta proposta já foi tratada ou venceu.' })
    } catch (e) {
        reagirGece('triste', 3000)
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    }
    carregarConversaChatGCS()
}

async function descartarChatGCS(id) {
    try { await apiChatGCS('descartar', { id }) } catch (e) { popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) }) }
    carregarConversaChatGCS()
}

async function excluirConversaChatGCS() {
    if (!chatGCS.conversa || !await confirmarPopup({ titulo: 'Assistente GCS', mensagem: 'Excluir esta conversa da sua lista?', textoConfirmar: 'Excluir' })) return
    try { await apiChatGCS('excluir', { id: chatGCS.conversa }) } catch (e) { return popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) }) }
    await abrirConversaChatGCS(null)
    atualizarSituacaoChatGCS()
}

async function baixarChatGCS(turno, indice) {
    try {
        const arquivo = await apiChatGCS('relatorio', { turno, indice }, true)
        const titulo = chatGCS.turnos.find(t => t.id === turno)?.relatorios?.[indice]?.titulo || 'relatorio'
        const url = URL.createObjectURL(arquivo)
        const a = Object.assign(document.createElement('a'), { href: url, download: `${titulo.replace(/[\\/:*?"<>|]/g, ' ')}.xlsx` })
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) {
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    }
}

const pctCreditoGece = c => c?.pct == null ? '' : c.pct > 0 && c.pct < 1 ? '<1%' : `${Math.floor(c.pct)}%`

// Painel: quem usou no mês primeiro; a busca acha os demais. Trocar o nível grava na hora.
function linhasPessoasGece(busca = '') {
    const s = chatGCS.situacao, uso = new Map(s.porUsuario.map(p => [p.usuario, p])), total = s.porUsuario.reduce((n, p) => n + p.custo, 0)
    const nomes = { DADOS: 'Completo', ALMANAQUE: 'Almanaque', BLOQUEADO: 'Bloqueado' }
    const b = busca.trim().toLowerCase()
    const lista = s.pessoas.filter(p => b ? p.usuario.toLowerCase().includes(b) || p.permissao.includes(b) : uso.has(p.usuario) || p.nivel)
        .sort((x, y) => (uso.get(y.usuario)?.custo || 0) - (uso.get(x.usuario)?.custo || 0))
    return lista.map(p => {
        const u = uso.get(p.usuario), pct = u && total ? 100 * u.custo / total : 0
        return `<div class="chatgcs-pessoa ${p.nivel === 'BLOQUEADO' ? 'bloqueada' : ''}">
            <span><b>${escChatGCS(p.usuario)}</b><small>${escChatGCS(p.permissao)} · ${u ? `${u.perguntas} pergunta${u.perguntas > 1 ? 's' : ''} · US$ ${u.custo.toFixed(4)}` : 'sem uso no mês'}</small></span>
            <em>${u ? (pct > 0 && pct < 1 ? '<1' : Math.round(pct)).toString().replace('<', '&lt;') + '%' : ''}</em>
            <select data-usuario="${escChatGCS(p.usuario)}" aria-label="Nível" onchange="nivelGece(this)">
                <option value="" ${p.nivel ? '' : 'selected'}>Padrão (${nomes[p.padrao]})</option>
                ${Object.entries(nomes).map(([v, n]) => `<option value="${v}" ${p.nivel === v ? 'selected' : ''}>${n}</option>`).join('')}
            </select></div>`
    }).join('') || '<p>Ninguém encontrado.</p>'
}

async function nivelGece(select) {
    const { usuario } = select.dataset, pessoa = chatGCS.situacao.pessoas.find(p => p.usuario === usuario)
    select.disabled = true
    try {
        await apiChatGCS('nivel', { usuario, nivel: select.value })
        pessoa.nivel = select.value || null
    } catch (e) {
        select.value = pessoa.nivel || ''
        popup({ titulo: 'Gecê', mensagem: escChatGCS(e.message) })
    }
    select.disabled = false
    select.closest('.chatgcs-pessoa').classList.toggle('bloqueada', pessoa.nivel === 'BLOQUEADO')
}

async function configurarChatGCS() {
    await atualizarSituacaoChatGCS()
    const s = chatGCS.situacao
    if (!s?.adm) return
    const us = v => `US$ ${Number(v || 0).toFixed(2)}`
    const campo = (nome, html) => `<label class="chatgcs-campo"><span>${nome}</span>${html}</label>`
    popup({
        titulo: 'Gecê: ajustes',
        elemento: `
            <div class="chatgcs-config" id="formConfigChatGCS">
                ${campo('Modelo', `<select name="modelo">${s.modelos.map(m => `<option ${m === s.config.modelo ? 'selected' : ''}>${m}</option>`).join('')}</select>`)}
                ${campo('Limite do mês (US$, todos)', `<input type="number" min="0" step="0.5" name="teto_mes" value="${Number(s.config.teto_mes)}">`)}
                ${campo('Limite por dia e pessoa (US$)', `<input type="number" min="0" step="0.5" name="teto_dia_usuario" value="${Number(s.config.teto_dia_usuario)}">`)}
                ${campo('Crédito disponível (US$): ao recarregar, ponha o saldo do console', `<input type="number" min="0" step="0.01" name="credito" value="" placeholder="${(Math.max(0, s.credito.total - s.credito.usado)).toFixed(2)} (estimado)">`)}
                <p>Restam <b>${pctCreditoGece(s.credito) || '?'}</b> de ${us(s.credito.total)} · gasto no mês: <b>US$ ${s.gasto.mes.toFixed(4)}</b></p>
                <b>Pessoas (% do gasto do mês)</b>
                <input type="search" placeholder="Buscar pessoa ou perfil" oninput="document.getElementById('pessoasGece').innerHTML = linhasPessoasGece(this.value)">
                <div id="pessoasGece">${linhasPessoasGece()}</div>
                <button type="button" class="chatgcs-excel" onclick="salvarConfigChatGCS(this)">Salvar</button>
            </div>`
    })
}

async function salvarConfigChatGCS(botao) {
    const form = document.getElementById('formConfigChatGCS')
    const v = n => form.querySelector(`[name="${n}"]`).value
    botao.disabled = true
    try {
        await apiChatGCS('configurar', { modelo: v('modelo'), teto_mes: Number(v('teto_mes')), teto_dia_usuario: Number(v('teto_dia_usuario')) })
        if (v('credito') !== '') await apiChatGCS('credito', { valor: Number(v('credito')) })
        await atualizarSituacaoChatGCS()
        desenharChatGCS()
        popup({ mensagem: 'Ajustes do assistente salvos' })
    } catch (e) {
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    } finally {
        botao.disabled = false
    }
}
