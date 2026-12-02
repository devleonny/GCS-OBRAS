// Árvore de Natal da tela inicial (gcs: SCRIPTS/natal.js, tabela natal_presentes). Primeira coluna ao lado das pendências,
// só na época do Natal (epocaNatalGCS, js/festas.js).
// A árvore começa pelada: cada presente que a equipe põe no pé dela (um por pessoa por dia, cor/laço/tamanho sorteados)
// acende um fio de luz, pendura uma bola ou, perto do fim, a estrela (ORDEM_ENFEITES_NATAL). Passar o mouse mostra de quem é.
const CORES_PRESENTE_NATAL = {
    vermelho: '#e63946', verde: '#2a9d55', azul: '#3a7bd5', dourado: '#e9b949',
    roxo: '#8e5bd9', rosa: '#ff6fa8', branco: '#f4f4f4', laranja: '#f3842b'
}
const TAMANHOS_PRESENTE_NATAL = { P: [22, 17], M: [28, 22], G: [34, 27] }
const LUZES_ARVORE_NATAL = ['#ff3b3b', '#ffd23f', '#3ddc84', '#4da3ff', '#ff7ae0']
const estadoArvoreNatal = { hoje: null, presentes: [], colocando: false }

const mostrarArvoreNatal = () => typeof epocaNatalGCS === 'function' && epocaNatalGCS() &&
    !!acesso?.usuario && acesso.permissao !== 'cliente'

