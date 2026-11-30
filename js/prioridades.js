// Prioridade 1 a 5 dos fluxos (abas) dos chamados, 30/11/2026. 1 = máxima. Banco e regras: gcs
// migrations/prioridades-fluxo.sql e prioridades-cotas.sql; rotas: gcs SCRIPTS/prioridades.js.
// Só classificação livre das pessoas (sem critério automático); sem classificação, etiqueta apagada para clicar.
// Níveis 1 e 2 têm vagas (cota geral para todos os fluxos): cheio, quem quer entrar escolhe qual vaga trocar
// (a trocada desce); adm/diretoria podem passar da cota com motivo. 1 e 2 de outra pessoa só gestor rebaixa.
// seloPrioridade({ chamado, aba }) devolve o HTML do selo; os dados chegam em lote logo depois (uma chamada por tela).
//   { chamado, aba } → aquela aba · { orcamento } → a maior prioridade entre as abas do orçamento
// Cliente não vê o selo; técnico vê, sem mudar. Tela de vagas e capacidade: abrirCotasPrioridade().

const NIVEIS_PRIORIDADE = {
    1: { nome: 'Muito alta', cor: '#c62828' },
    2: { nome: 'Alta', cor: '#d35400' },
    3: { nome: 'Média', cor: '#946c00' },
    4: { nome: 'Baixa', cor: '#2e7d32' },
    5: { nome: 'Muito baixa', cor: '#546e7a' }
}

const estadoPrioridades = {
    abas: new Map(), orcamentos: new Map(), pode: false, gestor: false, configura: false,
    cotas: new Map(), timer: null, aviso: null
}

const chavePrioridade = (chamado, aba) => `${chamado}|${aba || 'geral'}`
const veSeloPrioridade = () => !['cliente', 'novo', 'visitante'].includes(acesso?.permissao)
const dataCurtaPrio = v => v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
const diasDesdePrio = v => v ? Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 864e5)) : 0

