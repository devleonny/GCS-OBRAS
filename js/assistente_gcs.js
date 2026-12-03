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
        T: '#e4f2dc', C: '#c5dccb', N: '#356443', B: '#1a4dff', L: '#4fd67a', M: '#b12425', P: '#ff6b9a', R: '#ff5a4f', A: '#6ec1ff', Z: '#dfe7e2', V: '#5f7168', H: '#94a69c', X: '#d63a3a', Q: '#9e1f22' }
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
    // Binóculo de frente, segurado com as duas mãos sobre os olhos. Ele inclina o binóculo para o canto de baixo (do lado de
    // dentro da tela: data-lado), e o reflexo corre nas lentes enquanto procura.
    ROSTOS.binoculo = '<g class="gece-lado"><g class="gece-bino">' + svg(mapa(m => {
        retR(m, 9, 13, 30, 24, 3, 'V')                                  // corpo
        ret(m, 18, 15, 21, 21, 'D')                                     // ponte
        for (const cx of [14, 25]) { disco(m, cx, 18.5, 4.6, 'D'); disco(m, cx, 18.5, 3.4, 'A'); disco(m, cx + .6, 19.2, 1.6, 'B') }
        ret(m, 10, 13, 29, 13, 'H')                                     // brilho em cima do corpo
        ret(m, 5, 20, 8, 25, 'Y'); ret(m, 31, 20, 34, 25, 'Y')          // mãos (luvas)
    })) + so(mapa(m => { pts(m, [[12, 16], [13, 16], [12, 17]], 'W'); pts(m, [[23, 16], [24, 16], [23, 17]], 'W') }), 'gece-brilho') + '</g>' +
        so(mapa(m => ret(m, 18, 25, 21, 25, 'E')), 'gece-boca-bino') + '</g>'
    // Natal (epocaNatalGCS, js/festas.js): gorro vermelho por cima do capacete, caído para a direita, e o rosto "natal" do
    // Ho ho ho: olhos ^^ rindo, bochechas, boca abrindo três vezes e neve caindo em volta.
    const dentroPoligono = (x, y, p) => {
        let dentro = false
        for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
            const [xi, yi] = p[i], [xj, yj] = p[j]
            if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dentro = !dentro
        }
        return dentro
    }
    const poligono = (m, p, c) => { for (let y = -12; y <= 6; y++) for (let x = 8; x <= 38; x++) if (dentroPoligono(x + .5, y + .5, p)) pinta(m, x, y, c) }
    // Gorrinho sentado no alto do capacete: faixa branca reta e a ponta caindo pela direita até o pompom.
    const gorro = mapa(m => {
        poligono(m, [[12.5, 1], [14, -3], [17, -6], [21.5, -7], [26, -5.5], [29.5, -2.5], [31.5, 1.5], [32, 4], [29.8, 4], [28.5, 1]], 'X')
        poligono(m, [[24, -6.5], [26, -5.5], [29.5, -2.5], [31.5, 1.5], [32, 4], [29.8, 4], [28.5, 1], [25, 1]], 'Q')   // sombra do lado
        retR(m, 11, 0, 28, 3, 1, 'W'); ret(m, 12, 3, 27, 3, 'G')                                             // faixa
    })
    const pompom = mapa(m => { disco(m, 31, 5.4, 2.2, 'W'); pts(m, [[32, 6], [31, 7]], 'G') })
    const svgGorro = svg(gorro, true, 'gece-gorro') + svg(pompom, true, 'gece-pompom')
    const neve = (x, y) => mapa(m => { pinta(m, x, y, 'W'); pinta(m, x - 1, y, 'Z'); pinta(m, x + 1, y, 'Z'); pinta(m, x, y - 1, 'Z'); pinta(m, x, y + 1, 'Z') })
    ROSTOS.natal = so(mapa(m => pts(m, [[15, 16], [14, 17], [16, 17], [13, 18], [17, 18], [24, 16], [23, 17], [25, 17], [22, 18], [26, 18]], 'E'))) +
        so(mapa(m => { ret(m, 12, 20, 13, 20, 'P'); ret(m, 26, 20, 27, 20, 'P') })) +
        so(mapa(m => { ret(m, 17, 19, 22, 22, 'E'); ret(m, 18, 20, 21, 21, 'S') }), 'gece-ho-a') +
        so(mapa(sorriso), 'gece-ho-b') +
        [[1, -6], [39, -8], [-1, 8], [41, 10], [8, -10], [36, 18], [22, -12], [-2, 22]].map(([x, y], i) => so(neve(x, y), `gece-neve gece-neve-${i % 4}`)).join('')
    const rostos = Object.entries(ROSTOS).map(([h, s]) => `<g class="gece-rosto gece-r-${h}">${s}</g>`).join('')

    const svgCabeca = svg(base)
    const humorValido = h => ROSTOS[h] ? h : 'neutro'

    return {
        HUMORES: Object.keys(ROSTOS),
        // A cabeça do Gecê, no balão, nos avatares e grande na conversa vazia. Os olhos seguem o mouse (data-olha).
        icone: (humor = 'neutro') => `<svg class="gece" data-humor="${humorValido(humor)}" data-olha viewBox="3 -2 34 34" aria-hidden="true"><g class="gece-tudo">${svgCabeca}${typeof epocaNatalGCS === 'function' && epocaNatalGCS() ? svgGorro : ''}${rostos}</g></svg>`
    }
})()

