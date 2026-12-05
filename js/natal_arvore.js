// Árvore de Natal da tela inicial (gcs: SCRIPTS/natal.js). Primeira coluna ao lado das pendências, só na época do Natal
// (epocaNatalGCS, js/festas.js). A árvore fica toda enfeitada; no pé dela, um presente por pessoa (cor/laço/tamanho
// sorteados; vale o último). Natal 2026 (temporário):
// - Amigo secreto: o organizador (DONO_NATAL no servidor) escolhe quem participa; os nomes ficam num varal no céu. Feito o
//   sorteio, cada participante vê um bilhete dobrado: clicou, ele abre com o nome tirado e dobra de novo em alguns segundos.
//   Cancelar o sorteio some com os bilhetes de todos; sortear de novo refaz.
// - Brindes: o organizador passa a lista e o servidor esconde cada um numa caixa do pé da árvore (sobrando brinde, entram
//   caixas extras). As caixas com brinde brilham; quem já pôs o presente escolhe uma e abre: quem abrir primeiro leva,
//   um por pessoa. A caixa treme enquanto o servidor confere se ninguém abriu antes.
const CORES_PRESENTE_NATAL = {
    vermelho: '#e63946', verde: '#2a9d55', azul: '#3a7bd5', dourado: '#e9b949',
    roxo: '#8e5bd9', rosa: '#ff6fa8', branco: '#f4f4f4', laranja: '#f3842b'
}
const TAMANHOS_PRESENTE_NATAL = { P: [22, 17], M: [28, 22], G: [34, 27] }
const LUZES_ARVORE_NATAL = ['#ff3b3b', '#ffd23f', '#3ddc84', '#4da3ff', '#ff7ae0']
const SEGUNDOS_BILHETE_NATAL = 6
const estadoArvoreNatal = {
    hoje: null, presentes: [], amigo: { participantes: [], sorteado: false, meu: false }, brindes: [], lista_brindes: [],
    dono: false, usuarios: [],
    colocando: false, ocupado: false, recarregar: false   // ocupado: bilhete aberto ou caixa abrindo (não redesenha no meio)
}
const escNatal = v => escaparAtributo(v)
const esperaNatal = ms => new Promise(r => setTimeout(r, ms))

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
    if (estadoArvoreNatal.ocupado) return void (estadoArvoreNatal.recarregar = true)
    try {
        Object.assign(estadoArvoreNatal, await rotaArvoreNatal('presentes'))
    } catch { }
    if (estadoArvoreNatal.ocupado) return void (estadoArvoreNatal.recarregar = true)
    desenharArvoreNatal()
}

// Aviso do servidor pelo websocket ({ tipo: 'natal' }, js/websocket.js): alguém pôs presente, abriu brinde ou o
// organizador mexeu no sorteio. Espalhado em até 1 s para as telas não chegarem todas juntas.
let timerAvisoNatal = null
function avisoArvoreNatal() {
    if (!document.querySelector('.arvore-natal')) return
    clearTimeout(timerAvisoNatal)
    timerAvisoNatal = setTimeout(carregarArvoreNatal, 200 + Math.random() * 800)
}

function liberarArvoreNatal() {
    estadoArvoreNatal.ocupado = false
    if (!estadoArvoreNatal.recarregar) return
    estadoArvoreNatal.recarregar = false
    carregarArvoreNatal()
}

function desenharArvoreNatal() {
    const caixa = document.querySelector('.arvore-natal')
    if (!caixa) return
    const { hoje, presentes, amigo, brindes, dono } = estadoArvoreNatal
    const meuPresente = presentes.some(p => p.meu)
    const d = hoje ? new Date(hoje + 'T12:00') : new Date()
    const aberto = d.getMonth() === 11 && d.getDate() <= 25
    const meuBrinde = brindes.find(b => b.meu)
    const abertos = brindes.filter(b => b.ganhador).length
    const libera = estadoArvoreNatal.brindes_libera
    const esperando = brindes.length > 0 && !!libera && !libera.liberado   // distribuição marcada, ainda não liberada
    agendarLiberacaoNatal(esperando ? libera : null)
    const avisos = []
    if (amigo.sorteado && amigo.meu) avisos.push('Clique no bilhete para ver quem você tirou no amigo secreto')
    else if (!amigo.sorteado && amigo.participantes.includes(acesso?.usuario)) avisos.push('Amigo secreto: aguardando o sorteio')
    if (brindes.length && !esperando) avisos.push(meuBrinde ? `Seu brinde: <b>${escNatal(meuBrinde.nome)}</b> 🎉`
        : abertos === brindes.length ? 'Todos os brindes já foram abertos'
            : !meuPresente ? 'Coloque o seu presente para concorrer aos brindes'
                : 'Escolha uma caixa brilhando e abra o seu brinde!')
    // Distribuição marcada: cartão de destaque com a data (as caixas só são sorteadas e brilham na hora).
    const cartaoLiberacao = esperando ? `<div class="natal-liberacao">
            <span>🎁 Presentes disponíveis</span>
            <b>${quandoLiberaNatal(libera.texto)}</b>
            <small>Volte aqui e escolha o seu!${meuPresente ? '' : '<br>Coloque o seu presente na árvore para participar.'}</small>
        </div>` : ''

    caixa.innerHTML = varalAmigoNatal(amigo) + `
        <div class="arvore-natal-cena">${svgArvoreNatal(caixasArvoreNatal())}${bilheteNatal(amigo)}</div>
        <div class="arvore-natal-rodape">
            ${cartaoLiberacao}
            <span>🎁 ${presentes.length} ${presentes.length === 1 ? 'presente' : 'presentes'}${brindes.length
            ? `<br><a href="#" onclick="verBrindesNatal(); return false">${esperando ? `${brindes.length} ${brindes.length === 1 ? 'brinde' : 'brindes'} na árvore`
                : `brindes: ${abertos} de ${brindes.length} abertos`}</a>` : ''}</span>
            ${avisos.map(a => `<small>${a}</small>`).join('')}
            ${aberto ? `<button type="button" onclick="colocarPresenteNatal()"${meuPresente ? ' disabled' : ''}>${meuPresente ? 'Seu presente já está na árvore ✓' : 'Colocar meu presente'}</button>` : ''}
            ${dono ? '<button type="button" class="arvore-natal-organizar" onclick="organizarNatal()">⚙ Amigo secreto e brindes</button>' : ''}
        </div>`
    ajustarAlturaArvoreNatal()
}