async function rotaArvoreNatal(caminho, corpo = {}) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
    const r = await fetch(`${api}/natal/${caminho}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.mensagem || `Falha (${r.status})`)
    return j
}

// Coluna vazia na hora de montar a tela inicial; os presentes chegam depois (carregarArvoreNatal).
function colunaArvoreNatal() {
    if (!mostrarArvoreNatal()) return ''
    return `<div class="b-atalhos arvore-natal-coluna"><div class="arvore-natal">${svgArvoreNatal([])}</div></div>`
}

async function carregarArvoreNatal() {
    if (!document.querySelector('.arvore-natal')) return
    try {
        Object.assign(estadoArvoreNatal, await rotaArvoreNatal('presentes'))
    } catch { }
    desenharArvoreNatal()
}

// novo: o presente acabou de entrar e o enfeite que ele ligou aparece com animação.
function desenharArvoreNatal(novo = false) {
    const caixa = document.querySelector('.arvore-natal')
    if (!caixa) return
    const { hoje, presentes } = estadoArvoreNatal
    const meuHoje = presentes.some(p => p.meu && p.dia === hoje)
    const d = hoje ? new Date(hoje + 'T12:00') : new Date()
    const aberto = d.getMonth() === 11 && d.getDate() <= 25
    caixa.innerHTML = svgArvoreNatal(presentes, novo ? presentes.length : 0) + `
        <div class="arvore-natal-rodape">
            <span>🎁 ${presentes.length} ${presentes.length === 1 ? 'presente' : 'presentes'}</span>
            <small>${textoProximoEnfeiteNatal(presentes.length)}</small>
            ${aberto ? `<button type="button" onclick="colocarPresenteNatal()"${meuHoje ? ' disabled' : ''}>${meuHoje ? 'Seu presente de hoje já está na árvore ✓' : 'Colocar meu presente'}</button>` : ''}
        </div>`
    ajustarAlturaArvoreNatal()
}

function textoProximoEnfeiteNatal(qtd) {
    const proximo = PRESENTES_ENFEITES_NATAL.find(p => p > qtd)
    if (!proximo) return 'Árvore completa! 🎄'
    const falta = proximo - qtd
    return `${falta === 1 ? 'Falta 1 presente' : `Faltam ${falta} presentes`} para o próximo enfeite`
}

// A árvore cabe na tela (sem rolagem): o desenho encolhe até o espaço que sobra abaixo do topo dela.
function ajustarAlturaArvoreNatal() {
    const svg = document.querySelector('.arvore-natal-svg')
    if (!svg) return
    // Tela em pé (celular): a árvore vem depois das pendências, na largura toda, e a página rola normalmente.
    if (matchMedia('(orientation: portrait)').matches) return void (svg.style.maxHeight = '')
    const rodape = document.querySelector('.arvore-natal-rodape')?.offsetHeight || 0
    const sobra = window.innerHeight - svg.getBoundingClientRect().top - rodape - 64
    svg.style.maxHeight = `${Math.max(220, sobra)}px`
}
window.addEventListener('resize', () => ajustarAlturaArvoreNatal())

// Presente em SVG: caixa, tampa, fita e laço. Base no ponto (x, y).
function svgPresenteNatal({ cor, laco, tamanho }, x, y, { meu = false, titulo = '' } = {}) {
    const [w, h] = TAMANHOS_PRESENTE_NATAL[tamanho] || TAMANHOS_PRESENTE_NATAL.M
    const c = CORES_PRESENTE_NATAL[cor] || CORES_PRESENTE_NATAL.vermelho, l = CORES_PRESENTE_NATAL[laco] || CORES_PRESENTE_NATAL.dourado
    const x0 = x - w / 2, y0 = y - h, tampa = Math.max(5, h * .24), fita = Math.max(3, w * .14)
    return `<g class="presente-natal"${meu ? ' data-meu="S"' : ''}>${titulo ? `<title>${escaparAtributo(titulo)}</title>` : ''}
        <rect x="${x0}" y="${y0 + tampa - 1}" width="${w}" height="${h - tampa + 1}" rx="1.5" fill="${c}" stroke="#0003"/>
        <rect x="${x0}" y="${y0 + tampa - 1}" width="${w}" height="${h - tampa + 1}" rx="1.5" fill="url(#presente-sombra)"/>
        <rect x="${x0 - 1.5}" y="${y0}" width="${w + 3}" height="${tampa}" rx="1.5" fill="${c}" stroke="#0003"/>
        <rect x="${x - fita / 2}" y="${y0}" width="${fita}" height="${h}" fill="${l}"/>
        <path d="M${x} ${y0} c-${w * .32} -${h * .42} -${w * .42} ${h * .02} 0 0 M${x} ${y0} c${w * .32} -${h * .42} ${w * .42} ${h * .02} 0 0" fill="${l}" stroke="${l}" stroke-width="2.2" stroke-linejoin="round"/>
        <circle cx="${x}" cy="${y0}" r="${fita * .55}" fill="${l}" stroke="#0002"/>
    </g>`
}

// Lugares no pé da árvore: fileiras de trás para a frente, cada uma do meio para as pontas.
function lugaresPresentesNatal(n) {
    const lugares = []
    for (let fila = 0; lugares.length < n && fila < 4; fila++) {
        const qtd = 5 + fila, y = 292 + fila * 17, largura = 150 + fila * 22
        const fila_ = Array.from({ length: qtd }, (_, i) => ({ x: 130 - largura / 2 + (largura / (qtd - 1)) * i + (fila % 2 ? 6 : -6), y }))
            .sort((a, b) => Math.abs(a.x - 130) - Math.abs(b.x - 130))
        lugares.push(...fila_)
    }
    return lugares.slice(0, n)
}

// Ordem dos enfeites: fios de luz, bolas, festões dourados, neve nos galhos e a estrela por último.
const ORDEM_ENFEITES_NATAL = ['fio0', 'bola0', 'fio1', 'bola1', 'bola2', 'festao0', 'fio2', 'bola3', 'bola4', 'festao1',
    'fio3', 'bola5', 'festao2', 'bola6', 'bola7', 'neve', 'festao3', 'bola8', 'bola9', 'estrela']
// Dificuldade (02/12/2026): uns 15 usuários internos por dia útil e 17 dias úteis até a véspera; com metade pondo
// presente (~6 por dia), a árvore completa perto de 20/12. Total de 80 presentes, os primeiros enfeites saem logo
// (1, 2, 3, 5, 8...) e os últimos custam mais: PRESENTES_ENFEITES_NATAL[i] = presentes para ligar o enfeite i.
const PRESENTES_ENFEITES_NATAL = ORDEM_ENFEITES_NATAL.map((_, i, l) => Math.round(1 + 79 * (i / (l.length - 1)) ** 1.6))
const enfeitesLigadosNatal = qtd => PRESENTES_ENFEITES_NATAL.filter(p => p <= qtd).length

// presentes: os da equipe; novo: número do presente que acabou de entrar (o enfeite dele aparece com animação).
function svgArvoreNatal(presentes, novo = 0) {
    const ligados = new Set(ORDEM_ENFEITES_NATAL.slice(0, enfeitesLigadosNatal(presentes.length)))
    const iNovo = PRESENTES_ENFEITES_NATAL.indexOf(novo)
    const classeNovo = nome => iNovo >= 0 && ORDEM_ENFEITES_NATAL[iNovo] === nome ? ' enfeite-novo' : ''
    const camadas = [[118, 266, 106], [84, 206, 84], [50, 148, 60], [20, 92, 38]]   // [topo, base, meia largura]
    const verde = camadas.map(([t, b, w]) => `
        <path d="M130 ${t} L${130 + w} ${b} Q130 ${b + 16} ${130 - w} ${b} Z" fill="#17603a"/>
        <path d="M130 ${t} L${130 - w} ${b} Q${130 - w * .45} ${b + 12} 130 ${b + 14} Z" fill="#23824d"/>`).join('')

    // Fios de luz atravessando cada camada, com as lâmpadas piscando em três grupos.
    let luzes = '', n = 0
    camadas.forEach(([t, b, w], k) => {
        const f = .66, y = t + (b - t) * f, meia = w * f
        const a = [130 - meia + 3, y - 5], c = [130 + meia - 3, y + 7], m = [130, y + 18]
        const qtd = [8, 7, 5, 3][k]
        if (!ligados.has('fio' + k)) { n += qtd; return }
        luzes += `<g class="enfeite-natal${classeNovo('fio' + k)}"><path d="M${a} Q${m} ${c}" fill="none" stroke="#f5d76e" stroke-opacity=".55" stroke-width="1.4"/>`
        for (let i = 0; i < qtd; i++) {
            const s = (i + .5) / qtd, u = 1 - s
            const x = (u * u * a[0] + 2 * u * s * m[0] + s * s * c[0]).toFixed(1), yy = (u * u * a[1] + 2 * u * s * m[1] + s * s * c[1] + 3).toFixed(1)
            const ci = n % LUZES_ARVORE_NATAL.length
            luzes += `<g class="pisca-lampada pisca-g${n % 3}"><circle class="pisca-brilho" cx="${x}" cy="${yy}" r="9" fill="url(#arvore-luz-${ci})"/>
                <circle cx="${x}" cy="${yy}" r="3.4" fill="${LUZES_ARVORE_NATAL[ci]}"/></g>`
            n++
        }
        luzes += '</g>'
    })
    // Festão dourado: faixa ondulada no terço de cima de cada camada, com brilhinhos.
    const festoes = camadas.map(([t, b, w], k) => {
        if (!ligados.has('festao' + k)) return ''
        const f = .34, y = t + (b - t) * f, meia = w * f
        const a = [130 - meia + 2, y + 4], c = [130 + meia - 2, y - 3], m = [130, y + 14]
        return `<g class="enfeite-natal${classeNovo('festao' + k)}"><path d="M${a} Q${m} ${c}" fill="none" stroke="#e9c46a" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="1.2 2.4"/>
            <path d="M${a} Q${m} ${c}" fill="none" stroke="#fff3c4" stroke-width="1" stroke-linecap="round" opacity=".7"/></g>`
    }).join('')
    const neve = ligados.has('neve') ? `<g class="enfeite-natal${classeNovo('neve')}">${camadas.map(([, b, w]) =>
        `<path d="M${130 - w + 4} ${b - 1} Q130 ${b + 14} ${130 + w - 4} ${b - 1}" fill="none" stroke="#f4f8ff" stroke-width="2.6" stroke-linecap="round" opacity=".8"/>`).join('')}</g>` : ''
    // Bolas penduradas perto da beirada de baixo de cada camada (curva Q da camada), com ganchinho dourado.
    const beirada = ([, b, w], t) => [130 + w * .92 - 2 * w * .92 * t, b + 2 * t * (1 - t) * 16 - 14]
    const pontos = camadas.flatMap((c, k) => [[.12, .38, .62, .88], [.15, .5, .85], [.22, .78], [.5]][k].map(t => beirada(c, t)))
    const ordemBolas = [0, 3, 5, 6, 1, 7, 8, 9, 2, 4]   // espalhadas pela árvore desde as primeiras
    const CORES_BOLA = ['#e63946', '#e9b949', '#3a7bd5', '#8e5bd9', '#2a9d55']
    const bolas = ordemBolas.map((p, i) => {
        if (!ligados.has('bola' + i)) return ''
        const [x, y] = pontos[p], c = CORES_BOLA[i % CORES_BOLA.length]
        return `<g class="enfeite-natal${classeNovo('bola' + i)}"><line x1="${x}" y1="${y - 4}" x2="${x}" y2="${y + 3}" stroke="#d8c27a" stroke-width="1"/>
            <rect x="${x - 2}" y="${y + 2}" width="4" height="3" rx=".8" fill="#d4af37"/>
            <circle cx="${x}" cy="${y + 10}" r="6.5" fill="${c}"/><circle cx="${x}" cy="${y + 10}" r="6.5" fill="url(#bola-luz)"/></g>`
    }).join('')
    const pontas = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 ? 6 : 14, ang = -Math.PI / 2 + i * Math.PI / 5
        return `${(130 + r * Math.cos(ang)).toFixed(1)},${(18 + r * Math.sin(ang)).toFixed(1)}`
    }).join(' ')
    const estrela = ligados.has('estrela') ? `<g class="enfeite-natal${classeNovo('estrela')}">
        <circle class="arvore-estrela-brilho" cx="130" cy="18" r="24" fill="url(#arvore-estrela-brilho)"/>
        <polygon class="arvore-estrela" points="${pontas}" fill="#ffd23f" stroke="#e0a800" stroke-width="1.2" stroke-linejoin="round"/></g>` : ''
    const gradientes = LUZES_ARVORE_NATAL.map((c, i) => `<radialGradient id="arvore-luz-${i}"><stop offset="0" stop-color="${c}" stop-opacity=".9"/>
        <stop offset=".45" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')

    const lugares = lugaresPresentesNatal(presentes.length)
    const pilha = presentes.slice(0, lugares.length).map((p, i) => ({ p, ...lugares[i] }))
        .sort((a, b) => a.y - b.y)   // de trás para a frente
        .map(({ p, x, y }) => svgPresenteNatal(p, x, y, { meu: p.meu, titulo: `Presente de ${p.usuario} · ${p.dia.slice(8, 10)}/12` }))
        .join('')
    const sobra = presentes.length - lugares.length
    // Altura só até a última fileira de presentes: sem espaço vazio embaixo.
    const fundo = Math.max(300, ...lugares.map(l => l.y + 6))

    return `<svg class="arvore-natal-svg" viewBox="0 0 260 ${fundo}" role="img" aria-label="Árvore de Natal com ${presentes.length} presentes">
        <defs>${gradientes}<linearGradient id="presente-sombra" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/>
            <stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
            <radialGradient id="bola-luz" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></radialGradient>
            <radialGradient id="arvore-estrela-brilho"><stop offset="0" stop-color="#ffe680" stop-opacity=".8"/><stop offset="1" stop-color="#ffe680" stop-opacity="0"/></radialGradient></defs>
        <ellipse cx="130" cy="${fundo - 14}" rx="125" ry="20" fill="#fff" opacity=".07"/>
        <rect x="120" y="262" width="20" height="26" rx="2" fill="#6b4226"/>
        ${verde}${neve}${festoes}${luzes}${bolas}${estrela}
        ${pilha}
        ${sobra > 0 ? `<text x="256" y="${fundo - 2}" text-anchor="end" fill="#fff" font-size="11" opacity=".8">+${sobra}</text>` : ''}
    </svg>`
}