// Vida do Gecê no balão e no cabeçalho do chat. Humor de fundo: olha para o mouse (neutro), fica feliz com o mouse em cima,
// dorme com a página parada (3 min; 1 min das 22h às 6h) e cochila de vez em quando, pensa enquanto a resposta não vem e
// fica surpreso quando ela chega com o chat fechado. Por cima, reações passageiras: bravo quando cutucado ou com o mouse
// numa pendência da tela inicial, apaixonado com elogio, comemora o que foi gravado e fica triste com erro.
// Dentro do chat ele não reage a clique: a cara de cada resposta vem do que ela trouxe (humorDaRespostaGece).
const proximoCochiloGece = () => Date.now() + (10 + Math.random() * 15) * 60e3   // a cada 10 a 25 minutos
const vidaGece = { reacao: null, ate: 0, ultimo: Date.now(), cliques: [], quadro: 0, perto: false, novidade: false,
    cochiloAte: 0, proximoCochilo: proximoCochiloGece(), apertado: false }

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

// Rolou a página: põe o binóculo e olha para o canto de baixo enquanto rola. Só rolagem da pessoa (roda do mouse, dedo ou
// barra arrastada), não a que o sistema faz; e não passa por cima de outra reação, da resposta chegando ou do aviso.
function binoculoGece(e) {
    const balao = document.getElementById('botaoChatGCS')
    if (!balao || e.ctrlKey) return
    if (e.type === 'scroll' && !vidaGece.apertado) return
    atividadeGece()
    const agora = Date.now(), outra = vidaGece.reacao && vidaGece.reacao !== 'binoculo' && agora < vidaGece.ate
    if (outra || ['pensando', 'surpreso'].includes(humorDeFundoGece())) return
    const comecando = vidaGece.reacao !== 'binoculo' || agora >= vidaGece.ate
    Object.assign(vidaGece, { reacao: 'binoculo', ate: agora + 1300, cochiloAte: 0 })
    if (!comecando) return
    const r = balao.getBoundingClientRect(), lado = r.left + r.width / 2 < innerWidth / 2 ? 'direita' : 'esquerda'
    for (const svg of document.querySelectorAll('#botaoChatGCS .gece, #painelChatGCS header .gece')) svg.dataset.lado = lado
    aplicarGece()
    const guardar = () => vidaGece.reacao === 'binoculo' && Date.now() < vidaGece.ate ? setTimeout(guardar, vidaGece.ate - Date.now() + 20) : aplicarGece()
    setTimeout(guardar, 1320)
}
document.addEventListener('wheel', binoculoGece, { capture: true, passive: true })
document.addEventListener('touchmove', binoculoGece, { capture: true, passive: true })
document.addEventListener('scroll', binoculoGece, { capture: true, passive: true })
document.addEventListener('pointerdown', () => { vidaGece.apertado = true }, true)
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { vidaGece.apertado = false }, true)

// Mouse numa pendência da tela inicial (os cartões .pendencia-card, central_chamados.js): fica bravo.
document.addEventListener('pointerover', e => {
    const cartao = e.target.closest?.('.pendencia-card')
    if (!cartao || cartao.contains(e.relatedTarget) || !document.getElementById('botaoChatGCS')) return
    reagirGece('bravo', 1800)
}, { passive: true })