// 'AAAA-MM-DDTHH:MM' (Brasília) → "sáb, 20/12 às 14h" (ou "às 14:30").
function quandoLiberaNatal(texto) {
    const [data, hora] = String(texto).split('T')
    const [a, m, d] = data.split('-').map(Number)
    const semana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(a, m - 1, d).getDay()]
    const [h, min] = (hora || '00:00').split(':')
    return `${semana}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')} às ${Number(h)}${min === '00' ? 'h' : `:${min}`}`
}

// Na hora da liberação a árvore se recarrega sozinha (o servidor sorteia as caixas na primeira consulta depois da hora).
let timerLiberacaoNatal = null
function agendarLiberacaoNatal(libera) {
    clearTimeout(timerLiberacaoNatal)
    timerLiberacaoNatal = null
    if (!libera?.ms) return
    const falta = Number(libera.ms) - Date.now() + 1500 + Math.random() * 2000
    if (falta < 2 ** 31 - 1) timerLiberacaoNatal = setTimeout(carregarArvoreNatal, Math.max(1500, falta))
}

// A árvore cabe na tela (sem rolagem): o desenho encolhe até o espaço que sobra abaixo do topo dela.
function ajustarAlturaArvoreNatal() {
    const svg = document.querySelector('.arvore-natal-svg')
    if (!svg) return
    // Tela em pé (celular): a árvore vem depois das pendências, na largura toda, e a página rola normalmente.
    if (matchMedia('(orientation: portrait), (max-width: 760px)').matches) return void (svg.style.maxHeight = '')
    // As informações ficam na lateral direita (festas.css): só o desenho ocupa a altura.
    // Desconta o que fica embaixo dele: margens, recuos e bordas de baixo de cada caixa em volta, até o body
    // (cenário, coluna, plano de fundo, .tela). Antes era um chute de 40 px e sobrava uma rolagem pequena.
    let folga = 0
    for (let el = svg; el && el !== document.body; el = el.parentElement) {
        const est = getComputedStyle(el)
        folga += parseFloat(est.marginBottom) || 0
        if (el !== svg) folga += (parseFloat(est.paddingBottom) || 0) + (parseFloat(est.borderBottomWidth) || 0)
    }
    const maximo = sobra => `${Math.max(220, Math.floor(sobra))}px`
    svg.style.maxHeight = maximo(window.innerHeight - svg.getBoundingClientRect().top - folga)
    // O que ainda passar da tela (ex.: a lateral de informações mais alta que o desenho) sai do desenho também.
    const tela = svg.closest('.tela')
    const excesso = tela ? tela.scrollHeight - tela.clientHeight : 0
    if (excesso > 0) svg.style.maxHeight = maximo(svg.getBoundingClientRect().height - excesso)
}
window.addEventListener('resize', () => ajustarAlturaArvoreNatal())

// Varal no céu com os nomes de quem está no amigo secreto (o seu em destaque).
function varalAmigoNatal({ participantes }) {
    if (!participantes.length) return ''
    // O próprio usuário primeiro; os outros na ordem alfabética que vem do servidor.
    const eu = acesso?.usuario
    const etiquetas = [...participantes.filter(u => u === eu), ...participantes.filter(u => u !== eu)].map((u, i) => `<span class="varal-etiqueta${u === acesso?.usuario ? ' minha' : ''}" style="--r:${((i * 37) % 9) - 4}deg">${escNatal(u)}</span>`).join('')
    return `<div class="varal-natal"><small>Participantes · Amigo secreto</small><div class="varal-etiquetas">${etiquetas}</div></div>`
}