async function chamarPrioridades(rota, corpo = {}) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
    const resposta = await fetch(`${api}/prioridades/${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    const dados = await resposta.json().catch(() => ({}))
    if (!resposta.ok) throw Object.assign(new Error(dados.mensagem || `Falha (${resposta.status})`), { status: resposta.status, dados })
    return dados
}

function guardarPermissoesPrioridade({ pode, gestor, configura, cotas } = {}) {
    if (pode !== undefined) estadoPrioridades.pode = pode
    if (gestor !== undefined) estadoPrioridades.gestor = gestor
    if (configura !== undefined) estadoPrioridades.configura = configura
    if (Array.isArray(cotas)) estadoPrioridades.cotas = new Map(cotas.map(c => [c.nivel, c]))
}

// Abas a que o selo se refere (orçamento: todas as dele que ainda estão em andamento).
function itensDoSeloPrioridade({ chamado, aba, orcamento }) {
    if (orcamento) return (estadoPrioridades.orcamentos.get(String(orcamento)) || []).filter(i => !i.encerrado)
    const item = estadoPrioridades.abas.get(chavePrioridade(chamado, aba))
    return item && !item.encerrado ? [item] : []
}

// A que manda: a maior prioridade; sem classificação fica por último.
const principalPrioridade = itens => [...itens].sort((a, b) => (a.nivel ?? 9) - (b.nivel ?? 9))[0] || null

function tituloPrioridade(item, quantos = 1) {
    if (item.nivel == null) return 'Sem prioridade definida'
    return `Prioridade ${item.nivel} · ${NIVEIS_PRIORIDADE[item.nivel].nome} (definida por ${item.usuario})${quantos > 1 ? ` · maior entre ${quantos} fluxos` : ''}`
}

// Desenho em pixels inteiros (12 × 10): fica nítido em qualquer tela.
const barrasPrioridade = nivel => `<svg width="14" height="10" viewBox="0 0 14 10" aria-hidden="true">${[2, 4, 6, 8, 10]
    .map((h, i) => `<rect x="${i * 3}" y="${10 - h}" width="2" height="${h}" fill="currentColor"${nivel && i < 6 - nivel ? '' : ' opacity=".22"'}/>`).join('')}</svg>`

// Mesma etiqueta do selo, só para mostrar (janela: fluxos, histórico, tela de vagas).
const etiquetaPrioridade = nivel => `<span class="selo-prioridade parada nivel-${nivel ?? 0}">${barrasPrioridade(nivel ?? 0)}${nivel ? `<b>${nivel}</b>` : ''}</span>`

function pintarSeloPrioridade(el) {
    const itens = itensDoSeloPrioridade({ chamado: el.dataset.prioChamado, aba: el.dataset.prioAba, orcamento: el.dataset.prioOrcamento })
    const item = principalPrioridade(itens)
    el.hidden = !item
    if (!item) return
    const nivel = item.nivel ?? 0
    el.className = `selo-prioridade nivel-${nivel}`
    // Barrinhas: 5 cheias = prioridade 1 (muito alta); 1 cheia = prioridade 5.
    const marca = `${nivel}`
    if (el.dataset.nivel !== marca || !el.firstChild) {
        el.dataset.nivel = marca
        el.innerHTML = `${barrasPrioridade(nivel)}${nivel ? `<b>${nivel}</b>` : ''}`
    }
    const titulo = tituloPrioridade(item, itens.length)
    if (el.title !== titulo) {
        el.title = titulo
        el.setAttribute('aria-label', titulo)
    }
}

function seloPrioridade({ chamado = '', aba = 'geral', orcamento = '' }) {
    if (!veSeloPrioridade() || !(chamado || orcamento)) return ''
    agendarSelosPrioridade()
    const dados = orcamento
        ? `data-prio-orcamento="${escaparAtributo(orcamento)}"`
        : `data-prio-chamado="${escaparAtributo(chamado)}" data-prio-aba="${escaparAtributo(aba || 'geral')}"`
    return `<span role="button" tabindex="0" class="selo-prioridade" ${dados} hidden
        onclick="event.stopPropagation(); abrirPrioridade(this)"
        onkeydown="event.stopPropagation(); if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); abrirPrioridade(this) }"></span>`
}

function agendarSelosPrioridade(espera = 60) {
    clearTimeout(estadoPrioridades.timer)
    estadoPrioridades.timer = setTimeout(() => carregarSelosPrioridade().catch(err => console.error('[PRIORIDADES]', err)), espera)
}

const selosPrioridadeNaTela = () => [...document.querySelectorAll('.selo-prioridade:not(.parada)')]

// Pinta com o que já tem (não pisca) e confirma no servidor em lotes.
async function carregarSelosPrioridade() {
    const selos = selosPrioridadeNaTela()
    selos.forEach(pintarSeloPrioridade)
    const unicos = campo => [...new Set(selos.map(s => s.dataset[campo]).filter(Boolean))]
    await consultarPrioridades(unicos('prioChamado'), unicos('prioOrcamento'))
    selosPrioridadeNaTela().forEach(pintarSeloPrioridade)
}

async function consultarPrioridades(chamados, orcamentos) {
    const LOTE = 500
    for (let i = 0; i < Math.max(chamados.length, orcamentos.length, 1); i += LOTE) {
        const ch = chamados.slice(i, i + LOTE), orc = orcamentos.slice(i, i + LOTE)
        const resposta = await chamarPrioridades('consultar', { chamados: ch, orcamentos: orc })
        guardarPermissoesPrioridade(resposta)
        const pedidos = new Set(ch)
        for (const [chave, item] of estadoPrioridades.abas) if (pedidos.has(item.chamado)) estadoPrioridades.abas.delete(chave)
        orc.forEach(id => estadoPrioridades.orcamentos.set(id, []))
        for (const item of resposta.itens) {
            if (item.orcamento) estadoPrioridades.orcamentos.get(item.orcamento)?.push(item)
            else estadoPrioridades.abas.set(chavePrioridade(item.chamado, item.aba), item)
        }
    }
}

// Pendências da tela inicial: prioridade 1, depois 2, sobem; o resto fica como veio.
async function pendenciasPorPrioridade(blocos) {
    if (!veSeloPrioridade()) return blocos
    const chamados = [...new Set((blocos || []).filter(b => !b?.tipo).flatMap(b => b?.linhas || []).map(l => l.correcao?.chamado).filter(Boolean))]
    if (!chamados.length) return blocos
    try {
        await consultarPrioridades(chamados, [])
    } catch (err) {
        console.error('[PRIORIDADES]', err)
        return blocos
    }
    const peso = ({ correcao = {} }) => {
        const nivel = itensDoSeloPrioridade({ chamado: correcao.chamado, aba: correcao.aba })[0]?.nivel
        return nivel === 1 || nivel === 2 ? nivel : 3
    }
    return blocos.map(b => b?.tipo ? b : { ...b, linhas: [...(b?.linhas || [])].sort((x, y) => peso(x) - peso(y)) })
}

// Vagas do nível: "4 de 10" (sem cota: vazio).
function textoVagasPrioridade(nivel) {
    const c = estadoPrioridades.cotas.get(nivel)
    if (!c || c.vagas == null) return ''
    return `${c.usadas} de ${c.vagas} vagas`
}

// ---------- Janela: escala + histórico ----------
async function abrirPrioridade(selo) {
    const { prioChamado: chamado, prioAba: aba, prioOrcamento: orcamento } = selo.dataset
    const itens = itensDoSeloPrioridade({ chamado, aba, orcamento })
    if (!itens.length) return
    const id = popup({
        titulo: `Prioridade · ${itens[0].chamado}`,
        cor: '#fff',
        elemento: '<div class="prio-painel"></div>'
    })
    const painel = document.getElementById(id)?.querySelector('.prio-painel')
    if (!painel) return
    painel.dados = { chamado, aba, orcamento, alvo: principalPrioridade(itens) }
    desenharPainelPrioridade(painel)
    await historicoPainelPrioridade(painel)
}

function desenharPainelPrioridade(painel) {
    const { dados } = painel
    const itens = itensDoSeloPrioridade(dados)
    const item = itens.find(i => dados.alvo && i.chamado === dados.alvo.chamado && i.aba === dados.alvo.aba) || principalPrioridade(itens)
    if (!item) {
        painel.innerHTML = '<p class="prio-vazio">Este fluxo foi encerrado: não tem mais prioridade.</p>'
        return
    }
    dados.alvo = item
    const esc = escaparAtributo
    const pode = estadoPrioridades.pode
    const botoes = Object.entries(NIVEIS_PRIORIDADE).map(([n, { nome, cor }]) => {
        const vagas = textoVagasPrioridade(Number(n))
        const c = estadoPrioridades.cotas.get(Number(n))
        const cheia = c?.vagas != null && c.usadas >= c.vagas && item.manual != n
        return `
        <button type="button" class="prio-nivel${item.nivel == n ? ' atual' : ''}${cheia ? ' cheia' : ''}" style="--prio: ${cor}" ${pode ? '' : 'disabled'}
            aria-pressed="${item.manual == n}" onclick="escolherPrioridade(this, ${n})"
            ${cheia ? 'title="Vagas ocupadas: clique para escolher qual trocar"' : ''}>
            <span class="prio-marca">${barrasPrioridade(Number(n))}<b>${n}</b></span><span>${nome}</span>
            ${vagas ? `<small class="prio-vagas">${vagas}</small>` : ''}
        </button>`
    }).join('')
    painel.innerHTML = `
        ${itens.length > 1 ? `
            <div class="prio-fluxos">
                ${itens.map((i, k) => `<button type="button" class="${i === item ? 'ativo' : ''}" data-fluxo="${k}">
                    ${etiquetaPrioridade(i.nivel)}${esc(i.nome || 'Sem status')}</button>`).join('')}
            </div>` : `<div class="prio-fluxo">${esc(item.nome || 'Sem status')}</div>`}
        <div class="prio-escala">${botoes}</div>
        <div class="prio-troca-area"></div>
        <div class="prio-origem">
            <span>${item.manual != null
                ? `Definida por <b>${esc(item.usuario)}</b>.`
                : 'Sem prioridade definida.'}</span>
            ${pode && item.manual != null ? '<button type="button" onclick="escolherPrioridade(this, null)">Remover prioridade</button>' : ''}
        </div>
        <div class="prio-titulo">Histórico <button type="button" class="prio-link" onclick="abrirCotasPrioridade()">Vagas e capacidade</button></div>
        <div class="prio-historico">${painel.historicoHtml || '<p class="prio-vazio">Carregando…</p>'}</div>`
    painel.querySelectorAll('[data-fluxo]').forEach(b => b.addEventListener('click', () => {
        dados.alvo = itens[Number(b.dataset.fluxo)]
        painel.historicoHtml = ''
        desenharPainelPrioridade(painel)
        historicoPainelPrioridade(painel)
    }))
}

const linhaHistoricoPrio = h => `
    <div class="prio-linha">
        <span class="prio-troca">${etiquetaPrioridade(h.de)}<i aria-hidden="true">→</i>${etiquetaPrioridade(h.para)}</span>
        <span class="prio-quem"><b>${escaparAtributo(h.usuario)}</b>${h.motivo ? `<small>${escaparAtributo(h.motivo)}</small>` : ''}</span>
        <small class="prio-quando">${dataCurtaPrio(h.quando)}</small>
    </div>`

async function historicoPainelPrioridade(painel) {
    const { alvo } = painel.dados
    if (!alvo) return
    let html
    try {
        const { historico } = await chamarPrioridades('historico', { itens: [{ chamado: alvo.chamado, aba: alvo.aba }] })
        html = historico.length ? historico.map(linhaHistoricoPrio).join('') : '<p class="prio-vazio">Ninguém definiu ainda.</p>'
    } catch (err) {
        html = `<p class="prio-vazio">${escaparAtributo(err.message)}</p>`
    }
    // Trocou de fluxo enquanto carregava: a resposta antiga não entra.
    if (painel.dados.alvo?.aba !== alvo.aba || painel.dados.alvo?.chamado !== alvo.chamado) return
    painel.historicoHtml = html
    const area = painel.querySelector('.prio-historico')
    if (area) area.innerHTML = html
}

async function escolherPrioridade(botao, nivel, extra = {}) {
    const painel = botao.closest('.prio-painel')
    const { chamado, orcamento, alvo } = painel.dados
    if (!alvo || painel.salvando || (alvo.manual === nivel && !extra.trocar)) return
    painel.salvando = true
    painel.classList.add('salvando')
    try {
        await chamarPrioridades('definir', { itens: [{ chamado: alvo.chamado, aba: alvo.aba }], nivel, ...extra })
        await consultarPrioridades(chamado ? [chamado] : [], orcamento ? [orcamento] : [])
        desenharPainelPrioridade(painel)
        await historicoPainelPrioridade(painel)
        receberPrioridade()
    } catch (err) {
        if (err.dados?.cota_cheia) mostrarTrocaPrioridade(painel, err.dados)
        else popup({ mensagem: err.message || 'Não foi possível salvar a prioridade.' })
    } finally {
        painel.salvando = false
        painel.classList.remove('salvando')
    }
}

// Cota cheia: lista quem ocupa as vagas para escolher qual cede o lugar (desce para o nível de baixo).
function mostrarTrocaPrioridade(painel, { nivel, vagas, ocupantes = [] }) {
    const area = painel.querySelector('.prio-troca-area')
    if (!area) return
    const esc = escaparAtributo
    const eu = acesso?.usuario
    const linhas = ocupantes.map((o, k) => {
        const podeTrocar = estadoPrioridades.gestor || o.usuario === eu
        return `
        <div class="prio-ocupante">
            <span class="prio-ocupante-txt"><b>${esc(o.chamado)}</b> ${esc(o.nome || '')}<small>${esc(o.unidade || '')} · por ${esc(o.usuario)} · há ${diasDesdePrio(o.quando)} d</small></span>
            <button type="button" ${podeTrocar ? '' : 'disabled title="Só gestor, adm ou diretoria trocam a vaga de outra pessoa"'} data-trocar="${k}">Trocar</button>
        </div>`
    }).join('')
    area.innerHTML = `
        <div class="prio-cheia">
            <div class="prio-cheia-topo">
                <b>As ${vagas} vagas da prioridade ${nivel} estão ocupadas.</b>
                <span>Escolha qual cede o lugar: ela desce para o nível de baixo.</span>
            </div>
            <div class="prio-ocupantes">${linhas || '<p class="prio-vazio">Nenhuma vaga para trocar.</p>'}</div>
            <div class="prio-cheia-acoes">
                ${estadoPrioridades.configura ? '<button type="button" data-forcar>Passar da cota (com motivo)</button>' : ''}
                <button type="button" data-cancelar>Cancelar</button>
            </div>
        </div>`
    area.querySelectorAll('[data-trocar]').forEach(b => b.addEventListener('click', () => {
        const o = ocupantes[Number(b.dataset.trocar)]
        area.innerHTML = ''
        escolherPrioridade(b.isConnected ? b : painel.querySelector('.prio-escala button'), nivel, { trocar: { chamado: o.chamado, aba: o.aba } })
    }))
    area.querySelector('[data-cancelar]')?.addEventListener('click', () => { area.innerHTML = '' })
    area.querySelector('[data-forcar]')?.addEventListener('click', async () => {
        const motivo = await pedirTextoPopup({ titulo: 'Passar da cota', mensagem: `Por que este fluxo entra na prioridade ${nivel} acima das ${vagas} vagas?`, minimo: 5, maximo: 300 })
        if (!motivo) return
        area.innerHTML = ''
        escolherPrioridade(painel.querySelector('.prio-escala button'), nivel, { forcar: true, motivo })
    })
}

// ---------- Tela: vagas e capacidade ----------
async function abrirCotasPrioridade(silencioso = false) {
    if (!silencioso) overlayAguarde()
    let dados
    try {
        dados = await chamarPrioridades('cotas')
    } catch (err) {
        if (silencioso) return console.error('[PRIORIDADES]', err)
        removerOverlay()
        return popup({ mensagem: err.message || 'Não foi possível abrir as vagas.' })
    }
    if (!silencioso) removerOverlay()
    guardarPermissoesPrioridade(dados)
    const aberto = document.querySelector('[data-cotas-prio]')
    if (aberto) {
        aberto.innerHTML = htmlCotasPrioridade(dados)
        return
    }
    popup({
        titulo: 'Prioridade · vagas e capacidade',
        cor: '#fff',
        elemento: `<div class="fis-painel popup-consulta prio-cotas" data-cotas-prio>${htmlCotasPrioridade(dados)}</div>`
    })
}

function htmlCotasPrioridade({ cotas = [], ocupantes = [], vazao = [], fila_aberta = {}, historico = [] }) {
    const esc = escaparAtributo
    const n = v => Number(v || 0).toLocaleString('pt-BR')
    const hoje = new Date()
    // A semana em curso (a última) entra na tabela, mas não nas médias.
    const completas = vazao.slice(0, -1)
    const media = lista => lista.length ? lista.reduce((s, v) => s + v.concluidos, 0) / lista.length : 0
    const m12 = media(completas), m4 = media(completas.slice(-4))
    const fraca = completas.length ? Math.min(...completas.map(v => v.concluidos)) : 0
    const porDia = m4 / 5
    const dias = vagas => porDia > 0 ? `≈ ${(vagas / porDia).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dia(s) de entrega` : ''
    const conf = estadoPrioridades.configura

    const blocosCota = cotas.filter(c => c.vagas != null || [1, 2].includes(c.nivel)).map(c => `
        <div class="prio-cota" style="--prio: ${NIVEIS_PRIORIDADE[c.nivel].cor}">
            <div class="prio-cota-topo">${etiquetaPrioridade(c.nivel)}<b>${NIVEIS_PRIORIDADE[c.nivel].nome}</b></div>
            <div class="prio-cota-uso"><b>${n(c.usadas)}</b> de
                ${conf
                    ? `<input type="number" min="0" max="1000" value="${c.vagas ?? ''}" data-cota-nivel="${c.nivel}" aria-label="Vagas da prioridade ${c.nivel}">`
                    : `<b>${c.vagas ?? '∞'}</b>`} vagas</div>
            <div class="prio-cota-barra"><i style="width: ${c.vagas ? Math.min(100, (c.usadas / c.vagas) * 100) : 0}%"></i></div>
            <small>${c.vagas != null ? dias(c.vagas) : 'sem limite'}${c.usuario ? ` · ajustado por ${esc(c.usuario)}` : ''}</small>
        </div>`).join('')

    const linhasVazao = vazao.map((v, i) => {
        const atual = i === vazao.length - 1
        return `<tr${atual ? ' class="prio-semana-atual"' : ''}>
            <td>${new Date(`${String(v.semana).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR')}${atual ? ' <small>(em andamento)</small>' : ''}</td>
            <td class="num">${n(v.concluidos)}</td><td class="num">${n(v.chamados)}</td></tr>`
    }).join('')

    const linhasOcupantes = ocupantes.map(o => {
        const meu = o.usuario === acesso?.usuario
        const podeMexer = estadoPrioridades.pode && (estadoPrioridades.gestor || meu)
        const vaga1 = cotas.find(c => c.nivel === 1)
        const sobe = o.nivel === 2 && estadoPrioridades.pode && (!vaga1 || vaga1.vagas == null || vaga1.usadas < vaga1.vagas)
        return `<tr>
            <td>${etiquetaPrioridade(o.nivel)}</td>
            <td><b>${esc(o.chamado)}</b><small class="prio-sub">${esc(o.unidade || '')}</small></td>
            <td title="${esc(o.nome || '')}">${esc(o.nome || '')}</td>
            <td>${esc(o.usuario)}<small class="prio-sub">${dataCurtaPrio(o.quando)}</small></td>
            <td class="num${diasDesdePrio(o.quando) >= 7 ? ' prio-parado' : ''}">${diasDesdePrio(o.quando)} d</td>
            <td class="prio-acoes">
                <button type="button" onclick="irChamadoPrioridade('${esc(o.chamado)}')">Abrir</button>
                ${sobe ? `<button type="button" onclick="mudarDaTelaPrioridade('${esc(o.chamado)}', '${esc(o.aba)}', 1)">Subir para 1</button>` : ''}
                ${podeMexer ? `<button type="button" onclick="mudarDaTelaPrioridade('${esc(o.chamado)}', '${esc(o.aba)}', 3)">Passar para 3</button>` : ''}
            </td></tr>`
    }).join('')

    return `
        <div class="fis-resumo">
            <div><span>MÉDIA · 4 SEMANAS</span><b>${n(Math.round(m4))} fluxos/sem</b><small>≈ ${porDia.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} por dia útil</small></div>
            <div><span>MÉDIA · 12 SEMANAS</span><b>${n(Math.round(m12))} fluxos/sem</b></div>
            <div><span>SEMANA MAIS FRACA</span><b>${n(fraca)} fluxos</b><small>nas últimas 12</small></div>
            <div><span>FILA ABERTA</span><b>${n(fila_aberta.fluxos)} fluxos</b><small>${n(fila_aberta.chamados)} chamados</small></div>
        </div>
        <div class="prio-cotas-linha">
            ${blocosCota}
            <div class="prio-cota-ajuda">
                <b>Regra de bolso</b>
                <span>A soma das vagas 1 e 2 deve ficar abaixo do que entregamos numa semana fraca (${n(fraca)}). Concluído = SOLUCIONADA (qualquer uma) ou A FATURAR, um por fluxo.</span>
                ${conf ? '<button type="button" class="fis-mini" onclick="salvarCotasPrioridade(this)">Salvar vagas</button>' : ''}
            </div>
        </div>
        <div class="prio-cotas-grade">
            <div>
                <div class="prio-titulo">Quem ocupa as vagas</div>
                <div class="fis-tabela-rolagem fin-extrato-rolagem">
                    <table class="fis-tabela fin-extrato prio-ocupantes-tabela">
                        <thead><tr><th>Nível</th><th>Chamado</th><th>Status</th><th>Definida por</th><th class="num">Há</th><th></th></tr></thead>
                        <tbody>${linhasOcupantes || '<tr><td colspan="6" class="prio-vazio">Nenhuma vaga ocupada.</td></tr>'}</tbody>
                    </table>
                </div>
            </div>
            <div>
                <div class="prio-titulo">Fluxos concluídos por semana</div>
                <div class="fis-tabela-rolagem fin-extrato-rolagem">
                    <table class="fis-tabela fin-extrato prio-vazao-tabela">
                        <thead><tr><th>Semana de</th><th class="num">Fluxos</th><th class="num">Chamados</th></tr></thead>
                        <tbody>${linhasVazao}</tbody>
                    </table>
                </div>
                ${historico.length ? `<div class="prio-titulo">Ajustes das vagas</div>
                    ${historico.map(h => `<div class="prio-linha"><span>Prioridade ${h.nivel}: ${h.de ?? '∞'} → ${h.para ?? '∞'}</span><b>${esc(h.usuario)}</b><small class="prio-quando">${dataCurtaPrio(h.quando)}</small></div>`).join('')}` : ''}
            </div>
        </div>
        <small class="prio-rodape">Calculado agora, ${hoje.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</small>`
}

async function salvarCotasPrioridade(botao) {
    const tela = botao.closest('[data-cotas-prio]')
    const campos = [...tela.querySelectorAll('[data-cota-nivel]')]
    try {
        for (const c of campos) {
            const vagas = c.value === '' ? null : Number(c.value)
            if (vagas !== null && !(Number.isInteger(vagas) && vagas >= 0)) return popup({ mensagem: 'Vagas: número inteiro, ou em branco para sem limite.' })
            await chamarPrioridades('cotas/salvar', { nivel: Number(c.dataset.cotaNivel), vagas })
        }
        popup({ mensagem: 'Vagas salvas.', imagem: 'imagens/concluido.png' })
        await abrirCotasPrioridade()
        receberPrioridade()
    } catch (err) {
        popup({ mensagem: err.message || 'Não foi possível salvar as vagas.' })
    }
}

async function mudarDaTelaPrioridade(chamado, aba, nivel) {
    try {
        await chamarPrioridades('definir', { itens: [{ chamado, aba }], nivel })
        await abrirCotasPrioridade()
        receberPrioridade()
    } catch (err) {
        popup({ mensagem: err.message || 'Não foi possível mudar a prioridade.' })
    }
}

function irChamadoPrioridade(chamado) {
    if (typeof removerTodosPopups === 'function') removerTodosPopups()
    atalhoAuxiliar(chamado, 'chamados', 'includes')
}

// Websocket (tipo "prioridade") e quem acabou de salvar: atualiza os selos, a ordem da lista aberta e a tela de vagas.
function receberPrioridade() {
    if (!veSeloPrioridade()) return
    clearTimeout(estadoPrioridades.aviso)
    estadoPrioridades.aviso = setTimeout(async () => {
        try {
            await carregarSelosPrioridade()
            if (document.querySelector('[data-cotas-prio]')) await abrirCotasPrioridade(true)
            if (document.getElementById('bodyOcorrencias')) await paginacao('ocorrencias')
            if (document.querySelector('.orc-tela')) await paginacao('orcamentos')
        } catch (err) {
            console.error('[PRIORIDADES]', err)
        }
    }, 400)
}

// ---------- Na correção (30/11/2026): a pessoa marca a prioridade do fluxo ao lançar a correção ----------
// Vem marcada a atual; a sugestão sai do prazo digitado no próprio formulário (só sugestão: nada é marcado sozinho).
// Ao salvar, vai para o fluxo (aba) da correção, com "Na correção" no histórico.
function sugestaoPrioridadePorPrazo(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0)
    const dias = Math.round((new Date(`${iso}T00:00:00`) - hoje) / 864e5)
    return dias <= 0 ? 1 : dias <= 2 ? 2 : dias <= 7 ? 3 : dias <= 15 ? 4 : 5
}