// Natal: de vez em quando (a cada 8 a 20 min) o Gecê solta um "Ho ho ho!" com o especial de Natal (rosto "natal": ri,
// a neve cai e o pompom pula). Na primeira vez do dia, logo depois de entrar; em 24 e 25/12 a fala é "Feliz Natal!".
// Não interrompe outra reação, a resposta chegando, o cochilo nem o chat aberto; clicar no balão de fala some com ele.
const natalGece = { proximo: Date.now() + (8 + Math.random() * 12) * 60e3, primeiro: 0 }
function hoHoHoGece() {
    const balao = document.getElementById('botaoChatGCS')
    if (!balao || typeof epocaNatalGCS !== 'function' || !epocaNatalGCS()) return
    document.querySelector('.gece-fala')?.remove()
    reagirGece('natal', 4200)
    const hoje = new Date()
    const natal = hoje.getMonth() === 11 && [24, 25].includes(hoje.getDate())
    const fala = natal ? '<span>Feliz</span> <span>Natal!</span> <span>🎄</span>' : '<span>Ho</span> <span>ho</span> <span>ho!</span> <span>🎅</span>'
    document.body.insertAdjacentHTML('beforeend', `<div class="gece-fala" role="status" onclick="this.remove()">${fala}</div>`)
    const el = document.querySelector('.gece-fala'), r = balao.getBoundingClientRect(), f = { width: el.offsetWidth, height: el.offsetHeight }
    const esquerda = Math.min(Math.max(8, r.left + r.width / 2 - f.width / 2), innerWidth - f.width - 8)
    const acima = r.top - f.height - 30 > 8
    el.classList.toggle('embaixo', !acima)
    Object.assign(el.style, { left: esquerda + 'px', top: (acima ? r.top - f.height - 30 : r.bottom + 14) + 'px' })
    el.style.setProperty('--seta', (r.left + r.width / 2 - esquerda) + 'px')
    setTimeout(() => el.remove(), 4400)
}
setInterval(() => {
    if (typeof epocaNatalGCS !== 'function' || !epocaNatalGCS() || !document.getElementById('botaoChatGCS') || document.hidden) return
    const agora = Date.now(), dia = new Date().toLocaleDateString('sv')
    let jaHoje = false
    try { jaHoje = localStorage.getItem('gece_hohoho') === dia } catch { }
    if (!jaHoje && !natalGece.primeiro) natalGece.primeiro = agora + 6e3
    const vez = (!jaHoje && natalGece.primeiro && agora >= natalGece.primeiro) || agora >= natalGece.proximo
    if (!vez) return
    const ocupado = chatGCS.aberto || (vidaGece.reacao && agora < vidaGece.ate) || ['pensando', 'surpreso', 'sono'].includes(humorDeFundoGece())
    if (ocupado) { natalGece.proximo = Math.max(natalGece.proximo, agora + 60e3); return }
    natalGece.proximo = agora + (8 + Math.random() * 12) * 60e3
    try { localStorage.setItem('gece_hohoho', dia) } catch { }
    hoHoHoGece()
}, 2000)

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
        Object.assign(chatGCS, { planilha: null, usuario: acesso?.usuario, conversa: null, turnos: [], situacao: null })
    }
    const usuario = chatGCS.usuario
    const tirar = () => document.getElementById('botaoChatGCS')?.remove()
    // Quem usa e até onde vai é o servidor que decide (Central de Acessos: básico, intermediário, total). Cliente e técnico nunca usam.
    if (!acesso?.usuario || ['cliente', 'técnico'].includes(acesso.permissao)) return tirar()
    let situacao
    try { situacao = await apiChatGCS('situacao') } catch (e) { return /não está liberado/.test(e.message) ? tirar() : undefined }
    if (usuario !== chatGCS.usuario) return
    chatGCS.situacao = situacao
    tirar()
    if (!situacao.pronto && !situacao.adm) return
    document.body.insertAdjacentHTML('beforeend', `<button type="button" id="botaoChatGCS" class="chatgcs-balao" title="Gecê, o assistente do GCS" aria-label="Gecê, o assistente do GCS" onclick="cutucarGece(); alternarChatGCS()">${GECE.icone()}</button>`)
    posicionarBalaoGece()
    aplicarGece()
}

