// ---------------- Financeiro → Lote de Salários (21/11/2026) ----------------
// Tela cheia (igual à fatura aberta com dois cliques) com todas as pessoas (tag FUNCIONÁRIO + quem recebeu salário nos últimos 75 dias), pré-preenchido com
// o último salário lançado (empresa, conta, valor, forma) ou o salário do RH. Salva sozinho no servidor a cada
// mudança (gcs fin_lotes): fecha e abre igual, até alguém lançar. Lançar = uma fatura a pagar por linha marcada
// (origem LOTE). Lote lançado abre igual e continua editável: as mudanças ficam pendentes até "Aplicar"
// (atualiza as faturas sem pagamento, cria as novas e cancela as tiradas) ou "Descartar".
// Rotas: financeiro/salarios/* (acesso financeiro.lote_salarios). Salário é sigiloso: nada vai para localStorage.
// 24/11/2026: a mesma tela serve aos lotes de Alimentação e de Transporte (estadoLoteSal.tipo, "tipo" nas rotas,
// acessos financeiro.lote_alimentacao / financeiro.lote_transporte, categorias 2.03.12 / 2.03.11; sem o salário do RH).

// 30/11/2026: acesso por empresa (Central de Acessos: empresas e "lançar" de cada lote). Com limite, o servidor só
// manda as linhas das empresas da pessoa; "leitura" = lote misto ou já lançado, que ela só consulta.
const estadoLoteSal = {
    escopo: null, leitura: false,
    tipo: 'SALARIOS', id: null, versao: null, situacao: 'RASCUNHO', emEdicao: false, titulo: '', competencia: '', cabecalho: {}, itens: [],
    faturas: {}, base: new Map(), op: null, categoriaSalario: null, filtro: '', rateios: { competencia: null, automaticos: {}, fixos: {} },
    timer: null, salvando: null, pendente: false, erro: null, salvoEm: null, observador: null
}
const SITUACAO_LOTE_SAL = { RASCUNHO: 'Rascunho', LANCADO: 'Lançado' }
const TIPOS_LOTE_FIN = {
    SALARIOS: { titulo: 'Lote de Salários', nome: 'Salários', rh: true, explica: 'Lance a folha de uma vez.' },
    // diaria (26/11/2026): valor = valor diário × dias úteis (cabeçalho), e cada linha pode ter os seus.
    ALIMENTACAO: { titulo: 'Lote de Vale Refeição', nome: 'Vale Refeição', rh: false, diaria: true, valorDia: 28, explica: 'Lance o vale refeição de todos de uma vez: valor diário × dias úteis.' },
    TRANSPORTE: { titulo: 'Lote de Transporte', nome: 'Transporte', rh: false, diaria: true, valorDia: null, regioes: true, explica: 'Lance o vale-transporte de todos de uma vez: valor por dia da região × dias úteis.' }
}
const tipoSal = () => TIPOS_LOTE_FIN[estadoLoteSal.tipo] || TIPOS_LOTE_FIN.SALARIOS
const tituloPadraoSal = ym => `${tipoSal().nome} ${mesSal(ym)}`
const diariaSal = () => Boolean(tipoSal().diaria)

// Dias úteis do mês da competência (seg–sex, sem feriados nacionais).
function diasUteisSal(ym) {
    if (!/^\d{4}-\d{2}$/.test(ym || '')) return null
    const [a, m] = ym.split('-').map(Number)
    const feriados = feriadosFin(a)
    let uteis = 0
    for (const d = new Date(Date.UTC(a, m - 1, 1, 12)); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1))
        if (![0, 6].includes(d.getUTCDay()) && !feriados.has(d.toISOString().slice(0, 10))) uteis++
    return uteis
}
const vazioSal = v => v === null || v === undefined || v === ''
// Transporte (30/11/2026): o valor por dia é o da região (cidade) da pessoa, memorizado de um lote para o outro
// (fin_transporte_regioes). O lote guarda a foto em cabecalho.regioes; os de antes não têm e seguem sem região.
const regioesSal = () => estadoLoteSal.cabecalho.regioes || null
function regiaoSal(cidade, estado) {
    const limpo = String(cidade || '').replace(/\(.*?\)/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
    return limpo ? [limpo, String(estado || '').trim().toUpperCase()].filter(Boolean).join('/') : null
}
const valorDiaDoLoteSal = i => regioesSal() ? regioesSal()[i.regiao] ?? null : estadoLoteSal.cabecalho.valor_dia
const valorDiaDaLinhaSal = i => vazioSal(i.valor_dia) ? valorDiaDoLoteSal(i) : i.valor_dia
// Com limite de empresa o transporte é em aberto (30/11/2026): sem valor de região nem do último lote, a pessoa digita.
const abertoSal = () => Boolean(tipoSal().regioes && estadoLoteSal.escopo?.limitado)
const diasDoLoteSal = () => vazioSal(estadoLoteSal.cabecalho.dias) && regioesSal() ? diasUteisSal(estadoLoteSal.competencia) : estadoLoteSal.cabecalho.dias
const diasDaLinhaSal = i => vazioSal(i.dias) ? diasDoLoteSal() : i.dias
// Linha com valor diário e dias (dela ou do lote): o valor é a conta. Sem um dos dois, fica o valor digitado.
const calculadaSal = i => diariaSal() && !vazioSal(valorDiaDaLinhaSal(i)) && !vazioSal(diasDaLinhaSal(i))
function calcularLinhaSal(i) {
    if (!calculadaSal(i) || pagaSal(i)) return
    i.valor = Math.round(Number(valorDiaDaLinhaSal(i)) * Number(diasDaLinhaSal(i)) * 100) / 100
}

const novaChaveSal = () => crypto.randomUUID()
const mesSal = ym => ym ? `${ym.slice(5, 7)}/${ym.slice(0, 4)}` : ''
const marcadasSal = () => estadoLoteSal.itens.filter(i => i.incluir && Number(i.valor) > 0)
const faturaSal = i => estadoLoteSal.faturas[i.chave] || null
const pagaSal = i => Number(faturaSal(i)?.pago) > 0

// 5º dia útil do mês seguinte à competência (seg–sex, sem feriados nacionais).
function quintoDiaUtilSal(ym) {
    const [a, m] = ym.split('-').map(Number)
    const d = new Date(Date.UTC(m === 12 ? a + 1 : a, m === 12 ? 0 : m, 1, 12))
    let uteis = 0
    for (let n = 0; n < 40; n++) {
        const iso = d.toISOString().slice(0, 10)
        if (![0, 6].includes(d.getUTCDay()) && !feriadosFin(d.getUTCFullYear()).has(iso) && ++uteis === 5) return iso
        d.setUTCDate(d.getUTCDate() + 1)
    }
    return null
}
const modaSal = lista => {
    const c = new Map()
    for (const v of lista.filter(Boolean)) c.set(v, (c.get(v) || 0) + 1)
    return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] || null
}

// ---------------- lista dos lotes

function telaLotesAlimentacao() { return telaLotesSalarios('ALIMENTACAO') }
function telaLotesTransporte() { return telaLotesSalarios('TRANSPORTE') }