async function campoPrioridadeCorrecaoHtml({ chamado, aba }) {
    if (!veSeloPrioridade() || !chamado) return ''
    try { await consultarPrioridades([chamado], []) } catch (err) { console.error('[PRIORIDADES]', err) }
    if (!estadoPrioridades.pode) return ''
    const atual = aba ? estadoPrioridades.abas.get(chavePrioridade(chamado, aba))?.manual ?? null : null
    const botoes = [1, 2, 3, 4, 5].map(n => {
        const vagas = textoVagasPrioridade(n)
        return `<button type="button" class="prio-corr-op nivel-${n}${atual === n ? ' escolhida' : ''}" data-nivel="${n}"
            title="${NIVEIS_PRIORIDADE[n].nome}${vagas ? ` · ${vagas}` : ''}" onclick="escolherPrioridadeCorrecao(this)">
            ${barrasPrioridade(n)}<b>${n}</b></button>`
    }).join('')
    return `
        <div class="prio-correcao" data-prio-atual="${atual ?? ''}" data-prio-escolha="${atual ?? ''}">
            <div class="prio-corr-opcoes">
                ${botoes}
                <button type="button" class="prio-corr-op prio-corr-sem${atual == null ? ' escolhida' : ''}" data-nivel="" onclick="escolherPrioridadeCorrecao(this)">Sem</button>
            </div>
            <small class="prio-corr-sugestao" hidden></small>
        </div>`
}