// Balão arrastável: a posição (fração da tela) fica neste aparelho e ele nunca sai da janela. Clique curto continua abrindo o chat.
const CHAVE_BALAO_GECE = 'gece_balao'
function posicionarBalaoGece(pos) {
    const balao = document.getElementById('botaoChatGCS')
    if (!balao) return
    try { pos ||= JSON.parse(localStorage.getItem(CHAVE_BALAO_GECE)) } catch { }
    if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.y)) return
    const t = balao.offsetWidth || 52, fim = innerHeight - t - 4 - (parseFloat(getComputedStyle(balao).getPropertyValue('--barra-janelas-altura')) || 0)
    const dentro = (v, max) => Math.max(4, Math.min(v, max))
    Object.assign(balao.style, { left: `${dentro(pos.x * innerWidth, innerWidth - t - 4)}px`, top: `${dentro(pos.y * innerHeight, fim)}px`, right: 'auto', bottom: 'auto' })
}
addEventListener('resize', () => posicionarBalaoGece())
document.addEventListener('pointerdown', e => {
    const balao = e.target.closest?.('#botaoChatGCS')
    if (!balao || e.button) return
    const r = balao.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top
    let arrastou = false, pos
    const mover = m => {
        if (m.pointerId !== e.pointerId) return
        if (!arrastou && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 6) return
        if (!arrastou) { arrastou = true; balao.setPointerCapture?.(e.pointerId); balao.classList.add('arrastando') }
        pos = { x: (m.clientX - dx) / innerWidth, y: (m.clientY - dy) / innerHeight }
        posicionarBalaoGece(pos)
        avisarArrastoGece('movendo', m)
    }
    const soltar = m => {
        if (m.pointerId !== e.pointerId) return
        for (const [n, f] of [['pointermove', mover], ['pointerup', soltar], ['pointercancel', soltar]]) document.removeEventListener(n, f)
        if (!arrastou) return
        balao.classList.remove('arrastando')
        // Solto em cima de algo que quer o Gecê (a árvore de Natal): quem aceitou cuida dele e a posição salva não muda.
        if (avisarArrastoGece(m.type === 'pointerup' ? 'soltou' : 'cancelou', m)) return engolirCliqueGece(balao)
        const f = balao.getBoundingClientRect()
        localStorage.setItem(CHAVE_BALAO_GECE, JSON.stringify({ x: f.left / innerWidth, y: f.top / innerHeight }))
        engolirCliqueGece(balao)
    }
    for (const [n, f] of [['pointermove', mover], ['pointerup', soltar], ['pointercancel', soltar]]) document.addEventListener(n, f)
})

// O clique que vem junto do soltar não abre o chat.
function engolirCliqueGece(balao) {
    const engolir = c => { c.stopPropagation(); c.preventDefault() }
    balao.addEventListener('click', engolir, { capture: true, once: true })
    setTimeout(() => balao.removeEventListener('click', engolir, true), 50)
}

// Evento 'gece-arrasto' no document (fase movendo/soltou/cancelou, x, y do ponteiro). Quem quiser o Gecê ao soltar
// marca detail.aceito = true (js/natal_arvore.js). Devolve se alguém aceitou.
function avisarArrastoGece(fase, m) {
    const detail = { fase, x: m.clientX, y: m.clientY, aceito: false }
    document.dispatchEvent(new CustomEvent('gece-arrasto', { detail }))
    return detail.aceito
}

// Devolve o balão ao lugar salvo (ou ao canto padrão, se a pessoa nunca o arrastou).
function voltarBalaoGece() {
    const balao = document.getElementById('botaoChatGCS')
    if (!balao) return
    for (const k of ['left', 'top', 'right', 'bottom']) balao.style[k] = ''
    posicionarBalaoGece()
}