// Bilhete dobrado do amigo secreto: só para quem está no sorteio. O nome só entra na hora de abrir (abrirBilheteNatal).
function bilheteNatal({ sorteado, meu }) {
    if (!sorteado || !meu) return ''
    // Varal próprio, mais perto da tela: o fio vem grosso da esquerda (perto) e afina para a direita (longe), na frente
    // da árvore; o bilhete fica preso nele por um pregador, um pouco virado em perspectiva.
    return `<div class="varal-bilhete-caixa"><svg class="varal-bilhete" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 29 Q35 37 100 5.6 L100 6.2 Q35 39.4 0 31.6 Z" fill="#e9dfc6"/>
        <path d="M0 31.6 Q35 39.4 100 6.2" fill="none" stroke="#0005" stroke-width=".6" vector-effect="non-scaling-stroke"/>
    </svg>
    <button type="button" class="bilhete-natal" onclick="abrirBilheteNatal(this)" title="Seu amigo secreto" aria-label="Abrir o bilhete do amigo secreto">
        <span class="bilhete-folha"><span class="bilhete-pregador"></span>
            <span class="bilhete-baixo"><b class="bilhete-nome"></b></span>
            <span class="bilhete-cima"><span class="bilhete-frente">Você tirou</span><span class="bilhete-verso"></span></span>
        </span>
    </button></div>`
}

async function abrirBilheteNatal(botao) {
    if (botao.classList.contains('aberto') || estadoArvoreNatal.ocupado) return
    estadoArvoreNatal.ocupado = true
    try {
        const { nome } = await rotaArvoreNatal('bilhete')
        botao.querySelector('.bilhete-nome').textContent = nome
        botao.classList.add('aberto')
        await esperaNatal(SEGUNDOS_BILHETE_NATAL * 1000 + 1200)   // + o tempo de ir para o meio e desdobrar
        botao.classList.remove('aberto')
        await esperaNatal(1300)
        botao.querySelector('.bilhete-nome').textContent = ''
    } catch (e) {
        popup({ mensagem: e.message || 'Não foi possível abrir o bilhete.' })
        estadoArvoreNatal.recarregar = true
    } finally {
        liberarArvoreNatal()
    }
}

// Lugares no pé da árvore: fileiras de trás para a frente, cada uma do meio para as pontas (até 6 fileiras).
function lugaresPresentesNatal(n) {
    const lugares = []
    for (let fila = 0; lugares.length < n && fila < 6; fila++) {
        const qtd = 5 + fila, y = 292 + fila * 17, largura = 150 + fila * 22
        const fila_ = Array.from({ length: qtd }, (_, i) => ({ x: 130 - largura / 2 + (largura / (qtd - 1)) * i + (fila % 2 ? 6 : -6), y }))
            .sort((a, b) => Math.abs(a.x - 130) - Math.abs(b.x - 130))
        lugares.push(...fila_)
    }
    return lugares.slice(0, n)
}

// Caixas do pé da árvore: os presentes da equipe (com o brinde escondido, se houver) e as caixas extras de brinde.
// Lugar fixo, igual em todas as telas (05/12/2026): os presentes na ordem em que foram postos (o servidor manda por
// criado_em) e depois as caixas extras pelo número; quem pôs o presente não muda de lugar até o fim da temporada.
function caixasArvoreNatal() {
    const { presentes, brindes } = estadoArvoreNatal
    const porCaixa = new Map(brindes.map(b => [b.caixa, b]))
    const cores = Object.keys(CORES_PRESENTE_NATAL)
    const lista = presentes.map(p => ({ ...p, brinde: porCaixa.get('u:' + p.usuario) }))
    brindes.filter(b => b.caixa?.startsWith('x:'))
        .map(b => ({ b, n: Number(b.caixa.slice(2)) || 0 }))
        .sort((a, b) => a.n - b.n)
        .forEach(({ b, n }) => {
            lista.push({ extra: true, cor: cores[(n * 3) % 8], laco: cores[(n * 3 + 1 + n % 6) % 8], tamanho: 'PMG'[n % 3], brinde: b })
        })
    return lista
}

// Tampa do presente aberto em pé no chão, encostada na lateral esquerda da caixa: a abertura virada para a caixa, o laço
// para fora. Gira em torno do canto de baixo da face interna, que fica no chão; a ponta de cima apoia na parede.
function tampaEncostadaNatal(x0, y0, y, w, h, tampa) {
    const L = w + 3, parede = h - tampa
    const inclina = Math.max(12, Math.acos(Math.min(1, parede / L)) * 180 / Math.PI + 2)   // graus fora do prumo
    const px = x0 - L * Math.sin(inclina * Math.PI / 180)
    return `translate(${px.toFixed(1)} ${y}) rotate(${(inclina - 90).toFixed(1)}) translate(${-(x0 - 1.5)} ${-(y0 + tampa)})`
}

