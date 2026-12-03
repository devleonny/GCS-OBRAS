// ================================================================ RELATÓRIOS (ocorrências, correções, peças)
// Layout das NF-e/NFS-e emitidas e das contas a pagar/receber (css/financeiro.css, .fin-tela): tela inteira,
// funil/arrastar/recolher colunas (js/tabelas-cabecalho.js), tabela na altura da tela e paginação no rodapé.
// 03/12/2026: sem o "+" dos detalhes; bandeja da direita (como a da Logística) com as ferramentas de Excel no
// topo e indicadores com os filtros da tabela (clique num item filtra a coluna dele).

const POR_PAGINA_REL_OC = 50

const RELATORIOS_OC = {
    relatorioOcorrencias: {
        titulo: 'Relatório de Ocorrências',
        base: 'vw_dados_ocorrencias',
        body: 'bodyRelatorioOcorrencias',
        criarLinha: 'criarLinhaRelatorio',
        detalhes: false,
        excel: 'baixarExcelRelatorioOcorrencias',
        acessoExcel: 'ocorrencias.relatorio.excel',
        aposCarregar: 'aposCarregarRelOcorrencias',
        unidade: ['ocorrência', 'ocorrências'],
        // Indicadores da bandeja: chave = a da coluna (o clique filtra ela); lista = campo com vários valores.
        indicadores: [
            { titulo: 'Por status', chave: 'snapshots.nomesStatus', lista: true, etiqueta: true },
            { titulo: 'Por empresa', chave: 'empresa', interno: true },
            { titulo: 'Por estado', chave: 'cliente.estado' },
            { titulo: 'Por serviço', chave: 'servico' },
            { titulo: 'Por prioridade', chave: 'prioridade_nivel', prioridade: true }
        ],
        colunas: {
            'Empresa': { chave: 'empresa' },
            'Chamado': { chave: 'id' },
            'Status': { chave: 'snapshots.nomesStatus' },
            'Data da Abertura': { chave: 'data_registro', tipoPesquisa: 'data' },
            'Data do Agendamento': { chave: 'snapshots.ultimaCorrecao.*.dtCorrecao', tipoPesquisa: 'data' },
            'Solicitante': { chave: 'usuario' },
            'Executores': { chave: 'snapshots.executores' },
            'Tipo Correção': { chave: 'snapshots.ultimaCorrecao.*.nome' },
            'Loja': { chave: 'cliente.nome' },
            'Cidade': { chave: 'cliente.cidade' },
            'Estado': { chave: 'cliente.estado' },
            // Serviço, Sistemas (tags de sistema) e a prioridade 1 a 5 no lugar de Tipo, Sistema e Prioridade antigos
            // (gcs migrations/classificacao-antiga.sql; os antigos ficam em chamados_classificacao_antiga).
            'Serviço': { chave: 'servico' },
            'Sistemas': { chave: 'sistemas' },
            'Prioridade': { chave: 'prioridade_nivel', tipoPesquisa: 'valor' }
        }
    },
    relatorioCorrecoes: {
        titulo: 'Relatório de Correções',
        base: 'mvw_relatorio_correcoes',
        body: 'bodyCorrecoes',
        criarLinha: 'criarLinhasCorrecoes',
        detalhes: false,
        excel: 'baixarExcelRelatorioCorrecoes',
        acessoExcel: 'ocorrencias.relatorio_correcoes.excel',
        aposCarregar: 'aposCarregarRelCorrecoes',
        unidade: ['correção', 'correções'],
        indicadores: [
            { titulo: 'Por tipo de correção', chave: 'Tipo Correção', etiqueta: true },
            { titulo: 'Por empresa', chave: 'empresa', interno: true },
            { titulo: 'Por técnico', chave: 'Técnico', separador: ',' },
            { titulo: 'Por estado', chave: 'Estado' }
        ],
        colunas: {
            'Empresa': { chave: 'empresa' },
            'Chamado': { chave: 'Chamado' },
            'Tipo Correção': { chave: 'Tipo Correção' },
            'Data Registro': { chave: 'Data Registro', tipoPesquisa: 'data' },
            'Solicitante': { chave: 'Solicitante' },
            'Executor': { chave: 'Executor' },
            'Técnico': { chave: 'Técnico' },
            'Loja': { chave: 'Loja' },
            'Cidade': { chave: 'Cidade' },
            'Estado': { chave: 'Estado' },
            'Serviço': { chave: 'Serviço' },
            'Sistemas': { chave: 'Sistemas' },
            'Prioridade': { chave: 'Prioridade' }
        }
    },
    relatorioPecas: {
        titulo: 'Relatório de Peças',
        base: 'mvw_relatorio_pecas',
        body: 'bodyPecas',
        criarLinha: 'criarLinhasPecas',
        detalhes: false,
        excel: 'baixarExcelRelatorioPecas',
        acessoExcel: 'ocorrencias.relatorio_pecas.excel',
        aposCarregar: 'aposCarregarRelPecas',
        unidade: ['peça', 'peças'],
        soma: { titulo: 'Quantidade de peças', chave: 'Quantidade' },
        indicadores: [
            { titulo: 'Por origem', chave: 'Origem' },
            { titulo: 'Por empresa', chave: 'empresa', interno: true },
            { titulo: 'Por fabricante', chave: 'Fabricante' },
            { titulo: 'Por técnico', chave: 'Técnico', separador: ',' }
        ],
        colunas: {
            'Chamado': { chave: 'Chamado' },
            'Empresa': { chave: 'empresa' },
            'Loja': { chave: 'Loja' },
            'Técnico': { chave: 'Técnico' },
            'Data Correção': { chave: 'Data Correção', tipoPesquisa: 'data' },
            'Origem': { chave: 'Origem' },
            'Série': { chave: 'Série' },
            'Descrição': { chave: 'Descrição' },
            'Unidade': { chave: 'Unidade' },
            'Quantidade': { chave: 'Quantidade' },
            'Modelo': { chave: 'Modelo' },
            'Fabricante': { chave: 'Fabricante' }
        }
    }
}