async function alternarChatGCS() {
    if (chatGCS.aberto) return fecharChatGCS()
    chatGCS.aberto = true
    document.getElementById('painelChatGCS')?.remove()
    document.body.insertAdjacentHTML('beforeend', `
        <aside id="painelChatGCS" class="chatgcs" aria-label="Assistente GCS">
            <nav class="chatgcs-lista" aria-label="Conversas">
                <div class="chatgcs-lista-topo"><b>Conversas</b><button type="button" title="Nova conversa" aria-label="Nova conversa" onclick="abrirConversaChatGCS(null)">+</button></div>
                <div id="conversasChatGCS" class="chatgcs-conversas"></div>
            </nav>
            <section class="chatgcs-corpo">
            <header>
                <button type="button" class="chatgcs-voltar" title="Conversas" aria-label="Conversas" onclick="document.getElementById('painelChatGCS').classList.add('na-lista')">‹</button>
                <span class="chatgcs-avatar">${GECE.icone()}</span><b>Gecê</b>
                <span class="chatgcs-titulo" id="tituloChatGCS"></span>
                <button type="button" id="configChatGCS" class="chatgcs-engrenagem" hidden aria-label="Ajustes" onclick="configurarChatGCS()">
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#fff" fill-rule="evenodd" stroke="#fff" stroke-width="1" stroke-linejoin="round" d="M10.08 4.85L10.16 1.56L13.84 1.56L13.92 4.85L15.70 5.59L18.08 3.32L20.68 5.92L18.41 8.30L19.15 10.08L22.44 10.16L22.44 13.84L19.15 13.92L18.41 15.70L20.68 18.08L18.08 20.68L15.70 18.41L13.92 19.15L13.84 22.44L10.16 22.44L10.08 19.15L8.30 18.41L5.92 20.68L3.32 18.08L5.59 15.70L4.85 13.92L1.56 13.84L1.56 10.16L4.85 10.08L5.59 8.30L3.32 5.92L5.92 3.32L8.30 5.59ZM12 8.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2Z"/></svg><span></span></button>
                <button type="button" title="Fechar" aria-label="Fechar" onclick="fecharChatGCS()">✕</button>
            </header>
            <div class="chatgcs-mensagens" id="mensagensChatGCS" aria-live="polite"></div>
            <div id="planilhaGece" class="chatgcs-planilha" hidden></div>
            <form onsubmit="enviarChatGCS(event)">
                <label class="chatgcs-clipe" title="Enviar planilha (.xlsx ou .csv), ou arraste o arquivo para o chat" ${chatGCS.situacao?.planilha ? '' : 'hidden'}>
                    <input type="file" accept=".xlsx,.csv" onchange="escolherPlanilhaGece(this)">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#356443" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5 12.5 20a5.5 5.5 0 0 1-7.8-7.8L13.5 3.4a3.7 3.7 0 0 1 5.2 5.2L10 17.3a1.8 1.8 0 0 1-2.6-2.6l8-8"/></svg></label>
                <textarea id="textoChatGCS" rows="1" maxlength="8000" placeholder="${chatGCS.situacao?.modo === 'cliente' ? 'Pergunte sobre os seus chamados...' : chatGCS.situacao?.modo === 'basico' ? 'Tire uma dúvida ou consulte algo...' : 'Pergunte ou peça uma alteração...'}" oninput="ajustarCampoChatGCS()"
                    onkeydown="if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) enviarChatGCS(event)"></textarea>
                <button type="submit" id="botaoEnviarChatGCS" title="Enviar (Enter)" aria-label="Enviar" disabled>
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
            </form>
            </section>
        </aside>`)
    arrastarPlanilhaGece(document.getElementById('painelChatGCS'))
    medirTopoGece()
    aplicarGece()
    if (chatGCS.planilha) mostrarPlanilhaGece(chatGCS.planilha)
    await atualizarSituacaoChatGCS()
    if (chatGCS.conversa) await carregarConversaChatGCS()
    else desenharChatGCS()
    document.getElementById('textoChatGCS')?.focus()
}