function escolherPrioridadeCorrecao(botao) {
    const campo = botao.closest('.prio-correcao')
    campo.dataset.prioEscolha = botao.dataset.nivel
    campo.querySelectorAll('.prio-corr-op').forEach(b => b.classList.toggle('escolhida', b === botao))
}

function atualizarSugestaoPrioridade(painel) {
    const campo = painel?.querySelector('.prio-correcao')
    if (!campo) return
    const iso = painel.querySelector('[name="dtCorrecaoFinal"]')?.value || painel.querySelector('[name="dtCorrecao"]')?.value
    const n = sugestaoPrioridadePorPrazo(iso)
    campo.querySelectorAll('.prio-corr-op').forEach(b => b.classList.toggle('sugerida', n != null && b.dataset.nivel === String(n)))
    const aviso = campo.querySelector('.prio-corr-sugestao')
    aviso.hidden = n == null
    if (n != null) aviso.innerHTML = `Sugestão pelo prazo: <b>${n} · ${NIVEIS_PRIORIDADE[n].nome}</b> (é só sugestão: escolha acima)`
}

// O prazo do formulário muda a sugestão na hora.
document.addEventListener('change', evento => {
    if (!['dtCorrecao', 'dtCorrecaoFinal'].includes(evento.target?.name)) return
    atualizarSugestaoPrioridade(evento.target.closest('.painel-padrao'))
})