async function telaLotesSalarios(tipo = 'SALARIOS') {
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    overlayAguarde()
    try {
        // Vindo de um lote aberto (outro menu): grava o dele antes de trocar o tipo.
        await guardarAntesDeSairLoteSal()
        estadoLoteSal.tipo = TIPOS_LOTE_FIN[tipo] ? tipo : 'SALARIOS'
        const t = tipoSal()
        const { lotes } = await apiFin('salarios/lotes', { tipo: estadoLoteSal.tipo })
        removerOverlay()
        tela.innerHTML = `
            <div class="fis-pagina fin-pagina cx-pagina" data-tela-lotes>
                <header class="cx-topo">
                    <div><h2>${t.titulo}</h2><small>${t.explica} O rascunho fica guardado até você decidir lançar, e o lote lançado abre igual para editar.</small></div>
                    <div class="cx-acoes">
                        <button type="button" class="fis-botao" onclick="abrirLoteSalarios()">+ Novo lote</button>
                        ${pode('financeiro.fluxo_caixa') ? '<button type="button" class="fis-mini" onclick="telaFluxoCaixa()">Fluxo de caixa</button>' : ''}
                    </div>
                </header>
                <div class="fis-painel">
                    ${lotes.length ? `
                    <div class="fis-tabela-rolagem">
                        <table class="fis-tabela cx-lotes">
                            <thead><tr><th>Competência</th><th>Lote</th><th>Situação</th><th class="fis-num">Pessoas</th><th class="fis-num">Total</th><th>Faturas</th><th>Última mudança</th><th></th></tr></thead>
                            <tbody>${lotes.map(l => `
                                <tr class="cx-lote-linha" onclick="abrirLoteSalarios(${l.id})">
                                    <td><b>${mesSal(l.competencia)}</b></td>
                                    <td>${escFin(l.titulo)}</td>
                                    <td><span class="cx-selo cx-selo-${l.situacao === 'RASCUNHO' ? 'alerta' : 'ok'}">${SITUACAO_LOTE_SAL[l.situacao]}</span>
                                        ${l.em_edicao ? '<span class="cx-selo cx-selo-alerta">alterações não aplicadas</span>' : ''}</td>
                                    <td class="fis-num">${l.linhas}</td>
                                    <td class="fis-num">${dinheiro(l.total)}</td>
                                    <td>${l.faturas ? `${l.faturas} lançadas${l.pagas ? ` · ${l.pagas} pagas` : ''}` : '—'}</td>
                                    <td><small>${escFin(l.atualizado_por || l.criado_por || '')} · ${new Date(l.atualizado_em).toLocaleString('pt-BR')}</small></td>
                                    <td><button type="button" class="fis-mini" title="Começa um lote novo com as mesmas pessoas, valores e categorias"
                                        onclick="event.stopPropagation(); abrirLoteSalarios(null, ${l.id})">Copiar para novo mês</button></td>
                                </tr>`).join('')}
                            </tbody>
                        </table>
                    </div>` : '<div class="fis-vazio">Nenhum lote ainda. Clique em "+ Novo lote": a lista já vem com as pessoas e o último valor pago a cada uma.</div>'}
                </div>
            </div>`
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------- abrir / montar

function linhaDaPessoaSal(p, cab) {
    const valor = cab.regioes ? 0 : Number(p.ultimo_valor) || Number(p.salario_rh) || 0
    const regiao = regiaoSal(p.cidade, p.estado)
    const doLote = cab.regioes?.[regiao] ?? null
    // Transporte: marcado só quem recebeu no último lote lançado; o valor
    // próprio, diferente do da região, fica memorizado da linha dele.
    const proprio = Number(p.anterior?.valor_dia) > 0 && Number(p.anterior.valor_dia) !== Number(doLote) ? Number(p.anterior.valor_dia) : null
    const aberto = abertoSal()
    return {
        // Vale refeição / transporte: todos entram (o valor vem do valor diário × dias, que pode chegar depois).
        chave: novaChaveSal(), incluir: aberto ? true : cab.regioes ? Boolean(p.anterior?.recebeu) : diariaSal() || valor > 0, cliente_id: p.cliente_id, nome: p.nome, documento: p.documento || '',
        valor_dia: cab.regioes && !aberto ? proprio : null, dias: null, regiao,
        app: p.ultimo_app || cab.app, conta_id: p.ultima_conta || null, categoria_id: estadoLoteSal.categoriaSalario,
        valor, vencimento: null, departamento: null, rateio_modo: null, rateio: [], forma_pagamento: p.ultima_forma || cab.forma_pagamento || null,
        chave_pix: p.chave_pix || null, observacao: null
    }
}

async function abrirLoteSalarios(id = null, copiarDe = null) {
    overlayAguarde()
    try {
        // Vindo de outro lote aberto (Novo lote / Copiar): grava o dele antes de trocar o estado.
        await guardarAntesDeSairLoteSal()
        // O lote diz o tipo (aberto pelo link da fatura não se sabe antes).
        const atual = id || copiarDe ? await apiFin('salarios/lote', { id: id || copiarDe }) : null
        if (atual?.lote?.tipo) estadoLoteSal.tipo = atual.lote.tipo
        const base = await apiFin('salarios/base', { tipo: estadoLoteSal.tipo })
        // Com limite de empresa as opções vêm com a base (financeiro/opcoes é só de quem tem o Financeiro).
        const doFin = base.opcoes ? await carregarOpcoesFin().catch(() => { opcoesFinCache = base.opcoes }) : await carregarOpcoesFin()
        const op = base.opcoes || doFin
        const appsPermitidos = base.escopo?.apps || null
        removerOverlay()
        if (base.escopo?.limitado && tipoSal().regioes) base.regioes = {}
        // Transporte: PJ não entra.
        const pjs = new Set((base.pjs || []).map(String))
        Object.assign(estadoLoteSal, {
            escopo: base.escopo || null, leitura: Boolean(id && atual.somente_leitura),
            pjs, op, base: new Map(base.pessoas.map(p => [String(p.cliente_id), p])), categoriaSalario: base.categoria_salario_id,
            filtro: '', pendente: false, erro: null, salvoEm: null, faturas: {}, timer: null
        })
        if (id) {
            const l = atual.lote
            const fonte = l.situacao === 'LANCADO' && l.edicao ? l.edicao : l
            Object.assign(estadoLoteSal, {
                id: l.id, versao: atual.versao, situacao: l.situacao, emEdicao: Boolean(l.edicao), faturas: atual.faturas || {},
                titulo: fonte.titulo || l.titulo, competencia: fonte.competencia || l.competencia,
                cabecalho: { ...(fonte.cabecalho || {}) }, itens: (fonte.itens || []).map(i => ({ ...i }))
            })
            if (pjs.size && l.situacao === 'RASCUNHO' && estadoLoteSal.itens.some(i => pjs.has(String(i.cliente_id)))) {
                estadoLoteSal.itens = estadoLoteSal.itens.filter(i => !pjs.has(String(i.cliente_id)))
                estadoLoteSal.pendente = true
            }
            // Em aberto: rascunho ainda sem nenhum valor larga os da região e fica todo marcado.
            if (abertoSal() && !estadoLoteSal.leitura && l.situacao === 'RASCUNHO' && Object.keys(estadoLoteSal.cabecalho.regioes || {}).length
                && !estadoLoteSal.itens.some(i => Number(i.valor) > 0 || !vazioSal(i.valor_dia))) {
                estadoLoteSal.cabecalho.regioes = {}
                estadoLoteSal.itens.forEach(i => { i.incluir = true })
                estadoLoteSal.pendente = true
            }
            // Rascunho de antes do valor diário × dias (26/11/2026): já abre com o valor e os dias do mês.
            const cab = estadoLoteSal.cabecalho
            if (diariaSal() && l.situacao === 'RASCUNHO' && !('valor_dia' in cab)) {
                cab.valor_dia = tipoSal().valorDia
                cab.dias = diasUteisSal(estadoLoteSal.competencia)
                estadoLoteSal.itens.forEach(i => { calcularLinhaSal(i); if (i.valor > 0) i.incluir = true })
                estadoLoteSal.pendente = true
            }
        } else {
            const hoje = hojeFin()
            const competencia = hoje.slice(0, 7)
            const cab = {
                vencimento: quintoDiaUtilSal(competencia), app: modaSal(base.pessoas.map(p => p.ultimo_app)) || op.empresas[0]?.app || null,
                conta_id: null, forma_pagamento: modaSal(base.pessoas.map(p => p.ultima_forma)), categoria_id: base.categoria_salario_id, observacao: null,
                valor_dia: diariaSal() ? tipoSal().valorDia : null, dias: diariaSal() ? diasUteisSal(competencia) : null,
                ...(tipoSal().regioes ? { regioes: { ...(base.regioes || {}) } } : {})
            }
            let itens
            if (copiarDe) {
                const l = atual.lote
                const fonte = l.edicao || l
                // Mês novo: os dias próprios de cada linha voltam aos dias úteis do mês (o valor diário de cada um fica).
                itens = (fonte.itens || []).map(i => ({ ...i, chave: novaChaveSal(), vencimento: null, ...(diariaSal() ? { dias: null } : {}) }))
                Object.assign(cab, { ...(fonte.cabecalho || {}), vencimento: quintoDiaUtilSal(competencia) })
                if (diariaSal()) {
                    cab.dias = diasUteisSal(competencia)
                    if (vazioSal(cab.valor_dia)) cab.valor_dia = tipoSal().valorDia
                }
                // Transporte: só as pessoas vêm do lote copiado; o valor por dia é o memorizado hoje.
                if (tipoSal().regioes) {
                    const pelaRegiao = Boolean(fonte.cabecalho?.regioes)
                    cab.regioes = { ...(base.regioes || {}) }
                    cab.valor_dia = null
                    const recebia = i => i.incluir !== false && Number(i.valor) > 0 && (pelaRegiao || !vazioSal(i.valor_dia) || !vazioSal(i.dias))
                    const linhas = new Map()
                    for (const i of (fonte.itens || []).filter(x => !pjs.has(String(x.cliente_id)))) {
                        const chave = String(i.cliente_id || i.nome)
                        if (!linhas.has(chave) || (recebia(i) && !recebia(linhas.get(chave)))) linhas.set(chave, i)
                    }
                    itens = [...linhas.values()].map(i => {
                        const p = base.pessoas.find(x => String(x.cliente_id) === String(i.cliente_id))
                        const regiao = regiaoSal(p?.cidade, p?.estado) || i.regiao || null
                        const antes = fonte.cabecalho?.regioes?.[i.regiao]
                        const proprio = !vazioSal(i.valor_dia) && Number(i.valor_dia) !== Number(cab.regioes[regiao]) && Number(i.valor_dia) !== Number(antes)
                        return { ...i, chave: novaChaveSal(), vencimento: null, dias: null, regiao, valor: 0, incluir: abertoSal() || recebia(i), valor_dia: proprio && !abertoSal() ? i.valor_dia : null }
                    })
                }
            } else {
                itens = base.pessoas.map(p => linhaDaPessoaSal(p, cab))
            }
            if (appsPermitidos && !appsPermitidos.includes(cab.app)) cab.app = appsPermitidos[0] || null
            Object.assign(estadoLoteSal, {
                id: null, versao: null, situacao: 'RASCUNHO', emEdicao: false, competencia,
                titulo: tituloPadraoSal(competencia), cabecalho: cab, itens
            })
            itens.forEach(calcularLinhaSal)
        }
        if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
        // Aberto pelo link de uma fatura: o popup dela sai da frente.
        document.querySelectorAll('[data-fatura-fin]').forEach(p => removerPopup(p.closest('.popup')?.id))
        tela.innerHTML = `
            <div class="fis-pagina fin-tela cx-lote-tela">
                <section class="fin-janela">
                    <header class="fin-janela-topo"><h2>${tipoSal().titulo}</h2></header>
                    <div class="fin-corpo" data-corpo-lote>
                        <div class="cx-lote" data-lote-sal></div>
                        <div class="fin-lateral">
                            <button type="button" class="fin-recolher" onclick="alternarPainelLoteSal()" aria-expanded="true"
                                title="Recolher as ações">${iconeFin('seta')}</button>
                            <aside class="fin-painel" data-painel-lote></aside>
                        </div>
                    </div>
                </section>
            </div>`
        // Ao sair da tela (voltar ou ir para outro menu), grava o que estiver pendente.
        estadoLoteSal.observador?.disconnect()
        estadoLoteSal.observador = new MutationObserver(() => {
            if (document.querySelector('[data-lote-sal]')) return
            estadoLoteSal.observador.disconnect()
            if (estadoLoteSal.pendente) salvarLoteSal()
        })
        estadoLoteSal.observador.observe(document.body, { childList: true, subtree: true })
        desenharLoteSal()
        carregarRateiosLoteSal()
        // Lote novo já nasce guardado.
        if (!estadoLoteSal.id || estadoLoteSal.pendente) agendarSalvarLoteSal(0)
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------- desenho

function desenharLoteSal() {
    const raiz = document.querySelector('[data-lote-sal]')
    if (!raiz) return
    const e = estadoLoteSal
    const op = e.op
    const cab = e.cabecalho
    const lancado = e.situacao === 'LANCADO'
    const apps = [...new Set(e.itens.map(i => i.app).filter(Boolean))].sort()
    const contaDoApp = app => modaSal(e.itens.filter(i => i.app === app).map(i => i.conta_id)) || ''
    raiz.innerHTML = `
        ${e.leitura ? `<div class="cx-aviso cx-aviso-info"><b>Só consulta.</b> ${lancado ? 'O lote já foi lançado pelo financeiro.' : 'O lote tem linhas de outras empresas; aparecem só as suas.'}</div>` : ''}
        ${lancado && !e.leitura ? `<div class="cx-aviso ${e.emEdicao ? 'cx-aviso-alerta' : 'cx-aviso-info'}">${e.emEdicao
            ? '<b>Há alterações ainda não aplicadas às faturas.</b> Elas ficam guardadas até você clicar em "Aplicar alterações" ou "Descartar".'
            : `<b>Lote lançado.</b> Pode editar à vontade: as mudanças ficam pendentes até você aplicar. Faturas já pagas não mudam valor, data, empresa nem categoria.`}</div>` : ''}
        <div class="cx-lote-cab">
            <label class="fis-campo"><span>Nome do lote</span><input class="fis-input" name="titulo" maxlength="120" value="${escFin(e.titulo)}" oninput="editarCabLoteSal(this)"></label>
            <label class="fis-campo"><span>Competência</span><input class="fis-input" type="month" name="competencia" value="${escFin(e.competencia)}" onchange="editarCabLoteSal(this)"></label>
            <label class="fis-campo"><span>Vencimento</span><input class="fis-input" type="date" name="vencimento" value="${escFin(cab.vencimento || '')}" onchange="editarCabLoteSal(this)">
                <small>Vale para as linhas sem data própria. Sugestão: 5º dia útil.</small></label>
            <label class="fis-campo cx-lote-obs"><span>Observação principal</span><input class="fis-input" name="observacao" maxlength="500" value="${escFin(cab.observacao || '')}" oninput="editarCabLoteSal(this)">
                <small>Vale para as linhas sem observação própria.</small></label>
            ${diariaSal() && !cab.regioes ? `
            <label class="fis-campo"><span>Valor diário</span><input class="fis-input fis-num" type="number" min="0" step="0.01" name="valor_dia" value="${escFin(cab.valor_dia ?? '')}" onchange="editarCabLoteSal(this)">
                <small>Vale para quem não tem valor próprio na linha.</small></label>` : ''}
            ${diariaSal() ? `
            <label class="fis-campo"><span>Dias úteis</span><input class="fis-input fis-num" type="number" min="0" max="31" step="1" name="dias" value="${escFin(cab.dias ?? '')}" onchange="editarCabLoteSal(this)">
                <small>${e.competencia ? `${mesSal(e.competencia)} tem ${diasUteisSal(e.competencia)} (seg–sex, sem feriados).` : ''} Vale para quem não tem dias próprios.</small></label>` : ''}
            <label class="fis-campo"><span>Forma de pagamento</span>
                <select class="fis-input" name="forma_pagamento" onchange="editarCabLoteSal(this)">
                    <option value="">—</option>${FORMAS_FIN.map(([v, n]) => `<option value="${v}" ${cab.forma_pagamento === v ? 'selected' : ''}>${n}</option>`).join('')}
                </select><small>Muda a de todas as linhas.</small></label>
            ${apps.map(app => `
            <label class="fis-campo"><span>Conta que paga (${escFin(app)})</span>
                <select class="fis-input" data-conta-app="${escFin(app)}" onchange="editarContaAppLoteSal(this)">${opcoesContasFin(op.contas, app, contaDoApp(app))}</select></label>`).join('')}
        </div>
        ${blocoRegioesSal()}
        <div class="cx-lote-barra">
            <input type="search" class="fis-input" placeholder="Filtrar por nome ou CPF…" value="${escFin(e.filtro)}" oninput="estadoLoteSal.filtro = this.value; filtrarLoteSal()">
            <button type="button" class="fis-mini" onclick="marcarTodasLoteSal(true)">Marcar todas</button>
            <button type="button" class="fis-mini" onclick="marcarTodasLoteSal(false)">Desmarcar todas</button>
            ${tipoSal().rh ? `<button type="button" class="fis-mini" title="Nas linhas marcadas, valor = salário cadastrado no RH" onclick="valoresLoteSal('rh')">Valor = salário do RH</button>` : ''}
            ${abertoSal() ? '' : diariaSal()
            ? `<button type="button" class="fis-mini" title="Nas linhas marcadas, apaga o valor diário e os dias próprios: voltam aos do lote" onclick="voltarAoLoteSal()">Todos com o valor ${e.cabecalho.regioes ? 'da região' : 'do lote'} e os dias do lote</button>`
            : `<button type="button" class="fis-mini" title="Nas linhas marcadas, valor = último valor lançado para a pessoa" onclick="valoresLoteSal('ultimo')">Valor = último pago</button>`}
            <button type="button" class="fis-mini" title="Nas linhas marcadas, tira o rateio feito à mão: volta ao fixo da pessoa ou ao automático pelos chamados de ${escFin(mesSal(e.competencia))}" onclick="rateioAutomaticoLoteSal()">Rateio automático</button>
            <div class="fin-escolha cx-lote-busca">
                <input class="fis-input" placeholder="+ Adicionar pessoa (nome ou CPF)…" autocomplete="off" oninput="buscarPessoaLoteSal(this)" onblur="setTimeout(() => { const l = this.nextElementSibling; if (l) l.hidden = true }, 200)">
                <div class="fin-escolha-lista" hidden></div>
            </div>
        </div>
        <div class="fis-tabela-rolagem cx-lote-rolagem">
            <table class="fis-tabela cx-lote-tabela">
                <thead><tr>
                    <th></th><th>Pessoa</th>${tipoSal().rh ? '<th class="fis-num">Salário RH</th>' : ''}${e.cabecalho.regioes ? '<th>Região</th>' : '<th class="fis-num">Último pago</th>'}${diariaSal() ? '<th class="fis-num">Valor diário</th><th class="fis-num">Dias</th>' : ''}<th class="fis-num">Valor</th>
                    <th>Empresa</th><th>Categoria</th><th>Rateio</th><th>Vencimento</th><th>Observação</th><th>Fatura</th><th></th>
                </tr></thead>
                <tbody data-linhas-lote>${e.itens.map(linhaLoteSal).join('')}</tbody>
            </table>
        </div>`
    if (e.leitura) raiz.querySelectorAll('input:not([type="search"]), select, button').forEach(x => { x.disabled = true })
    desenharPainelLoteSal()
    filtrarLoteSal()
}

// Valor por dia de cada região (cidade) das pessoas do lote. Mudou aqui: fica memorizado para os próximos lotes.
function blocoRegioesSal() {
    const regioes = regioesSal()
    if (!regioes) return ''
    // Em aberto só mostra se o lote já tem valor por região.
    if (abertoSal() && !Object.keys(regioes).length) return ''
    const contagem = new Map()
    for (const i of estadoLoteSal.itens) if (i.regiao) contagem.set(i.regiao, (contagem.get(i.regiao) || 0) + 1)
    const nomes = [...contagem.keys()].sort((a, b) => contagem.get(b) - contagem.get(a) || a.localeCompare(b))
    if (!nomes.length) return ''
    return `
        <div class="cx-lote-regioes"><b>Transporte por dia em cada região</b>
            <small>${estadoLoteSal.escopo?.limitado ? 'Vale só neste lote.' : 'Fica memorizado para os próximos lotes.'} Vale para quem não tem valor diário próprio na linha.</small>
            <div class="cx-lote-cab">${nomes.map(n => `
                <label class="fis-campo"><span>${escFin(n)}</span><input class="fis-input fis-num" type="number" min="0" step="0.01" placeholder="sem valor" data-regiao="${escFin(n)}" value="${escFin(regioes[n] ?? '')}" onchange="editarRegiaoSal(this)">
                    <small>${contagem.get(n)} ${contagem.get(n) === 1 ? 'pessoa' : 'pessoas'}</small></label>`).join('')}</div>
        </div>`
}

async function editarRegiaoSal(input) {
    const regiao = input.dataset.regiao
    const valor = Number(input.value) > 0 ? Math.round(Number(input.value) * 100) / 100 : null
    const regioes = regioesSal()
    if (valor == null) delete regioes[regiao]
    else regioes[regiao] = valor
    for (const i of estadoLoteSal.itens.filter(x => x.regiao === regiao && vazioSal(x.valor_dia) && !pagaSal(x))) {
        // Região sem valor: a linha fica em branco.
        if (valor == null) i.valor = 0
        calcularLinhaSal(i)
    }
    desenharLoteSal()
    agendarSalvarLoteSal()
    // Com limite de empresa o valor vale só neste lote (a memória é de todas as empresas).
    if (estadoLoteSal.escopo?.limitado) return
    try {
        await apiFin('salarios/regiao', { tipo: estadoLoteSal.tipo, regiao, valor })
    } catch (err) {
        popup({ mensagem: `O valor da região vale neste lote, mas não ficou memorizado: ${mensagemErroEst(err)}` })
    }
}

function linhaLoteSal(i) {
    const e = estadoLoteSal
    const p = e.base.get(String(i.cliente_id)) || {}
    const f = faturaSal(i)
    const travada = pagaSal(i)
    const trava = travada ? 'disabled' : ''
    const cpf = String(i.documento || '').replace(/\D/g, '')
    return `
        <tr data-chave="${escFin(i.chave)}" class="${i.incluir ? '' : 'cx-lote-fora'}" data-busca="${escFin(normalFin(`${i.nome} ${cpf} ${p.cargo || ''}`))}">
            <td><input type="checkbox" name="incluir" aria-label="Lançar ${escFin(i.nome)}" ${i.incluir ? 'checked' : ''} ${trava} onchange="editarLinhaLoteSal(this)"></td>
            <td class="cx-lote-pessoa"><b>${escFin(i.nome || '—')}</b><small>${escFin([p.cargo, cpf ? `CPF ${cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')}` : ''].filter(Boolean).join(' · '))}</small></td>
            ${tipoSal().rh ? `<td class="fis-num">${p.salario_rh != null ? dinheiro(p.salario_rh) : '—'}</td>` : ''}
            ${e.cabecalho.regioes ? `<td>${escFin(i.regiao || '—')}</td>` : `<td class="fis-num">${p.ultimo_valor != null ? `${dinheiro(p.ultimo_valor)}<small>${escFin(dataFin(p.ultimo_vencimento))}</small>` : '—'}</td>`}
            ${diariaSal() ? `
            <td class="fis-num"><input class="fis-input fis-num" type="number" min="0" step="0.01" name="valor_dia" value="${escFin(i.valor_dia ?? '')}" placeholder="${escFin(valorDiaDoLoteSal(i) ?? '')}" title="Em branco: o valor diário ${e.cabecalho.regioes ? 'da região' : 'do lote'}" ${trava} oninput="editarLinhaLoteSal(this)"></td>
            <td class="fis-num"><input class="fis-input fis-num cx-lote-dias" type="number" min="0" max="31" step="1" name="dias" value="${escFin(i.dias ?? '')}" placeholder="${escFin(diasDoLoteSal() ?? '')}" title="Em branco: os dias úteis do lote" ${trava} oninput="editarLinhaLoteSal(this)"></td>` : ''}
            <td class="fis-num"><input class="fis-input fis-num" type="number" min="0" step="0.01" name="valor" value="${Number(i.valor) || ''}" ${trava} ${calculadaSal(i) ? 'readonly title="Valor diário × dias"' : ''} oninput="editarLinhaLoteSal(this)"></td>
            <td><select class="fis-input" name="app" ${trava} onchange="editarLinhaLoteSal(this)">${(e.op.empresas || []).filter(x => x.tipo !== 'SOCIO').map(x => `<option value="${escFin(x.app)}" ${x.app === i.app ? 'selected' : ''}>${escFin(x.app)}</option>`).join('')}</select></td>
            <td><select class="fis-input cx-lote-cat" name="categoria_id" ${trava} onchange="editarLinhaLoteSal(this)">${opcoesCategoriasFin(e.op.categorias || [], 'PAGAR', i.categoria_id)}</select></td>
            <td data-rateio-celula>${celulaRateioSal(i)}</td>
            <td><input class="fis-input" type="date" name="vencimento" value="${escFin(i.vencimento || '')}" title="Em branco: o vencimento do lote" ${trava} onchange="editarLinhaLoteSal(this)"></td>
            <td><input class="fis-input cx-lote-obs-linha" name="observacao" maxlength="500" value="${escFin(i.observacao || '')}" placeholder="${escFin(e.cabecalho.observacao || '')}" title="Em branco: a observação principal do lote" ${trava} oninput="editarLinhaLoteSal(this)"></td>
            <td>${f && e.escopo?.limitado ? escFin(situacaoTextoSal(f)) : f ? `<span class="fis-link" onclick="abrirFaturaFin('${escFin(f.id)}')">${escFin(situacaoTextoSal(f))}</span>` : '<small>—</small>'}</td>
            <td class="cx-lote-acoes">
                <button type="button" class="fis-mini" title="Outra linha para a mesma pessoa (ex.: adiantamento, vale)" onclick="duplicarLinhaLoteSal('${escFin(i.chave)}')">+</button>
                ${travada ? '' : `<button type="button" class="fis-remover-linha" title="Tirar do lote" aria-label="Tirar do lote" onclick="removerLinhaLoteSal('${escFin(i.chave)}')">${iconeLixeiraFis}</button>`}
            </td>
        </tr>`
}

const situacaoTextoSal = f => f.situacao === 'PAGO' ? 'Paga' : Number(f.pago) > 0 ? 'Paga em parte' : f.situacao === 'ATRASADO' ? 'Atrasada' : 'A pagar'

// Painel à direita, no padrão da fatura: Lançar/Aplicar, Descartar, Novo lote, Copiar, Desfazer/Excluir, Voltar.
function desenharPainelLoteSal() {
    const painel = document.querySelector('[data-painel-lote]')
    if (!painel) return
    const e = estadoLoteSal
    const n = marcadasSal().length
    const rascunho = e.situacao === 'RASCUNHO'
    const acao = (icone, texto, funcao, { perigo = false, ativo = true, motivo = '' } = {}) => `
        <button type="button" class="fin-acao${perigo ? ' perigo' : ''}" title="${escFin(ativo ? texto : `${texto}: ${motivo}`)}" ${ativo ? `onclick="${funcao}"` : 'disabled'}>
            ${iconeFin(icone)}<span>${texto}</span></button>`
    // Totais e "Guardado às…" no topo da bandeja (26/11/2026: saíram do rodapé da tabela).
    const m = marcadasSal()
    const porApp = new Map()
    for (const i of m) porApp.set(i.app || '?', (porApp.get(i.app || '?') || 0) + Number(i.valor))
    const total = m.reduce((a, i) => a + Number(i.valor), 0)
    painel.innerHTML = `
        <div class="fin-painel-cabeca cx-lote-resumo">
            <div class="fin-painel-texto">
                <b>${dinheiro(total)}</b>
                <small>${m.length} de ${e.itens.length} linhas</small>
                ${porApp.size > 1 ? [...porApp].map(([a, v]) => `<small>${escFin(a)} ${dinheiro(v)}</small>`).join('') : ''}
                <small class="cx-lote-status" data-status-lote role="status"></small>
            </div>
        </div>
        ${(e.escopo && !e.escopo.lancar) || e.leitura ? '' : `${rascunho
            ? acao('raio', `Lançar ${n} fatura${n === 1 ? '' : 's'}`, 'lancarLoteSal()', { ativo: n > 0, motivo: 'Nenhuma linha marcada com valor' })
            : acao('salvar', 'Aplicar alterações', 'lancarLoteSal()', { ativo: e.emEdicao, motivo: 'Nada pendente' })}
        ${rascunho ? '' : acao('cancelar', 'Descartar alterações', 'descartarLoteSal()', { ativo: e.emEdicao, motivo: 'Nada pendente' })}`}
        ${acao('incluir', 'Novo lote', 'abrirLoteSalarios()')}
        ${acao('repetir', 'Copiar para novo mês', `abrirLoteSalarios(null, ${Number(e.id) || 0})`, { ativo: Boolean(e.id), motivo: 'Ainda guardando' })}
        <hr>
        ${e.leitura ? '' : rascunho
            ? acao('excluir', 'Excluir rascunho', 'excluirLoteSal()', { perigo: true, ativo: Boolean(e.id), motivo: 'Ainda guardando' })
            : acao('encerrar', 'Desfazer lançamento', 'desfazerLoteSal()', { perigo: true })}
        ${acao('voltar', 'Voltar à lista', 'voltarLotesSal()')}`
    escreverStatusLoteSal()
}

async function guardarAntesDeSairLoteSal() {
    clearTimeout(estadoLoteSal.timer)
    if (document.querySelector('[data-lote-sal]') && (estadoLoteSal.pendente || estadoLoteSal.salvando))
        await garantirSalvoLoteSal().catch(() => { })
}

async function voltarLotesSal() {
    overlayAguarde()
    await guardarAntesDeSairLoteSal()
    removerOverlay()
    telaLotesSalarios(estadoLoteSal.tipo)
}

function alternarPainelLoteSal() {
    const corpo = document.querySelector('[data-corpo-lote]')
    if (!corpo) return
    const aberto = corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !aberto)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(aberto))
    if (botao) botao.title = `${aberto ? 'Recolher' : 'Mostrar'} as ações`
}

const escreverTotaisLoteSal = () => desenharPainelLoteSal()

function escreverStatusLoteSal() {
    const el = document.querySelector('[data-status-lote]')
    if (!el) return
    const e = estadoLoteSal
    el.className = `cx-lote-status${e.erro ? ' cx-ruim' : ''}`
    el.textContent = e.erro ? `Não salvou: ${e.erro}` : e.salvando || e.pendente ? 'Salvando…'
        : e.salvoEm ? `Guardado às ${e.salvoEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''
}

function filtrarLoteSal() {
    const termo = normalFin(estadoLoteSal.filtro).trim()
    document.querySelectorAll('[data-linhas-lote] tr').forEach(tr => { tr.hidden = Boolean(termo) && !tr.dataset.busca.includes(termo) })
}

// ---------------- edição

const itemSal = chave => estadoLoteSal.itens.find(i => i.chave === chave)

function editarCabLoteSal(input) {
    const e = estadoLoteSal
    const v = input.value
    if (input.name === 'titulo') e.titulo = v
    else if (input.name === 'competencia') {
        const antes = e.competencia
        e.competencia = v
        // Rateio automático é pelos chamados do mês da competência.
        if (v) carregarRateiosLoteSal()
        // Vencimento ainda o sugerido do mês anterior: acompanha a competência.
        if (v && e.cabecalho.vencimento === quintoDiaUtilSal(antes || v)) {
            e.cabecalho.vencimento = quintoDiaUtilSal(v)
            const venc = document.querySelector('[data-lote-sal] [name="vencimento"]')
            if (venc) venc.value = e.cabecalho.vencimento
        }
        if (e.titulo === tituloPadraoSal(antes)) {
            e.titulo = tituloPadraoSal(v)
            const t = document.querySelector('[data-lote-sal] [name="titulo"]')
            if (t) t.value = e.titulo
        }
        // Dias ainda os úteis do mês anterior: acompanham a competência.
        if (diariaSal() && v && (vazioSal(e.cabecalho.dias) || Number(e.cabecalho.dias) === diasUteisSal(antes || v))) {
            e.cabecalho.dias = diasUteisSal(v)
            e.itens.forEach(calcularLinhaSal)
            desenharLoteSal()
        }
    } else if (input.name === 'valor_dia' || input.name === 'dias') {
        e.cabecalho[input.name] = vazioSal(v) ? null : input.name === 'dias' ? Math.round(Number(v)) : Number(v)
        e.itens.forEach(calcularLinhaSal)
        desenharLoteSal()
    } else if (input.name === 'forma_pagamento') {
        e.cabecalho.forma_pagamento = v || null
        e.itens.filter(i => !pagaSal(i)).forEach(i => { i.forma_pagamento = v || null })
    } else if (input.name === 'observacao') {
        e.cabecalho.observacao = v || null
        // Linhas sem observação própria mostram a principal.
        document.querySelectorAll('[data-lote-sal] .cx-lote-obs-linha').forEach(x => { x.placeholder = v })
    } else e.cabecalho[input.name] = v || null
    agendarSalvarLoteSal()
}

function editarContaAppLoteSal(select) {
    const app = select.dataset.contaApp
    estadoLoteSal.itens.filter(i => i.app === app).forEach(i => { i.conta_id = Number(select.value) || null })
    agendarSalvarLoteSal()
}

function editarLinhaLoteSal(input) {
    const tr = input.closest('tr')
    const i = itemSal(tr.dataset.chave)
    if (!i) return
    const campo = input.name
    if (campo === 'incluir') { i.incluir = input.checked; tr.classList.toggle('cx-lote-fora', !input.checked) }
    else if (campo === 'valor') {
        i.valor = Math.max(0, Number(input.value) || 0)
        if (i.valor > 0 && !i.incluir) { i.incluir = true; tr.querySelector('[name="incluir"]').checked = true; tr.classList.remove('cx-lote-fora') }
    } else if (campo === 'valor_dia' || campo === 'dias') {
        // Valor diário / dias só desta pessoa (em branco: os do lote).
        i[campo] = vazioSal(input.value) ? null : campo === 'dias' ? Math.round(Number(input.value)) : Number(input.value)
        calcularLinhaSal(i)
        const campoValor = tr.querySelector('[name="valor"]')
        campoValor.value = Number(i.valor) || ''
        campoValor.readOnly = calculadaSal(i)
        if (i.valor > 0 && !i.incluir) { i.incluir = true; tr.querySelector('[name="incluir"]').checked = true; tr.classList.remove('cx-lote-fora') }
    } else if (campo === 'categoria_id') i.categoria_id = Number(input.value) || null
    else if (campo === 'app') {
        i.app = input.value
        // Conta da outra empresa não serve: pega a que as outras linhas dessa empresa usam.
        i.conta_id = modaSal(estadoLoteSal.itens.filter(x => x !== i && x.app === i.app).map(x => x.conta_id))
        agendarSalvarLoteSal()
        return desenharLoteSal()
    } else i[campo] = input.value || null
    escreverTotaisLoteSal()
    agendarSalvarLoteSal()
}

function marcarTodasLoteSal(sim) {
    const termo = normalFin(estadoLoteSal.filtro).trim()
    const visiveis = new Set([...document.querySelectorAll('[data-linhas-lote] tr:not([hidden])')].map(tr => tr.dataset.chave))
    estadoLoteSal.itens.filter(i => (!termo || visiveis.has(i.chave)) && !pagaSal(i)).forEach(i => { i.incluir = sim })
    desenharLoteSal()
    agendarSalvarLoteSal()
}

function valoresLoteSal(fonte) {
    let sem = 0
    for (const i of estadoLoteSal.itens.filter(x => x.incluir && !pagaSal(x))) {
        const p = estadoLoteSal.base.get(String(i.cliente_id)) || {}
        const v = fonte === 'rh' ? p.salario_rh : p.ultimo_valor
        if (v == null) { sem++; continue }
        i.valor = Number(v)
    }
    desenharLoteSal()
    agendarSalvarLoteSal()
    if (sem) popup({ mensagem: `${sem} linha(s) marcada(s) sem ${fonte === 'rh' ? 'salário no RH' : 'valor lançado antes'}: ficaram com o valor que já tinham.` })
}

function voltarAoLoteSal() {
    for (const i of estadoLoteSal.itens.filter(x => x.incluir && !pagaSal(x))) {
        i.valor_dia = null
        i.dias = null
        calcularLinhaSal(i)
    }
    desenharLoteSal()
    agendarSalvarLoteSal()
}

function duplicarLinhaLoteSal(chave) {
    const i = itemSal(chave)
    if (!i) return
    // Vale refeição / transporte: a linha extra nasce com 0 dias (ex.: dias a mais de um mês anterior).
    const nova = { ...i, chave: novaChaveSal(), valor: 0, incluir: true, categoria_id: null, vencimento: null, observacao: null, ...(diariaSal() ? { dias: 0 } : {}) }
    estadoLoteSal.itens.splice(estadoLoteSal.itens.indexOf(i) + 1, 0, nova)
    desenharLoteSal()
    agendarSalvarLoteSal()
    document.querySelector(`[data-chave="${CSS.escape(nova.chave)}"] [name="categoria_id"]`)?.focus()
}

function removerLinhaLoteSal(chave) {
    estadoLoteSal.itens = estadoLoteSal.itens.filter(i => i.chave !== chave)
    desenharLoteSal()
    agendarSalvarLoteSal()
}

let buscaPessoaSalTimer = null
function buscarPessoaLoteSal(input) {
    clearTimeout(buscaPessoaSalTimer)
    const lista = input.nextElementSibling
    const termo = input.value.trim()
    if (termo.length < 2) { lista.hidden = true; return }
    buscaPessoaSalTimer = setTimeout(async () => {
        try {
            const { participantes } = await apiFin(estadoLoteSal.escopo?.limitado ? 'salarios/pessoas' : 'participantes', { termo, tipo: estadoLoteSal.tipo })
            lista.innerHTML = participantes.map(p => `
                <button type="button" class="fin-escolha-item" onmousedown="event.preventDefault(); adicionarPessoaLoteSal(${escFin(JSON.stringify(p))}, this)">
                    <b>${escFin(p.nome || p.razao_social)}</b> <span>${escFin(p.cnpj || '')}${p.cidade ? ` · ${escFin(p.cidade)}` : ''}</span>
                </button>`).join('') || '<div class="fin-escolha-vazio">Ninguém com esse nome ou CPF no cadastro.</div>'
            lista.hidden = false
        } catch (err) {
            lista.innerHTML = `<div class="fin-escolha-vazio">${escFin(err.message)}</div>`
            lista.hidden = false
        }
    }, 250)
}

function adicionarPessoaLoteSal(p, botao) {
    const e = estadoLoteSal
    if (e.pjs?.has(String(p.id))) return popup({ mensagem: `<b>${escFin(p.nome || p.razao_social)}</b> é PJ: não entra no lote de transporte.` })
    const base = e.base.get(String(p.id)) || { cliente_id: String(p.id), nome: p.nome || p.razao_social, documento: p.cnpj, chave_pix: p.chave_pix, cidade: p.cidade, estado: p.estado }
    const linha = linhaDaPessoaSal(base, e.cabecalho)
    linha.incluir = true
    calcularLinhaSal(linha)
    e.itens.push(linha)
    const caixa = botao.closest('.fin-escolha')
    caixa.querySelector('input').value = ''
    caixa.querySelector('.fin-escolha-lista').hidden = true
    desenharLoteSal()
    carregarRateiosLoteSal()
    agendarSalvarLoteSal()
    document.querySelector(`[data-chave="${CSS.escape(linha.chave)}"] [name="valor"]`)?.focus()
}

// ---------------- salvar sozinho

function agendarSalvarLoteSal(espera = 700) {
    if (estadoLoteSal.leitura) { estadoLoteSal.pendente = false; return }
    estadoLoteSal.pendente = true
    estadoLoteSal.erro = null
    escreverStatusLoteSal()
    clearTimeout(estadoLoteSal.timer)
    estadoLoteSal.timer = setTimeout(() => salvarLoteSal(), espera)
}

// Uma gravação por vez; o que mudar durante a gravação vai na seguinte.
async function salvarLoteSal() {
    const e = estadoLoteSal
    clearTimeout(e.timer)
    if (e.salvando) { await e.salvando.catch(() => { }); if (!e.pendente) return }
    e.pendente = false
    const corpo = {
        tipo: e.tipo, id: e.id, versao: e.versao, titulo: e.titulo, competencia: e.competencia,
        cabecalho: e.cabecalho, itens: e.itens
    }
    e.salvando = apiFin('salarios/salvar', corpo)
    escreverStatusLoteSal()
    try {
        const r = await e.salvando
        e.id = r.id
        e.versao = r.versao
        e.salvoEm = new Date()
        if (r.situacao === 'LANCADO' && !e.emEdicao) {
            e.emEdicao = true
            const raiz = document.querySelector('[data-lote-sal]')
            if (raiz) desenharLoteSal()
        }
    } catch (err) {
        e.erro = err.message
        e.pendente = true
        if (err.status === 409) popup({ mensagem: escFin(err.message) })
    } finally {
        e.salvando = null
        escreverStatusLoteSal()
        desenharPainelLoteSal() // lote novo ganhou id: libera Copiar/Excluir
        if (e.pendente && !e.erro) agendarSalvarLoteSal()
    }
}

async function garantirSalvoLoteSal() {
    if (estadoLoteSal.pendente || estadoLoteSal.salvando) await salvarLoteSal()
    if (estadoLoteSal.salvando) await estadoLoteSal.salvando.catch(() => { })
    if (estadoLoteSal.erro) throw new Error(estadoLoteSal.erro)
}

// ---------------- ações

async function lancarLoteSal() {
    const e = estadoLoteSal
    const m = marcadasSal()
    const total = m.reduce((a, i) => a + Number(i.valor), 0)
    const semVenc = m.filter(i => !i.vencimento && !e.cabecalho.vencimento).length
    if (semVenc) return popup({ mensagem: 'Informe o vencimento do lote (ou de cada linha).' })
    const aplicar = e.situacao === 'LANCADO'
    const ok = await confirmarPopup({
        titulo: aplicar ? 'Aplicar alterações' : 'Lançar o lote',
        mensagem: aplicar
            ? `As faturas do lote vão ficar iguais à lista: ${m.length} linhas, total ${dinheiro(total)}. Faturas de linhas tiradas são canceladas.`
            : `Lançar ${m.length} fatura${m.length === 1 ? '' : 's'} a pagar, total ${dinheiro(total)}, vencendo em ${dataFin(e.cabecalho.vencimento)}${m.some(i => i.vencimento) ? ' (algumas com data própria)' : ''}?`,
        textoConfirmar: aplicar ? 'Aplicar' : 'Lançar'
    })
    if (!ok) return
    overlayAguarde()
    try {
        await garantirSalvoLoteSal()
        const r = await apiFin('salarios/lancar', { id: e.id })
        removerOverlay()
        await recarregarLoteSal()
        // Já pagas e diferentes da lista: ficaram como estavam (o resto foi aplicado); fica na tela até fechar.
        const mantidas = Array.isArray(r.mantidas) ? r.mantidas : []
        popup({
            ...(mantidas.length ? {} : { imagem: 'imagens/concluido.png', tempo: 5 }),
            mensagem: `${r.criadas ? `${r.criadas} fatura(s) criada(s). ` : ''}${r.alteradas ? `${r.alteradas} conferida(s)/atualizada(s). ` : ''}${r.canceladas ? `${r.canceladas} cancelada(s).` : ''}`
                + (mantidas.length ? `<br><br><b>Não mudaram (já pagas):</b><ul>${mantidas.map(m => `<li>${escFin(m)}</li>`).join('')}</ul>Para mudar, desfaça o pagamento na fatura e aplique de novo.` : '')
        })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function recarregarLoteSal() {
    const r = await apiFin('salarios/lote', { id: estadoLoteSal.id })
    const l = r.lote
    const fonte = l.situacao === 'LANCADO' && l.edicao ? l.edicao : l
    Object.assign(estadoLoteSal, {
        leitura: Boolean(r.somente_leitura),
        versao: r.versao, situacao: l.situacao, emEdicao: Boolean(l.edicao), faturas: r.faturas || {},
        titulo: fonte.titulo || l.titulo, competencia: fonte.competencia || l.competencia,
        cabecalho: { ...(fonte.cabecalho || {}) }, itens: (fonte.itens || []).map(i => ({ ...i })), pendente: false, erro: null
    })
    desenharLoteSal()
}

async function descartarLoteSal() {
    if (!await confirmarPopup({ titulo: 'Descartar alterações', mensagem: 'O lote volta a ficar igual às faturas lançadas.', textoConfirmar: 'Descartar' })) return
    overlayAguarde()
    try {
        clearTimeout(estadoLoteSal.timer)
        estadoLoteSal.pendente = false
        if (estadoLoteSal.salvando) await estadoLoteSal.salvando.catch(() => { })
        await apiFin('salarios/descartar', { id: estadoLoteSal.id })
        removerOverlay()
        await recarregarLoteSal()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function desfazerLoteSal() {
    const motivo = await pedirTextoPopup({
        titulo: 'Desfazer o lançamento',
        mensagem: 'Todas as faturas do lote são canceladas e ele volta a ser rascunho (com as pessoas e valores de agora). Só dá se nenhuma tiver pagamento. Motivo:',
        minimo: 5, maximo: 250, textoConfirmar: 'Desfazer'
    })
    if (!motivo) return
    overlayAguarde()
    try {
        await garantirSalvoLoteSal()
        const r = await apiFin('salarios/desfazer', { id: estadoLoteSal.id, motivo })
        removerOverlay()
        await recarregarLoteSal()
        popup({ mensagem: `${r.canceladas} fatura(s) cancelada(s). O lote voltou a ser rascunho.` })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function excluirLoteSal() {
    if (!await confirmarPopup({ titulo: 'Excluir rascunho', mensagem: 'O rascunho some da lista de lotes. Nenhuma fatura é afetada.', textoConfirmar: 'Excluir' })) return
    overlayAguarde()
    try {
        clearTimeout(estadoLoteSal.timer)
        estadoLoteSal.pendente = false
        if (estadoLoteSal.salvando) await estadoLoteSal.salvando.catch(() => { })
        await apiFin('salarios/excluir', { id: estadoLoteSal.id })
        removerOverlay()
        telaLotesSalarios(estadoLoteSal.tipo)
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------- rateio por departamento (26/11/2026; gcs SCRIPTS/financeiro_rateio_pessoal.js)
// Cada linha vai para a fatura com um rateio, nesta ordem (a mesma do servidor):
//   Manual    feito só nesta linha (rateio_modo MANUAL; linha antiga com "departamento" conta como manual);
//   Fixo      memorizado para a pessoa (escritório): vale para todos os lotes dela e os lançados acompanham;
//   Automático pelos chamados: dias de cada técnico em cada chamado no mês da competência (pagamento de
//             dezembro = trabalhado em novembro). Chamado sem ORC vai para o setor da pessoa no RH.
//   Sem rateio sem chamado no mês e sem fixo (nada é obrigatório).
// Lote lançado: o servidor atualiza o rateio das faturas Automático/Fixo a cada 30 min, conforme as correções mudam.

const ROTULO_RATEIO_SAL = { MANUAL: 'Manual', FIXO: 'Fixo', AUTO: 'Automático', NENHUM: 'Sem rateio' }

async function carregarRateiosLoteSal() {
    const e = estadoLoteSal
    const ids = [...new Set(e.itens.map(i => String(i.cliente_id || '')).filter(Boolean))]
    if (!e.competencia || !ids.length) return
    const competencia = e.competencia
    try {
        const r = await apiFin('salarios/rateios', { tipo: e.tipo, competencia, cliente_ids: ids })
        if (estadoLoteSal.competencia !== competencia) return
        e.rateios = { competencia, automaticos: r.automaticos || {}, fixos: r.fixos || {} }
        redesenharRateiosLoteSal()
    } catch (err) {
        console.error('[lote] rateios', err)
    }
}

function redesenharRateiosLoteSal() {
    document.querySelectorAll('[data-linhas-lote] tr[data-chave]').forEach(tr => {
        const i = itemSal(tr.dataset.chave)
        const td = tr.querySelector('[data-rateio-celula]')
        if (i && td) td.innerHTML = celulaRateioSal(i)
    })
}

const listaRateioSal = v => (Array.isArray(v) ? v : []).filter(x => x && x.departamento).map(x => ({ departamento: x.departamento, percentual: Number(x.percentual) || 0 }))

function rateioLinhaSal(i) {
    if (i.rateio_modo === 'MANUAL') return { origem: 'MANUAL', rateio: listaRateioSal(i.rateio) }
    if (!i.rateio_modo && i.departamento) return { origem: 'MANUAL', rateio: [{ departamento: i.departamento, percentual: 100 }] }
    const id = String(i.cliente_id || '')
    const fixo = estadoLoteSal.rateios.fixos[id]
    if (fixo && listaRateioSal(fixo.rateio).length) return { origem: 'FIXO', rateio: listaRateioSal(fixo.rateio) }
    const auto = estadoLoteSal.rateios.automaticos[id]
    if (auto?.rateio?.length) return { origem: 'AUTO', rateio: auto.rateio, auto }
    return { origem: 'NENHUM', rateio: [] }
}

function celulaRateioSal(i) {
    const r = rateioLinhaSal(i)
    const pct = v => Number(v).toLocaleString('pt-BR')
    const resumo = !r.rateio.length ? '—'
        : r.rateio.length === 1 ? r.rateio[0].departamento
            : `${r.rateio[0].departamento} ${pct(r.rateio[0].percentual)}% + ${r.rateio.length - 1}`
    const dica = r.rateio.map(x => `${x.departamento}: ${pct(x.percentual)}%`).join('\n') || 'Sem rateio: a fatura fica sem departamento'
    return `<button type="button" class="cx-rateio-chip cx-rateio-${r.origem.toLowerCase()}" title="${escFin(`${ROTULO_RATEIO_SAL[r.origem]}\n${dica}\nClique para ver ou mudar`)}"
        onclick="abrirRateioLoteSal('${escFin(i.chave)}')"><small>${ROTULO_RATEIO_SAL[r.origem]}</small>${escFin(resumo)}</button>`
}

function abrirRateioLoteSal(chave) {
    const i = itemSal(chave)
    if (!i || estadoLoteSal.leitura) return
    const e = estadoLoteSal
    const r = rateioLinhaSal(i)
    const id = String(i.cliente_id || '')
    const fixo = e.rateios.fixos[id]
    const auto = e.rateios.automaticos[id]
    const n = v => Number(v || 0).toLocaleString('pt-BR')
    const explica = {
        MANUAL: 'Feito à mão só nesta linha.',
        FIXO: `Fixo da pessoa${fixo?.atualizado_por ? ` (por ${fixo.atualizado_por})` : ''}: vale para todos os lotes dela.`,
        AUTO: `Pelos chamados de ${mesSal(e.competencia)}: ${n(auto?.dias)} dia(s) útil(eis) em ${auto?.chamados || 0} departamento(s)${auto?.sem_orc ? `; ${n(auto.sem_orc)} dia(s) em chamado sem ORC foram para ${auto.setor_sem_orc}` : ''}. Atualiza sozinho conforme as correções.`,
        NENHUM: `Sem chamado em ${mesSal(e.competencia)} e sem rateio fixo: a fatura fica sem departamento.`
    }[r.origem]
    popup({
        titulo: `Rateio · ${i.nome || 'linha'}`,
        linhas: [
            { elemento: `<div class="cx-rateio-explica"><b>${ROTULO_RATEIO_SAL[r.origem]}</b> — ${escFin(explica)}${pagaSal(i) ? '<br><small>Fatura já paga: só o rateio muda.</small>' : ''}</div>` },
            { elemento: `<div data-rateio-lote>${editorRateioFin(e.op.departamentos || [], r.rateio, { total: Number(i.valor) || 0 })}</div>` },
            { elemento: '<small>"Só nesta linha" vale para este lote. "Memorizar para a pessoa" vale para todos os lotes dela (gente do escritório) e os já lançados acompanham.</small>' }
        ],
        botoes: [
            { texto: 'Só nesta linha', img: 'concluido', funcao: `salvarRateioLoteSal(this, '${escFin(chave)}', 'MANUAL')` },
            ...(id && !e.escopo?.limitado ? [{ texto: 'Memorizar para a pessoa', img: 'salvo', funcao: `salvarRateioLoteSal(this, '${escFin(chave)}', 'FIXO')` }] : []),
            ...(r.origem === 'MANUAL' ? [{ texto: 'Voltar ao automático', img: 'atualizar', funcao: `salvarRateioLoteSal(this, '${escFin(chave)}', 'AUTO')` }] : []),
            ...(fixo && !e.escopo?.limitado ? [{ texto: 'Esquecer o fixo', img: 'cancel', funcao: `salvarRateioLoteSal(this, '${escFin(chave)}', 'ESQUECER')` }] : [])
        ]
    })
    const bloco = document.querySelector('[data-rateio-lote] [data-rateio]')
    if (bloco && typeof somarRateioFin === 'function') somarRateioFin(bloco)
}

async function salvarRateioLoteSal(botao, chave, modo) {
    const i = itemSal(chave)
    const janela = botao.closest('.popup')
    if (!i) return removerPopup(janela?.id)
    const e = estadoLoteSal
    const id = String(i.cliente_id || '')
    let rateio = []
    if (modo === 'MANUAL' || modo === 'FIXO') {
        rateio = lerRateioFin(janela.querySelector('[data-rateio-lote]'))
        const soma = rateio.reduce((s, x) => s + Number(x.percentual), 0)
        if (rateio.length > 1 && Math.abs(soma - 100) > 0.01)
            return popup({ mensagem: `O rateio soma ${soma.toLocaleString('pt-BR')}%: tem que dar 100%.` })
        if (rateio.length === 1) rateio[0].percentual = 100
        if (modo === 'FIXO' && !rateio.length) return popup({ mensagem: 'Escolha ao menos um departamento para memorizar.' })
    }
    try {
        if (modo === 'FIXO' || modo === 'ESQUECER') {
            overlayAguarde()
            const r = await apiFin('salarios/rateio-fixo', { tipo: e.tipo, cliente_id: id, rateio: modo === 'FIXO' ? rateio : [] })
            if (modo === 'FIXO') e.rateios.fixos[id] = { rateio: r.rateio, atualizado_por: acesso?.usuario || null }
            else delete e.rateios.fixos[id]
            removerOverlay()
            // Fixo vale para a pessoa: as linhas dela neste lote seguem o fixo (sai o manual).
            e.itens.filter(x => String(x.cliente_id || '') === id).forEach(x => Object.assign(x, { rateio_modo: null, rateio: [], departamento: null }))
        } else if (modo === 'MANUAL') {
            Object.assign(i, { rateio_modo: 'MANUAL', rateio, departamento: null })
        } else {
            Object.assign(i, { rateio_modo: 'AUTO', rateio: [], departamento: null })
        }
    } catch (err) {
        removerOverlay()
        return popup({ mensagem: mensagemErroEst(err) })
    }
    removerPopup(janela?.id)
    redesenharRateiosLoteSal()
    agendarSalvarLoteSal()
}

// Barra do lote: tira o manual das linhas marcadas (voltam ao fixo da pessoa ou ao automático).
async function rateioAutomaticoLoteSal() {
    const manuais = estadoLoteSal.itens.filter(i => i.incluir && rateioLinhaSal(i).origem === 'MANUAL')
    if (manuais.length && !await confirmarPopup({
        titulo: 'Rateio automático',
        mensagem: `${manuais.length} linha(s) marcada(s) têm rateio feito à mão. Elas voltam ao fixo da pessoa ou ao automático pelos chamados de ${mesSal(estadoLoteSal.competencia)}.`,
        textoConfirmar: 'Usar o automático'
    })) return
    manuais.forEach(i => Object.assign(i, { rateio_modo: 'AUTO', rateio: [], departamento: null }))
    await carregarRateiosLoteSal()
    redesenharRateiosLoteSal()
    agendarSalvarLoteSal()
    const r = estadoLoteSal.itens.filter(i => i.incluir).map(rateioLinhaSal)
    popup({ mensagem: `Rateio: ${r.filter(x => x.origem === 'AUTO').length} pelos chamados, ${r.filter(x => x.origem === 'FIXO').length} fixo(s), ${r.filter(x => x.origem === 'MANUAL').length} à mão, ${r.filter(x => x.origem === 'NENHUM').length} sem rateio (sem chamado no mês).` })
}