function telaRelatorio() { return telaRelatorioOc('relatorioOcorrencias') }
function telaRelatorioCorrecoes() { return telaRelatorioOc('relatorioCorrecoes') }
function telaRelatorioPecas() { return telaRelatorioOc('relatorioPecas') }

// funcaoAdicional do modTab chama sem argumentos: uma para cada relatório.
function aposCarregarRelOcorrencias() { return aposCarregarRelOc('relatorioOcorrencias') }
function aposCarregarRelCorrecoes() { return aposCarregarRelOc('relatorioCorrecoes') }
function aposCarregarRelPecas() { return aposCarregarRelOc('relatorioPecas') }

async function telaRelatorioOc(pag) {
    const rel = RELATORIOS_OC[pag]
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    if (window.matchMedia?.('(max-width: 800px)').matches) painelRelOc.aberto = false
    const aberto = painelRelOc.aberto !== false
    delete painelRelOc.totais[pag]
    if (painelRelOc.assinatura) delete painelRelOc.assinatura[pag]
    tela.innerHTML = `
        <div class="fin-tela rel-oc-tela">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>${rel.titulo}</h2>
                </header>
                <div class="fin-corpo${aberto ? '' : ' recolhido'}" data-corpo-rel-oc>
                    <div class="fin-tabela-area" data-tabela-rel-oc></div>
                    <div class="fin-lateral">
                        <button type="button" class="fin-recolher" onclick="alternarPainelRelOc()" aria-expanded="${aberto}"
                            title="${aberto ? 'Recolher' : 'Mostrar'} o painel">${iconeRelOc('seta')}</button>
                        <aside class="fin-painel rel-oc-bandeja" data-painel-rel-oc="${pag}">${bandejaRelOc(pag)}</aside>
                    </div>
                </div>
            </section>
        </div>`

    const area = tela.querySelector('[data-tabela-rel-oc]')
    try {
        delete controles[pag]
        area.innerHTML = await modTab({
            colunas: { '': {}, ...rel.colunas },
            base: rel.base,
            pag,
            body: rel.body,
            criarLinha: rel.criarLinha,
            detalhes: rel.detalhes,
            caber: true,
            limite: POR_PAGINA_REL_OC,
            funcaoAdicional: [rel.aposCarregar]
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', `<div class="fin-aviso-selecao" data-aviso-rel-oc="${pag}" hidden></div>`)
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', `<div class="fin-rodape" data-rodape-rel-oc="${pag}"></div>`)
        removerOverlay()
        await paginacao(pag)
    } catch (err) {
        console.error(err)
        removerOverlay()
        popup({ mensagem: `Falha ao abrir o relatório: ${escaparAtributo(err.message)}` })
    }
}

async function aposCarregarRelOc(pag) {
    const ctrl = controles[pag]
    const tabela = document.getElementById(ctrl?.body)?.closest('table')
    if (!tabela) return
    // Linha de enchimento: a tabela ocupa a altura da tela mesmo com poucas linhas (a sobra fica nela).
    if (!tabela.querySelector(':scope > tbody.fin-enchimento')) {
        const n = tabela.querySelector(':scope > thead > tr')?.children.length || 1
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${n}"></td></tr>`
        tabela.appendChild(enchimento)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela(pag, { prefKey: pag })
    // Caixinha "marcar todos desta página" no título da 1ª coluna; a linha de filtro dela fica vazia.
    const thMarcar = tabela.querySelector(':scope > thead > tr:first-child > th:first-child')
    if (thMarcar && !thMarcar.querySelector('[data-marcar-todos-rel-oc]')) {
        thMarcar.classList.add('fin-col-marcar')
        thMarcar.innerHTML = `<input type="checkbox" class="fin-marcar" data-marcar-todos-rel-oc title="Marcar todos desta página" aria-label="Marcar todos desta página" onclick="event.stopPropagation(); marcarTodosRelOc('${pag}', this)">`
    }
    const filtroMarcar = tabela.querySelector(':scope > thead > tr:nth-child(2) > th:first-child')
    if (filtroMarcar) filtroMarcar.innerHTML = ''
    desenharRodapeRelOc(pag)
    desenharSelecaoRelOc(pag)
    indicadoresRelOc(pag)
}

// ---------------------------------------------------------------- marcar linhas (03/12/2026)
// Seleção guardada entre páginas e filtros (modelo das Clientes/Notas recebidas): marcar a página inteira mostra
// o aviso "selecionar todos os N deste filtro". Com algo marcado, o Excel da bandeja baixa só os marcados.
const selecaoRelOc = {}
const marcadosRelOc = pag => (selecaoRelOc[pag] ??= new Set())

function tdMarcarRelOc(pag, id) {
    if (id == null || id === '') return '<td class="fin-col-marcar"></td>'
    const v = escaparAtributo(String(id))
    return `<td class="fin-col-marcar"><input type="checkbox" class="fin-marcar" data-marcar-rel-oc value="${v}" ${marcadosRelOc(pag).has(String(id)) ? 'checked' : ''}
        onclick="event.stopPropagation(); marcarRelOc('${pag}', this)" aria-label="Marcar linha"></td>`
}

const caixasRelOc = pag => [...(document.getElementById(controles[pag]?.body)?.querySelectorAll('[data-marcar-rel-oc]') || [])]

function marcarRelOc(pag, caixa) {
    if (caixa.checked) marcadosRelOc(pag).add(String(caixa.value))
    else marcadosRelOc(pag).delete(String(caixa.value))
    desenharSelecaoRelOc(pag)
}

function marcarTodosRelOc(pag, caixa) {
    for (const c of caixasRelOc(pag)) {
        c.checked = caixa.checked
        if (caixa.checked) marcadosRelOc(pag).add(String(c.value))
        else marcadosRelOc(pag).delete(String(c.value))
    }
    desenharSelecaoRelOc(pag)
}

function limparSelecaoRelOc(pag) {
    marcadosRelOc(pag).clear()
    caixasRelOc(pag).forEach(c => { c.checked = false })
    desenharSelecaoRelOc(pag)
}

async function selecionarTodosFiltroRelOc(pag) {
    overlayAguarde()
    try {
        const linhas = await buscarTodosRelOc(pag, filtrosTabelaRelOc(pag))
        linhas.forEach(d => { if (d?.id != null) marcadosRelOc(pag).add(String(d.id)) })
        caixasRelOc(pag).forEach(c => { c.checked = marcadosRelOc(pag).has(String(c.value)) })
        desenharSelecaoRelOc(pag)
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao marcar as linhas do filtro: ${escaparAtributo(err.message || '')}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoRelOc(pag) {
    const pagina = caixasRelOc(pag)
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todas = document.querySelector('[data-marcar-todos-rel-oc]')
    if (todas) {
        todas.checked = paginaToda
        todas.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    // Botão do Excel acompanha: com marcados, baixa só eles.
    const botao = document.querySelector('[data-excel-rel-oc] span')
    const n = marcadosRelOc(pag).size
    const [um, varios] = RELATORIOS_OC[pag].unidade
    const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? um : varios}`
    if (botao) botao.textContent = n ? `Excel dos marcados (${n.toLocaleString('pt-BR')})` : 'Excel do filtro'
    const aviso = document.querySelector(`[data-aviso-rel-oc="${pag}"]`)
    if (!aviso) return
    const total = Number(document.getElementById(`resultados_${pag}`)?.textContent) || 0
    const limpar = `<a href="#" onclick="event.preventDefault(); limparSelecaoRelOc('${pag}')">limpar a seleção</a>`
    aviso.hidden = !(n && paginaToda)
    aviso.innerHTML = aviso.hidden ? '' : n < total
        ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodosFiltroRelOc('${pag}')">selecionar todos os ${plural(total)} deste filtro</a>`
        : `Você selecionou ${n === total ? 'todos os ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
}

const filtrosTabelaRelOc = pag => combinarFiltros(controles[pag]?.filtros, controles[pag]?.filtrosFixos) || {}

// Busca paginada (2000 por vez) com os filtros dados.
async function buscarTodosRelOc(pag, filtros) {
    const ctrl = controles[pag]
    const linhas = []
    let pagina = 1, paginas = 1
    do {
        const r = await pesquisarDB({ base: RELATORIOS_OC[pag].base, filtros, ...(ctrl?.ordenar ? { ordenar: ctrl.ordenar } : {}), pagina, limite: 2000 })
        linhas.push(...(r?.resultados || []))
        paginas = Number(r?.paginas) || 1
        pagina++
    } while (pagina <= paginas && pagina <= 50)
    return linhas
}

// ---------------------------------------------------------------- bandeja (Excel + indicadores)
const painelRelOc = { aberto: true, totais: {}, vez: {} }
const iconeRelOc = nome => typeof iconeFin === 'function' ? iconeFin(nome) : ''
const MAX_ITENS_IND_REL = 6

function alternarPainelRelOc() {
    const corpo = document.querySelector('[data-corpo-rel-oc]')
    if (!corpo) return
    painelRelOc.aberto = corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !painelRelOc.aberto)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(painelRelOc.aberto))
    if (botao) botao.title = `${painelRelOc.aberto ? 'Recolher' : 'Mostrar'} o painel`
}

// "Por empresa" só para quem vê mais de uma (o cliente vê só a dele).
const indicadoresDoRel = rel => (rel.indicadores || []).filter(i => !i.interno || acesso?.permissao !== 'cliente')

function rotuloIndicadorRelOc(ind, valor) {
    if (valor === 'EM BRANCO') return '<i>em branco</i>'
    if (ind.prioridade && typeof etiquetaPrioridade === 'function') return etiquetaPrioridade(Number(valor))
    if (ind.etiqueta && typeof formatacaoTipoCorrecao === 'function') return formatacaoTipoCorrecao(escaparAtributo(valor))
    return escaparAtributo(valor)
}

function bandejaRelOc(pag) {
    const rel = RELATORIOS_OC[pag]
    const t = painelRelOc.totais[pag]
    const [um, varios] = rel.unidade
    const excel = pode(rel.acessoExcel) ? `
        <div class="rel-ind-secao">Excel</div>
        <button type="button" class="fin-acao" data-excel-rel-oc onclick="excelFiltroRelOc('${pag}')" title="Baixa os marcados ou, sem nada marcado, o que está filtrado na tabela (escolhendo as colunas)">${iconeRelOc('filtro')}<span>${marcadosRelOc(pag).size ? `Excel dos marcados (${marcadosRelOc(pag).size.toLocaleString('pt-BR')})` : 'Excel do filtro'}</span></button>
        <button type="button" class="fin-acao" onclick="${rel.excel}()" title="Baixa o relatório inteiro, sem os filtros da tabela">${iconeRelOc('excel')}<span>Excel completo</span></button>
        <hr>` : ''
    const grupos = indicadoresDoRel(rel).map(ind => {
        const itens = t?.grupos?.[ind.chave]
        if (!itens?.length || itens.every(([v]) => v === 'EM BRANCO')) return ''
        const ativo = filtroAtivoRelOc(pag, ind.chave)
        const mostrar = itens.slice(0, MAX_ITENS_IND_REL)
        // O filtrado aparece mesmo fora dos primeiros.
        if (ativo != null && !mostrar.some(([v]) => v === ativo)) {
            const item = itens.find(([v]) => v === ativo)
            if (item) mostrar.push(item)
        }
        const resto = itens.length - mostrar.length
        const botoes = mostrar.map(([valor, n]) => {
            const ligado = ativo === valor
            const acao = valor === 'EM BRANCO' ? 'disabled'
                : `onclick="filtrarIndicadorRelOc(this)" data-pag="${pag}" data-chave="${escaparAtributo(ind.chave)}" data-valor="${escaparAtributo(valor)}" data-lista="${ind.lista || ind.separador ? 1 : ''}"`
            const titulo = valor === 'EM BRANCO' ? '' : ligado ? 'Tirar este filtro' : `Filtrar a tabela por ${escaparAtributo(valor)}`
            return `<button type="button" class="rel-ind-item${ligado ? ' ativo' : ''}" ${acao} title="${titulo}"><span>${rotuloIndicadorRelOc(ind, valor)}</span><b>${n.toLocaleString('pt-BR')}</b></button>`
        }).join('')
        return `<div class="cf-info"><small>${ind.titulo}</small><div class="rel-ind-lista">${botoes}${resto > 0 ? `<small class="rel-ind-resto">+ ${resto} outro(s)</small>` : ''}</div></div>`
    }).join('')
    const qtd = t?.total
    return `
        ${excel}
        <div class="fin-painel-cabeca" title="Indicadores com os filtros da tabela">
            <span class="fin-avatar">#</span>
            <div class="fin-painel-texto"><b>Indicadores do filtro</b><small>${qtd == null ? 'Calculando…' : `${qtd.toLocaleString('pt-BR')} ${qtd === 1 ? um : varios}`}</small></div>
        </div>
        <div class="cf-infos rel-ind-extra">
            ${rel.soma ? `<div class="cf-info"><small>${rel.soma.titulo}</small><b>${t?.soma == null ? '…' : Number(t.soma).toLocaleString('pt-BR')}</b></div>` : ''}
            ${grupos}
        </div>`
}

// Valor que a bandeja pôs no filtro da coluna (para marcar o item ativo).
function filtroAtivoRelOc(pag, chave) {
    const f = controles[pag]?.filtros?.[chave]
    const regras = f?.regras || []
    return f?.origem === 'indicador' && regras.length === 1 ? String(regras[0].value) : null
}

// Contagem do servidor ({ todos, valor: n }) em pares ordenados. Campo-lista (status) vem como JSON
// '["A","B"]': cada valor conta uma vez por registro.
// Texto com vários nomes ("Ana, Beto"; separador): cada nome conta uma vez por registro.
function paresIndicadorRelOc(contagem, { lista, separador } = {}) {
    const soma = new Map()
    for (const [chave, n] of Object.entries(contagem || {})) {
        if (chave === 'todos') continue
        let valores = [chave]
        if (lista && chave.startsWith('[')) {
            try { valores = JSON.parse(chave).map(v => String(v ?? '').trim() || 'EM BRANCO') } catch { }
            if (!valores.length) valores = ['EM BRANCO']
        } else if (separador && chave !== 'EM BRANCO') {
            valores = chave.split(separador).map(v => v.trim()).filter(Boolean)
            if (!valores.length) valores = ['EM BRANCO']
        }
        for (const v of new Set(valores)) soma.set(v, (soma.get(v) || 0) + Number(n || 0))
    }
    return [...soma].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
}

async function indicadoresRelOc(pag) {
    const ctrl = controles[pag]
    const rel = RELATORIOS_OC[pag]
    const painel = () => document.querySelector(`[data-painel-rel-oc="${pag}"]`)
    if (!ctrl || !rel || !painel()) return
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
    // Troca de página não muda os indicadores: só recalcula quando o filtro muda.
    const assinatura = JSON.stringify(filtros)
    if (painelRelOc.totais[pag] && painelRelOc.assinatura?.[pag] === assinatura) return
    ;(painelRelOc.assinatura ??= {})[pag] = assinatura
    const vez = painelRelOc.vez[pag] = (painelRelOc.vez[pag] || 0) + 1
    const total = Number(document.getElementById(`resultados_${pag}`)?.textContent) || 0
    try {
        const inds = indicadoresDoRel(rel)
        const [soma, ...contagens] = await Promise.all([
            rel.soma ? contarPorCampo({ base: rel.base, path: rel.soma.chave, modo: 'soma', filtros }).catch(() => null) : null,
            ...inds.map(ind => contarPorCampo({ base: rel.base, path: ind.chave, filtros }).catch(() => null))
        ])
        if (vez !== painelRelOc.vez[pag]) return
        const grupos = {}
        inds.forEach((ind, i) => { grupos[ind.chave] = paresIndicadorRelOc(contagens[i], ind) })
        painelRelOc.totais[pag] = { total, soma: soma?.total ?? null, grupos }
    } catch (err) {
        console.error('[RELATÓRIO indicadores]', err)
        painelRelOc.totais[pag] = { total, grupos: {} }
    }
    if (painel()) painel().innerHTML = bandejaRelOc(pag)
}

// Clique num item: a coluna passa a filtrar só ele; de novo no mesmo tira o filtro.
async function filtrarIndicadorRelOc(botao) {
    const { pag, chave, valor, lista } = botao.dataset
    const ctrl = controles[pag]
    if (!ctrl) return
    ctrl.filtros ??= {}
    if (filtroAtivoRelOc(pag, chave) === valor) delete ctrl.filtros[chave]
    else ctrl.filtros[chave] = { modo: 'OR', origem: 'indicador', regras: [{ op: lista ? 'includes' : '=', value: valor }] }
    if (ctrl.filtrosMeta) delete ctrl.filtrosMeta[chave]
    ctrl.pagina = 1
    await paginacao(pag)
}

// Valor de uma chave de coluna ("a.b", "a.*.b") num registro, em texto para o Excel.
function valorChaveRelOc(registro, chave) {
    let atuais = [registro]
    for (const parte of String(chave).split('.')) {
        atuais = atuais.flatMap(v => {
            if (v == null || typeof v !== 'object') return []
            if (parte === '*') return Array.isArray(v) ? v : Object.values(v)
            return [v[parte]]
        })
    }
    const valores = atuais.flat(2).filter(v => v != null && String(v).trim() !== '')
    return [...new Set(valores.map(v => typeof v === 'object' ? JSON.stringify(v) : String(v)))].join(', ')
}

// Excel dos marcados ou, sem nada marcado, do que está filtrado na tabela; com a janela de colunas e layouts
// (js/excel_layout.js).
async function excelFiltroRelOc(pag) {
    const ctrl = controles[pag]
    const rel = RELATORIOS_OC[pag]
    if (!ctrl || !rel) return
    overlayAguarde()
    try {
        const marcados = [...marcadosRelOc(pag)]
        const linhas = []
        if (marcados.length) {
            // Em blocos de 500 ids (filtro OR).
            for (let i = 0; i < marcados.length; i += 500)
                linhas.push(...await buscarTodosRelOc(pag, { id: { modo: 'OR', regras: marcados.slice(i, i + 500).map(id => ({ op: '=', value: id })) } }))
        } else {
            linhas.push(...await buscarTodosRelOc(pag, filtrosTabelaRelOc(pag)))
        }
        const colunas = Object.entries(rel.colunas).map(([titulo, c]) => ({
            titulo,
            largura: c.tipoPesquisa === 'data' ? 14 : 22,
            centro: c.tipoPesquisa === 'data',
            valor: d => valorChaveRelOc(d, c.chave)
        }))
        const filtrosTexto = typeof descreverFiltrosFin === 'function'
            ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (relatório inteiro)')
            : ''
        const [um, varios] = rel.unidade
        await baixarExcelRelatorioGCS({
            titulo: rel.titulo,
            tela: rel.titulo,
            resumo: `${linhas.length.toLocaleString('pt-BR')} ${linhas.length === 1 ? um : varios}`,
            filtrosTexto: marcados.length ? `Linhas marcadas na tela: ${marcados.length.toLocaleString('pt-BR')}` : filtrosTexto ? `Filtros: ${filtrosTexto}` : '',
            linhas,
            colunas
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escaparAtributo(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function desenharRodapeRelOc(pag) {
    const alvo = document.querySelector(`[data-rodape-rel-oc="${pag}"]`)
    const ctrl = controles[pag]
    if (!alvo || !ctrl) return
    const [um, varios] = RELATORIOS_OC[pag].unidade
    const total = Number(document.getElementById(`resultados_${pag}`)?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_REL_OC + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_REL_OC)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaRelOc('${pag}', ${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} ${total === 1 ? um : varios}</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaRelOc('${pag}', this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaRelOc(pag, n) {
    const ctrl = controles[pag]
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeRelOc(pag)
    ctrl.pagina = pagina
    await paginacao(pag)
}

function textoRelatorioOcorrencia(valor) {
    return valor == null || String(valor).trim() === '' ? '—' : escaparAtributo(valor)
}

// Linha de no máximo uma altura: o que é longo vira "…" (texto completo no title e nos detalhes do "+").
const vazioRel = v => v == null || String(v).trim() === ''

function tdRel(valor, classe = '') {
    if (vazioRel(valor)) return `<td class="rel-vazio${classe ? ` ${classe}` : ''}">—</td>`
    const texto = escaparAtributo(valor)
    return `<td${classe ? ` class="${classe}"` : ''} title="${texto}">${texto}</td>`
}

// Lista (status, executores, datas): só o 1º item na linha e "+N" com o resto (todos aparecem nos detalhes).
function tdListaRel(itens = [], formatar = escaparAtributo, classe = '') {
    const lista = [...new Set(itens.filter(v => !vazioRel(v)).map(String))]
    if (!lista.length) return `<td class="rel-vazio${classe ? ` ${classe}` : ''}">—</td>`
    const resto = lista.length - 1
    return `<td class="${classe}" title="${escaparAtributo(lista.join(' · '))}">${formatar(lista[0])}${resto ? ` <small class="rel-mais">+${resto}</small>` : ''}</td>`
}

// Bloco "rótulo: valor" dos detalhes, com o texto inteiro (quebra linha à vontade).
function camposDetalheRel(campos) {
    const itens = campos
        .filter(([, valor]) => !vazioRel(Array.isArray(valor) ? valor.join('') : valor))
        .map(([rotulo, valor, html = false]) => `
            <div class="rel-detalhe-campo">
                <small>${rotulo}</small>
                <div>${html ? valor : escaparAtributo(Array.isArray(valor) ? valor.join(', ') : valor)}</div>
            </div>`)
        .join('')
    return itens ? `<div class="rel-detalhe-campos">${itens}</div>` : ''
}

async function criarLinhaRelatorio(ocorrencia) {

    const { id, snapshots, data_registro } = ocorrencia || {}
    const { nomesStatus, ultimaCorrecao } = snapshots || {}
    const { cliente, empresa, servico, sistemas, prioridade_nivel } = ocorrencia || {}
    const statusAtuais = [...new Set((Array.isArray(ultimaCorrecao) ? ultimaCorrecao : []).map(c => c?.nome).filter(Boolean))]

    const status = (Array.isArray(nomesStatus) ? nomesStatus : [nomesStatus])
        .filter(st => !vazioRel(st))
        .map(String)

    const executores = [...new Set(
        Object.values(ocorrencia?.correcoes || {})
            .flatMap(correcao => correcao?.executor)
            .filter(Boolean) // Remove valores nulos, indefinidos ou strings vazias
    )]

    const datasAgendadas = [...new Set((Array.isArray(ultimaCorrecao) ? ultimaCorrecao : [])
        .filter(corr => corr?.dtCorrecao)
        .map(corr => corr.dtCorrecao))]

    const etiqueta = st => formatacaoTipoCorrecao(escaparAtributo(st))

    const tds = `
        ${tdRel(empresa)}
        ${tdRel(id)}
        ${tdListaRel(status, etiqueta)}
        ${tdRel(data_registro)}
        ${tdListaRel(datasAgendadas)}
        ${tdRel(ocorrencia?.usuario, 'rel-curta')}
        ${tdListaRel(executores, escaparAtributo, 'rel-curta')}
        ${tdRel(statusAtuais.join(', '), 'rel-curta')}
        ${tdRel(cliente?.nome, 'rel-curta')}
        ${tdRel(cliente?.cidade, 'rel-curta')}
        ${tdRel(cliente?.estado)}
        ${tdRel(servico, 'rel-curta')}
        ${tdRel(sistemas, 'rel-curta')}
        <td>${(n => n ? (typeof etiquetaPrioridade === 'function' ? etiquetaPrioridade(Number(n)) : String(n)) : '')(prioridade_nivel)}</td>
    `

    const loja = [cliente?.nome, [cliente?.cidade, cliente?.estado].filter(Boolean).join('/')].filter(Boolean).join(' — ')
    const detalhes = camposDetalheRel([
        ['Status', status.map(etiqueta).join(' '), true],
        ['Agendamentos', datasAgendadas],
        ['Solicitante', ocorrencia?.usuario],
        ['Executores', executores],
        ['Serviço', servico],
        ['Loja', loja],
        ['Sistemas', sistemas]
    ]) + tabelaCorrecoesRelatorio(ocorrencia?.correcoes)

    return { linha: `<tr class="fin-linha">${tdMarcarRelOc('relatorioOcorrencias', id)}${tds}</tr>`, detalhes }

}

function tabelaCorrecoesRelatorio(correcoes = {}) {
    const registro = correcao => toTimestamp(String(correcao.data || '')
        .replace(/^(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:)/, '$1, $2')) ?? -Infinity
    const dataBR = valor => String(valor || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1')
    const lista = Object.values(correcoes || {})
        .filter(Boolean)
        .sort((a, b) => registro(b) - registro(a))
    const linhas = lista.map(correcao => {
        const executor = Array.isArray(correcao.executor) ? correcao.executor.filter(Boolean).join(', ') : correcao.executor
        const fotos = new Set([
            ...Object.keys(correcao.fotos || {}),
            ...Object.values(correcao.anexos || {})
                .map(anexo => anexo?.link)
                .filter(link => link && extensoes.includes(link.split('.').pop().toLowerCase()))
        ])
        const imagens = [...fotos].map(link => `<img src="${escaparAtributo(`${api}/uploads/${link}`)}" alt="Foto da correção" data-link="${escaparAtributo(link)}" onclick="ampliarImagem(this, this.dataset.link)">`).join('')
        return `<tr>
            <td>${textoRelatorioOcorrencia(correcao.data)}</td>
            <td>${textoRelatorioOcorrencia(correcao.tipoCorrecaoNome || correcao.nome)}</td>
            <td>${escaparAtributo(executor || 'Sem executor')}</td>
            <td>${textoRelatorioOcorrencia(dataBR(correcao.dtCorrecao))}</td>
            <td>${textoRelatorioOcorrencia(dataBR(correcao.dtCorrecaoFinal))}</td>
            <td class="relatorio-correcao-descricao">${correcao.descricao || '—'}</td>
            <td><div class="relatorio-correcao-fotos">${imagens || 'Sem imagens'}</div></td>
        </tr>`
    }).join('')
    return `<div class="relatorio-correcoes-detalhes">
        <strong>Correções (${lista.length})</strong>
        <div class="relatorio-correcoes-rolagem">
            <table class="tabela"><thead><tr>
                <th>Registro</th><th>Tipo de correção</th><th>Executores</th><th>Agendamento</th><th>Data limite</th><th>Descrição</th><th>Imagens</th>
            </tr></thead><tbody>${linhas || '<tr><td colspan="7">Nenhuma correção registrada.</td></tr>'}</tbody></table>
        </div>
    </div>`
}


async function abrirCorrecaoRelatorio(idOcorrencia) {

    overlayAguarde()

    const ocorrencia = await recuperarDado('dados_ocorrencias', idOcorrencia) || {}
    const correcoesOC = ocorrencia?.correcoes || {}
    const { cliente } = ocorrencia?.snapshots || {}
    const thead = ['Executor', 'Descrição', 'Imagens']
        .map(op => `<th>${op}</th>`)
        .join('')

    let linhas = ''
    for (let correcao of Object.values(correcoesOC)) {

        const { localizacao } = correcao || {}

        let registros = ''
        let imagens = ''

        // Fotos
        imagens = Object.entries(correcao?.fotos || {})
            .map(([link,]) => `<img name="foto" id="${link}" src="${api}/uploads/${link}" onclick="ampliarImagem(this, '${link}')">`)
            .join('')

        // Anexos
        imagens = Object.values(correcao?.anexos || {})
            .map(foto => {
                const link = foto.link
                const extensao = link.split('.').pop().toLowerCase()
                if (!extensoes.includes(extensao)) return ''
                return `<img name="foto" id="${link}" src="${api}/uploads/${link}" onclick="ampliarImagem(this, '${link}')">`
            })
            .join('')

        linhas += `
            <tr>
                <td>${correcao.executor}</td>
                <td style="width: 200px; text-align: left;">${correcao.descricao}</td>
                <td>
                    ${imagens !== '' ? `<div class="fotos" style="display: grid;">${imagens}</div>` : 'Sem Imagens'}
                </td>
            </tr>`
    }

    const elemento = `
        <div class="detalhes-correcao">

            <span style="font-size: 1.2rem;"><b>Dados da Loja</b></span>
            <hr>

            <div style="${horizontal}; justify-content: left; gap: 1rem;">
                <div style="${vertical}">
                    ${modelo('Loja', cliente?.nome || '...')}
                    ${modelo('Endereço', cliente?.bairro || '...')}
                </div>

                <div style="${vertical}">
                    ${modelo('Cidade', cliente?.cidade || '...')}
                    ${modelo('Cep', cliente?.cep || '...')}
                </div>
            </div>

            <span style="font-size: 1.2rem;"><b>Correções</b></span>
            <hr>

            <div class="blocoTabela" style="width: 100%;">
                <div class="painelBotoes"></div>
                <div class="recorteTabela">
                    <table class="tabela" style="width: max-content; min-width: 100%;">
                        <thead>${thead}</thead>
                        <tbody>${linhas}</tbody>
                    </table>
                </div>
                <div class="rodape-tabela"></div>
            </div>

        </div>
        `

    popup({ elemento, titulo: 'Correções' })
}

async function criarLinhasCorrecoes(correcao) {
    const d = correcao || {}
    const etiqueta = v => formatacaoTipoCorrecao(escaparAtributo(v))
    const tds = `
        ${tdRel(d.empresa)}
        ${tdRel(d['Chamado'])}
        ${tdListaRel([d['Tipo Correção']], etiqueta)}
        ${tdRel(d['Data Registro'])}
        ${tdRel(d['Solicitante'], 'rel-curta')}
        ${tdRel(d['Executor'], 'rel-curta')}
        ${tdRel(d['Técnico'], 'rel-curta')}
        ${tdRel(d['Loja'], 'rel-curta')}
        ${tdRel(d['Cidade'], 'rel-curta')}
        ${tdRel(d['Estado'])}
        ${tdRel(d['Serviço'], 'rel-curta')}
        ${tdRel(d['Sistemas'], 'rel-curta')}
        <td>${(n => n ? (typeof etiquetaPrioridade === 'function' ? etiquetaPrioridade(Number(n)) : String(n)) : '')(d['Prioridade'])}</td>
    `
    const loja = [d['Loja'], [d['Cidade'], d['Estado']].filter(Boolean).join('/')].filter(Boolean).join(' — ')
    const detalhes = camposDetalheRel([
        ['Tipo correção', vazioRel(d['Tipo Correção']) ? '' : etiqueta(d['Tipo Correção']), true],
        ['Solicitante', d['Solicitante']],
        ['Executor', d['Executor']],
        ['Técnico', d['Técnico']],
        ['Loja', loja],
        ['Serviço', d['Serviço']],
        ['Sistemas', d['Sistemas']]
    ]) + `<div class="rel-detalhe-texto"><small>Descrição</small><div>${d['Descrição'] || '—'}</div></div>`

    return { linha: `<tr class="fin-linha">${tdMarcarRelOc('relatorioCorrecoes', d.id)}${tds}</tr>`, detalhes }

}

async function criarLinhasPecas(equipamento) {
    const d = equipamento || {}
    const tds = `
        ${tdRel(d['Chamado'])}
        ${tdRel(d.empresa)}
        ${tdRel(d['Loja'], 'rel-curta')}
        ${tdRel(d['Técnico'], 'rel-curta')}
        ${tdRel(d['Data Correção'])}
        ${tdRel(d['Origem'], 'rel-curta')}
        ${tdRel(d['Série'], 'rel-curta')}
        ${tdRel(d['Descrição'], 'rel-curta')}
        ${tdRel(d['Unidade'])}
        ${tdRel(d['Quantidade'])}
        ${tdRel(d['Modelo'], 'rel-curta')}
        ${tdRel(d['Fabricante'], 'rel-curta')}
    `
    const detalhes = camposDetalheRel([
        ['Descrição', d['Descrição']],
        ['Loja', d['Loja']],
        ['Técnico', d['Técnico']],
        ['Origem', d['Origem']],
        ['Série', d['Série']],
        ['Modelo', d['Modelo']],
        ['Fabricante', d['Fabricante']],
        ['Quantidade', [d['Quantidade'], d['Unidade']].filter(v => !vazioRel(v)).join(' ')]
    ])

    return { linha: `<tr class="fin-linha">${tdMarcarRelOc('relatorioPecas', d.id)}${tds}</tr>`, detalhes: detalhes || 'Sem detalhes.' }

}

async function baixarExcelRelatorioOcorrencias() {

    overlayAguarde()

    const dados = {
        base: "vw_relatorio_ocorrencias",
        titulo: `Ocorrências_${agoraServidor()}`,
        formatacao: {
            datas: ["Data Registro", "Data da Abertura", "Data do Agendamento"]
        }
    }

    try {
        await baixarRelatorioExcel(dados)
    } catch (err) {
        popup({ mensagem: err.mensage || 'Falha ao gerar Excel' })
    } finally {
        removerOverlay()
    }
}

async function baixarExcelRelatorioCorrecoes() {

    overlayAguarde()
    const dados = {
        base: "mvw_relatorio_correcoes",
        titulo: `Correções_${agoraServidor()}`,
        formatacao: {
            datas: ['Data Registro', 'Data Agendamento', 'Data Limite']
        }
    }

    try {
        await baixarRelatorioExcel(dados)
    } catch (err) {
        popup({ mensagem: err.mensage || 'Falha ao gerar Excel' })
    } finally {
        removerOverlay()
    }
}

async function baixarExcelRelatorioPecas() {

    overlayAguarde()

    const dados = {
        base: "mvw_relatorio_pecas",
        titulo: `Peças_${agoraServidor()}`,
        formatacao: {
            datas: ['Data Correção']
        }
    }

    try {
        await baixarRelatorioExcel(dados)
    } catch (err) {
        popup({ mensagem: err.mensage || 'Falha ao gerar Excel' })
    } finally {
        removerOverlay()
    }

}