function lerPrioridadeCorrecao(painel) {
    const campo = painel?.querySelector('.prio-correcao')
    if (!campo) return null
    const valor = campo.dataset.prioEscolha
    return { nivel: valor === '' ? null : Number(valor), mudou: valor !== campo.dataset.prioAtual }
}

// Depois de salvar a correção. Não segura a tela; cota cheia abre a escolha de qual vaga trocar.
async function aplicarPrioridadeCorrecao(chamado, aba, nivel) {
    try {
        await chamarPrioridades('definir', { itens: [{ chamado, aba }], nivel, motivo: 'Na correção' })
        receberPrioridade()
    } catch (err) {
        if (err.dados?.cota_cheia) return abrirTrocaPrioridadeFluxo(chamado, aba, err.dados)
        if (/encerrado/i.test(err.message)) return // fluxo encerrado nesta correção: sem prioridade
        popup({ mensagem: `A correção foi salva, mas a prioridade não: ${err.message}` })
    }
}

async function abrirTrocaPrioridadeFluxo(chamado, aba, dados) {
    await consultarPrioridades([chamado], []).catch(() => { })
    const alvo = estadoPrioridades.abas.get(chavePrioridade(chamado, aba))
        || { chamado, aba, nome: 'Novo fluxo', nivel: null, manual: null, encerrado: false }
    if (!estadoPrioridades.abas.has(chavePrioridade(chamado, aba))) estadoPrioridades.abas.set(chavePrioridade(chamado, aba), alvo)
    const id = popup({ titulo: `Prioridade · ${chamado}`, cor: '#fff', elemento: '<div class="prio-painel"></div>' })
    const painel = document.getElementById(id)?.querySelector('.prio-painel')
    if (!painel) return
    painel.dados = { chamado, aba, alvo }
    desenharPainelPrioridade(painel)
    mostrarTrocaPrioridade(painel, dados)
    historicoPainelPrioridade(painel)
}
