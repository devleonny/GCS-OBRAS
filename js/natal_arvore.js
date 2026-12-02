// Árvore de Natal da tela inicial (gcs: SCRIPTS/natal.js, tabela natal_presentes). Primeira coluna ao lado das pendências,
// só na época do Natal (epocaNatalGCS, js/festas.js); com ela na tela, o pisca-pisca da toolbar some (css/festas.css).
// No pé da árvore: um presente do Gecê por dia até o dia 25 e os presentes da equipe (cada pessoa põe um por dia,
// escolhendo cor, laço e tamanho). Passar o mouse mostra de quem é.
const CORES_PRESENTE_NATAL = {
    vermelho: '#e63946', verde: '#2a9d55', azul: '#3a7bd5', dourado: '#e9b949',
    roxo: '#8e5bd9', rosa: '#ff6fa8', branco: '#f4f4f4', laranja: '#f3842b'
}
const TAMANHOS_PRESENTE_NATAL = { P: [22, 17], M: [28, 22], G: [34, 27] }
const LUZES_ARVORE_NATAL = ['#ff3b3b', '#ffd23f', '#3ddc84', '#4da3ff', '#ff7ae0']
const estadoArvoreNatal = { hoje: null, presentes: [], escolha: { cor: 'vermelho', laco: 'dourado', tamanho: 'M' } }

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
    return `
        <div class="b-atalhos arvore-natal-coluna">
            <div class="cabecalho-pendencias">
                <div class="cabecalho-pendencias-linha">
                    <b class="cabecalho-pendencias-num" data-arvore-total>🎄</b>
                    <span class="cabecalho-pendencias-titulo">Árvore do GCS</span>
                </div>
                <span class="tag-pendencias" data-arvore-faltam>${textoFaltamNatal(new Date())}</span>
            </div>
            <div class="contorno-pendencias">
                <div class="arvore-natal">${svgArvoreNatal([])}</div>
            </div>
        </div>`
}

function textoFaltamNatal(d) {
    if (d.getMonth() !== 11) return 'Boas festas!'
    const falta = 25 - d.getDate()
    return falta > 1 ? `Faltam ${falta} dias para o Natal` : falta === 1 ? 'O Natal é amanhã!' : falta === 0 ? 'Feliz Natal! 🎄' : 'Boas festas!'
}

async function carregarArvoreNatal() {
    const caixa = document.querySelector('.arvore-natal')
    if (!caixa) return
    try {
        Object.assign(estadoArvoreNatal, await rotaArvoreNatal('presentes'))
    } catch {
        return   // sem servidor, a árvore fica só com os presentes do Gecê
    } finally {
        desenharArvoreNatal()
    }
}

// Um presente do Gecê por dia (1 a 25 de dezembro), com cores que não se repetem em sequência.
function presentesGeceNatal(hoje) {
    const [ano, mes, dia] = (hoje || '').split('-').map(Number)
    const d = new Date()
    const mesAtual = mes || d.getMonth() + 1, diaAtual = dia || d.getDate()
    const ate = mesAtual === 12 ? Math.min(diaAtual, 25) : mesAtual === 1 ? 25 : 0
    const nomes = Object.keys(CORES_PRESENTE_NATAL)
    return Array.from({ length: ate }, (_, i) => ({
        gece: true, dia: `${mesAtual === 1 ? (ano || d.getFullYear()) - 1 : ano || d.getFullYear()}-12-${String(i + 1).padStart(2, '0')}`,
        cor: nomes[(i * 3) % nomes.length], laco: nomes[(i * 5 + 3) % nomes.length], tamanho: ['M', 'P', 'G'][i % 3]
    }))
}