// Planilha que vai junto da próxima mensagem (só sai do computador ao enviar).
function escolherPlanilhaGece(input) {
    const arquivo = input.files[0]
    input.value = ''
    receberPlanilhaGece(arquivo)
}
function receberPlanilhaGece(arquivo) {
    if (!arquivo) return
    if (!/\.(xlsx|csv)$/i.test(arquivo.name)) return popup({ mensagem: 'Envie uma planilha .xlsx ou .csv.' })
    if (arquivo.size > 3 * 1024 * 1024) return popup({ mensagem: 'A planilha pode ter até 3 MB.' })
    mostrarPlanilhaGece(arquivo)
}
// Arquivo arrastado do computador e solto em qualquer ponto do chat.
function arrastarPlanilhaGece(painel) {
    const temArquivo = e => [...(e.dataTransfer?.types || [])].includes('Files')
    const marcar = sim => painel.classList.toggle('soltando', sim)
    const sobre = e => {
        if (!temArquivo(e)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'copy'
        marcar(!!chatGCS.situacao?.planilha)
    }
    painel.addEventListener('dragenter', sobre)
    painel.addEventListener('dragover', sobre)
    painel.addEventListener('dragleave', e => { if (!painel.contains(e.relatedTarget)) marcar(false) })
    painel.addEventListener('drop', e => {
        if (!temArquivo(e)) return
        e.preventDefault()
        marcar(false)
        const { files } = e.dataTransfer
        if (!chatGCS.situacao?.planilha) return popup({ mensagem: 'Seu acesso não envia planilha ao Gecê.' })
        if (files.length > 1) return popup({ mensagem: 'Envie uma planilha por vez.' })
        painel.classList.remove('na-lista')
        receberPlanilhaGece(files[0])
    })
}
function mostrarPlanilhaGece(arquivo) {
    chatGCS.planilha = arquivo || null
    const faixa = document.getElementById('planilhaGece')
    if (faixa) {
        faixa.hidden = !arquivo
        faixa.innerHTML = arquivo ? `<span>📎 ${escChatGCS(arquivo.name)}</span><button type="button" title="Tirar" onclick="mostrarPlanilhaGece(null)">✕</button>` : ''
    }
    ajustarCampoChatGCS()
    document.getElementById('textoChatGCS')?.focus()
}
const base64Gece = arquivo => new Promise((ok, falha) => {
    const l = new FileReader()
    l.onload = () => ok(String(l.result).split(',')[1])
    l.onerror = () => falha(new Error('Não consegui ler a planilha.'))
    l.readAsDataURL(arquivo)
})

// O campo cresce com o texto (até 6 linhas, depois rola) e o botão só acende com algo escrito.
function ajustarCampoChatGCS() {
    const campo = document.getElementById('textoChatGCS')
    if (!campo) return
    campo.style.height = 'auto'
    campo.style.height = Math.min(campo.scrollHeight, 140) + 'px'
    const botao = document.getElementById('botaoEnviarChatGCS')
    if (botao) botao.disabled = !campo.value.trim() && !chatGCS.planilha
}

// No celular a barra do topo fica por cima: o chat começa logo abaixo dela.
function medirTopoGece() {
    const barra = document.querySelector('.toolbar-top')
    const fim = barra && getComputedStyle(barra).display !== 'none' ? Math.max(0, barra.getBoundingClientRect().bottom) : 0
    document.getElementById('painelChatGCS')?.style.setProperty('--gece-topo', fim + 'px')
}
addEventListener('resize', () => { if (chatGCS.aberto) medirTopoGece() })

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
    if (!document.getElementById('conversasChatGCS')) return
    desenharConversasChatGCS()
    document.querySelector('.chatgcs-clipe').hidden = !s.planilha
    const ajustes = document.getElementById('configChatGCS')
    ajustes.hidden = !s.adm
    if (s.adm) {
        ajustes.querySelector('span').textContent = pctGece(s)
        ajustes.title = s.semCredito ? 'A API está sem crédito: recarregue no console' : `Saldo estimado: US$ ${s.saldo.toFixed(2)} (${pctGece(s)})`
    }
}

// Hora de hoje, "Ontem" ou a data, como no WhatsApp.
function quandoChatGCS(iso) {
    const d = new Date(iso), hoje = new Date(), dia = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
    const n = Math.round((dia(hoje) - dia(d)) / 864e5)
    return n <= 0 ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : n === 1 ? 'Ontem' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', ...(d.getFullYear() === hoje.getFullYear() ? {} : { year: '2-digit' }) })
}