// Um clique e o presente vai para o pé da árvore: cor, laço e tamanho sorteados. Um por pessoa por dia (servidor).
async function colocarPresenteNatal() {
    if (estadoArvoreNatal.colocando) return
    estadoArvoreNatal.colocando = true
    const sorteia = lista => lista[Math.floor(Math.random() * lista.length)]
    const cores = Object.keys(CORES_PRESENTE_NATAL)
    const cor = sorteia(cores)
    try {
        await rotaArvoreNatal('presente', { cor, laco: sorteia(cores.filter(c => c !== cor)), tamanho: sorteia(['P', 'M', 'G']) })
        Object.assign(estadoArvoreNatal, await rotaArvoreNatal('presentes'))
        desenharArvoreNatal(true)
        if (typeof hoHoHoGece === 'function') hoHoHoGece()
    } catch (e) {
        popup({ mensagem: e.message || 'Não foi possível colocar o presente.' })
    } finally {
        estadoArvoreNatal.colocando = false
    }
}

// Mouse na árvore: o Gecê solta o especial de Natal (hoHoHoGece, js/assistente_gcs.js), no máximo a cada 20 s.
let ultimoHoHoArvoreNatal = 0
document.addEventListener('pointerover', e => {
    const arvore = e.target.closest?.('.arvore-natal-svg')
    if (!arvore || arvore.contains(e.relatedTarget) || e.pointerType === 'touch') return
    if (Date.now() - ultimoHoHoArvoreNatal < 20e3 || typeof hoHoHoGece !== 'function') return
    ultimoHoHoArvoreNatal = Date.now()
    hoHoHoGece()
}, { passive: true })