function desenharArvoreNatal() {
    const caixa = document.querySelector('.arvore-natal')
    if (!caixa) return
    const { hoje, presentes } = estadoArvoreNatal
    const todos = [...presentesGeceNatal(hoje), ...presentes].sort((a, b) => a.dia.localeCompare(b.dia) || (b.gece ? 1 : 0) - (a.gece ? 1 : 0))
    const meuHoje = presentes.some(p => p.meu && p.dia === hoje)
    const d = hoje ? new Date(hoje + 'T12:00') : new Date()
    const aberto = d.getMonth() === 11 && d.getDate() <= 25
    caixa.innerHTML = svgArvoreNatal(todos) + `
        <div class="arvore-natal-rodape">
            <span>🎁 ${todos.length} ${todos.length === 1 ? 'presente' : 'presentes'} no pé da árvore</span>
            ${aberto ? `<button type="button" onclick="abrirPresenteNatal()">${meuHoje ? 'Trocar meu presente de hoje' : 'Colocar meu presente'}</button>` : ''}
        </div>`
    const total = document.querySelector('[data-arvore-total]')
    if (total) total.textContent = todos.length
    const faltam = document.querySelector('[data-arvore-faltam]')
    if (faltam) faltam.textContent = textoFaltamNatal(d)
}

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
    for (let fila = 0; lugares.length < n && fila < 5; fila++) {
        const qtd = 5 + fila, y = 292 + fila * 17, largura = 150 + fila * 22
        const fila_ = Array.from({ length: qtd }, (_, i) => ({ x: 130 - largura / 2 + (largura / (qtd - 1)) * i + (fila % 2 ? 6 : -6), y }))
            .sort((a, b) => Math.abs(a.x - 130) - Math.abs(b.x - 130))
        lugares.push(...fila_)
    }
    return lugares.slice(0, n)
}

function svgArvoreNatal(presentes) {
    const camadas = [[118, 266, 106], [84, 206, 84], [50, 148, 60], [20, 92, 38]]   // [topo, base, meia largura]
    const verde = camadas.map(([t, b, w]) => `
        <path d="M130 ${t} L${130 + w} ${b} Q130 ${b + 16} ${130 - w} ${b} Z" fill="#17603a"/>
        <path d="M130 ${t} L${130 - w} ${b} Q${130 - w * .45} ${b + 12} 130 ${b + 14} Z" fill="#23824d"/>`).join('')

    // Fios de luz atravessando cada camada, com as lâmpadas piscando em três grupos.
    let luzes = '', n = 0
    camadas.forEach(([t, b, w], k) => {
        const f = .66, y = t + (b - t) * f, meia = w * f
        const a = [130 - meia + 3, y - 5], c = [130 + meia - 3, y + 7], m = [130, y + 18]
        luzes += `<path d="M${a} Q${m} ${c}" fill="none" stroke="#f5d76e" stroke-opacity=".55" stroke-width="1.4"/>`
        const qtd = [8, 7, 5, 3][k]
        for (let i = 0; i < qtd; i++) {
            const s = (i + .5) / qtd, u = 1 - s
            const x = u * u * a[0] + 2 * u * s * m[0] + s * s * c[0], yy = u * u * a[1] + 2 * u * s * m[1] + s * s * c[1]
            const ci = n % LUZES_ARVORE_NATAL.length
            luzes += `<g class="pisca-lampada pisca-g${n % 3}"><circle class="pisca-brilho" cx="${x.toFixed(1)}" cy="${(yy + 3).toFixed(1)}" r="9" fill="url(#arvore-luz-${ci})"/>
                <circle cx="${x.toFixed(1)}" cy="${(yy + 3).toFixed(1)}" r="3.4" fill="${LUZES_ARVORE_NATAL[ci]}"/></g>`
            n++
        }
    })
    const bolas = [[110, 72, '#e63946'], [148, 116, '#e9b949'], [100, 128, '#3a7bd5'], [160, 176, '#e63946'], [96, 180, '#8e5bd9'],
        [128, 160, '#ff6fa8'], [84, 244, '#e9b949'], [138, 230, '#3a7bd5'], [184, 246, '#8e5bd9'], [112, 252, '#e63946']]
        .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="6" fill="${c}" stroke="#0003"/><circle cx="${x - 2}" cy="${y - 2}" r="1.8" fill="#fff" opacity=".7"/>`).join('')
    const estrela = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 ? 6 : 14, ang = -Math.PI / 2 + i * Math.PI / 5
        return `${(130 + r * Math.cos(ang)).toFixed(1)},${(18 + r * Math.sin(ang)).toFixed(1)}`
    }).join(' ')
    const gradientes = LUZES_ARVORE_NATAL.map((c, i) => `<radialGradient id="arvore-luz-${i}"><stop offset="0" stop-color="${c}" stop-opacity=".9"/>
        <stop offset=".45" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')

    const lugares = lugaresPresentesNatal(presentes.length)
    const pilha = presentes.slice(0, lugares.length).map((p, i) => ({ p, ...lugares[i] }))
        .sort((a, b) => a.y - b.y)   // de trás para a frente
        .map(({ p, x, y }) => {
            const dia = p.dia.slice(8, 10) + '/12'
            const titulo = p.gece ? `Presente do Gecê · dia ${dia}` : `Presente de ${p.usuario} · ${dia}`
            return svgPresenteNatal(p, x, y, { meu: p.meu, titulo })
        }).join('')
    const sobra = presentes.length - lugares.length

    return `<svg class="arvore-natal-svg" viewBox="0 0 260 370" role="img" aria-label="Árvore de Natal com ${presentes.length} presentes">
        <defs>${gradientes}<linearGradient id="presente-sombra" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/>
            <stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
            <radialGradient id="arvore-estrela-brilho"><stop offset="0" stop-color="#ffe680" stop-opacity=".8"/><stop offset="1" stop-color="#ffe680" stop-opacity="0"/></radialGradient></defs>
        <ellipse cx="130" cy="${300 + Math.min(4, Math.ceil(presentes.length / 6)) * 10}" rx="125" ry="26" fill="#fff" opacity=".08"/>
        <rect x="120" y="262" width="20" height="26" rx="2" fill="#6b4226"/>
        ${verde}${luzes}${bolas}
        <circle class="arvore-estrela-brilho" cx="130" cy="18" r="24" fill="url(#arvore-estrela-brilho)"/>
        <polygon class="arvore-estrela" points="${estrela}" fill="#ffd23f" stroke="#e0a800" stroke-width="1.2" stroke-linejoin="round"/>
        ${pilha}
        ${sobra > 0 ? `<text x="250" y="366" text-anchor="end" fill="#fff" font-size="11" opacity=".8">+${sobra}</text>` : ''}
    </svg>`
}