// Lista ao lado: um balão por conversa (título, última mensagem e quando). Mantém a rolagem ao redesenhar.
function desenharConversasChatGCS() {
    const lista = document.getElementById('conversasChatGCS'), conversas = chatGCS.situacao?.conversas
    if (!lista || !conversas) return
    const rolagem = lista.scrollTop
    lista.innerHTML = conversas.map(c => {
        const humor = c.situacao === 'PENSANDO' ? 'pensando' : c.situacao === 'ERRO' ? 'triste' : 'neutro'
        const ultima = c.situacao === 'PENSANDO' ? 'Pensando...' : String(c.ultima || '').replace(/[*`#|]/g, '')
        return `<div class="chatgcs-conversa ${c.id === chatGCS.conversa ? 'aberta' : ''}">
            <button type="button" onclick="abrirConversaChatGCS('${escChatGCS(c.id)}')">
                <span class="chatgcs-avatar">${GECE.icone(humor)}</span>
                <span class="chatgcs-conversa-texto"><b>${escChatGCS(c.titulo)}</b><small>${escChatGCS(ultima)}</small></span>
                <time>${quandoChatGCS(c.atualizado_em)}</time>
            </button>
            <button type="button" class="chatgcs-conversa-x" title="Excluir da lista" aria-label="Excluir da lista" onclick="excluirConversaChatGCS('${escChatGCS(c.id)}')">✕</button>
        </div>`
    }).join('') || '<p>Suas conversas aparecem aqui.</p>'
    lista.scrollTop = rolagem
    document.getElementById('tituloChatGCS').textContent = conversas.find(c => c.id === chatGCS.conversa)?.titulo || ''
}

async function abrirConversaChatGCS(id) {
    chatGCS.conversa = id || null
    chatGCS.turnos = []
    clearTimeout(chatGCS.timer)
    document.getElementById('painelChatGCS')?.classList.remove('na-lista')
    desenharConversasChatGCS()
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
        // Terminou de responder: a lista ao lado mostra a última mensagem.
        if (chatGCS.aberto && turnos.some(t => pensando.has(t.id) && t.situacao !== 'PENSANDO')) atualizarSituacaoChatGCS()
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

// Guia "Fluxo pós-aprovação" (PDF em docs/): o Gecê sugere ao abrir o chat e quando a pergunta é sobre esse caminho.
// Só para a equipe: cliente de fora não vê.
const GUIA_POS_APROVACAO = 'docs/fluxo-pos-aprovacao.pdf'
const ASSUNTO_GUIA_GCS = /pedido|requisi|aprova|aceit|libera|log[ií]stica|rastrei|pe[cç]as dispon|faturar|faturamento/i
const guiaChatGCS = () => chatGCS.situacao?.modo !== 'cliente' && chatGCS.situacao?.pronto !== false
const botaoGuiaChatGCS = () => `<button type="button" class="chatgcs-guia" onclick="window.open('${GUIA_POS_APROVACAO}', '_blank', 'noopener')">📄 Orçamento aprovado, e agora? Ver o passo a passo</button>`

function desenharChatGCS() {
    const alvo = document.getElementById('mensagensChatGCS')
    if (!alvo) return
    if (!chatGCS.turnos.length) {
        alvo.innerHTML = `<div class="chatgcs-vazio"><div class="chatgcs-gece">${GECE.icone()}</div><b>Oi! Sou o Gecê.</b><br>${chatGCS.situacao?.pronto === false
            ? 'O Gecê ainda não está ligado: falta a chave da API no servidor.'
            : chatGCS.situacao?.modo === 'cliente'
                ? 'Pergunte sobre os chamados da sua empresa (quantos, status, datas) ou como fazer algo no GCS.'
                : chatGCS.situacao?.modo === 'basico'
                ? 'Tire dúvidas de uso ou consulte o que você já vê nas telas, como "quantos chamados eu abri este mês?". Se eu não souber, a dúvida vira uma sugestão de melhoria.'
                : 'Tire dúvidas de uso, consulte os dados, peça relatórios em Excel ou peça para lançar algo: se faltar informação, eu pergunto. Nada é gravado sem o seu Confirmar.'}
            ${guiaChatGCS() ? `<div class="chatgcs-sugestao"><small>Quer ver um passo a passo?</small>${botaoGuiaChatGCS()}</div>` : ''}</div>`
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
            ${t.situacao !== 'PENSANDO' && guiaChatGCS() && ASSUNTO_GUIA_GCS.test(t.pergunta || '') ? botaoGuiaChatGCS() : ''}
        </div></div>`).join('')
    if (noFim || chatGCS.enviando) alvo.scrollTop = alvo.scrollHeight
}

async function enviarChatGCS(evento) {
    evento?.preventDefault()
    const campo = document.getElementById('textoChatGCS')
    const planilha = chatGCS.planilha
    const pergunta = campo?.value.trim() || (planilha ? 'O que dá para fazer com esta planilha?' : '')
    if (!pergunta || chatGCS.enviando || chatGCS.turnos.some(t => t.situacao === 'PENSANDO')) return
    chatGCS.enviando = true
    const turno = crypto.randomUUID()
    campo.value = ''
    mostrarPlanilhaGece(null)
    const daConversa = chatGCS.conversa
    chatGCS.turnos = [...chatGCS.turnos, { id: turno, pergunta, situacao: 'PENSANDO', acoes: [], relatorios: [] }]
    desenharChatGCS()
    if (ELOGIO_GECE.test(pergunta)) reagirGece('apaixonado', 3500)
    else aplicarGece()
    try {
        const arquivo = planilha ? { nome: planilha.name, base64: await base64Gece(planilha) } : undefined
        const { conversa } = await apiChatGCS('enviar', { turno, conversa: daConversa, pergunta, arquivo })
        // A pessoa pode ter trocado de conversa enquanto o envio ia.
        if (chatGCS.conversa === daConversa) {
            chatGCS.conversa = conversa
            if (chatGCS.aberto) atualizarSituacaoChatGCS()
            carregarConversaChatGCS()
        }
    } catch (e) {
        chatGCS.turnos = chatGCS.turnos.filter(t => t.id !== turno)
        desenharChatGCS()
        const atual = document.getElementById('textoChatGCS')
        if (atual && !atual.value) atual.value = pergunta
        mostrarPlanilhaGece(planilha)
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

async function excluirConversaChatGCS(id) {
    if (!await confirmarPopup({ titulo: 'Assistente GCS', mensagem: 'Excluir esta conversa da sua lista?', textoConfirmar: 'Excluir' })) return
    try { await apiChatGCS('excluir', { id }) } catch (e) { return popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) }) }
    if (chatGCS.conversa === id) await abrirConversaChatGCS(null)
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

const pctGece = s => s.semCredito ? 'sem crédito' : s.pct > 0 && s.pct < 1 ? '<1%' : `${Math.floor(s.pct)}%`

// Quem usou no mês e a parte de cada um no gasto. Quem pode o quê é na Central de Acessos (Administração → Gecê).
function linhasPessoasGece() {
    const { porUsuario } = chatGCS.situacao, total = porUsuario.reduce((n, p) => n + p.custo, 0)
    return porUsuario.map(p => `<div class="chatgcs-pessoa"><span><b>${escChatGCS(p.usuario)}</b>
        <small>${p.perguntas} pergunta${p.perguntas > 1 ? 's' : ''} · US$ ${p.custo.toFixed(4)}</small></span>
        <em>${total ? Math.round(100 * p.custo / total) : 0}%</em></div>`).join('') || '<p>Ninguém usou neste mês.</p>'
}

async function configurarChatGCS() {
    await atualizarSituacaoChatGCS()
    const s = chatGCS.situacao
    if (!s?.adm) return
    const us = v => `US$ ${Number(v || 0).toFixed(v < 0.1 ? 4 : 2)}`
    const campo = (nome, html) => `<label class="chatgcs-campo"><span>${nome}</span>${html}</label>`
    popup({
        titulo: 'Gecê: ajustes',
        elemento: `
            <div class="chatgcs-config" id="formConfigChatGCS">
                ${campo('Saldo da API (US$)', `<input type="number" min="0" step="0.01" name="saldo" value="${s.saldo.toFixed(2)}" data-antes="${s.saldo.toFixed(2)}">`)}
                <p>${s.semCredito ? '<b>A API recusou por falta de crédito.</b> ' : ''}Recarregou no console? Ponha aqui o saldo que ele mostra; o consumo vai descontando sozinho.</p>
                <p>Gasto no mês: <b>${us(s.gasto.mes)}</b>${s.porModelo.filter(m => m.modelo).map(m => ` · ${m.modelo.includes('opus') ? 'Opus' : 'Haiku'}: ${m.perguntas} (${us(m.custo)})`).join('')}</p>
                <b>Quem usou (% do gasto do mês)</b>
                <div id="pessoasGece">${linhasPessoasGece()}</div>
                <button type="button" class="chatgcs-excel" onclick="salvarConfigChatGCS(this)">Salvar</button>
            </div>`
    })
}

async function salvarConfigChatGCS(botao) {
    const form = document.getElementById('formConfigChatGCS')
    const campo = form.querySelector('[name="saldo"]')
    // Sem mudar o número, não grava: gravar recomeçaria a contagem.
    if (campo.value === campo.dataset.antes) return popup({ mensagem: 'O saldo não mudou.' })
    botao.disabled = true
    try {
        await apiChatGCS('saldo', { valor: campo.value })
        campo.dataset.antes = campo.value
        await atualizarSituacaoChatGCS()
        desenharChatGCS()
        popup({ mensagem: 'Saldo do Gecê atualizado' })
    } catch (e) {
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    } finally {
        botao.disabled = false
    }
}