// Gecê arrastado para a árvore: em cima dela a moldura brilha e o pisca-pisca acelera; solto, ele voa para o topo e
// faz uma festinha de uns 8 s (neve, estrela cadente, árvore balançando, presentes pulando, Ho ho ho). Depois volta
// para onde estava (a posição salva do balão não muda). Evento 'gece-arrasto' em js/assistente_gcs.js.
let festaArvoreNatal = null
const geceSobreArvoreNatal = ({ x, y }) => {
    const r = document.querySelector('.arvore-natal')?.getBoundingClientRect()
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
}
document.addEventListener('gece-arrasto', ({ detail }) => {
    const caixa = document.querySelector('.arvore-natal')
    if (!caixa || festaArvoreNatal) return
    const sobre = detail.fase === 'movendo' && geceSobreArvoreNatal(detail)
    if (sobre && !caixa.classList.contains('gece-perto') && typeof reagirGece === 'function') reagirGece('surpreso', 1200)
    caixa.classList.toggle('gece-perto', sobre)
    if (detail.fase !== 'soltou' || !geceSobreArvoreNatal(detail)) return
    detail.aceito = true
    festaComGeceNatal(caixa)
})

function festaComGeceNatal(caixa) {
    const balao = document.getElementById('botaoChatGCS')
    const svg = caixa.querySelector('.arvore-natal-svg')
    if (!balao || !svg) return
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches
    const sorteio = (a, b) => (a + Math.random() * (b - a)).toFixed(2)

    // Gecê sentado no topo da árvore, no lugar da estrela.
    const r = svg.getBoundingClientRect(), t = balao.offsetWidth || 52
    balao.classList.add('gece-na-arvore')
    Object.assign(balao.style, {
        left: `${Math.max(4, Math.min(r.left + r.width / 2 - t / 2, innerWidth - t - 4))}px`,
        top: `${Math.max(4, Math.min(r.top - t * .55, innerHeight - t - 4))}px`, right: 'auto', bottom: 'auto'
    })

    caixa.querySelectorAll('.presente-natal').forEach((g, i) => g.style.setProperty('--atraso', `${(i % 12) * .08}s`))
    if (!quieto) {
        const flocos = Array.from({ length: 46 }, () => `<i style="--x:${sorteio(0, 100)}%;--t:${sorteio(2.4, 5)}s;--d:${sorteio(0, 3)}s;--s:${sorteio(2, 5.5)}px;--v:${sorteio(-18, 18)}px"></i>`).join('')
        caixa.insertAdjacentHTML('beforeend', `<div class="arvore-natal-festa" aria-hidden="true">${flocos}<b class="estrela-cadente"></b></div>`)
    }
    caixa.classList.add('festa')

    const passos = [
        setTimeout(() => typeof hoHoHoGece === 'function' && hoHoHoGece(), 550),
        setTimeout(() => typeof reagirGece === 'function' && reagirGece('comemorando', 3200), 4800)
    ]
    festaArvoreNatal = setTimeout(() => {
        passos.forEach(clearTimeout)
        const atual = document.querySelector('.arvore-natal')
        atual?.classList.remove('festa')
        atual?.querySelector('.arvore-natal-festa')?.remove()
        if (typeof voltarBalaoGece === 'function') voltarBalaoGece()
        setTimeout(() => document.getElementById('botaoChatGCS')?.classList.remove('gece-na-arvore'), 600)
        festaArvoreNatal = null
    }, 8500)
}