// Popup para escolher o presente: cor da caixa, cor do laço e tamanho, com a prévia ao lado.
function abrirPresenteNatal() {
    const meu = estadoArvoreNatal.presentes.find(p => p.meu && p.dia === estadoArvoreNatal.hoje)
    if (meu) estadoArvoreNatal.escolha = { cor: meu.cor, laco: meu.laco, tamanho: meu.tamanho }
    popup({
        titulo: 'Seu presente no pé da árvore',
        elemento: `<div class="presente-natal-escolha">${conteudoEscolhaPresenteNatal()}</div>`,
        botoes: [{ texto: meu ? 'Trocar presente' : 'Colocar presente', img: 'concluido', funcao: 'salvarPresenteNatal()' }]
    })
}

function conteudoEscolhaPresenteNatal() {
    const { cor, laco, tamanho } = estadoArvoreNatal.escolha
    const amostras = (campo, atual) => Object.entries(CORES_PRESENTE_NATAL).map(([nome, hex]) =>
        `<button type="button" class="presente-natal-cor${nome === atual ? ' ativo' : ''}" style="--c:${hex}" title="${nome}"
            onclick="escolherPresenteNatal('${campo}', '${nome}')"></button>`).join('')
    return `
        <svg class="presente-natal-previa" viewBox="0 0 70 60">${svgPresenteNatal({ cor, laco, tamanho }, 35, 56)}</svg>
        <div class="presente-natal-opcoes">
            <span>Caixa</span><div>${amostras('cor', cor)}</div>
            <span>Laço</span><div>${amostras('laco', laco)}</div>
            <span>Tamanho</span><div>${['P', 'M', 'G'].map(t => `<button type="button" class="presente-natal-tam${t === tamanho ? ' ativo' : ''}"
                onclick="escolherPresenteNatal('tamanho', '${t}')">${{ P: 'Pequeno', M: 'Médio', G: 'Grande' }[t]}</button>`).join('')}</div>
            <small>Um presente por dia, até o Natal. Todo mundo vê a árvore com o seu nome no presente.</small>
        </div>`
}

function escolherPresenteNatal(campo, valor) {
    estadoArvoreNatal.escolha[campo] = valor
    const caixa = document.querySelector('.presente-natal-escolha')
    if (caixa) caixa.innerHTML = conteudoEscolhaPresenteNatal()
}

async function salvarPresenteNatal() {
    try {
        await rotaArvoreNatal('presente', estadoArvoreNatal.escolha)
        removerPopup()
        await carregarArvoreNatal()
        if (typeof reagirGece === 'function' && document.getElementById('botaoChatGCS')) reagirGece('apaixonado', 2500)
    } catch (e) {
        popup({ mensagem: e.message || 'Não foi possível colocar o presente.' })
    }
}