// Presente em SVG: caixa, tampa, fita e laço. Base no ponto (x, y). Com brinde: fechado brilha e abre no clique;
// aberto fica com a tampa de lado e luz saindo de dentro, sem reagir ao mouse (05/12/2026: o clique passa para as de trás).
function svgPresenteNatal({ cor, laco, tamanho }, x, y, { meu = false, titulo = '', brinde = null, aberto = false } = {}) {
    const [w, h] = TAMANHOS_PRESENTE_NATAL[tamanho] || TAMANHOS_PRESENTE_NATAL.M
    const c = CORES_PRESENTE_NATAL[cor] || CORES_PRESENTE_NATAL.vermelho, l = CORES_PRESENTE_NATAL[laco] || CORES_PRESENTE_NATAL.dourado
    const x0 = x - w / 2, y0 = y - h, tampa = Math.max(5, h * .24), fita = Math.max(3, w * .14)
    const classes = ['presente-natal', brinde && !aberto ? 'brinde-natal' : '', aberto ? 'brinde-aberto' : ''].filter(Boolean).join(' ')
    const clique = brinde && !aberto ? ` data-brinde="${brinde}" onclick="abrirBrindeNatal(${brinde})"` : ''
    return `<g class="${classes}"${meu ? ' data-meu="S"' : ''}${clique}>${titulo ? `<title>${escNatal(titulo)}</title>` : ''}
        ${aberto ? `<ellipse cx="${x}" cy="${y0 + tampa}" rx="${w * .42}" ry="3" fill="#ffe680"/><path d="M${x - w * .3} ${y0 + tampa} L${x - w * .5} ${y0 - h * .6} L${x + w * .5} ${y0 - h * .6} L${x + w * .3} ${y0 + tampa} Z" fill="url(#brinde-luz)"/>` : ''}
        <rect x="${x0}" y="${y0 + tampa - 1}" width="${w}" height="${h - tampa + 1}" rx="1.5" fill="${c}" stroke="#0003"/>
        <rect x="${x0}" y="${y0 + tampa - 1}" width="${w}" height="${h - tampa + 1}" rx="1.5" fill="url(#presente-sombra)"/>
        <rect x="${x - fita / 2}" y="${y0 + tampa - 1}" width="${fita}" height="${h - tampa + 1}" fill="${l}"/>
        <g${aberto ? ` transform="${tampaEncostadaNatal(x0, y0, y, w, h, tampa)}"` : ''}><g class="presente-tampa">
            <rect x="${x0 - 1.5}" y="${y0}" width="${w + 3}" height="${tampa}" rx="1.5" fill="${c}" stroke="#0003"/>
            <rect x="${x - fita / 2}" y="${y0}" width="${fita}" height="${tampa}" fill="${l}"/>
            <path d="M${x} ${y0} c-${w * .32} -${h * .42} -${w * .42} ${h * .02} 0 0 M${x} ${y0} c${w * .32} -${h * .42} ${w * .42} ${h * .02} 0 0" fill="${l}" stroke="${l}" stroke-width="2.2" stroke-linejoin="round"/>
            <circle cx="${x}" cy="${y0}" r="${fita * .55}" fill="${l}" stroke="#0002"/>
        </g></g>
    </g>`
}

// Ordem dos enfeites (todos acesos): fios de luz, bolas, festões dourados, neve nos galhos e a estrela.
const ORDEM_ENFEITES_NATAL = ['fio0', 'bola0', 'fio1', 'bola1', 'bola2', 'festao0', 'fio2', 'bola3', 'bola4', 'festao1',
    'fio3', 'bola5', 'festao2', 'bola6', 'bola7', 'neve', 'festao3', 'bola8', 'bola9', 'estrela']

// caixas: presentes da equipe e caixas extras (caixasArvoreNatal).
function svgArvoreNatal(caixas) {
    // Sem os festões dourados (05/12/2026: a faixa amarela ficou feia).
    // 05/12/2026: sem as bolas penduradas também (o dono pediu para ver a árvore sem elas).
    const ligados = new Set(ORDEM_ENFEITES_NATAL.filter(e => !e.startsWith('festao') && !e.startsWith('bola')))
    const camadas = [[118, 266, 106], [84, 206, 84], [50, 148, 60], [20, 92, 38]]   // [topo, base, meia largura]
    const verde = camadas.map(([t, b, w]) => `
        <path d="M130 ${t} L${130 + w} ${b} Q130 ${b + 16} ${130 - w} ${b} Z" fill="#17603a"/>
        <path d="M130 ${t} L${130 - w} ${b} Q${130 - w * .45} ${b + 12} 130 ${b + 14} Z" fill="#23824d"/>`).join('')

    // Pisca-pisca enrolado na árvore (05/12/2026): um fio só, em espiral do topo até a base. Na frente, cada volta desce
    // da esquerda para a direita, curvada como se contornasse o cone; a parte de trás fica escondida pela árvore.
    // Lâmpadas espaçadas por igual ao longo do fio, piscando em três grupos.
    const meiaLargura = y => Math.max(0, ...camadas.map(([t, b, w]) => y >= t && y <= b ? w * (y - t) / (b - t) : 0)) - 2
    let luzes = '', n = 0
    if (ligados.has('fio0')) {
        const voltas = 6, topo = 46, base = 252, passo = (base - topo) / voltas
        luzes += '<g class="enfeite-natal">'
        for (let v = 0; v < voltas; v++) {
            const y1 = topo + v * passo, y2 = y1 + passo * .5
            const a = [130 - meiaLargura(y1), y1], c = [130 + meiaLargura(y2), y2], m = [130, (y1 + y2) / 2 + 9 + v * 1.5]
            luzes += `<path d="M${a} Q${m} ${c}" fill="none" stroke="#2b3b2b" stroke-opacity=".7" stroke-width="1.2"/>`
            const qtd = Math.max(3, Math.round((c[0] - a[0]) / 17))
            for (let i = 0; i < qtd; i++) {
                const s_ = (i + .5) / qtd, u = 1 - s_
                const x = (u * u * a[0] + 2 * u * s_ * m[0] + s_ * s_ * c[0]).toFixed(1), yy = (u * u * a[1] + 2 * u * s_ * m[1] + s_ * s_ * c[1] + 2.5).toFixed(1)
                const ci = n % LUZES_ARVORE_NATAL.length
                luzes += `<g class="pisca-lampada pisca-g${n % 3}"><circle class="pisca-brilho" cx="${x}" cy="${yy}" r="9" fill="url(#arvore-luz-${ci})"/>
                    <circle cx="${x}" cy="${yy}" r="3.4" fill="${LUZES_ARVORE_NATAL[ci]}"/></g>`
                n++
            }
        }
        luzes += '</g>'
    }
    // Festão dourado: faixa ondulada no terço de cima de cada camada, com brilhinhos.
    const festoes = camadas.map(([t, b, w], k) => {
        if (!ligados.has('festao' + k)) return ''
        const f = .34, y = t + (b - t) * f, meia = w * f
        const a = [130 - meia + 2, y + 4], c = [130 + meia - 2, y - 3], m = [130, y + 14]
        return `<g class="enfeite-natal"><path d="M${a} Q${m} ${c}" fill="none" stroke="#e9c46a" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="1.2 2.4"/>
            <path d="M${a} Q${m} ${c}" fill="none" stroke="#fff3c4" stroke-width="1" stroke-linecap="round" opacity=".7"/></g>`
    }).join('')
    const neve = ligados.has('neve') ? `<g class="enfeite-natal">${camadas.map(([, b, w]) =>
        `<path d="M${130 - w + 4} ${b - 1} Q130 ${b + 14} ${130 + w - 4} ${b - 1}" fill="none" stroke="#f4f8ff" stroke-width="2.6" stroke-linecap="round" opacity=".8"/>`).join('')}</g>` : ''
    // Bolas penduradas perto da beirada de baixo de cada camada (curva Q da camada), com ganchinho dourado.
    const beirada = ([, b, w], t) => [130 + w * .92 - 2 * w * .92 * t, b + 2 * t * (1 - t) * 16 - 14]
    const pontos = camadas.flatMap((c, k) => [[.12, .38, .62, .88], [.15, .5, .85], [.22, .78], [.5]][k].map(t => beirada(c, t)))
    const ordemBolas = [0, 3, 5, 6, 1, 7, 8, 9, 2, 4]   // espalhadas pela árvore
    const CORES_BOLA = ['#e63946', '#e9b949', '#3a7bd5', '#8e5bd9', '#2a9d55']
    const bolas = ordemBolas.map((p, i) => {
        if (!ligados.has('bola' + i)) return ''
        const [x, y] = pontos[p], c = CORES_BOLA[i % CORES_BOLA.length]
        return `<g class="enfeite-natal"><line x1="${x}" y1="${y - 4}" x2="${x}" y2="${y + 3}" stroke="#d8c27a" stroke-width="1"/>
            <rect x="${x - 2}" y="${y + 2}" width="4" height="3" rx=".8" fill="#d4af37"/>
            <circle cx="${x}" cy="${y + 10}" r="6.5" fill="${c}"/><circle cx="${x}" cy="${y + 10}" r="6.5" fill="url(#bola-luz)"/></g>`
    }).join('')
    const pontas = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 ? 6 : 14, ang = -Math.PI / 2 + i * Math.PI / 5
        return `${(130 + r * Math.cos(ang)).toFixed(1)},${(18 + r * Math.sin(ang)).toFixed(1)}`
    }).join(' ')
    const estrela = ligados.has('estrela') ? `<g class="enfeite-natal">
        <circle class="arvore-estrela-brilho" cx="130" cy="18" r="24" fill="url(#arvore-estrela-brilho)"/>
        <polygon class="arvore-estrela" points="${pontas}" fill="#ffd23f" stroke="#e0a800" stroke-width="1.2" stroke-linejoin="round"/></g>` : ''
    const gradientes = LUZES_ARVORE_NATAL.map((c, i) => `<radialGradient id="arvore-luz-${i}"><stop offset="0" stop-color="${c}" stop-opacity=".9"/>
        <stop offset=".45" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')

    const lugares = lugaresPresentesNatal(caixas.length)
    const pilha = caixas.slice(0, lugares.length).map((p, i) => ({ p, ...lugares[i] }))
        .sort((a, b) => a.y - b.y)   // de trás para a frente
        .map(({ p, x, y }) => {
            const b = p.brinde
            const dono = p.extra ? 'Caixa extra' : `Presente de ${p.usuario}`
            const titulo = !b ? dono : b.ganhador ? `${dono} · ${b.ganhador} abriu: ${b.nome}` : `${dono} · tem um brinde aqui dentro!`
            return svgPresenteNatal(p, x, y, { meu: p.meu, titulo, brinde: b && !b.ganhador ? b.id : null, aberto: !!b?.ganhador })
        })
        .join('')
    const sobra = caixas.length - lugares.length
    // Altura só até a última fileira de presentes: sem espaço vazio embaixo.
    const fundo = Math.max(300, ...lugares.map(l => l.y + 6))

    return `<svg class="arvore-natal-svg" viewBox="0 0 260 ${fundo}" role="img" aria-label="Árvore de Natal com ${caixas.length} presentes">
        <defs>${gradientes}<linearGradient id="presente-sombra" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/>
            <stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
            <linearGradient id="brinde-luz" x1="0" x2="0" y1="1" y2="0"><stop offset="0" stop-color="#ffe680" stop-opacity=".75"/><stop offset="1" stop-color="#ffe680" stop-opacity="0"/></linearGradient>
            <radialGradient id="bola-luz" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></radialGradient>
            <radialGradient id="arvore-estrela-brilho"><stop offset="0" stop-color="#ffe680" stop-opacity=".8"/><stop offset="1" stop-color="#ffe680" stop-opacity="0"/></radialGradient></defs>
        <ellipse cx="130" cy="${fundo - 14}" rx="125" ry="20" fill="#fff" opacity=".07"/>
        <rect x="120" y="262" width="20" height="26" rx="2" fill="#6b4226"/>
        ${verde}${neve}${festoes}${luzes}${bolas}${estrela}
        ${pilha}
        ${sobra > 0 ? `<text x="256" y="${fundo - 2}" text-anchor="end" fill="#fff" font-size="11" opacity=".8">+${sobra}</text>` : ''}
    </svg>`
}

// Um clique e o presente vai para o pé da árvore: cor, laço e tamanho sorteados. Um por pessoa (servidor).
async function colocarPresenteNatal() {
    if (estadoArvoreNatal.colocando) return
    estadoArvoreNatal.colocando = true
    const sorteia = lista => lista[Math.floor(Math.random() * lista.length)]
    const cores = Object.keys(CORES_PRESENTE_NATAL)
    const cor = sorteia(cores)
    try {
        await rotaArvoreNatal('presente', { cor, laco: sorteia(cores.filter(c => c !== cor)), tamanho: sorteia(['P', 'M', 'G']) })
        await carregarArvoreNatal()
        if (typeof hoHoHoGece === 'function') hoHoHoGece()
    } catch (e) {
        popup({ mensagem: e.message || 'Não foi possível colocar o presente.' })
    } finally {
        estadoArvoreNatal.colocando = false
    }
}

// Abrir a caixa de um brinde: a caixa treme enquanto o servidor confere (no mínimo ~1,8 s); ganhou, a tampa voa e
// sai confete; alguém abriu antes, a caixa apaga.
async function abrirBrindeNatal(id) {
    const e = estadoArvoreNatal
    if (e.ocupado) return
    const b = e.brindes.find(x => x.id === id)
    if (!b || b.ganhador) return
    const meu = e.brindes.find(x => x.meu)
    if (meu) return popup({ mensagem: `Você já abriu o seu brinde: <b>${escNatal(meu.nome)}</b>.` })
    if (!e.presentes.some(p => p.meu)) return popup({ mensagem: 'Para abrir um brinde, coloque antes o seu presente na árvore.' })
    const ok = await perguntarSobreCaixaNatal(document.querySelector(`.brinde-natal[data-brinde="${id}"]`))
    if (!ok || e.ocupado) return
    e.ocupado = true
    // A árvore pode ter sido redesenhada enquanto a pergunta estava aberta: procura a caixa de novo.
    const caixa = () => document.querySelector(`.brinde-natal[data-brinde="${id}"]`)
    caixa()?.classList.add('abrindo')
    const [r] = await Promise.allSettled([rotaArvoreNatal('brinde', { id }), esperaNatal(1800)])
    const alvo = caixa()
    alvo?.classList.remove('abrindo')
    if (r.status === 'fulfilled') {
        alvo?.classList.add('estourou')
        confeteBrindeNatal(alvo)
        await esperaNatal(900)
        popup({
            titulo: '🎁 Seu brinde',
            elemento: `<div class="brinde-natal-ganhou"><span>🎉</span><small>Você ganhou</small><b>${escNatal(r.value.nome)}</b></div>`
        })
        if (typeof hoHoHoGece === 'function') hoHoHoGece()
    } else {
        alvo?.classList.add('perdeu')
        await esperaNatal(500)
        popup({ mensagem: r.reason?.message || 'Não foi possível abrir o presente.' })
    }
    e.recarregar = true
    liberarArvoreNatal()
}

// Balãozinho "Abrir este presente?" em cima da caixa clicada (05/12/2026, no lugar do popup). Fica no body com posição
// fixa, para não sumir se a árvore se redesenhar; clicar fora, Esc, rolar ou redimensionar = Não.
function perguntarSobreCaixaNatal(alvo) {
    document.querySelector('.natal-pergunta')?._fechar?.(false)
    if (!alvo) return Promise.resolve(false)
    return new Promise(resolver => {
        const balao = document.createElement('div')
        balao.className = 'natal-pergunta'
        balao.setAttribute('role', 'dialog')
        balao.innerHTML = `<span>Abrir este presente?</span>
            <div><button type="button" data-r="1">Sim</button><button type="button" data-r="0">Não</button></div>`
        document.body.appendChild(balao)
        const r = alvo.getBoundingClientRect(), b = balao.getBoundingClientRect()
        const esquerda = Math.min(innerWidth - b.width - 6, Math.max(6, r.left + r.width / 2 - b.width / 2))
        balao.style.left = `${esquerda}px`
        balao.style.top = `${Math.max(6, r.top - b.height - 10)}px`
        balao.style.setProperty('--seta', `${r.left + r.width / 2 - esquerda}px`)
        alvo.classList.add('perguntando')

        const fora = ev => { if (!balao.contains(ev.target)) fechar(false) }
        const tecla = ev => { if (ev.key === 'Escape') fechar(false) }
        const sair = () => fechar(false)
        function fechar(resposta) {
            balao.remove()
            alvo.classList.remove('perguntando')
            document.removeEventListener('pointerdown', fora, true)
            document.removeEventListener('keydown', tecla, true)
            removeEventListener('scroll', sair, true)
            removeEventListener('resize', sair)
            resolver(resposta)
        }
        balao._fechar = fechar
        balao.querySelectorAll('button').forEach(bt => bt.onclick = () => fechar(bt.dataset.r === '1'))
        // Depois do clique que abriu, para ele mesmo não fechar o balão.
        setTimeout(() => {
            if (!balao.isConnected) return
            document.addEventListener('pointerdown', fora, true)
            document.addEventListener('keydown', tecla, true)
            addEventListener('scroll', sair, true)
            addEventListener('resize', sair)
        })
        balao.querySelector('[data-r="1"]').focus({ preventScroll: true })
    })
}

function confeteBrindeNatal(alvo) {
    const caixa = document.querySelector('.arvore-natal')
    if (!caixa || !alvo || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const r = alvo.getBoundingClientRect(), c = caixa.getBoundingClientRect()
    const cores = Object.values(CORES_PRESENTE_NATAL)
    const pedacos = Array.from({ length: 30 }, (_, i) => {
        const ang = -Math.PI * (.08 + .84 * Math.random()), dist = 35 + Math.random() * 75
        return `<i style="--dx:${(Math.cos(ang) * dist).toFixed(0)}px;--dy:${(Math.sin(ang) * dist).toFixed(0)}px;--c:${cores[i % cores.length]};--g:${(Math.random() * 720 - 360).toFixed(0)}deg"></i>`
    }).join('')
    caixa.insertAdjacentHTML('beforeend', `<div class="confete-natal" aria-hidden="true" style="left:${(r.left + r.width / 2 - c.left).toFixed(0)}px;top:${(r.top - c.top).toFixed(0)}px">${pedacos}</div>`)
    setTimeout(() => caixa.querySelector('.confete-natal')?.remove(), 1700)
}

// Lista dos brindes da árvore (sem dizer em que caixa está cada um): os abertos com quem levou.
function verBrindesNatal() {
    const lista = estadoArvoreNatal.lista_brindes || []
    if (!lista.length) return popup({ mensagem: 'Nenhum brinde na árvore agora.' })
    popup({
        titulo: '🎁 Brindes da árvore',
        elemento: `<div class="natal-lista-brindes">${lista.map(b => `<div${b.ganhador ? ' class="aberto"' : ''}>
            <span>${escNatal(b.nome)}</span><small>${b.ganhador ? `🎉 ${escNatal(b.ganhador)}` : 'na árvore'}</small></div>`).join('')}</div>`
    })
}

// Painel do organizador: participantes do amigo secreto (sortear, cancelar, refazer) e brindes (distribuir, cancelar).
let idOrganizarNatal = null
function organizarNatal() {
    const e = estadoArvoreNatal
    const marcados = new Set(e.amigo.participantes)
    const usuarios = e.usuarios || []
    const fora = e.amigo.participantes.filter(u => !usuarios.some(x => x.usuario === u)).map(u => ({ usuario: u }))
    const pessoas = [...usuarios, ...fora]
        .sort((a, b) => (marcados.has(b.usuario) - marcados.has(a.usuario)) || a.usuario.localeCompare(b.usuario, 'pt-BR'))
    const travado = e.amigo.sorteado
    const qtd = marcados.size
    const abertos = e.brindes.filter(b => b.ganhador).length

    const elemento = `<div class="natal-organizar">
        <section>
            <h3>🎅 Amigo secreto</h3>
            <p>${travado ? `Sorteio feito entre <b>${qtd}</b> participantes. Para mudar a lista, cancele o sorteio.`
            : 'Marque quem participa. O sorteio forma uma roda só: ninguém tira a si mesmo.'}</p>
            <input type="search" class="natal-org-filtro" placeholder="Filtrar pessoas" oninput="filtrarPessoasNatal(this)"${travado ? ' disabled' : ''}>
            <div class="natal-org-lista">${pessoas.map(u => `<label data-busca="${escNatal(`${u.usuario} ${u.nome || ''}`.toLowerCase())}">
                <input type="checkbox" value="${escNatal(u.usuario)}"${marcados.has(u.usuario) ? ' checked' : ''}${travado ? ' disabled' : ''} onchange="contarPessoasNatal()">
                <span>${escNatal(u.usuario)}</span>${u.nome && u.nome !== u.usuario ? `<small>${escNatal(u.nome)}</small>` : ''}</label>`).join('')}</div>
            <div class="natal-org-acoes">
                <span class="natal-org-qtd">${qtd} ${qtd === 1 ? 'marcado' : 'marcados'}</span>
                ${travado
            ? `<button type="button" class="perigo" onclick="acaoNatal('cancelar_sorteio')">Cancelar sorteio</button>
                   <button type="button" onclick="acaoNatal('sortear')">Refazer sorteio</button>`
            : `<button type="button" class="neutro" onclick="acaoNatal('participantes')">Salvar lista</button>
                   <button type="button" onclick="acaoNatal('sortear')">Sortear</button>`}
            </div>
        </section>
        <section>
            <h3>🎁 Brindes</h3>
            <p>${!e.brindes.length ? 'Um brinde por linha. Na hora da liberação, cada um vai para uma caixa sorteada entre os presentes da árvore (faltando presente, entram caixas extras). Cada pessoa abre um só.'
            : e.brindes_libera?.liberado ? `<b>${e.brindes.length}</b> brindes na árvore desde ${quandoLiberaNatal(e.brindes_libera.texto)}, <b>${abertos}</b> já abertos.`
                : `<b>${e.brindes.length}</b> brindes marcados para ${quandoLiberaNatal(e.brindes_libera?.texto)}. As caixas são sorteadas nessa hora.`}</p>
            <textarea class="natal-org-brindes" rows="7" placeholder="Um brinde por linha">${escNatal((e.lista_brindes || []).map(b => b.nome).join('\n'))}</textarea>
            <label class="natal-org-data">Liberar em <input type="datetime-local" class="natal-org-libera" value="${escNatal(e.brindes_libera?.texto || '')}"></label>
            <div class="natal-org-acoes">
                ${e.brindes.length ? '<button type="button" class="perigo" onclick="acaoNatal(\'cancelar_brindes\')">Cancelar brindes</button>' : ''}
                <button type="button" onclick="acaoNatal('brindes')">${e.brindes.length ? 'Redistribuir' : 'Distribuir na árvore'}</button>
            </div>
        </section>
    </div>`
    if (idOrganizarNatal && document.getElementById(idOrganizarNatal)) removerPopup(idOrganizarNatal)
    idOrganizarNatal = popup({ titulo: 'Natal: amigo secreto e brindes', elemento })
}

function filtrarPessoasNatal(campo) {
    const termo = campo.value.trim().toLowerCase()
    campo.closest('section').querySelectorAll('.natal-org-lista label')
        .forEach(l => { l.style.display = !termo || l.dataset.busca.includes(termo) ? '' : 'none' })
}

function contarPessoasNatal() {
    const qtd = document.querySelectorAll('.natal-org-lista input:checked').length
    const alvo = document.querySelector('.natal-org-qtd')
    if (alvo) alvo.textContent = `${qtd} ${qtd === 1 ? 'marcado' : 'marcados'}`
}

async function acaoNatal(acao) {
    const e = estadoArvoreNatal
    const painel = document.querySelector('.natal-organizar')
    const usuarios = [...document.querySelectorAll('.natal-org-lista input:checked')].map(i => i.value)
    const itens = (painel?.querySelector('.natal-org-brindes')?.value || '').split('\n').map(i => i.trim()).filter(Boolean)
    const libera_em = painel?.querySelector('.natal-org-libera')?.value || ''
    if (acao === 'brindes' && !itens.length) return popup({ mensagem: 'Informe os brindes, um por linha.' })
    if (acao === 'brindes' && !libera_em) return popup({ mensagem: 'Informe a data e a hora de liberação dos brindes.' })
    const abertos = e.brindes.filter(b => b.ganhador).length
    const perguntas = {
        sortear: e.amigo.sorteado
            ? ['Refazer sorteio', 'Os bilhetes de agora são trocados por novos, com outros nomes.', 'Refazer']
            : ['Sortear', `Sortear entre <b>${usuarios.length}</b> participantes? Cada um vai ver o seu bilhete na árvore.`, 'Sortear'],
        cancelar_sorteio: ['Cancelar sorteio', 'Os bilhetes somem da árvore de todos.', 'Cancelar sorteio'],
        brindes: [e.brindes.length ? 'Redistribuir brindes' : 'Distribuir brindes',
            `<b>${itens.length}</b> ${itens.length === 1 ? 'brinde liberado' : 'brindes liberados'} em <b>${libera_em ? quandoLiberaNatal(libera_em) : ''}</b>.
             ${new Date(libera_em) <= new Date() ? '<br>A data já passou: as caixas são sorteadas agora.' : '<br>Até lá, a árvore mostra o aviso com a data.'}
             ${abertos ? `<br><b>${abertos}</b> já abertos voltam a ficar fechados.` : ''}`, e.brindes.length ? 'Redistribuir' : 'Distribuir'],
        cancelar_brindes: ['Cancelar brindes', `Os brindes somem da árvore${abertos ? `, inclusive os <b>${abertos}</b> já abertos` : ''}.`, 'Cancelar brindes']
    }
    const p = perguntas[acao]
    if (p && !(await confirmarPopup({ titulo: p[0], mensagem: p[1], textoConfirmar: p[2], textoCancelar: 'Voltar' }))) return
    try {
        // Sortear sem ter salvo a lista: a lista marcada é salva antes.
        if (acao === 'sortear' && !e.amigo.sorteado) await rotaArvoreNatal('admin', { acao: 'participantes', usuarios })
        Object.assign(e, await rotaArvoreNatal('admin', { acao, usuarios, itens, libera_em }))
        if (!e.ocupado) desenharArvoreNatal()
        organizarNatal()
        popup({ mensagem: 'Pronto!', imagem: 'imagens/concluido.png' })
    } catch (err) {
        popup({ mensagem: err.message || 'Não foi possível concluir.' })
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
