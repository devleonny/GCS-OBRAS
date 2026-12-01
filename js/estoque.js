// Estoque (servidor: SCRIPTS/fiscal.js → rotasEstoque, SCRIPTS/fiscal/estoque.js).
// Locais por empresa (Matriz, Galpão... e "Divergências"). O saldo é a soma dos movimentos (entrada de nota,
// saída de nota emitida, inventário, ajuste, transferência); nada é apagado, corrige-se com estorno.
// - Saldos: vw_estoque_saldos_empresas (uma linha por item × empresa; o detalhe mostra por empresa e por local).
// - Locais: vw_estoque_locais / vw_estoque_saldos_locais; transferência só entre locais da mesma empresa
//   (entre empresas é nota fiscal: saída numa, entrada na outra).
// - Movimentações: vw_estoque_movimentos.
// - Inventário: por local; ao fechar, falta vai para "Divergências" da empresa e sobra entra como ajuste.

const escEst = valor => escaparAtributo(valor ?? '')
const qtdEst = v => v == null || v === '' ? '' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 4 })

async function apiEstoque(rota, corpo = {}) {
    return apiModuloFiscal(`estoque/${rota}`, corpo)
}

// Chamada às rotas /fiscal e /estoque (usada pelos dois módulos).
async function apiModuloFiscal(caminho, corpo = {}) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
    const resposta = await fetch(`${api}/${caminho}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    const retorno = await resposta.json().catch(() => ({}))
    if (!resposta.ok) {
        const erro = new Error(retorno.mensagem || retorno.erro || `Falha (${resposta.status})`)
        erro.erros = retorno.erros
        erro.status = resposta.status
        // Pendências do orçamento (fluxo-itens): SALDO_ABERTO / PROMESSA_PEDIDO e o saldo.
        erro.codigo = retorno.codigo
        erro.saldo = retorno.saldo
        throw erro
    }
    return retorno
}

function mensagemErroEst(err) {
    const lista = Array.isArray(err?.erros) && err.erros.length
        ? `<ul class="fis-lista-erros">${err.erros.map(e => `<li>${escEst(e)}</li>`).join('')}</ul>` : ''
    return `${escEst(err?.message || 'Falha')}${lista}`
}

const SITUACOES_ESTOQUE = {
    OK: '#15803d', 'ABAIXO DO MÍNIMO': '#d97706', ZERADO: '#64748b', NEGATIVO: '#b91c1c'
}
const TIPOS_MOVIMENTO = {
    ENTRADA: { cor: '#15803d', texto: 'Entrada' },
    SAIDA: { cor: '#b91c1c', texto: 'Saída' },
    AJUSTE: { cor: '#2563eb', texto: 'Ajuste' },
    INVENTARIO: { cor: '#7c3aed', texto: 'Inventário' },
    ESTORNO: { cor: '#64748b', texto: 'Estorno' },
    TRANSFERENCIA: { cor: '#0e7490', texto: 'Transferência' }
}
const ORIGENS_MOVIMENTO = { NF_ENTRADA: 'Nota recebida', NF_SAIDA: 'Nota emitida', INVENTARIO: 'Inventário', MANUAL: 'Ajuste manual', ESTORNO: 'Estorno', TRANSFERENCIA: 'Transferência', REQUISICAO: 'Requisição (uso e consumo)', MIGRACAO_ITEM: 'Saldo migrado (item excluído)', EXCLUSAO_ITEM: 'Baixa por exclusão do item' }

// Locais ativos (cache da sessão; recarregado ao criar/editar).
let locaisEstoqueCache = null
async function locaisEstoque(recarregar = false) {
    if (!locaisEstoqueCache || recarregar) locaisEstoqueCache = (await apiEstoque('locais')).locais
    return locaisEstoqueCache
}
const nomeLocalEst = l => `${l.app} · ${l.nome}${l.tipo === 'DIVERGENCIA' ? ' (diferenças)' : ''}${l.tipo === 'USO_CONSUMO' ? ' (requisições)' : ''}`
const opcoesLocaisEst = (locais, atual, filtro = () => true) => locais.filter(l => l.ativo && filtro(l))
    .map(l => `<option value="${escEst(l.id)}" ${l.id === atual ? 'selected' : ''}>${escEst(nomeLocalEst(l))}${l.padrao ? ' — padrão' : ''}</option>`).join('')

function etiquetaEst(texto, cor) {
    return `<span class="fis-etiqueta" style="--cor: ${cor || '#64748b'}">${escEst(texto)}</span>`
}

// ---------------------------------------------------------------- saldos

// Saldos no mesmo layout das Movimentações (.fin-tela): topo com título e botões, marcar linhas, total no pé
// da coluna Valor, paginação no rodapé e indicadores no painel lateral retrátil.
const POR_PAGINA_SALDOS_EST = 50
let somaSaldosEst = null, assinaturaSaldosEst = null
let painelSaldosEstAberto = true
// Marcados (valem entre páginas): id -> valor em estoque.
const selecaoSaldosEst = new Map()

async function telaEstoque(filtroExtra = null) {
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fis-emitidas est-mov est-saldos">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Saldos de estoque</h2>
                    <div class="fin-barra">
                        <button type="button" class="est-btn-excluir" data-btn-excluir-saldos hidden onclick="excluirMarcadosEstoque()" title="Valida e exclui os itens marcados">Excluir marcados</button>
                        <button type="button" onclick="baixarExcelSaldosEst()" title="Com itens marcados, baixa só os marcados; sem marcação, todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>
                        <button type="button" onclick="telaMovimentosEstoque()">${iconeFin('ver')} Movimentações</button>
                        <button type="button" onclick="telaLocaisEstoque()">${iconeFin('ver')} Locais</button>
                        <button type="button" onclick="telaInventarios()">${iconeFin('ver')} Inventário</button>
                        ${filtroExtra ? `<button type="button" onclick="telaEstoque()">${iconeFin('fechar')} Limpar filtro</button>` : ''}
                    </div>
                </header>
                <div class="fin-corpo${painelSaldosEstAberto ? '' : ' recolhido'}" data-corpo-saldos-est>
                    <div class="fin-tabela-area" data-tabela-saldos-est></div>
                    <div class="fin-lateral fis-cred-lateral">
                        <button type="button" class="fin-recolher" onclick="alternarPainelSaldosEst()" aria-expanded="${painelSaldosEstAberto}"
                            title="${painelSaldosEstAberto ? 'Recolher' : 'Mostrar'} os indicadores">${iconeFin('seta')}</button>
                        <aside class="fin-painel fis-cred-painel">
                            <div class="fin-painel-cabeca" title="Indicadores: seguem os filtros da tabela">
                                <span class="fin-avatar">Σ</span>
                                <div class="fin-painel-texto"><b>Indicadores</b><small>Seguem os filtros da tabela. Clique para filtrar.</small></div>
                            </div>
                            <div class="fis-cred-inds" data-indicadores-saldos-est><small>Calculando…</small></div>
                        </aside>
                    </div>
                </div>
            </section>
        </div>`
    const area = document.querySelector('[data-tabela-saldos-est]')
    try {
        delete controles.estoque
        somaSaldosEst = null
        assinaturaSaldosEst = null
        selecaoSaldosEst.clear()
        area.innerHTML = await modTab({
            base: 'vw_estoque_saldos_empresas',
            pag: 'estoque',
            body: 'bodyEstoque',
            criarLinha: 'criarLinhaEstoque',
            caber: true,
            limite: POR_PAGINA_SALDOS_EST,
            funcaoAdicional: ['aposCarregarSaldosEst'],
            filtrosFixos: { ...(filtroExtra || {}) },
            ordenar: [{ path: 'descricao', direcao: 'asc' }],
            colunas: {
                '': {},
                'Código': { chave: 'codigo' },
                'Descrição': { chave: 'descricao' },
                'Un.': { chave: 'unidade' },
                'Tipo': { chave: 'tipo', tipoPesquisa: 'select' },
                'Empresa': { chave: 'app', tipoPesquisa: 'select' },
                'Saldo': { chave: 'saldo', tipoPesquisa: 'valor' },
                'Custo médio': { chave: 'custo_medio', tipoOrdenacao: 'numero' },
                'Valor': { chave: 'valor_estoque', tipoOrdenacao: 'numero' },
                'Situação': { chave: 'situacao', tipoPesquisa: 'select' },
                'Último movimento': { chave: 'ultimo_movimento' }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-saldos-est></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-saldos-est hidden></div>')
        await paginacao('estoque')
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao abrir o estoque: ${escEst(err.message)}` })
    }
}

function alternarPainelSaldosEst() {
    const corpo = document.querySelector('[data-corpo-saldos-est]')
    if (!corpo) return
    const aberto = corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !aberto)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(aberto))
    if (botao) botao.title = `${aberto ? 'Recolher' : 'Mostrar'} os indicadores`
    painelSaldosEstAberto = aberto
}

function criarLinhaEstoque(d) {
    const saldo = Number(d.saldo || 0)
    const id = escEst(d.item_id)
    return `
        <tr class="fin-linha" ondblclick="detalheItemEstoque('${id}')" title="Duplo clique abre o item">
            <td class="fin-col-marcar">
                <input type="checkbox" class="fin-marcar" data-marcar-saldo value="${escEst(d.id)}" data-valor="${Number(d.valor_estoque) || 0}" ${selecaoSaldosEst.has(String(d.id)) ? 'checked' : ''}
                    onclick="event.stopPropagation(); marcarSaldoEst(this)" ondblclick="event.stopPropagation()" aria-label="Marcar item">
            </td>
            <td class="fin-centro fin-doc">${botaoFichaItem(d.item_id)}<span class="fis-link" onclick="event.stopPropagation(); detalheItemEstoque('${id}')" title="Abrir o item">${escEst(d.codigo)}</span></td>
            <td class="fin-obs fin-nome" title="${escEst([d.descricao, d.modelo].filter(Boolean).join(' · '))}"><span class="fin-obs-txt">${escEst(d.descricao || '')}${d.modelo ? ` <small>${escEst(d.modelo)}</small>` : ''}</span></td>
            <td class="fin-centro">${escEst(d.unidade || '')}</td>
            <td>${escEst(d.tipo || '')}</td>
            <td class="fin-centro">${d.app ? escEst(d.app) : '<span class="fin-vazio">—</span>'}</td>
            <td class="fis-num ${saldo < 0 ? 'fis-negativo' : ''}"><b>${qtdEst(saldo)}</b></td>
            <td class="fis-num">${d.custo_medio != null ? dinheiro(d.custo_medio) : '<span class="fin-vazio">—</span>'}</td>
            <td class="fis-num">${d.valor_estoque ? dinheiro(d.valor_estoque) : '<span class="fin-vazio">—</span>'}</td>
            <td>${etiquetaEst(d.situacao, SITUACOES_ESTOQUE[d.situacao])}</td>
            <td class="fin-centro">${d.ultimo_movimento ? new Date(d.ultimo_movimento).toLocaleDateString('pt-BR') : '<span class="fin-vazio">—</span>'}</td>
        </tr>`
}

async function aposCarregarSaldosEst() {
    const tabela = document.getElementById('bodyEstoque')?.closest('table')
    if (!tabela) return
    const th = tabela.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todos-saldo]'))
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todos-saldo title="Marcar todos desta página" onclick="event.stopPropagation(); marcarTodosSaldosEst(this)">'
    const filtro = tabela.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.estoque?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (chave === 'valor_estoque') { td.dataset.totalSaldosEst = chave; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('estoque', { prefKey: 'saldos_estoque' })
    desenharRodapeSaldosEst()
    desenharSelecaoSaldosEst()
    await somarSaldosEst()
}

async function somarSaldosEst() {
    const ctrl = controles.estoque
    if (!ctrl) return
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos)
    const assinatura = JSON.stringify(filtros)
    if (assinatura !== assinaturaSaldosEst) {
        assinaturaSaldosEst = assinatura
        indicadoresSaldosEst(filtros || {})
        let soma = null
        try { soma = Number((await contarPorCampo({ base: 'vw_estoque_saldos_empresas', path: 'valor_estoque', modo: 'soma', filtros }))?.total || 0) } catch { }
        if (assinatura !== assinaturaSaldosEst) return
        somaSaldosEst = soma
    }
    escreverTotalSaldosEst()
}

// Pé da coluna Valor: com marcados, soma só eles; sem marcação, o filtro inteiro.
function escreverTotalSaldosEst() {
    const td = document.querySelector('[data-total-saldos-est]')
    if (!td) return
    const n = selecaoSaldosEst.size
    const formatar = v => v == null ? '—' : dinheiro(Math.round(v * 100) / 100)
    if (n) {
        const soma = [...selecaoSaldosEst.values()].reduce((s, v) => s + v, 0)
        td.title = `Soma dos ${n} item(ns) marcado(s). Desmarque todos para ver o total do filtro.`
        td.innerHTML = `<small class="fin-total-rotulo">${n} marcado${n === 1 ? '' : 's'}</small> <span class="fin-sigma">Σ</span> ${formatar(soma)}`
        td.classList.add('fin-total-selecao')
    } else {
        td.title = 'Valor em estoque de todos os itens do filtro'
        td.innerHTML = `<span class="fin-sigma">Σ</span> ${formatar(somaSaldosEst)}`
        td.classList.remove('fin-total-selecao')
    }
}

function marcarSaldoEst(caixa) {
    if (caixa.checked) selecaoSaldosEst.set(caixa.value, Number(caixa.dataset.valor) || 0)
    else selecaoSaldosEst.delete(caixa.value)
    desenharSelecaoSaldosEst()
}

function marcarTodosSaldosEst(caixa) {
    document.querySelectorAll('#bodyEstoque [data-marcar-saldo]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) selecaoSaldosEst.set(c.value, Number(c.dataset.valor) || 0)
        else selecaoSaldosEst.delete(c.value)
    })
    desenharSelecaoSaldosEst()
}

function limparSelecaoSaldosEst() {
    selecaoSaldosEst.clear()
    document.querySelectorAll('#bodyEstoque [data-marcar-saldo]').forEach(c => { c.checked = false })
    desenharSelecaoSaldosEst()
}

async function selecionarTodosFiltroSaldosEst() {
    const ctrl = controles.estoque
    if (!ctrl) return
    overlayAguarde()
    try {
        const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_estoque_saldos_empresas', filtros, pagina, limite: 2000 })
            ;(r?.resultados || []).forEach(d => selecaoSaldosEst.set(String(d.id), Number(d.valor_estoque) || 0))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        document.querySelectorAll('#bodyEstoque [data-marcar-saldo]').forEach(c => { c.checked = selecaoSaldosEst.has(c.value) })
        desenharSelecaoSaldosEst()
    } catch (err) {
        popup({ mensagem: `Falha ao marcar os itens do filtro: ${escEst(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoSaldosEst() {
    const pagina = [...document.querySelectorAll('#bodyEstoque [data-marcar-saldo]')]
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todos = document.querySelector('[data-marcar-todos-saldo]')
    if (todos) {
        todos.checked = paginaToda
        todos.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-saldos-est]')
    if (aviso) {
        const n = selecaoSaldosEst.size
        const total = Number(document.getElementById('resultados_estoque')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? 'item' : 'itens'}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparSelecaoSaldosEst()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodosFiltroSaldosEst()">selecionar todos os ${plural(total)} deste filtro</a>`
            : `Você selecionou ${n === total ? 'todos os ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    const btnExcluir = document.querySelector('[data-btn-excluir-saldos]')
    if (btnExcluir) {
        btnExcluir.hidden = !selecaoSaldosEst.size
        btnExcluir.textContent = `Excluir marcados (${selecaoSaldosEst.size.toLocaleString('pt-BR')})`
    }
    escreverTotalSaldosEst()
}

// Indicadores do painel lateral: mesmos filtros da tabela.
async function indicadoresSaldosEst(filtros = {}) {
    const alvo = document.querySelector('[data-indicadores-saldos-est]')
    if (!alvo) return
    const base = 'vw_estoque_saldos_empresas'
    const [valor, situacoes, tipos] = await Promise.all([
        contarPorCampo({ base, path: 'valor_estoque', modo: 'soma', filtros }).catch(() => null),
        contarPorCampo({ base, path: 'situacao', filtros }).catch(() => null),
        contarPorCampo({ base, path: 'tipo', filtros }).catch(() => null)
    ])
    if (!document.querySelector('[data-indicadores-saldos-est]')) return
    const qtd = n => Number(n || 0).toLocaleString('pt-BR')
    const lista = r => Object.entries(r || {}).filter(([k]) => k !== 'total' && k !== 'todos').sort((a, b) => b[1] - a[1])
    const ind = (valorTxt, texto, cor, acao, descricao) => acao
        ? `<button type="button" class="fis-cred-ind" style="--cor: ${cor}" onclick="${acao}" title="${escEst(descricao)}">
            <span>${texto}</span><b>${valorTxt}</b><small>${escEst(descricao)}</small></button>`
        : `<div class="fis-cred-ind" style="--cor: ${cor}" title="${escEst(descricao)}">
            <span>${texto}</span><b>${valorTxt}</b><small>${escEst(descricao)}</small></div>`
    const filtrar = (campo, v) => `telaEstoque({ ${campo}: { op: '=', value: '${escEst(v)}' } })`
    alvo.innerHTML = `
        ${ind(qtd(valor?.todos), 'Itens', '#334155', '', 'Itens no filtro.')}
        ${ind(valor == null ? '—' : dinheiro(Number(valor.total) || 0), 'Valor em estoque', '#15803d', '', 'Saldo × custo médio dos itens do filtro.')}
        ${lista(situacoes).map(([s, n]) => ind(qtd(n), escEst(s), SITUACOES_ESTOQUE[s] || '#64748b', filtrar('situacao', s), 'Itens nesta situação. Clique para filtrar.')).join('')}
        ${lista(tipos).map(([t, n]) => ind(qtd(n), escEst(t || 'Sem tipo'), '#64748b', t ? filtrar('tipo', t) : '', 'Itens deste tipo. Clique para filtrar.')).join('')}`
}

function desenharRodapeSaldosEst() {
    const alvo = document.querySelector('[data-rodape-saldos-est]')
    const ctrl = controles.estoque
    if (!alvo || !ctrl) return
    const total = Number(document.getElementById('resultados_estoque')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_SALDOS_EST + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_SALDOS_EST)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaSaldosEst(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} ${total === 1 ? 'item' : 'itens'}</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaSaldosEst(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaSaldosEst(n) {
    const ctrl = controles.estoque
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeSaldosEst()
    ctrl.pagina = pagina
    await paginacao('estoque')
}

async function baixarExcelSaldosEst() {
    const ctrl = controles.estoque
    if (!ctrl) return
    overlayAguarde()
    try {
        const marcadas = [...selecaoSaldosEst.keys()]
        const filtros = marcadas.length
            ? { id: { modo: 'OR', regras: marcadas.map(id => ({ op: '=', value: id })) } }
            : combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        const linhas = []
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_estoque_saldos_empresas', filtros, ordenar: ctrl.ordenar || [{ path: 'descricao', direcao: 'asc' }], pagina, limite: 2000 })
            linhas.push(...(r?.resultados || []))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        await baixarExcelRelatorioGCS({
            titulo: 'Saldos de estoque',
            resumo: `${linhas.length} item(ns)`,
            filtrosTexto: marcadas.length ? `Itens marcados na tela: ${marcadas.length}` : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todos os itens)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Código', largura: 10, centro: true, valor: d => d.codigo || '' },
                { titulo: 'Descrição', largura: 46, valor: d => d.descricao || '' },
                { titulo: 'Modelo', largura: 18, valor: d => d.modelo || '' },
                { titulo: 'Un.', largura: 6, centro: true, valor: d => d.unidade || '' },
                { titulo: 'Tipo', largura: 14, valor: d => d.tipo || '' },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Saldo', largura: 10, valor: d => Number(d.saldo) || 0 },
                { titulo: 'Custo médio', largura: 13, tipo: 'moeda', valor: d => Number(d.custo_medio) || 0 },
                { titulo: 'Valor', largura: 14, tipo: 'moeda', soma: true, valor: d => Number(d.valor_estoque) || 0 },
                { titulo: 'Situação', largura: 16, valor: d => d.situacao || '' },
                { titulo: 'Último movimento', largura: 14, valor: d => d.ultimo_movimento ? new Date(d.ultimo_movimento).toLocaleDateString('pt-BR') : '' }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escEst(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function linhaMovimentoEst(m, { comItem = false, acoes = true } = {}) {
    const t = TIPOS_MOVIMENTO[m.tipo] || {}
    const q = Number(m.quantidade)
    const docTexto = m.documento_id ? `NF ${m.documento_numero || ''} ${m.participante_nome || ''}`.trim()
        : m.inventario_id ? 'Inventário' : m.origem === 'REQUISICAO' ? 'Requisição' : ''
    const doc = m.documento_id
        ? `<span class="fis-link" onclick="abrirDocumentoFiscal('${escEst(m.documento_id)}')">NF ${escEst(m.documento_numero || '')}</span> <small>${escEst(m.participante_nome || '')}</small>`
        : m.inventario_id ? 'Inventário' : m.origem === 'REQUISICAO' ? 'Requisição' : ''
    const podeEstornar = acoes && !m.estornado && ['MANUAL', 'INVENTARIO'].includes(m.origem) && m.tipo !== 'ESTORNO'
    return `
        <tr class="${m.estornado ? 'fis-estornado' : ''}">
            <td>${new Date(m.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
            ${comItem ? `<td>${escEst(m.codigo)}</td><td class="fis-descricao">${escEst(m.descricao)}</td>` : ''}
            <td>${etiquetaEst(t.texto || m.tipo, t.cor)}${m.estornado ? ' <small>(estornado)</small>' : ''}</td>
            <td><small>${escEst(m.app ? `${m.app} · ${m.local_nome || ''}` : m.local_nome || '')}</small></td>
            <td class="fis-num ${q < 0 ? 'fis-negativo' : 'fis-positivo'}"><b>${q > 0 ? '+' : ''}${qtdEst(q)}</b></td>
            <td class="fis-num">${m.custo_unitario != null ? dinheiro(m.custo_unitario) : ''}</td>
            <td class="fin-obs est-mov-origem" title="${escEst(ORIGENS_MOVIMENTO[m.origem] || m.origem)}"><span class="fin-obs-txt">${escEst(ORIGENS_MOVIMENTO[m.origem] || m.origem)}</span></td>
            <td class="fin-obs est-mov-doc" title="${escEst(docTexto)}"><span class="fin-obs-txt">${doc}</span></td>
            <td><small>${escEst(m.observacao || '')}</small></td>
            <td><small>${escEst(m.usuario || '')}</small></td>
            ${acoes ? `<td>${podeEstornar ? `<button type="button" class="fis-mini" onclick="estornarMovimentoEstoque('${escEst(m.id)}', '${escEst(m.item_id)}')">Estornar</button>` : ''}</td>` : ''}
        </tr>`
}

// Linha do popup do item (modelo .popup-consulta): data-tipo E/S e data-busca para filtrarExtratoFin.
function linhaMovimentoItemEst(m) {
    const t = TIPOS_MOVIMENTO[m.tipo] || {}
    const q = Number(m.quantidade)
    const origem = ORIGENS_MOVIMENTO[m.origem] || m.origem || ''
    const doc = m.documento_id
        ? `<span class="fis-link" onclick="abrirDocumentoFiscal('${escEst(m.documento_id)}')" title="${escEst(`NF ${m.documento_numero || ''} ${m.participante_nome || ''}`.trim())}">NF ${escEst(m.documento_numero || '')} ${escEst(m.participante_nome || '')}</span>`
        : ''
    const podeEstornar = !m.estornado && ['MANUAL', 'INVENTARIO'].includes(m.origem) && m.tipo !== 'ESTORNO'
    const busca = [t.texto || m.tipo, m.app, m.local_nome, origem, m.documento_numero, m.participante_nome, m.observacao, m.usuario].join(' ').toLowerCase()
    return `
        <tr class="${m.estornado ? 'fis-estornado' : ''}" data-tipo="${q < 0 ? 'S' : 'E'}" data-busca="${escEst(busca)}">
            <td class="fin-extrato-data">${new Date(m.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
            <td>${etiquetaEst(t.texto || m.tipo, t.cor)}${m.estornado ? ' <small>(estornado)</small>' : ''}</td>
            <td title="${escEst(`${m.app || ''} · ${m.local_nome || ''}`)}">${escEst(`${m.app || ''} · ${m.local_nome || ''}`)}</td>
            <td class="fis-num ${q < 0 ? 'fis-negativo' : 'fis-positivo'}"><b>${q > 0 ? '+' : ''}${qtdEst(q)}</b></td>
            <td class="fis-num">${m.custo_unitario != null ? dinheiro(m.custo_unitario) : '—'}</td>
            <td class="fin-extrato-quem">${doc || `<span title="${escEst(origem)}">${escEst(origem)}</span>`}${doc ? `<small title="${escEst(origem)}">${escEst(origem)}</small>` : ''}</td>
            <td title="${escEst(m.observacao || '')}">${escEst(m.observacao || '') || '—'}</td>
            <td title="${escEst(m.usuario || '')}">${escEst(m.usuario || '')}</td>
            <td>${podeEstornar ? `<button type="button" class="fis-mini" onclick="estornarMovimentoEstoque('${escEst(m.id)}', '${escEst(m.item_id)}')">Estornar</button>` : ''}</td>
        </tr>`
}

// Saldo, custo médio e valor por empresa (cada uma usa o próprio estoque): detalhe e ficha do item.
function cartoesSaldoEmpresaEst(empresas, unidade) {
    if (!empresas?.length) return `<div><span>Saldo</span><b>0 <small>${escEst(unidade || '')}</small></b></div>`
    return empresas.map(e => `
        <div><span>Saldo ${escEst(e.app)}</span><b class="${Number(e.saldo) < 0 ? 'fis-negativo' : ''}">${qtdEst(e.saldo)} <small>${escEst(unidade || '')}</small></b>
            <small>${e.custo_medio != null ? `custo médio ${dinheiro(e.custo_medio)} · valor ${dinheiro(e.valor_estoque || 0)}` : 'sem custo médio'}</small></div>`).join('')
}

async function detalheItemEstoque(itemId) {
    overlayAguarde()
    try {
        const { saldo: s, movimentos, locais, empresas } = await apiEstoque('item', { item_id: itemId })
        removerOverlay()
        const entradas = movimentos.filter(m => Number(m.quantidade) >= 0).length
        const elemento = `
            <div class="fis-painel popup-consulta est-item" data-item-estoque="${escEst(itemId)}">
                <div class="fis-resumo">
                    ${cartoesSaldoEmpresaEst(empresas, s.unidade)}
                </div>
                ${locais?.length ? `
                <div class="est-item-onde"><span>Onde está</span>${locais.map(l => `
                    <span class="est-local-chip ${l.local_tipo === 'DIVERGENCIA' ? 'divergencia' : ''}">${escEst(l.app)} · ${escEst(l.local_nome)} <b>${qtdEst(l.saldo)}</b></span>`).join('')}
                </div>` : ''}
                <div class="fin-extrato-barra">
                    <input type="search" class="fis-input fin-extrato-busca" placeholder="Buscar local, origem, nota, observação..." oninput="filtrarExtratoFin(this)">
                    <div class="fin-extrato-chips" data-tipo="">
                        <button type="button" class="ativo" data-filtro="" onclick="filtrarExtratoFin(this)">Todos <small>${movimentos.length}</small></button>
                        <button type="button" data-filtro="E" onclick="filtrarExtratoFin(this)">Entradas <small>${entradas}</small></button>
                        <button type="button" data-filtro="S" onclick="filtrarExtratoFin(this)">Saídas <small>${movimentos.length - entradas}</small></button>
                    </div>
                    ${movimentos.length >= 200 ? '<small class="est-item-limite">últimos 200 movimentos</small>' : ''}
                    <button type="button" class="fis-mini fin-extrato-editar" onclick="formularioAjusteEstoque('${escEst(itemId)}')">Ajustar saldo</button>
                    <button type="button" class="fis-mini est-btn-excluir" onclick="excluirItemEstoque('${escEst(itemId)}')" title="Tira o item do cadastro: some dos saldos, orçamentos e requisições">Excluir item</button>
                </div>
                ${movimentos.length ? `
                <div class="fis-tabela-rolagem fin-extrato-rolagem">
                    <table class="fis-tabela fin-extrato est-item-mov">
                        <thead><tr><th>Data</th><th>Tipo</th><th>Local</th><th class="fis-num">Qtd</th><th class="fis-num">Custo unit.</th><th>Origem / documento</th><th>Observação</th><th>Usuário</th><th></th></tr></thead>
                        <tbody>${movimentos.map(linhaMovimentoItemEst).join('')}</tbody>
                    </table>
                </div>` : '<div class="fis-vazio">Nenhum movimento ainda. O saldo começa no inventário ou na primeira nota de entrada.</div>'}
            </div>`
        popup({ titulo: `${s.codigo || ''} · ${s.descricao || 'Estoque do item'}`, elemento })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function formularioAjusteEstoque(itemId) {
    let locais
    try { locais = await locaisEstoque() } catch (err) { return popup({ mensagem: mensagemErroEst(err) }) }
    popup({
        titulo: 'Ajustar saldo',
        linhas: [{
            elemento: `
                <div class="fis-form" data-ajuste-estoque>
                    <label class="fis-campo"><span>Local</span><select class="fis-input" name="local_id">${opcoesLocaisEst(locais, locais.find(l => l.padrao && l.app === 'AC')?.id)}</select></label>
                    <div class="fis-grade">
                        <label class="fis-campo"><span>Quantidade (+ entra, − sai)</span><input class="fis-input" name="quantidade" type="number" step="any" placeholder="ex.: -2"></label>
                        <label class="fis-campo"><span>Custo unitário (só entrada)</span><input class="fis-input" name="custo_unitario" type="number" step="0.0001" min="0" placeholder="custo médio"></label>
                    </div>
                    <label class="fis-campo"><span>Motivo</span><textarea class="fis-input" name="observacao" rows="2" placeholder="ex.: avaria no almoxarifado"></textarea></label>
                    <small class="fis-dica">Ajuste não deixa o saldo negativo. Para recontar tudo, use o inventário.</small>
                </div>`
        }],
        botoes: [{ texto: 'Lançar ajuste', img: 'concluido', funcao: `salvarAjusteEstoque('${escEst(itemId)}', this)` }]
    })
}

async function salvarAjusteEstoque(itemId, botao) {
    const form = document.querySelector('[data-ajuste-estoque]')
    const valor = n => form.querySelector(`[name="${n}"]`).value
    try {
        overlayAguarde()
        await apiEstoque('ajuste', { item_id: itemId, local_id: valor('local_id'), quantidade: valor('quantidade'), custo_unitario: valor('custo_unitario'), observacao: valor('observacao') })
        removerOverlay()
        removerPopup(botao?.closest('.popup')?.id)
        fecharPopupDoItemEst(itemId)
        detalheItemEstoque(itemId)
        if (controles.estoque) paginacao('estoque')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function fecharPopupDoItemEst(itemId) {
    const painel = document.querySelector(`[data-item-estoque="${CSS.escape(itemId)}"]`)
    const id = painel?.closest('.popup')?.id
    if (id) removerPopup(id)
}

async function estornarMovimentoEstoque(movimentoId, itemId) {
    const motivo = await pedirTextoPopup({ titulo: 'Estornar movimento', mensagem: 'Motivo do estorno:', textoConfirmar: 'Estornar' })
    if (motivo === null) return
    try {
        overlayAguarde()
        await apiEstoque('estornar', { movimento_id: movimentoId, observacao: motivo })
        removerOverlay()
        fecharPopupDoItemEst(itemId)
        detalheItemEstoque(itemId)
        if (controles.estoque) paginacao('estoque')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------------------------------------------------------- excluir item
// Exclusão lógica (servidor: estoque/item/vinculos e estoque/item/excluir). Sem saldo: confirma e exclui.
// Com saldo: a pessoa escolhe passar o saldo para o item que fica ativo (de-para e Omie vão junto) ou dar baixa.

const VINCULOS_ITEM_EST = {
    orcamentos: ['orçamento', 'orçamentos'], requisicoes: ['requisição', 'requisições'], notas: ['nota fiscal', 'notas fiscais'],
    movimentos: ['movimento de estoque', 'movimentos de estoque'], lpus: ['preço de LPU', 'preços de LPU'],
    depara: ['de-para de fornecedor', 'de-para de fornecedor'], omie: ['ligação com o Omie', 'ligações com o Omie']
}
let exclusaoItemEst = null

async function excluirItemEstoque(itemId) {
    overlayAguarde()
    let dados
    try { dados = await apiEstoque('item/vinculos', { item_id: itemId }) } catch (err) {
        removerOverlay()
        return popup({ mensagem: mensagemErroEst(err) })
    }
    removerOverlay()
    const { item, locais, vinculos } = dados
    exclusaoItemEst = { item, locais }
    const nome = `${item.codigo || item.id} · ${item.descricao || ''}`
    const usos = Object.entries(VINCULOS_ITEM_EST)
        .filter(([k]) => Number(vinculos?.[k]) > 0)
        .map(([k, [um, varios]]) => `${Number(vinculos[k]).toLocaleString('pt-BR')} ${Number(vinculos[k]) === 1 ? um : varios}`)

    // Sem vínculo nenhum e sem saldo: só confirma.
    if (!usos.length && !locais.length) {
        const ok = await confirmarPopup({ titulo: 'Excluir item', mensagem: `Excluir <b>${escEst(nome)}</b>?<br><small>O item não é usado em lugar nenhum.</small>`, textoConfirmar: 'Excluir' })
        if (ok) await enviarExclusaoItemEst({ item_id: item.id })
        return
    }

    const comSaldo = locais.length > 0
    const elemento = `
        <div class="fis-form est-excluir-item" data-excluir-item>
            <p class="est-excluir-nome"><b>${escEst(nome)}</b>${item.unidade ? ` <small>${escEst(item.unidade)}</small>` : ''}</p>
            ${usos.length ? `
            <div class="est-excluir-usos"><span>Usado em</span>${usos.map(u => `<span class="est-local-chip">${escEst(u)}</span>`).join('')}</div>
            <small class="fis-dica">O que já foi lançado continua mostrando o item. Ele só some das telas, das buscas e dos orçamentos e requisições novos.</small>` : ''}
            ${comSaldo ? `
            <div class="est-excluir-usos"><span>Saldo</span>${locais.map(l => `
                <span class="est-local-chip ${Number(l.saldo) < 0 ? 'divergencia' : ''}">${escEst(l.app)} · ${escEst(l.local_nome)} <b>${qtdEst(l.saldo)}</b></span>`).join('')}
            </div>
            <div class="est-excluir-opcoes">
                <label><input type="radio" name="destino_saldo" value="MIGRAR" checked onchange="trocarOpcaoExclusaoEst()"> Passar o saldo para outro item (o que fica ativo)</label>
                <label><input type="radio" name="destino_saldo" value="BAIXAR" onchange="trocarOpcaoExclusaoEst()"> Excluir mesmo assim e dar baixa no saldo</label>
            </div>
            <div class="est-excluir-destino" data-destino-exclusao>
                <label class="fis-campo"><span>Item que recebe o saldo</span>
                    <input type="search" class="fis-input" placeholder="Digite código, descrição ou modelo do item que fica"
                        onkeydown="if (event.key === 'Enter') { event.preventDefault(); buscarDestinoExclusaoEst(this) }" oninput="buscarDestinoDepoisEst(this, buscarDestinoExclusaoEst)">
                </label>
                <select class="fis-input" name="destino_id" onchange="avisoUnidadeExclusaoEst()"><option value="">↑ digite acima para buscar</option></select>
                <small class="fis-dica" data-aviso-unidade></small>
                <small class="fis-dica">O saldo de cada local passa para ele com o custo médio deste item. O de-para de fornecedor e as ligações com o Omie também passam, para as próximas notas já entrarem no item certo.</small>
            </div>
            <small class="fis-dica fis-negativo" data-aviso-baixa hidden>O saldo sai do estoque como ajuste (fica registrado nas Movimentações).</small>` : ''}
            <label class="fis-campo"><span>Motivo${comSaldo ? '' : ' (opcional)'}</span><textarea class="fis-input" name="motivo" rows="2" placeholder="ex.: item duplicado, cadastro errado"></textarea></label>
        </div>`
    popup({
        titulo: 'Excluir item',
        elemento,
        botoes: [{ texto: 'Excluir item', img: 'cancel', funcao: 'confirmarExclusaoItemEst(this)' }]
    })
}

function trocarOpcaoExclusaoEst() {
    const form = document.querySelector('[data-excluir-item]')
    if (!form) return
    const baixar = form.querySelector('[name="destino_saldo"]:checked')?.value === 'BAIXAR'
    form.querySelector('[data-destino-exclusao]').hidden = baixar
    form.querySelector('[data-aviso-baixa]').hidden = !baixar
}

async function buscarDestinoExclusaoEst(input) {
    const termo = input.value.trim()
    if (termo.length < 2) return
    const select = input.closest('[data-destino-exclusao]').querySelector('[name="destino_id"]')
    try {
        const { itens } = await apiEstoque('uso-consumo/buscar', { texto: termo })
        const lista = itens.filter(i => String(i.id) !== String(exclusaoItemEst?.item?.id) && String(i.tipo || '').toUpperCase() !== 'SERVIÇO')
        if (!lista.length) {
            select.innerHTML = '<option value="">Nada encontrado</option>'
        } else {
            select.innerHTML = lista.map(i => `<option value="${escEst(i.id)}" data-unidade="${escEst(i.unidade || '')}">${escEst(i.codigo || i.id)} · ${escEst(i.descricao || '')}${i.unidade ? ` (${escEst(i.unidade)})` : ''}</option>`).join('')
        }
        avisoUnidadeExclusaoEst()
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function avisoUnidadeExclusaoEst() {
    const form = document.querySelector('[data-excluir-item]')
    const opcao = form?.querySelector('[name="destino_id"]')?.selectedOptions?.[0]
    const aviso = form?.querySelector('[data-aviso-unidade]')
    if (!aviso) return
    const de = String(exclusaoItemEst?.item?.unidade || '').trim().toUpperCase()
    const para = String(opcao?.dataset?.unidade || '').trim().toUpperCase()
    aviso.textContent = opcao?.value && de && para && de !== para
        ? `Atenção: a unidade é diferente (${de} → ${para}). A quantidade passa igual, sem conversão.` : ''
}

async function confirmarExclusaoItemEst(botao) {
    const form = document.querySelector('[data-excluir-item]')
    if (!form || !exclusaoItemEst) return
    const { item, locais } = exclusaoItemEst
    const motivo = form.querySelector('[name="motivo"]').value.trim()
    const corpo = { item_id: item.id, motivo }
    if (locais.length) {
        if (motivo.length < 3) return popup({ mensagem: 'Diga o motivo da exclusão' })
        if (form.querySelector('[name="destino_saldo"]:checked')?.value === 'BAIXAR') {
            const ok = await confirmarPopup({ titulo: 'Dar baixa no saldo', mensagem: 'O saldo deste item vai sair do estoque. Confirma?', textoConfirmar: 'Dar baixa e excluir' })
            if (!ok) return
            corpo.zerar = true
        } else {
            corpo.destino_id = form.querySelector('[name="destino_id"]').value
            if (!corpo.destino_id) return popup({ mensagem: 'Escolha o item que recebe o saldo' })
        }
    }
    await enviarExclusaoItemEst(corpo, botao)
}

async function enviarExclusaoItemEst(corpo, botao = null) {
    try {
        overlayAguarde()
        const r = await apiEstoque('item/excluir', corpo)
        removerOverlay()
        if (botao) removerPopup(botao.closest('.popup')?.id)
        fecharPopupDoItemEst(String(corpo.item_id))
        exclusaoItemEst = null
        if (controles.estoque) paginacao('estoque')
        const destino = r?.destino ? ` O saldo passou para ${r.destino.codigo || r.destino.id}.` : ''
        popup({ mensagem: `Item excluído.${destino}`, imagem: 'imagens/concluido.png' })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------------------------------------------------------- excluir em massa
// Itens marcados na tela de Saldos (servidor: estoque/itens/vinculos e estoque/itens/excluir, até 2000 por vez).
// Validação: sem vínculo | com vínculo (sem saldo) | com saldo. Cada linha com saldo tem o SEU destino (ou dá baixa
// ou não sai); o topo só aplica o mesmo destino a todas de uma vez. Item que é destino de alguma linha fica.

const MAX_EXCLUSAO_LOTE_EST = 2000
let loteExclusaoEst = null

const usosItemEst = vinculos => Object.entries(VINCULOS_ITEM_EST)
    .filter(([k]) => Number(vinculos?.[k]) > 0)
    .map(([k, [um, varios]]) => `${Number(vinculos[k]).toLocaleString('pt-BR')} ${Number(vinculos[k]) === 1 ? um : varios}`)

function grupoExclusaoEst(l) {
    if (l.locais.length) return 'SALDO'
    return usosItemEst(l.vinculos).length ? 'VINCULO' : 'LIVRE'
}

const nomeItemEst = i => `${i.codigo || i.id} · ${i.descricao || ''}`

async function excluirMarcadosEstoque() {
    // A linha marcada é item × empresa ("722:AC"); a exclusão é do item.
    const ids = [...new Set([...selecaoSaldosEst.keys()].map(k => k.split(':')[0]))]
    if (!ids.length) return popup({ mensagem: 'Marque os itens que quer excluir' })
    if (ids.length > MAX_EXCLUSAO_LOTE_EST)
        return popup({ mensagem: `São ${ids.length.toLocaleString('pt-BR')} itens marcados. Exclua no máximo ${MAX_EXCLUSAO_LOTE_EST.toLocaleString('pt-BR')} por vez.` })
    overlayAguarde()
    let itens
    try { ({ itens } = await apiEstoque('itens/vinculos', { item_ids: ids })) } catch (err) {
        removerOverlay()
        return popup({ mensagem: mensagemErroEst(err) })
    }
    removerOverlay()
    if (!itens.length) return popup({ mensagem: 'Os itens marcados já foram excluídos.' })
    loteExclusaoEst = {
        linhas: itens.map(r => ({ ...r, grupo: grupoExclusaoEst(r), incluir: true, acao: r.locais.length ? 'MIGRAR' : 'EXCLUIR', destino: null })),
        filtro: '', busca: ''
    }
    const conta = g => loteExclusaoEst.linhas.filter(l => l.grupo === g).length
    const comSaldo = conta('SALDO')
    const valorSaldo = loteExclusaoEst.linhas.filter(l => l.grupo === 'SALDO').reduce((s, l) => s + (Number(l.item.valor_estoque) || 0), 0)
    const elemento = `
        <div class="fis-painel popup-consulta est-lote-excluir" data-lote-excluir>
            <div class="fis-resumo">
                <div><span>Itens marcados</span><b>${itens.length.toLocaleString('pt-BR')}</b></div>
                <div><span>Sem vínculo</span><b>${conta('LIVRE').toLocaleString('pt-BR')}</b></div>
                <div><span>Com vínculo, sem saldo</span><b>${conta('VINCULO').toLocaleString('pt-BR')}</b></div>
                <div><span>Com saldo</span><b class="${comSaldo ? 'fis-negativo' : ''}">${comSaldo.toLocaleString('pt-BR')}${valorSaldo ? ` <small>${dinheiro(valorSaldo)}</small>` : ''}</b></div>
            </div>
            ${comSaldo ? `
            <div class="est-lote-destino">
                <small class="fis-dica est-lote-explica">Cada linha com saldo precisa do <b>item que fica</b> e recebe o saldo: clique em <b>Escolher destino</b> na linha.
                    O saldo de cada local passa pelo custo médio do item, e o de-para de fornecedor e as ligações com o Omie vão junto. Item que é destino de alguma linha não é excluído.</small>
                <div class="est-lote-todos">
                    <span>Todas as linhas com saldo:</span>
                    <button type="button" class="fis-mini" onclick="escolherDestinoLinhaEst(null)">Mesmo destino para todas</button>
                    <button type="button" class="fis-mini" onclick="acaoTodosLoteEst('BAIXAR')">Dar baixa</button>
                    <button type="button" class="fis-mini" onclick="acaoTodosLoteEst('NAO')">Não excluir</button>
                </div>
            </div>` : ''}
            <div class="fin-extrato-barra">
                <input type="search" class="fis-input fin-extrato-busca" placeholder="Buscar código ou descrição..." oninput="loteExclusaoEst.busca = this.value; desenharLoteExclusaoEst()">
                <div class="fin-extrato-chips" data-chips-lote>
                    ${[['', 'Todos', itens.length], ['LIVRE', 'Sem vínculo', conta('LIVRE')], ['VINCULO', 'Com vínculo', conta('VINCULO')], ['SALDO', 'Com saldo', comSaldo]]
            .map(([v, t, q]) => `<button type="button" class="${v ? '' : 'ativo'}" data-filtro="${v}" onclick="filtrarLoteExclusaoEst(this)">${t} <small>${q}</small></button>`).join('')}
                </div>
            </div>
            <div class="fis-tabela-rolagem fin-extrato-rolagem">
                <table class="fis-tabela fin-extrato est-lote-tabela">
                    <thead><tr>
                        <th><input type="checkbox" checked title="Incluir/tirar todos os visíveis" onclick="incluirTodosLoteEst(this.checked)"></th>
                        <th>Código</th><th>Descrição</th><th>Un.</th><th class="fis-num">Saldo</th><th>Usado em</th><th>O que fazer</th>
                    </tr></thead>
                    <tbody data-linhas-lote></tbody>
                </table>
            </div>
            <label class="fis-campo"><span>Motivo${comSaldo ? ' (obrigatório para os itens com saldo)' : ' (opcional)'}</span>
                <textarea class="fis-input" data-motivo-lote rows="2" placeholder="ex.: itens duplicados, cadastro errado"></textarea></label>
            <div class="est-lote-rodape">
                <small data-resumo-lote></small>
                <button type="button" class="est-btn-excluir est-btn-excluir-forte" data-confirmar-lote onclick="confirmarLoteExclusaoEst(this)">Excluir</button>
            </div>
        </div>`
    popup({ titulo: 'Excluir itens marcados', elemento })
    desenharLoteExclusaoEst()
}

// Itens que recebem saldo de alguma linha incluída: ficam (não são excluídos).
function destinosLoteEst() {
    return new Set(loteExclusaoEst.linhas
        .filter(l => l.incluir && l.grupo === 'SALDO' && l.acao === 'MIGRAR' && l.destino)
        .map(l => String(l.destino.id)))
}

function linhaLoteExclusaoEst(l, n, destinos) {
    const i = l.item
    const fica = destinos.has(String(i.id))
    const usos = usosItemEst(l.vinculos)
    const saldo = l.locais.reduce((s, x) => s + Number(x.saldo || 0), 0)
    const d = l.destino
    const unidadeDif = l.acao === 'MIGRAR' && d && i.unidade && d.unidade
        && String(i.unidade).trim().toUpperCase() !== String(d.unidade).trim().toUpperCase()
    let acao
    if (fica) acao = '<span class="est-lote-tag destino">Recebe saldo (fica)</span>'
    else if (l.grupo === 'SALDO') acao = `
        <div class="est-lote-acao-linha">
            <select class="fis-input est-lote-acao" onchange="loteExclusaoEst.linhas[${n}].acao = this.value; desenharLoteExclusaoEst()">
                <option value="MIGRAR" ${l.acao === 'MIGRAR' ? 'selected' : ''}>Passar o saldo para</option>
                <option value="BAIXAR" ${l.acao === 'BAIXAR' ? 'selected' : ''}>Dar baixa</option>
                <option value="NAO" ${l.acao === 'NAO' ? 'selected' : ''}>Não excluir</option>
            </select>
            ${l.acao === 'MIGRAR' ? `
            <button type="button" class="est-lote-destino-btn ${d ? '' : 'falta'}" onclick="escolherDestinoLinhaEst(${n})"
                title="${d ? escEst(nomeItemEst(d)) + ' (clique para trocar)' : 'Escolher o item que recebe o saldo'}">
                ${d ? `${escEst(d.codigo || d.id)} · ${escEst(d.descricao || '')}` : 'Escolher destino'}</button>` : ''}
            ${unidadeDif ? `<small class="est-lote-tag aviso" title="A quantidade passa igual, sem conversão">${escEst(i.unidade)} → ${escEst(d.unidade)}</small>` : ''}
        </div>`
    else acao = `<span class="est-lote-tag">${l.grupo === 'LIVRE' ? 'Excluir (sem vínculo)' : 'Excluir'}</span>`
    const fora = fica || !l.incluir || l.acao === 'NAO'
    return `
        <tr class="${fora ? 'est-lote-fora' : ''}">
            <td><input type="checkbox" ${l.incluir && !fica ? 'checked' : ''} ${fica ? 'disabled' : ''} onclick="loteExclusaoEst.linhas[${n}].incluir = this.checked; desenharLoteExclusaoEst()"></td>
            <td>${escEst(i.codigo || i.id)}</td>
            <td class="est-lote-desc" title="${escEst(i.descricao || '')}">${escEst(i.descricao || '')}</td>
            <td>${escEst(i.unidade || '')}</td>
            <td class="fis-num ${saldo < 0 ? 'fis-negativo' : ''}" title="${escEst(l.locais.map(x => `${x.app} · ${x.local_nome}: ${qtdEst(x.saldo)}`).join('\n'))}">${l.locais.length ? qtdEst(saldo) : '<span class="fin-vazio">—</span>'}</td>
            <td class="est-lote-usos">${usos.length ? escEst(usos.join(' · ')) : '<span class="fin-vazio">nenhum</span>'}</td>
            <td>${acao}</td>
        </tr>`
}

function desenharLoteExclusaoEst() {
    const painel = document.querySelector('[data-lote-excluir]')
    if (!painel || !loteExclusaoEst) return
    const { linhas, filtro, busca } = loteExclusaoEst
    const termo = normalizarTextoEst(busca)
    const destinos = destinosLoteEst()
    const visiveis = []
    linhas.forEach((l, n) => {
        if (filtro && l.grupo !== filtro) return
        if (termo && !normalizarTextoEst(`${l.item.codigo} ${l.item.descricao}`).includes(termo)) return
        visiveis.push(linhaLoteExclusaoEst(l, n, destinos))
    })
    painel.querySelector('[data-linhas-lote]').innerHTML = visiveis.join('') || '<tr><td colspan="7" class="fis-vazio">Nada neste filtro</td></tr>'
    const envio = itensEnvioLoteEst()
    const migrar = envio.filter(i => 'destino_id' in i)
    const faltam = migrar.filter(i => !i.destino_id).length
    const baixar = envio.filter(i => i.zerar).length
    const partes = [`${envio.length.toLocaleString('pt-BR')} ${envio.length === 1 ? 'item será excluído' : 'itens serão excluídos'}`]
    if (migrar.length) partes.push(`${migrar.length} ${migrar.length === 1 ? 'passa' : 'passam'} o saldo para outro item`)
    if (baixar) partes.push(`${baixar} com baixa do saldo`)
    if (destinos.size) partes.push(`${destinos.size} ${destinos.size === 1 ? 'fica' : 'ficam'} como destino`)
    if (faltam) partes.push(`<b class="fis-negativo">${faltam} ${faltam === 1 ? 'linha' : 'linhas'} sem destino escolhido</b>`)
    painel.querySelector('[data-resumo-lote]').innerHTML = partes.join(' · ')
    const btn = painel.querySelector('[data-confirmar-lote]')
    btn.textContent = envio.length ? `Excluir ${envio.length.toLocaleString('pt-BR')} ${envio.length === 1 ? 'item' : 'itens'}` : 'Excluir'
    btn.disabled = !envio.length
}

const normalizarTextoEst = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

// O que vai para o servidor: incluídos, sem "Não excluir" e sem os itens que são destino de alguma linha.
function itensEnvioLoteEst() {
    const destinos = destinosLoteEst()
    return loteExclusaoEst.linhas
        .filter(l => l.incluir && l.acao !== 'NAO' && !destinos.has(String(l.item.id)))
        .map(l => l.grupo !== 'SALDO' ? { item_id: l.item.id }
            : l.acao === 'BAIXAR' ? { item_id: l.item.id, zerar: true }
                : { item_id: l.item.id, destino_id: l.destino?.id || null })
}

function filtrarLoteExclusaoEst(botao) {
    botao.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('ativo', b === botao))
    loteExclusaoEst.filtro = botao.dataset.filtro
    desenharLoteExclusaoEst()
}

function incluirTodosLoteEst(marcar) {
    const { linhas, filtro, busca } = loteExclusaoEst
    const termo = normalizarTextoEst(busca)
    linhas.forEach(l => {
        if (filtro && l.grupo !== filtro) return
        if (termo && !normalizarTextoEst(`${l.item.codigo} ${l.item.descricao}`).includes(termo)) return
        l.incluir = marcar
    })
    desenharLoteExclusaoEst()
}

function acaoTodosLoteEst(acao) {
    loteExclusaoEst.linhas.forEach(l => { if (l.grupo === 'SALDO') l.acao = acao })
    desenharLoteExclusaoEst()
}

// Janela de escolha do destino: n = índice da linha; null = o mesmo destino para todas as linhas com saldo.
function escolherDestinoLinhaEst(n) {
    const l = n === null ? null : loteExclusaoEst.linhas[n]
    const titulo = l ? `Destino do saldo de ${l.item.codigo || l.item.id}` : 'Mesmo destino para todas as linhas com saldo'
    const quem = l
        ? `<p class="est-excluir-nome"><b>${escEst(nomeItemEst(l.item))}</b>${l.item.unidade ? ` <small>${escEst(l.item.unidade)}</small>` : ''}</p>`
        : `<p class="fis-dica">Vale para as ${loteExclusaoEst.linhas.filter(x => x.grupo === 'SALDO').length} linhas com saldo. Depois dá para trocar linha a linha.</p>`
    popup({
        titulo,
        elemento: `
            <div class="fis-form est-excluir-item" data-picker-destino="${n === null ? '' : n}">
                ${quem}
                <label class="fis-campo"><span>Item que fica e recebe o saldo</span>
                    <input type="search" class="fis-input" placeholder="Digite código, descrição ou modelo"
                        oninput="buscarDestinoDepoisEst(this, buscarDestinoLinhaEst)"
                        onkeydown="if (event.key === 'Enter') { event.preventDefault(); buscarDestinoLinhaEst(this) }">
                </label>
                <div class="est-destino-lista" data-resultados-destino><small class="fis-dica">Digite ao menos 2 letras.</small></div>
            </div>`
    })
    setTimeout(() => document.querySelector('[data-picker-destino] input')?.focus(), 50)
}

async function buscarDestinoLinhaEst(input) {
    const termo = input.value.trim()
    const caixa = input.closest('[data-picker-destino]')
    const area = caixa?.querySelector('[data-resultados-destino]')
    if (!area) return
    if (termo.length < 2) { area.innerHTML = '<small class="fis-dica">Digite ao menos 2 letras.</small>'; return }
    const n = caixa.dataset.pickerDestino === '' ? null : Number(caixa.dataset.pickerDestino)
    const origem = n === null ? null : loteExclusaoEst.linhas[n]?.item
    try {
        const { itens } = await apiEstoque('uso-consumo/buscar', { texto: termo })
        const lista = itens.filter(i => String(i.tipo || '').toUpperCase() !== 'SERVIÇO' && String(i.id) !== String(origem?.id))
        loteExclusaoEst.opcoesDestino = new Map(lista.map(i => [String(i.id), i]))
        const un = String(origem?.unidade || '').trim().toUpperCase()
        area.innerHTML = lista.length ? lista.map(i => {
            const dif = un && i.unidade && String(i.unidade).trim().toUpperCase() !== un
            return `<button type="button" class="est-destino-opcao" onclick="definirDestinoLinhaEst('${escEst(i.id)}', this)">
                <b>${escEst(i.codigo || i.id)}</b> ${escEst(i.descricao || '')}
                ${i.unidade ? `<small class="${dif ? 'est-lote-tag aviso' : ''}">${escEst(i.unidade)}</small>` : ''}</button>`
        }).join('') : '<small class="fis-dica">Nada encontrado.</small>'
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function definirDestinoLinhaEst(id, botao) {
    const caixa = botao.closest('[data-picker-destino]')
    const n = caixa.dataset.pickerDestino === '' ? null : Number(caixa.dataset.pickerDestino)
    const destino = loteExclusaoEst.opcoesDestino?.get(String(id))
    if (!destino) return
    const alvo = n === null ? loteExclusaoEst.linhas.filter(l => l.grupo === 'SALDO') : [loteExclusaoEst.linhas[n]]
    for (const l of alvo) {
        if (String(l.item.id) === String(destino.id)) continue
        l.destino = destino
        l.acao = 'MIGRAR'
    }
    removerPopup(botao.closest('.popup')?.id)
    desenharLoteExclusaoEst()
}

// Busca do item destino enquanto digita (espera a pessoa parar 400 ms).
let esperaBuscaDestinoEst = null
function buscarDestinoDepoisEst(input, buscar) {
    clearTimeout(esperaBuscaDestinoEst)
    esperaBuscaDestinoEst = setTimeout(() => buscar(input), 400)
}

async function confirmarLoteExclusaoEst(botao) {
    const painel = document.querySelector('[data-lote-excluir]')
    const itens = itensEnvioLoteEst()
    if (!itens.length) return popup({ mensagem: 'Nenhum item para excluir' })
    const motivo = painel.querySelector('[data-motivo-lote]').value.trim()
    const migrar = itens.filter(i => 'destino_id' in i)
    const baixar = itens.filter(i => i.zerar)
    const faltam = migrar.filter(i => !i.destino_id).length
    if (faltam) return popup({ mensagem: `${faltam} ${faltam === 1 ? 'linha com saldo está' : 'linhas com saldo estão'} sem destino: clique em "Escolher destino" ou mude para "Dar baixa"` })
    if ((migrar.length || baixar.length) && motivo.length < 3) return popup({ mensagem: 'Diga o motivo da exclusão' })
    // Resumo por destino: "3 passam o saldo para 722 · INJETOR POE".
    const porDestino = new Map()
    for (const i of migrar) porDestino.set(i.destino_id, (porDestino.get(i.destino_id) || 0) + 1)
    const nomeDestino = id => {
        const d = loteExclusaoEst.linhas.find(l => String(l.destino?.id) === String(id))?.destino
        return d ? nomeItemEst(d) : id
    }
    const partes = [`<b>${itens.length.toLocaleString('pt-BR')}</b> ${itens.length === 1 ? 'item' : 'itens'} vão sair do cadastro.`]
    for (const [id, q] of porDestino) partes.push(`${q} ${q === 1 ? 'passa' : 'passam'} o saldo para <b>${escEst(nomeDestino(id))}</b>`)
    if (baixar.length) partes.push(`<span class="fis-negativo">${baixar.length} com baixa do saldo.</span>`)
    const ok = await confirmarPopup({ titulo: 'Confirmar exclusão', mensagem: partes.join('<br>'), textoConfirmar: 'Excluir' })
    if (!ok) return
    try {
        overlayAguarde()
        const r = await apiEstoque('itens/excluir', { itens, motivo })
        removerOverlay()
        for (const x of r.resultados) if (x.ok) [...selecaoSaldosEst.keys()].filter(k => k.split(':')[0] === String(x.item_id)).forEach(k => selecaoSaldosEst.delete(k))
        removerPopup(botao.closest('.popup')?.id)
        loteExclusaoEst = null
        if (controles.estoque) paginacao('estoque')
        desenharSelecaoSaldosEst()
        if (!r.falhas) return popup({ mensagem: `${r.excluidos.toLocaleString('pt-BR')} ${r.excluidos === 1 ? 'item excluído' : 'itens excluídos'}.`, imagem: 'imagens/concluido.png' })
        popup({
            titulo: 'Exclusão com pendências',
            elemento: `
                <div class="fis-form est-excluir-item">
                    <p>${r.excluidos.toLocaleString('pt-BR')} excluídos. ${r.falhas.toLocaleString('pt-BR')} não saíram (continuam marcados):</p>
                    <ul class="fis-lista-erros">${r.resultados.filter(x => !x.ok).map(x => `<li><b>${escEst(x.item_id)}</b>: ${escEst(x.erro)}</li>`).join('')}</ul>
                </div>`
        })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------------------------------------------------------- movimentações

// Movimentações no layout das faturas a pagar (.fin-tela): topo só com título e botões, totais no pé das colunas,
// paginação no rodapé e indicadores no painel lateral retrátil (classes do painel dos Créditos IBS/CBS).
// vw_estoque_movimentos: valor = quantidade × custo (saída negativa), sentido = ENTRA/SAI (migrations/estoque-movimentos-valor.sql).
const POR_PAGINA_MOV_EST = 50
const COLUNAS_TOTAL_MOV_EST = ['quantidade', 'valor']
let somasMovEst = null, assinaturaMovEst = null
let painelMovEstAberto = true
// Marcados (valem entre páginas): id -> { quantidade, valor }. Com marcados, o pé soma só eles e o Excel baixa só eles.
const selecaoMovEst = new Map()

async function telaMovimentosEstoque(filtroExtra = null) {
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fis-emitidas est-mov">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Movimentações de estoque</h2>
                    <div class="fin-barra">
                        <button type="button" onclick="baixarExcelMovimentosEst()" title="Com movimentos marcados, baixa só os marcados; sem marcação, todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>
                        <button type="button" onclick="telaEstoque()">${iconeFin('ver')} Saldos</button>
                        <button type="button" onclick="telaLocaisEstoque()">${iconeFin('ver')} Locais</button>
                        ${filtroExtra ? `<button type="button" onclick="telaMovimentosEstoque()">${iconeFin('fechar')} Limpar filtro</button>` : ''}
                    </div>
                </header>
                <div class="fin-corpo${painelMovEstAberto ? '' : ' recolhido'}" data-corpo-mov-est>
                    <div class="fin-tabela-area" data-tabela-mov-est></div>
                    <div class="fin-lateral fis-cred-lateral">
                        <button type="button" class="fin-recolher" onclick="alternarPainelMovEst()" aria-expanded="${painelMovEstAberto}"
                            title="${painelMovEstAberto ? 'Recolher' : 'Mostrar'} os indicadores">${iconeFin('seta')}</button>
                        <aside class="fin-painel fis-cred-painel">
                            <div class="fin-painel-cabeca" title="Indicadores: seguem os filtros da tabela">
                                <span class="fin-avatar">Σ</span>
                                <div class="fin-painel-texto"><b>Indicadores</b><small>Seguem os filtros da tabela. Clique para filtrar.</small></div>
                            </div>
                            <div class="fis-cred-inds" data-indicadores-mov-est><small>Calculando…</small></div>
                        </aside>
                    </div>
                </div>
            </section>
        </div>`
    const area = document.querySelector('[data-tabela-mov-est]')
    try {
        delete controles.movimentosEstoque
        somasMovEst = null
        assinaturaMovEst = null
        selecaoMovEst.clear()
        area.innerHTML = await modTab({
            base: 'vw_estoque_movimentos',
            pag: 'movimentosEstoque',
            body: 'bodyMovimentosEstoque',
            criarLinha: 'criarLinhaMovimentoEstoque',
            caber: true,
            limite: POR_PAGINA_MOV_EST,
            funcaoAdicional: ['aposCarregarMovimentosEst'],
            filtrosFixos: { ...(filtroExtra || {}) },
            ordenar: [{ path: 'data', direcao: 'desc' }],
            colunas: {
                '': {},
                'Data': { chave: 'dia', tipoPesquisa: 'data' },
                'Empresa': { chave: 'app', tipoPesquisa: 'select' },
                'Código': { chave: 'codigo' },
                'Descrição': { chave: 'descricao' },
                'Tipo': { chave: 'tipo', tipoPesquisa: 'select' },
                'Local': { chave: 'local_nome', tipoPesquisa: 'select' },
                'Qtd': { chave: 'quantidade', tipoOrdenacao: 'numero' },
                'Custo unit.': { chave: 'custo_unitario', tipoOrdenacao: 'numero' },
                'Valor': { chave: 'valor', tipoOrdenacao: 'numero' },
                'Origem': { chave: 'origem', tipoPesquisa: 'select' },
                'Documento': { chave: 'participante_nome' },
                'Observação': { chave: 'observacao' },
                'Usuário': { chave: 'usuario', tipoPesquisa: 'select' }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-mov-est></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-mov-est hidden></div>')
        await paginacao('movimentosEstoque')
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao abrir as movimentações: ${escEst(err.message)}` })
    }
}

function alternarPainelMovEst(abrir = null) {
    const corpo = document.querySelector('[data-corpo-mov-est]')
    if (!corpo) return
    const aberto = abrir ?? corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !aberto)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(aberto))
    if (botao) botao.title = `${aberto ? 'Recolher' : 'Mostrar'} os indicadores`
    painelMovEstAberto = aberto
}

function criarLinhaMovimentoEstoque(m) {
    const t = TIPOS_MOVIMENTO[m.tipo] || {}
    const q = Number(m.quantidade)
    const v = Number(m.valor)
    const id = escEst(m.id)
    const docTexto = m.documento_id ? `NF ${m.documento_numero || ''} ${m.participante_nome || ''}`.trim()
        : m.inventario_id ? 'Inventário' : m.origem === 'REQUISICAO' ? 'Requisição' : ''
    const doc = m.documento_id
        ? `<span class="fis-link" onclick="event.stopPropagation(); abrirDocumentoFiscal('${escEst(m.documento_id)}')">NF ${escEst(m.documento_numero || '')}</span> ${escEst(m.participante_nome || '')}`
        : escEst(docTexto)
    return `
        <tr class="fin-linha${m.estornado ? ' fis-estornado' : ''}" ondblclick="detalheItemEstoque('${escEst(m.item_id)}')" title="Duplo clique abre o item">
            <td class="fin-col-marcar">
                <input type="checkbox" class="fin-marcar" data-marcar-mov value="${id}" data-qtd="${Number(m.quantidade) || 0}" data-valor="${Number(m.valor) || 0}" ${selecaoMovEst.has(String(m.id)) ? 'checked' : ''}
                    onclick="event.stopPropagation(); marcarMovEst(this)" ondblclick="event.stopPropagation()" aria-label="Marcar movimento">
            </td>
            <td class="fin-centro">${new Date(m.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
            <td class="fin-centro">${escEst(m.app || '')}</td>
            <td class="fin-centro fin-doc"><span class="fis-link" onclick="event.stopPropagation(); detalheItemEstoque('${escEst(m.item_id)}')" title="Abrir o item">${escEst(m.codigo)}</span></td>
            <td class="fin-obs fin-nome" title="${escEst(m.descricao || '')}"><span class="fin-obs-txt">${escEst(m.descricao || '')}</span></td>
            <td>${etiquetaEst(t.texto || m.tipo, t.cor)}${m.estornado ? ' <small>(estornado)</small>' : ''}</td>
            <td class="fin-obs est-mov-local" title="${escEst(m.local_nome || '')}"><span class="fin-obs-txt">${escEst(m.local_nome || '')}</span></td>
            <td class="fis-num ${q < 0 ? 'fis-negativo' : 'fis-positivo'}"><b>${q > 0 ? '+' : ''}${qtdEst(q)}</b></td>
            <td class="fis-num">${m.custo_unitario != null ? dinheiro(m.custo_unitario) : '<span class="fin-vazio">—</span>'}</td>
            <td class="fis-num ${v < 0 ? 'fis-negativo' : ''}">${m.valor != null ? dinheiro(v) : '<span class="fin-vazio">—</span>'}</td>
            <td>${escEst(ORIGENS_MOVIMENTO[m.origem] || m.origem)}</td>
            <td>${doc}</td>
            <td class="fin-obs" title="${escEst(m.observacao || '')}"><span class="fin-obs-txt">${escEst(m.observacao || '')}</span></td>
            <td>${escEst(m.usuario || '')}</td>
        </tr>`
}

async function aposCarregarMovimentosEst() {
    const tabela = document.getElementById('bodyMovimentosEstoque')?.closest('table')
    if (!tabela) return
    const th = tabela.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todos-mov]'))
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todos-mov title="Marcar todos desta página" onclick="event.stopPropagation(); marcarTodosMovEst(this)">'
    const filtro = tabela.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.movimentosEstoque?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (COLUNAS_TOTAL_MOV_EST.includes(chave)) { td.dataset.totalMovEst = chave; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('movimentosEstoque', { prefKey: 'movimentos_estoque' })
    desenharRodapeMovEst()
    desenharSelecaoMovEst()
    await somarMovimentosEst()
}

async function somarMovimentosEst() {
    const ctrl = controles.movimentosEstoque
    if (!ctrl) return
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos)
    const assinatura = JSON.stringify(filtros)
    if (assinatura !== assinaturaMovEst) {
        assinaturaMovEst = assinatura
        indicadoresMovimentosEst(filtros || {})
        const somas = await Promise.all(COLUNAS_TOTAL_MOV_EST.map(async path => {
            try { return Number((await contarPorCampo({ base: 'vw_estoque_movimentos', path, modo: 'soma', filtros }))?.total || 0) } catch { return null }
        }))
        if (assinatura !== assinaturaMovEst) return
        somasMovEst = somas
    }
    escreverTotaisMovEst()
}

// Pé das colunas: com marcados, soma só eles; sem marcação, o filtro inteiro.
function escreverTotaisMovEst() {
    const n = selecaoMovEst.size
    COLUNAS_TOTAL_MOV_EST.forEach((path, i) => {
        const td = document.querySelector(`[data-total-mov-est="${path}"]`)
        if (!td) return
        const formatar = v => v == null ? '—' : path === 'valor' ? dinheiro(Math.round(v * 100) / 100) : qtdEst(v)
        if (n) {
            const soma = [...selecaoMovEst.values()].reduce((s, m) => s + (Number(path === 'valor' ? m.valor : m.quantidade) || 0), 0)
            td.title = `Soma dos ${n} movimento(s) marcado(s). Desmarque todos para ver o total do filtro.`
            td.innerHTML = `${i === 0 ? `<small class="fin-total-rotulo">${n} marcado${n === 1 ? '' : 's'}</small> ` : ''}<span class="fin-sigma">Σ</span> ${formatar(soma)}`
            td.classList.add('fin-total-selecao')
        } else {
            td.title = 'Total de todos os movimentos do filtro'
            td.innerHTML = `<span class="fin-sigma">Σ</span> ${formatar(somasMovEst?.[i])}`
            td.classList.remove('fin-total-selecao')
        }
    })
}

function marcarMovEst(caixa) {
    if (caixa.checked) selecaoMovEst.set(caixa.value, { quantidade: Number(caixa.dataset.qtd) || 0, valor: Number(caixa.dataset.valor) || 0 })
    else selecaoMovEst.delete(caixa.value)
    desenharSelecaoMovEst()
}

function marcarTodosMovEst(caixa) {
    document.querySelectorAll('#bodyMovimentosEstoque [data-marcar-mov]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) selecaoMovEst.set(c.value, { quantidade: Number(c.dataset.qtd) || 0, valor: Number(c.dataset.valor) || 0 })
        else selecaoMovEst.delete(c.value)
    })
    desenharSelecaoMovEst()
}

function limparSelecaoMovEst() {
    selecaoMovEst.clear()
    document.querySelectorAll('#bodyMovimentosEstoque [data-marcar-mov]').forEach(c => { c.checked = false })
    desenharSelecaoMovEst()
}

async function selecionarTodosFiltroMovEst() {
    const ctrl = controles.movimentosEstoque
    if (!ctrl) return
    overlayAguarde()
    try {
        const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_estoque_movimentos', filtros, pagina, limite: 2000 })
            ;(r?.resultados || []).forEach(m => selecaoMovEst.set(String(m.id), { quantidade: Number(m.quantidade) || 0, valor: Number(m.valor) || 0 }))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        document.querySelectorAll('#bodyMovimentosEstoque [data-marcar-mov]').forEach(c => { c.checked = selecaoMovEst.has(c.value) })
        desenharSelecaoMovEst()
    } catch (err) {
        popup({ mensagem: `Falha ao marcar os movimentos do filtro: ${escEst(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoMovEst() {
    const pagina = [...document.querySelectorAll('#bodyMovimentosEstoque [data-marcar-mov]')]
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todos = document.querySelector('[data-marcar-todos-mov]')
    if (todos) {
        todos.checked = paginaToda
        todos.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-mov-est]')
    if (aviso) {
        const n = selecaoMovEst.size
        const total = Number(document.getElementById('resultados_movimentosEstoque')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? 'movimento' : 'movimentos'}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparSelecaoMovEst()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodosFiltroMovEst()">selecionar todos os ${plural(total)} deste filtro</a>`
            : `Você selecionou ${n === total ? 'todos os ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    escreverTotaisMovEst()
}

// Indicadores do painel lateral: mesmos filtros da tabela.
async function indicadoresMovimentosEst(filtros = {}) {
    const alvo = document.querySelector('[data-indicadores-mov-est]')
    if (!alvo) return
    const base = 'vw_estoque_movimentos'
    const soma = async (path, extra = {}) => {
        try { return await contarPorCampo({ base, path, modo: 'soma', filtros: { ...filtros, ...extra } }) } catch { return null }
    }
    const contar = async path => {
        try { return await contarPorCampo({ base, path, filtros }) } catch { return null }
    }
    const [entra, sai, total, origens] = await Promise.all([
        soma('valor', { sentido: { op: '=', value: 'ENTRA' } }),
        soma('valor', { sentido: { op: '=', value: 'SAI' } }),
        soma('valor'),
        contar('origem')
    ])
    if (!document.querySelector('[data-indicadores-mov-est]')) return
    const qtd = n => Number(n || 0).toLocaleString('pt-BR')
    const din = r => r == null ? '—' : dinheiro(Math.abs(Number(r.total) || 0))
    const ind = (valor, texto, cor, acao, descricao) => acao
        ? `<button type="button" class="fis-cred-ind" style="--cor: ${cor}" onclick="${acao}" title="${escEst(descricao)}">
            <span>${texto}</span><b>${valor}</b><small>${escEst(descricao)}</small></button>`
        : `<div class="fis-cred-ind" style="--cor: ${cor}" title="${escEst(descricao)}">
            <span>${texto}</span><b>${valor}</b><small>${escEst(descricao)}</small></div>`
    const liquido = Number(total?.total) || 0
    const listaOrigens = Object.entries(origens || {})
        .filter(([k]) => k !== 'total' && k !== 'todos')
        .sort((a, b) => b[1] - a[1])
    alvo.innerHTML = `
        ${ind(qtd(total?.todos), 'Movimentos', '#334155', '', 'Lançamentos no filtro (entradas, saídas, ajustes e estornos).')}
        ${ind(din(entra), `Entraram (${qtd(entra?.todos)})`, '#15803d', `telaMovimentosEstoque({ sentido: { op: '=', value: 'ENTRA' } })`, 'Valor que entrou no estoque, pelo custo. Clique para ver só as entradas.')}
        ${ind(din(sai), `Saíram (${qtd(sai?.todos)})`, '#b91c1c', `telaMovimentosEstoque({ sentido: { op: '=', value: 'SAI' } })`, 'Valor que saiu do estoque, pelo custo. Clique para ver só as saídas.')}
        ${ind(`${liquido < 0 ? '−' : '+'} ${dinheiro(Math.abs(liquido))}`, 'Saldo do período', liquido < 0 ? '#b91c1c' : '#15803d', '', 'Entradas menos saídas no filtro: quanto o estoque cresceu ou diminuiu.')}
        ${listaOrigens.map(([origem, n]) => ind(qtd(n), ORIGENS_MOVIMENTO[origem] || origem, '#64748b',
            `telaMovimentosEstoque({ origem: { op: '=', value: '${escEst(origem)}' } })`, 'Movimentos desta origem. Clique para filtrar.')).join('')}`
}

function desenharRodapeMovEst() {
    const alvo = document.querySelector('[data-rodape-mov-est]')
    const ctrl = controles.movimentosEstoque
    if (!alvo || !ctrl) return
    const total = Number(document.getElementById('resultados_movimentosEstoque')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_MOV_EST + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_MOV_EST)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaMovEst(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} movimento${total === 1 ? '' : 's'}</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaMovEst(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaMovEst(n) {
    const ctrl = controles.movimentosEstoque
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeMovEst()
    ctrl.pagina = pagina
    await paginacao('movimentosEstoque')
}

async function baixarExcelMovimentosEst() {
    const ctrl = controles.movimentosEstoque
    if (!ctrl) return
    overlayAguarde()
    try {
        const marcadas = [...selecaoMovEst.keys()]
        const filtros = marcadas.length
            ? { id: { modo: 'OR', regras: marcadas.map(id => ({ op: '=', value: id })) } }
            : combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        const linhas = []
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_estoque_movimentos', filtros, ordenar: ctrl.ordenar || [{ path: 'data', direcao: 'desc' }], pagina, limite: 2000 })
            linhas.push(...(r?.resultados || []))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        await baixarExcelRelatorioGCS({
            titulo: 'Movimentações de estoque',
            resumo: `${linhas.length} movimento(s)`,
            filtrosTexto: marcadas.length ? `Movimentos marcados na tela: ${marcadas.length}` : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todos os movimentos)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Data', largura: 16, valor: d => new Date(d.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Código', largura: 10, centro: true, valor: d => d.codigo || '' },
                { titulo: 'Descrição', largura: 42, valor: d => d.descricao || '' },
                { titulo: 'Tipo', largura: 13, valor: d => TIPOS_MOVIMENTO[d.tipo]?.texto || d.tipo || '' },
                { titulo: 'Local', largura: 18, valor: d => d.local_nome || '' },
                { titulo: 'Qtd', largura: 9, soma: true, valor: d => Number(d.quantidade) || 0 },
                { titulo: 'Custo unit.', largura: 13, tipo: 'moeda', valor: d => Number(d.custo_unitario) || 0 },
                { titulo: 'Valor', largura: 14, tipo: 'moeda', soma: true, valor: d => Number(d.valor) || 0 },
                { titulo: 'Origem', largura: 20, valor: d => ORIGENS_MOVIMENTO[d.origem] || d.origem || '' },
                { titulo: 'Documento', largura: 30, valor: d => d.documento_id ? `NF ${d.documento_numero || ''} ${d.participante_nome || ''}`.trim() : '' },
                { titulo: 'Observação', largura: 30, valor: d => d.observacao || '' },
                { titulo: 'Usuário', largura: 14, valor: d => d.usuario || '' }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escEst(err.message)}` })
    } finally {
        removerOverlay()
    }
}

// ---------------------------------------------------------------- inventário

async function telaInventarios() {
    overlayAguarde()
    try {
        const { inventarios } = await apiEstoque('inventarios')
        removerOverlay()
        const abertos = inventarios.filter(i => i.status === 'ABERTO')
        tela.innerHTML = `
            <div class="pagina-conteudo fis-pagina">
                <div class="cabecalho-pagina"><h2>Inventário</h2></div>
                <div class="fis-painel">
                    <div class="fis-explica">
                        A contagem física de <b>um local</b> define o saldo de verdade dele. Ao <b>fechar</b>, o que faltou vai
                        para o local <b>Divergências</b> da empresa (fica rastreável até ser achado ou baixado) e o que sobrou
                        entra como ajuste de inventário. O primeiro inventário é o <b>marco zero</b> do estoque do GCS
                        (os saldos do Omie não são importados).
                    </div>
                    <div class="fis-acoes-claras">
                        ${abertos.map(a => `<button type="button" class="fis-botao" onclick="abrirContagemInventario('${escEst(a.id)}')">Continuar: ${escEst(a.descricao)}</button>`).join('')}
                        <button type="button" class="${abertos.length ? 'fis-mini' : 'fis-botao'}" onclick="novoInventario()">Abrir inventário</button>
                        <button type="button" class="fis-mini" onclick="telaEstoque()">Ver saldos</button>
                    </div>
                    <table class="fis-tabela">
                        <thead><tr><th>Inventário</th><th>Local</th><th>Situação</th><th>Itens contados</th><th>Aberto em</th><th>Fechado em</th><th></th></tr></thead>
                        <tbody>${inventarios.map(i => `
                            <tr>
                                <td>${escEst(i.descricao)}</td>
                                <td>${escEst(i.local_app ? `${i.local_app} · ${i.local_nome}` : '')}</td>
                                <td>${etiquetaEst(i.status, { ABERTO: '#d97706', FECHADO: '#15803d', CANCELADO: '#64748b' }[i.status])}</td>
                                <td class="fis-num">${i.contados}</td>
                                <td>${new Date(i.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} <small>${escEst(i.criado_por || '')}</small></td>
                                <td>${i.fechado_em ? new Date(i.fechado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''} <small>${escEst(i.fechado_por || '')}</small></td>
                                <td><button type="button" class="fis-mini" onclick="abrirContagemInventario('${escEst(i.id)}')">${i.status === 'ABERTO' ? 'Contar' : 'Ver'}</button></td>
                            </tr>`).join('') || '<tr><td colspan="7" class="fis-vazio">Nenhum inventário ainda.</td></tr>'}
                        </tbody>
                    </table>
                </div>
            </div>`
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function novoInventario() {
    let locais
    try { locais = await locaisEstoque(true) } catch (err) { return popup({ mensagem: mensagemErroEst(err) }) }
    popup({
        titulo: 'Abrir inventário',
        linhas: [{
            elemento: `
                <div class="fis-form" data-novo-inventario>
                    <label class="fis-campo"><span>Local a contar</span><select class="fis-input" name="local_id">${opcoesLocaisEst(locais, locais.find(l => l.padrao && l.app === 'AC')?.id)}</select></label>
                    <label class="fis-campo"><span>Nome <small>(opcional)</small></span><input class="fis-input" name="descricao" placeholder="ex.: Inventário de novembro"></label>
                </div>`
        }],
        botoes: [{ texto: 'Abrir', img: 'concluido', funcao: 'confirmarNovoInventario(this)' }]
    })
}

async function confirmarNovoInventario(botao) {
    const form = document.querySelector('[data-novo-inventario]')
    try {
        const { id } = await apiEstoque('inventario/abrir', {
            local_id: form.querySelector('[name="local_id"]').value, descricao: form.querySelector('[name="descricao"]').value
        })
        removerPopup(botao?.closest('.popup')?.id)
        abrirContagemInventario(id)
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

const estadoInventario = { id: null, itens: [], filtro: '', soContados: false }

async function abrirContagemInventario(id) {
    overlayAguarde()
    try {
        const { inventario, itens } = await apiEstoque('inventario', { id })
        removerOverlay()
        Object.assign(estadoInventario, { id, itens, inventario, filtro: '', soContados: inventario.status !== 'ABERTO' })
        const aberto = inventario.status === 'ABERTO'
        tela.innerHTML = `
            <div class="pagina-conteudo fis-pagina">
                <div class="cabecalho-pagina"><h2>${escEst(inventario.descricao)}</h2><small class="est-sub">${escEst(inventario.local_app || '')} · ${escEst(inventario.local_nome || '')}</small></div>
                <div class="fis-painel">
                    <div class="fis-barra-clara">
                        <input class="fis-input fis-busca" placeholder="Buscar item (código, descrição)…" oninput="filtrarInventario(this.value)">
                        <label class="fis-check"><input type="checkbox" ${estadoInventario.soContados ? 'checked' : ''} onchange="estadoInventario.soContados = this.checked; desenharInventario()"> Só contados</label>
                        <span class="fis-resumo-inline" data-resumo-inventario></span>
                        ${aberto ? `
                            <button type="button" class="fis-botao" onclick="fecharInventarioTela()">Fechar inventário</button>
                            <button type="button" class="fis-mini" onclick="cancelarInventarioTela()">Cancelar</button>` : ''}
                        <button type="button" class="fis-mini" onclick="telaInventarios()">Voltar</button>
                    </div>
                    <div class="fis-tabela-rolagem fis-alta">
                        <table class="fis-tabela">
                            <thead><tr><th>Código</th><th>Descrição</th><th>Un.</th><th>Saldo no local</th><th>Contado</th><th>Diferença</th></tr></thead>
                            <tbody data-inventario></tbody>
                        </table>
                    </div>
                </div>
            </div>`
        desenharInventario()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function filtrarInventario(valor) {
    estadoInventario.filtro = String(valor || '').toLowerCase()
    desenharInventario()
}

function desenharInventario() {
    const corpo = document.querySelector('[data-inventario]')
    if (!corpo) return
    const { itens, filtro, soContados, inventario } = estadoInventario
    const aberto = inventario.status === 'ABERTO'
    const lista = itens.filter(i =>
        (!soContados || i.quantidade_contada != null)
        && (!filtro || `${i.codigo} ${i.descricao}`.toLowerCase().includes(filtro)))
    const limite = 300
    corpo.innerHTML = lista.slice(0, limite).map(i => {
        const base = aberto ? Number(i.saldo) : Number(i.saldo_no_fechamento ?? i.saldo)
        const dif = i.quantidade_contada == null ? null : Number(i.quantidade_contada) - base
        return `
            <tr data-item="${escEst(i.item_id)}">
                <td>${escEst(i.codigo)}</td>
                <td class="fis-descricao">${escEst(i.descricao)}</td>
                <td>${escEst(i.unidade)}</td>
                <td class="fis-num">${qtdEst(base)}</td>
                <td>${aberto
                    ? `<input class="fis-input fis-contagem" type="number" min="0" step="any" value="${i.quantidade_contada ?? ''}" onchange="salvarContagem('${escEst(i.item_id)}', this)">`
                    : qtdEst(i.quantidade_contada)}</td>
                <td class="fis-num ${dif < 0 ? 'fis-negativo' : dif > 0 ? 'fis-positivo' : ''}">${dif == null ? '' : `${dif > 0 ? '+' : ''}${qtdEst(dif)}`}</td>
            </tr>`
    }).join('') + (lista.length > limite ? `<tr><td colspan="6" class="fis-vazio">Mostrando ${limite} de ${lista.length}: use a busca.</td></tr>` : '')
    const contados = itens.filter(i => i.quantidade_contada != null)
    const comDif = contados.filter(i => Number(i.quantidade_contada) !== Number(aberto ? i.saldo : i.saldo_no_fechamento ?? i.saldo))
    const resumo = document.querySelector('[data-resumo-inventario]')
    if (resumo) resumo.textContent = `${contados.length} contados · ${comDif.length} com diferença`
}

async function salvarContagem(itemId, input) {
    const valor = input.value === '' ? null : input.value
    input.classList.remove('fis-salvo', 'fis-erro')
    try {
        await apiEstoque('inventario/contar', { id: estadoInventario.id, item_id: itemId, quantidade: valor })
        const item = estadoInventario.itens.find(i => i.item_id === itemId)
        if (item) item.quantidade_contada = valor == null ? null : Number(valor)
        input.classList.add('fis-salvo')
        const linha = input.closest('tr')
        const dif = valor == null ? null : Number(valor) - Number(item.saldo)
        linha.lastElementChild.className = `fis-num ${dif < 0 ? 'fis-negativo' : dif > 0 ? 'fis-positivo' : ''}`
        linha.lastElementChild.textContent = dif == null ? '' : `${dif > 0 ? '+' : ''}${qtdEst(dif)}`
        const contados = estadoInventario.itens.filter(i => i.quantidade_contada != null)
        const resumo = document.querySelector('[data-resumo-inventario]')
        if (resumo) resumo.textContent = `${contados.length} contados · ${contados.filter(i => Number(i.quantidade_contada) !== Number(i.saldo)).length} com diferença`
    } catch (err) {
        input.classList.add('fis-erro')
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function fecharInventarioTela() {
    const contados = estadoInventario.itens.filter(i => i.quantidade_contada != null)
    const comDif = contados.filter(i => Number(i.quantidade_contada) !== Number(i.saldo))
    const ok = await confirmarPopup({
        titulo: 'Fechar inventário',
        mensagem: `${contados.length} itens contados, ${comDif.length} com diferença.<br>O que faltou vai para o local <b>Divergências</b> da empresa; o que sobrou entra como ajuste. Itens não contados ficam como estão.<br><b>Depois de fechado não dá para alterar a contagem.</b>`,
        textoConfirmar: 'Fechar e ajustar'
    })
    if (!ok) return
    try {
        overlayAguarde()
        const r = await apiEstoque('inventario/fechar', { id: estadoInventario.id })
        removerOverlay()
        popup({ mensagem: `Inventário fechado: ${r.ajustados} itens ajustados de ${r.contados} contados${r.enviadosDivergencia ? ` (${r.enviadosDivergencia} com falta foram para Divergências)` : ''}.`, imagem: 'imagens/concluido.png' })
        telaInventarios()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function cancelarInventarioTela() {
    const ok = await confirmarPopup({ titulo: 'Cancelar inventário', mensagem: 'A contagem é descartada e nenhum saldo muda.', textoConfirmar: 'Cancelar inventário' })
    if (!ok) return
    try {
        await apiEstoque('inventario/cancelar', { id: estadoInventario.id })
        telaInventarios()
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------------------------------------------------------- locais

async function telaLocaisEstoque() {
    overlayAguarde()
    try {
        const locais = await locaisEstoque(true)
        removerOverlay()
        const empresas = [...new Set(locais.map(l => l.app))]
        tela.innerHTML = `
            <div class="pagina-conteudo fis-pagina">
                <div class="cabecalho-pagina"><h2>Locais de estoque</h2></div>
                <div class="fis-painel">
                    <div class="fis-explica">
                        Cada empresa tem os seus locais (Matriz, Galpão…). Transferências só entre locais da <b>mesma empresa</b>:
                        entre empresas a mercadoria passa por nota fiscal (saída numa, entrada na outra).
                        <b>Divergências</b> guarda as faltas encontradas nos inventários até serem achadas (transfira de volta) ou baixadas (ajuste).
                        <b>Uso e consumo</b> recebe os itens marcados assim na nota recebida e sai pelas requisições conferidas pela Logística.
                    </div>
                    <div class="fis-acoes-claras">
                        <button type="button" class="fis-botao" onclick="formularioLocalEstoque()">+ Local</button>
                        <button type="button" class="fis-mini" onclick="formularioTransferenciaEstoque()">Transferir itens</button>
                        <button type="button" class="fis-mini" onclick="telaEstoque()">Saldos</button>
                    </div>
                    ${empresas.map(app => `
                        <div class="est-empresa">
                            <h3>${escEst(app)}</h3>
                            <div class="est-locais">${locais.filter(l => l.app === app).map(l => `
                                <button type="button" class="est-local ${l.tipo === 'DIVERGENCIA' ? 'divergencia' : ''} ${l.tipo === 'USO_CONSUMO' ? 'uso-consumo' : ''} ${l.ativo ? '' : 'inativo'}" onclick="abrirLocalEstoque('${escEst(l.id)}')">
                                    <span class="est-local-nome">${escEst(l.nome)}${l.padrao ? ' <small>padrão</small>' : ''}${l.ativo ? '' : ' <small>desativado</small>'}</span>
                                    <b>${Number(l.itens || 0)}</b><span>item(ns) com saldo</span>
                                </button>`).join('')}
                            </div>
                        </div>`).join('')}
                </div>
            </div>`
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function abrirLocalEstoque(localId) {
    overlayAguarde()
    try {
        const [locais, { saldos }] = await Promise.all([locaisEstoque(), apiEstoque('locais/saldos', { local_id: localId })])
        removerOverlay()
        const l = locais.find(x => x.id === localId) || {}
        // Resumo do local: itens, positivos/negativos, valor (saldo positivo × custo médio) e último movimento.
        const negativos = saldos.filter(s => Number(s.saldo) < 0)
        const positivos = saldos.filter(s => Number(s.saldo) > 0)
        const valor = positivos.reduce((t, s) => t + (s.custo_medio != null ? Number(s.saldo) * Number(s.custo_medio) : 0), 0)
        const semCusto = positivos.filter(s => s.custo_medio == null).length
        const ultimo = saldos.reduce((m, s) => s.ultimo_movimento && (!m || s.ultimo_movimento > m) ? s.ultimo_movimento : m, null)
        const data = v => v ? new Date(v).toLocaleDateString('pt-BR') : '—'
        const resumo = (rotulo, valorTexto, cor = '#334155', dica = '') =>
            `<div class="est-local-resumo-item" style="--cor: ${cor}" ${dica ? `title="${escEst(dica)}"` : ''}><span>${rotulo}</span><b>${valorTexto}</b></div>`
        popup({
            titulo: `${l.app} · ${l.nome}`,
            elemento: `
                <div class="fis-painel est-local" data-local-estoque="${escEst(localId)}">
                    <div class="est-local-resumo">
                            ${resumo('Itens', saldos.length.toLocaleString('pt-BR'))}
                            ${resumo('Com saldo', positivos.length.toLocaleString('pt-BR'), '#15803d')}
                            ${resumo('Negativos', negativos.length.toLocaleString('pt-BR'), negativos.length ? '#b91c1c' : '#64748b', 'Saiu mais do que entrou registrado neste local')}
                            ${resumo('Valor em estoque', dinheiro(valor), '#0f766e', semCusto ? `${semCusto} item(ns) com saldo ainda sem custo médio não entram na soma` : 'Saldo positivo × custo médio')}
                        ${resumo('Último movimento', data(ultimo))}
                    </div>
                    ${negativos.length ? `
                    <div class="est-local-aviso">
                        <svg class="est-local-aviso-icone" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#b91c1c"/><rect x="7" y="3.5" width="2" height="6" rx="1" fill="#fff"/><circle cx="8" cy="12" r="1.2" fill="#fff"/></svg>
                        <span><strong>${negativos.length} item(ns) negativos:</strong> saíram (nota emitida, requisição) sem entrada registrada aqui,
                        normalmente porque o estoque ainda não teve o marco zero. Um <span class="fis-link" onclick="removerTodosPopups(); telaInventarios()">inventário deste local</span> acerta os saldos.</span>
                    </div>` : ''}
                    <div class="est-local-barra">
                        ${saldos.length ? `
                        <input class="fis-input est-local-busca" placeholder="Buscar código ou descrição…" oninput="filtrarItensLocalEst(this)">
                        <div class="fluxo-chave-empresa est-local-chips" role="group" aria-label="Filtrar itens">
                            <button type="button" class="ativo" data-filtro-local="todos" onclick="filtrarItensLocalEst(this)">Todos <small>${saldos.length}</small></button>
                            <button type="button" data-filtro-local="negativos" onclick="filtrarItensLocalEst(this)">Negativos <small>${negativos.length}</small></button>
                            <button type="button" data-filtro-local="positivos" onclick="filtrarItensLocalEst(this)">Com saldo <small>${positivos.length}</small></button>
                        </div>` : ''}
                        <div class="est-local-acoes">
                            ${saldos.length ? `<button type="button" class="fis-botao" onclick="formularioTransferenciaEstoque('${escEst(localId)}')">Transferir daqui</button>` : ''}
                            ${l.tipo === 'DIVERGENCIA' ? '' : `<button type="button" class="fis-mini" onclick="formularioLocalEstoque('${escEst(localId)}')">Editar local</button>`}
                            ${l.tipo === 'USO_CONSUMO' ? `<button type="button" class="fis-mini" onclick="telaUsoConsumoEstoque()">Requisições a conferir</button>` : ''}
                        </div>
                    </div>
                    ${saldos.length ? `
                    <div class="est-local-rolagem">
                        <table class="est-local-tabela">
                            <thead><tr><th>Código</th><th>Descrição</th><th>Un.</th><th class="fis-num">Saldo</th><th class="fis-num">Custo médio</th><th class="fis-num">Valor</th><th>Último mov.</th></tr></thead>
                            <tbody>${saldos.map(s => {
                                const q = Number(s.saldo)
                                const v = s.custo_medio != null ? q * Number(s.custo_medio) : null
                                return `
                                <tr data-sinal="${q < 0 ? 'negativos' : 'positivos'}" data-busca="${escEst(`${s.codigo} ${s.descricao}`.toLowerCase())}"
                                    onclick="detalheItemEstoque('${escEst(s.item_id)}')" title="Abrir o item">
                                    <td class="est-local-codigo">${escEst(s.codigo)}</td>
                                    <td class="est-local-desc" title="${escEst(s.descricao)}">${escEst(s.descricao)}</td>
                                    <td class="est-local-un">${escEst(s.unidade || '')}</td>
                                    <td class="fis-num"><span class="est-local-saldo ${q < 0 ? 'neg' : 'pos'}">${q > 0 ? '' : '−'}${qtdEst(Math.abs(q))}</span></td>
                                    <td class="fis-num">${s.custo_medio != null ? dinheiro(s.custo_medio) : '<span class="est-local-nada">—</span>'}</td>
                                    <td class="fis-num ${v != null && v < 0 ? 'fis-negativo' : ''}">${v != null ? dinheiro(v) : '<span class="est-local-nada">—</span>'}</td>
                                    <td>${data(s.ultimo_movimento)}</td>
                                </tr>`
                            }).join('')}
                            </tbody>
                        </table>
                        <div class="fis-vazio" data-local-vazio hidden>Nenhum item com esse filtro.</div>
                    </div>` : '<div class="fis-vazio">Nenhum item com saldo neste local.</div>'}
                </div>`
        })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// Busca e filtros (Todos / Negativos / Com saldo) da janela do local, sem ir ao servidor.
function filtrarItensLocalEst(origem) {
    const painel = origem.closest('.est-local')
    if (!painel) return
    if (origem.dataset.filtroLocal)
        painel.querySelectorAll('[data-filtro-local]').forEach(b => b.classList.toggle('ativo', b === origem))
    const filtro = painel.querySelector('[data-filtro-local].ativo')?.dataset.filtroLocal || 'todos'
    const busca = (painel.querySelector('.est-local-busca')?.value || '').trim().toLowerCase()
    let visiveis = 0
    painel.querySelectorAll('.est-local-tabela tbody tr').forEach(tr => {
        const ok = (filtro === 'todos' || tr.dataset.sinal === filtro) && (!busca || tr.dataset.busca.includes(busca))
        tr.hidden = !ok
        if (ok) visiveis++
    })
    const vazio = painel.querySelector('[data-local-vazio]')
    if (vazio) vazio.hidden = visiveis > 0
}

async function formularioLocalEstoque(localId = null) {
    let locais
    try { locais = await locaisEstoque() } catch (err) { return popup({ mensagem: mensagemErroEst(err) }) }
    const l = localId ? locais.find(x => x.id === localId) : null
    const empresas = [...new Set(locais.map(x => x.app))]
    popup({
        titulo: l ? `Editar local · ${l.app}` : 'Novo local de estoque',
        linhas: [{
            elemento: `
                <div class="fis-form" data-form-local data-id="${escEst(localId || '')}">
                    <div class="fis-grade">
                        ${l ? '' : `<label class="fis-campo"><span>Empresa</span><select class="fis-input" name="app">${empresas.map(a => `<option value="${escEst(a)}">${escEst(a)}</option>`).join('')}</select></label>`}
                        <label class="fis-campo fis-largo"><span>Nome</span><input class="fis-input" name="nome" maxlength="60" value="${escEst(l?.nome || '')}" placeholder="ex.: Galpão, Almoxarifado da obra X"></label>
                    </div>
                    ${l?.tipo === 'USO_CONSUMO' ? '' : `<label class="fis-check"><input type="checkbox" name="padrao" ${l?.padrao ? 'checked disabled' : ''}> Local padrão da empresa <small>(notas emitidas saem daqui; as recebidas sugerem este)</small></label>`}
                    ${l && !l.padrao ? `<label class="fis-check"><input type="checkbox" name="ativo" ${l.ativo ? 'checked' : ''}> Ativo</label>` : ''}
                    <label class="fis-campo"><span>Observação</span><input class="fis-input" name="observacao" maxlength="300" value="${escEst(l?.observacao || '')}"></label>
                </div>`
        }],
        botoes: [{ texto: 'Salvar', img: 'salvo', funcao: 'salvarLocalEstoque(this)' }]
    })
}

async function salvarLocalEstoque(botao) {
    const form = document.querySelector('[data-form-local]')
    const v = n => form.querySelector(`[name="${n}"]`)
    try {
        overlayAguarde()
        await apiEstoque('locais/salvar', {
            id: form.dataset.id || undefined, app: v('app')?.value, nome: v('nome').value,
            padrao: Boolean(v('padrao')?.checked), ativo: v('ativo') ? v('ativo').checked : undefined, observacao: v('observacao').value
        })
        removerOverlay()
        removerPopup(botao?.closest('.popup')?.id)
        document.querySelectorAll('[data-local-estoque]').forEach(p => removerPopup(p.closest('.popup')?.id))
        telaLocaisEstoque()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// Transferência: escolhe origem e destino (mesma empresa) e as quantidades dos itens que estão na origem.
async function formularioTransferenciaEstoque(de = null) {
    let locais
    try { locais = await locaisEstoque() } catch (err) { return popup({ mensagem: mensagemErroEst(err) }) }
    const origem = de || locais.find(l => l.padrao && l.app === 'AC')?.id
    popup({
        titulo: 'Transferir itens entre locais',
        linhas: [{
            elemento: `
                <div class="fis-form est-transferencia" data-form-transferencia>
                    <div class="fis-grade">
                        <label class="fis-campo fis-largo"><span>De</span><select class="fis-input" name="de" onchange="trocarOrigemTransferencia()">${opcoesLocaisEst(locais, origem)}</select></label>
                        <label class="fis-campo fis-largo"><span>Para</span><select class="fis-input" name="para"></select></label>
                    </div>
                    <small class="fis-dica">Só locais da mesma empresa. Entre empresas, emita a nota de saída e dê entrada na nota recebida da outra.</small>
                    <input class="fis-input fis-busca" placeholder="Filtrar itens…" oninput="filtrarTransferencia(this.value)">
                    <div class="fis-tabela-rolagem">
                        <table class="fis-tabela">
                            <thead><tr><th>Item</th><th class="fis-num">Saldo</th><th>Transferir</th></tr></thead>
                            <tbody data-itens-transferencia><tr><td colspan="3" class="fis-vazio">Carregando…</td></tr></tbody>
                        </table>
                    </div>
                    <label class="fis-campo"><span>Observação</span><input class="fis-input" name="observacao" maxlength="300" placeholder="ex.: material para a obra X"></label>
                </div>`
        }],
        botoes: [{ texto: 'Transferir', img: 'concluido', funcao: 'salvarTransferenciaEstoque(this)' }]
    })
    trocarOrigemTransferencia()
}

async function trocarOrigemTransferencia() {
    const form = document.querySelector('[data-form-transferencia]')
    if (!form) return
    const locais = await locaisEstoque()
    const de = form.querySelector('[name="de"]').value
    const app = locais.find(l => l.id === de)?.app
    const para = form.querySelector('[name="para"]')
    para.innerHTML = opcoesLocaisEst(locais, null, l => l.app === app && l.id !== de)
    const corpo = form.querySelector('[data-itens-transferencia]')
    try {
        const { saldos } = await apiEstoque('locais/saldos', { local_id: de })
        corpo.innerHTML = saldos.filter(s => Number(s.saldo) > 0).map(s => `
            <tr data-busca="${escEst(`${s.codigo} ${s.descricao}`.toLowerCase())}">
                <td class="fis-descricao">${escEst(s.descricao)}<small>${escEst(s.codigo)}</small></td>
                <td class="fis-num">${qtdEst(s.saldo)} ${escEst(s.unidade || '')}</td>
                <td><input class="fis-input fis-contagem" type="number" min="0" max="${Number(s.saldo)}" step="any" data-item="${escEst(s.item_id)}" placeholder="0"></td>
            </tr>`).join('') || '<tr><td colspan="3" class="fis-vazio">Nada com saldo neste local.</td></tr>'
    } catch (err) {
        corpo.innerHTML = `<tr><td colspan="3" class="fis-vazio">${mensagemErroEst(err)}</td></tr>`
    }
}

function filtrarTransferencia(valor) {
    const termo = String(valor || '').toLowerCase()
    document.querySelectorAll('[data-itens-transferencia] tr[data-busca]').forEach(tr => { tr.hidden = termo && !tr.dataset.busca.includes(termo) })
}

async function salvarTransferenciaEstoque(botao) {
    const form = document.querySelector('[data-form-transferencia]')
    const itens = [...form.querySelectorAll('[data-item]')].map(i => ({ item_id: i.dataset.item, quantidade: Number(i.value) || 0 })).filter(i => i.quantidade > 0)
    if (!itens.length) return popup({ mensagem: 'Informe a quantidade de ao menos um item.' })
    try {
        overlayAguarde()
        const r = await apiEstoque('transferir', {
            de: form.querySelector('[name="de"]').value, para: form.querySelector('[name="para"]').value,
            itens, observacao: form.querySelector('[name="observacao"]').value
        })
        removerOverlay()
        removerPopup(botao?.closest('.popup')?.id)
        document.querySelectorAll('[data-local-estoque]').forEach(p => removerPopup(p.closest('.popup')?.id))
        popup({ mensagem: `Transferência feita: ${r.itens} item(ns).`, imagem: 'imagens/concluido.png' })
        if (document.querySelector('.est-locais')) telaLocaisEstoque()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------------------------------------------------------- uso e consumo (requisições)
// A Logística confere cada requisição: os itens USO E CONSUMO dela e o que foi escrito no comentário (o sistema
// lê as linhas com quantidade e sugere o item do cadastro; quem confere decide). Confirmar dá a baixa no local
// "Uso e consumo" da empresa; "Sem material" tira da fila sem mexer no estoque; desfazer estorna e devolve à fila.
// Servidor: SCRIPTS/fiscal.js → rotasUsoConsumo (migrations/estoque-uso-consumo.sql).

const estadoUsoConsumo = { aba: 'pendentes', conferencia: null }
const dataCurtaEst = v => v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''

async function telaUsoConsumoEstoque(aba = estadoUsoConsumo.aba) {
    estadoUsoConsumo.aba = aba
    overlayAguarde()
    try {
        const { pendentes, conferidas } = await apiEstoque('uso-consumo/requisicoes')
        removerOverlay()
        const linhasPendentes = pendentes.map(r => `
            <tr>
                <td>${dataCurtaEst(r.criada_em)}</td>
                <td>${escEst(r.app || '')}</td>
                <td>${escEst(r.departamento || r.orcamento_id || '')}${r.baixa_status === 'DESFEITA' ? ' <small>(conferência desfeita)</small>' : ''}</td>
                <td>${escEst(r.executor || '')}</td>
                <td class="fis-num">${Number(r.itens) || ''}</td>
                <td class="est-comentario-curto">${escEst(r.comentario || '')}</td>
                <td><button type="button" class="fis-botao" onclick="conferirRequisicaoUso('${escEst(r.requisicao_id)}')">Conferir</button></td>
            </tr>`).join('') || '<tr><td colspan="7" class="fis-vazio">Nenhuma requisição esperando conferência.</td></tr>'
        const linhasConferidas = conferidas.map(r => `
            <tr>
                <td>${dataCurtaEst(r.confirmado_em)}</td>
                <td>${escEst(r.departamento || r.orcamento_id || '')} <small>${dataCurtaEst(r.criada_em)}</small></td>
                <td>${r.baixa_status === 'CONFIRMADA' ? etiquetaEst('Baixada', '#15803d') : etiquetaEst('Sem material', '#64748b')}</td>
                <td>${escEst(r.local_app ? `${r.local_app} · ${r.local_nome}` : '')}</td>
                <td class="fis-num">${Number(r.itens) || ''}</td>
                <td><small>${escEst(r.confirmado_por || '')}</small></td>
                <td><button type="button" class="fis-mini" onclick="desfazerConferenciaUso('${escEst(r.requisicao_id)}')">Desfazer</button></td>
            </tr>`).join('') || '<tr><td colspan="7" class="fis-vazio">Nada conferido ainda.</td></tr>'
        tela.innerHTML = `
            <div class="pagina-conteudo fis-pagina">
                <div class="cabecalho-pagina"><h2>Uso e consumo · requisições</h2></div>
                <div class="fis-painel">
                    <div class="fis-explica">
                        Cada requisição traz os itens de <b>uso e consumo</b> dela e o que o pessoal escreveu no comentário.
                        Confira, ajuste os itens e as quantidades e <b>confirme</b>: a baixa sai do local <b>Uso e consumo</b> da empresa.
                        Se não saiu nada de uso e consumo, marque <b>Sem material</b>.
                    </div>
                    <div class="fis-acoes-claras">
                        <button type="button" class="${aba === 'pendentes' ? 'fis-botao' : 'fis-mini'}" onclick="telaUsoConsumoEstoque('pendentes')">A conferir <b>${pendentes.length}</b></button>
                        <button type="button" class="${aba === 'conferidas' ? 'fis-botao' : 'fis-mini'}" onclick="telaUsoConsumoEstoque('conferidas')">Conferidas</button>
                        <button type="button" class="fis-mini" onclick="telaLocaisEstoque()">Locais</button>
                    </div>
                    <div class="fis-tabela-rolagem">
                        ${aba === 'pendentes' ? `
                        <table class="fis-tabela">
                            <thead><tr><th>Feita em</th><th>Empresa</th><th>Departamento</th><th>Por</th><th class="fis-num">Itens U&amp;C</th><th>Comentário</th><th></th></tr></thead>
                            <tbody>${linhasPendentes}</tbody>
                        </table>` : `
                        <table class="fis-tabela">
                            <thead><tr><th>Conferida em</th><th>Requisição</th><th>Situação</th><th>Local</th><th class="fis-num">Itens</th><th>Por</th><th></th></tr></thead>
                            <tbody>${linhasConferidas}</tbody>
                        </table>`}
                    </div>
                </div>
            </div>`
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function saldoUsoEst(itemId, localId) {
    const s = estadoUsoConsumo.conferencia?.saldos.get(`${localId}:${itemId}`)
    return s == null ? 0 : Number(s)
}

function opcaoItemUso(i, selecionado) {
    estadoUsoConsumo.conferencia?.itens.set(String(i.id), i)
    return `<option value="${escEst(i.id)}" ${selecionado ? 'selected' : ''}>${escEst(i.codigo || i.id)} · ${escEst(i.descricao)}${i.unidade ? ` (${escEst(i.unidade)})` : ''}</option>`
}

// linha: { origem: 'REQUISICAO' | 'COMENTARIO' | 'MANUAL', texto, quantidade, item?, sugestoes? }
function linhaConferenciaUso(l) {
    const opcoes = l.item ? [l.item] : (l.sugestoes || [])
    const rotulo = { REQUISICAO: 'Item da requisição', COMENTARIO: 'Comentário', MANUAL: 'Incluído na conferência' }[l.origem]
    return `
        <tr data-linha-uso data-origem="${escEst(l.origem)}">
            <td><input type="checkbox" data-incluir ${opcoes.length ? 'checked' : ''}></td>
            <td class="fis-descricao"><small>${escEst(rotulo)}</small>${l.texto ? `<div class="est-texto-original">${escEst(l.texto)}</div>` : ''}</td>
            <td class="est-item-uso">
                <select class="fis-input" data-item onchange="atualizarSaldoLinhaUso(this.closest('tr'))">
                    ${opcoes.length ? '' : '<option value="">— escolha o item —</option>'}
                    ${opcoes.map((i, n) => opcaoItemUso(i, n === 0)).join('')}
                </select>
                ${l.origem === 'REQUISICAO' ? '' : `<input class="fis-input est-busca-uso" placeholder="buscar outro item…" onchange="buscarItemUso(this)">`}
            </td>
            <td><input class="fis-input fis-contagem" type="number" min="0" step="any" data-qtd value="${escEst(l.quantidade ?? '')}"></td>
            <td class="fis-num" data-saldo></td>
        </tr>`
}

function atualizarSaldoLinhaUso(tr) {
    const caixa = tr.closest('[data-conferencia-uso]')
    const localId = caixa?.querySelector('[name="local_id"]')?.value
    const itemId = tr.querySelector('[data-item]')?.value
    const alvo = tr.querySelector('[data-saldo]')
    if (!alvo) return
    if (!itemId) { alvo.textContent = ''; return }
    const saldo = saldoUsoEst(itemId, localId)
    const item = estadoUsoConsumo.conferencia?.itens.get(String(itemId))
    alvo.innerHTML = `<span class="${saldo <= 0 ? 'fis-negativo' : ''}">${qtdEst(saldo)}</span> <small>${escEst(item?.unidade || '')}</small>`
    if (itemId) tr.querySelector('[data-incluir]').checked = true
}

function atualizarSaldosConferenciaUso() {
    document.querySelectorAll('[data-conferencia-uso] [data-linha-uso]').forEach(atualizarSaldoLinhaUso)
}

async function buscarItemUso(input) {
    const termo = input.value.trim()
    if (termo.length < 2) return
    try {
        const { itens, saldos } = await apiEstoque('uso-consumo/buscar', { texto: termo })
        for (const s of saldos) estadoUsoConsumo.conferencia?.saldos.set(`${s.local_id}:${s.item_id}`, s.saldo)
        const select = input.closest('td').querySelector('[data-item]')
        if (!itens.length) return popup({ mensagem: `Nada encontrado no cadastro para "${escEst(termo)}".` })
        select.innerHTML = itens.map((i, n) => opcaoItemUso(i, n === 0)).join('')
        atualizarSaldoLinhaUso(input.closest('tr'))
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function adicionarLinhaUso() {
    const corpo = document.querySelector('[data-conferencia-uso] [data-linhas-uso]')
    if (!corpo) return
    corpo.insertAdjacentHTML('beforeend', linhaConferenciaUso({ origem: 'MANUAL', quantidade: '' }))
    corpo.lastElementChild.querySelector('.est-busca-uso')?.focus()
}

async function conferirRequisicaoUso(requisicaoId) {
    overlayAguarde()
    try {
        const { requisicao: r, linhas, locais, local_id, saldos } = await apiEstoque('uso-consumo/requisicao', { requisicao_id: requisicaoId })
        removerOverlay()
        estadoUsoConsumo.conferencia = {
            id: requisicaoId,
            saldos: new Map(saldos.map(s => [`${s.local_id}:${s.item_id}`, s.saldo])),
            itens: new Map()
        }
        const todas = [
            ...r.itens_uso_consumo.map(i => ({ origem: 'REQUISICAO', quantidade: i.quantidade, item: { id: i.item_id, codigo: i.codigo, descricao: i.descricao, unidade: i.unidade } })),
            ...linhas.map(l => ({ origem: 'COMENTARIO', texto: l.texto, quantidade: l.quantidade, sugestoes: l.sugestoes }))
        ]
        popup({
            titulo: 'Conferir requisição · uso e consumo',
            elemento: `
                <div class="fis-painel est-conferencia-uso" data-conferencia-uso="${escEst(requisicaoId)}">
                    <div class="fis-resumo">
                        <div><span>Departamento</span><b>${escEst(r.departamento || r.orcamento_id || '—')}</b></div>
                        <div><span>Empresa</span><b>${escEst(r.app || '—')}</b></div>
                        <div><span>Feita em</span><b>${dataCurtaEst(r.criada_em)}</b></div>
                        <div><span>Por</span><b>${escEst(r.executor || '—')}</b></div>
                    </div>
                    ${r.comentario ? `<div class="est-comentario"><small>Comentário da requisição</small><div>${escEst(r.comentario)}</div></div>` : ''}
                    <label class="fis-campo"><span>Sai do local</span>
                        <select class="fis-input" name="local_id" onchange="atualizarSaldosConferenciaUso()">
                            ${locais.map(l => `<option value="${escEst(l.id)}" ${l.id === local_id ? 'selected' : ''}>${escEst(l.app)} · ${escEst(l.nome)}</option>`).join('')}
                        </select>
                    </label>
                    <div class="fis-tabela-rolagem">
                        <table class="fis-tabela">
                            <thead><tr><th></th><th>De onde veio</th><th>Item do cadastro</th><th>Qtd</th><th class="fis-num">Saldo no local</th></tr></thead>
                            <tbody data-linhas-uso>${todas.map(linhaConferenciaUso).join('')}</tbody>
                        </table>
                    </div>
                    ${todas.length ? '' : '<div class="fis-vazio">Não achei itens nem linhas com quantidade no comentário: inclua os itens que saíram, ou marque "Sem material".</div>'}
                    <div class="fis-acoes-claras"><button type="button" class="fis-mini" onclick="adicionarLinhaUso()">+ Item</button></div>
                    <small class="fis-dica">Só as linhas marcadas e com quantidade dão baixa. Saldo zerado não impede a baixa (o material já saiu), mas fica negativo no local até a nota de entrada chegar.</small>
                    <label class="fis-campo"><span>Observação <small>(opcional)</small></span><input class="fis-input" name="observacao" maxlength="300"></label>
                </div>`,
            botoes: [
                { texto: 'Sem material de uso e consumo', img: 'cancel', funcao: `semMaterialRequisicaoUso('${escEst(requisicaoId)}', this)` },
                { texto: 'Confirmar baixa', img: 'concluido', funcao: `confirmarConferenciaUso('${escEst(requisicaoId)}', this)` }
            ]
        })
        atualizarSaldosConferenciaUso()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function confirmarConferenciaUso(requisicaoId, botao) {
    const caixa = document.querySelector(`[data-conferencia-uso="${CSS.escape(requisicaoId)}"]`)
    if (!caixa) return
    const itens = [], faltas = []
    caixa.querySelectorAll('[data-linha-uso]').forEach((tr, n) => {
        if (!tr.querySelector('[data-incluir]').checked) return
        const item_id = tr.querySelector('[data-item]').value
        const quantidade = Number(tr.querySelector('[data-qtd]').value)
        if (!item_id) return faltas.push(`Linha ${n + 1}: escolha o item (ou desmarque a linha).`)
        if (!(quantidade > 0)) return faltas.push(`Linha ${n + 1}: informe a quantidade (ou desmarque a linha).`)
        itens.push({ item_id, quantidade, origem: tr.dataset.origem, texto: tr.querySelector('.est-texto-original')?.textContent || null })
    })
    if (faltas.length) return popup({ mensagem: `<ul class="fis-lista-erros">${faltas.map(f => `<li>${escEst(f)}</li>`).join('')}</ul>` })
    if (!itens.length) return popup({ mensagem: 'Nenhuma linha marcada. Se não saiu nada de uso e consumo, use "Sem material de uso e consumo".' })
    try {
        overlayAguarde()
        const r = await apiEstoque('uso-consumo/confirmar', {
            requisicao_id: requisicaoId, local_id: caixa.querySelector('[name="local_id"]').value,
            itens, observacao: caixa.querySelector('[name="observacao"]').value
        })
        removerOverlay()
        removerPopup(botao?.closest('.popup')?.id)
        popup({ mensagem: `Baixa feita: ${r.itens} item(ns).${r.avisos?.length ? `<br><small>${r.avisos.map(escEst).join('<br>')}</small>` : ''}`, imagem: 'imagens/concluido.png', tempo: r.avisos?.length ? 8 : 4 })
        telaUsoConsumoEstoque('pendentes')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function semMaterialRequisicaoUso(requisicaoId, botao) {
    const ok = await confirmarPopup({ titulo: 'Sem material de uso e consumo', mensagem: 'A requisição sai da fila sem mexer no estoque. Dá para desfazer depois em "Conferidas".', textoConfirmar: 'Confirmar' })
    if (!ok) return
    try {
        const caixa = document.querySelector(`[data-conferencia-uso="${CSS.escape(requisicaoId)}"]`)
        await apiEstoque('uso-consumo/sem-material', { requisicao_id: requisicaoId, observacao: caixa?.querySelector('[name="observacao"]')?.value || '' })
        removerPopup(botao?.closest('.popup')?.id)
        telaUsoConsumoEstoque('pendentes')
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function desfazerConferenciaUso(requisicaoId) {
    const motivo = await pedirTextoPopup({ titulo: 'Desfazer conferência', mensagem: 'Por que desfazer? (a baixa é estornada e a requisição volta para "A conferir")', textoConfirmar: 'Desfazer', minimo: 5 })
    if (motivo === null) return
    try {
        overlayAguarde()
        await apiEstoque('uso-consumo/desfazer', { requisicao_id: requisicaoId, motivo })
        removerOverlay()
        telaUsoConsumoEstoque('conferidas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---------------------------------------------------------------- ficha do item (01/12/2026, a pedido)
// Ícone de detalhes na primeira coluna das tabelas de itens (NF-e, requisição, orçamento, saldos, composições):
// popup com abas Dados | Preços | Estoque | Movimentações (gcs /estoque/item/ficha). Estoque, CMC, custos e
// movimentos só para quem vê os saldos; notas só para quem vê o Fiscal (o servidor já não manda).
const ICONE_FICHA_ITEM = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><circle cx="12" cy="6.8" r="1.9" fill="#fff"/><rect x="10.3" y="10" width="3.4" height="8.6" rx="1.4" fill="#fff"/></svg>'

function botaoFichaItem(itemId) {
    if (itemId == null || itemId === '') return ''
    return `<button type="button" class="ficha-item-btn" title="Detalhes do item" aria-label="Detalhes do item"
        onclick="event.stopPropagation(); abrirFichaItem('${escEst(itemId)}')">${ICONE_FICHA_ITEM}</button>`
}

function mostrarAbaFichaItem(botao) {
    const painel = botao.closest('.ficha-item')
    painel.querySelectorAll('.fin-abas button').forEach(b => b.setAttribute('aria-selected', String(b === botao)))
    painel.querySelectorAll('[data-painel-ficha]').forEach(p => { p.hidden = p.dataset.painelFicha !== botao.dataset.aba })
}

async function abrirFichaItem(itemId) {
    overlayAguarde()
    let r
    try {
        r = await apiEstoque('item/ficha', { item_id: itemId })
        removerOverlay()
    } catch (err) {
        removerOverlay()
        return popup({ mensagem: mensagemErroEst(err) })
    }
    const { item: i, precos = [], estoque, notas, omie, acesso = {} } = r
    const data = d => d ? new Date(d).toLocaleDateString('pt-BR') : ''
    const texto = v => v == null || typeof v === 'object' ? '' : String(v).trim()
    const linha = (rotulo, valor, html) => !texto(valor) && !html ? ''
        : `<div class="ficha-item-linha"><dt>${rotulo}</dt><dd>${html || escEst(texto(valor))}</dd></div>`
    const datasheet = i.datasheet_arquivo ? `https://api.gcs.app.br/uploads/${encodeURIComponent(i.datasheet_arquivo)}` : i.datasheet_link
    const ncm = texto(i.ncm).replace(/\D/g, '')
    const subtitulo = [texto(i.fabricante), texto(i.modelo)].filter(Boolean).join(' · ')
    const chips = [i.tipo, i.sistema, i.classificacao].map(texto).filter(Boolean)

    const abaDados = `
        <div class="ficha-item-dados">
            <div class="ficha-item-imagem">${i.imagem
                ? `<img src="${escEst(i.imagem)}" alt="" referrerpolicy="no-referrer" onclick="window.open(this.src, '_blank')" title="Abrir a imagem">`
                : '<span>Sem imagem</span>'}</div>
            <div class="ficha-item-info">
                <div class="ficha-item-titulo">
                    <small>Código ${escEst(i.codigo || i.id)}${i.excluido ? ' · <b class="fis-negativo">excluído do cadastro</b>' : ''}</small>
                    <b>${escEst(i.descricao || '')}</b>
                    ${subtitulo ? `<span>${escEst(subtitulo)}</span>` : ''}
                    ${chips.length ? `<div class="ficha-item-chips">${chips.map(c => `<span>${escEst(c)}</span>`).join('')}</div>` : ''}
                </div>
                <dl class="ficha-item-lista">
                    ${linha('Unidade', i.unidade)}
                    ${linha('NCM', i.ncm, ncm.length === 8 ? `${ncm.slice(0, 4)}.${ncm.slice(4, 6)}.${ncm.slice(6)}` : '')}
                    ${linha('Família', i.familia)}
                    ${linha('Part number', i.partnumber)}
                    ${linha('Grupo', i.grupo)}
                    ${linha('Setor', i.setor)}
                    ${linha('CEST', i.cest)}
                    ${linha('EAN', i.ean)}
                    ${linha('Origem', i.origem)}
                    ${linha('Estoque mínimo', i.estoque_minimo != null ? qtdEst(i.estoque_minimo) : '')}
                    ${datasheet ? linha('Datasheet', 'x', `<a class="fis-link" href="${escEst(datasheet)}" target="_blank" rel="noopener">Abrir datasheet</a>`) : ''}
                </dl>
            </div>
        </div>`

    const custos = precos.some(p => p.custo != null || p.valor_custo != null || p.fornecedor)
    const custoDe = p => p.valor_custo ?? p.custo
    const abaPrecos = precos.length ? `
        <div class="fis-tabela-rolagem">
            <table class="fis-tabela">
                <thead><tr><th>Tabela</th><th class="fis-num">Valor</th>${custos ? '<th class="fis-num">Custo</th><th class="fis-num">Margem</th><th>Fornecedor</th>' : ''}<th>Cotação</th><th>Por</th></tr></thead>
                <tbody>${precos.map(p => `
                    <tr>
                        <td>${escEst(p.lpu)}${p.lpu_tipo === 'derivada' ? ' <small title="Calculada a partir de outra tabela">🔒</small>' : ''}</td>
                        <td class="fis-num"><b>${dinheiro(p.valor)}</b></td>
                        ${custos ? `<td class="fis-num">${custoDe(p) != null && custoDe(p) !== '' ? dinheiro(custoDe(p)) : '—'}</td>
                        <td class="fis-num">${p.margem != null && p.margem !== '' ? `${Number(p.margem).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%` : '—'}</td>
                        <td>${escEst(p.fornecedor || '') || '—'}</td>` : ''}
                        <td>${data(p.data)}</td>
                        <td>${escEst(p.usuario || '')}</td>
                    </tr>`).join('')}
                </tbody>
            </table>
        </div>` : '<div class="fis-vazio">Item sem preço nas tabelas (LPUs).</div>'

    let abaEstoque = '<div class="fis-vazio">Sem acesso ao estoque.</div>'
    if (estoque) {
        const s = estoque.saldo || {}
        const comCmc = (omie || []).filter(o => Number(o.saldo) > 0 && Number(o.cmc) > 0)
        const qtdOmie = comCmc.reduce((t, o) => t + Number(o.saldo), 0)
        const mediaOmie = qtdOmie ? comCmc.reduce((t, o) => t + Number(o.saldo) * Number(o.cmc), 0) / qtdOmie : null
        const compras = (notas || []).filter(n => n.direcao === 'ENTRADA' && n.status !== 'CANCELADA')
        abaEstoque = `
            <div class="fis-resumo ficha-item-resumo">
                ${cartoesSaldoEmpresaEst(estoque.empresas, i.unidade)}
                <div><span>Última compra</span><b>${compras[0] ? dinheiro(compras[0].valor_unitario) : '—'}</b>${compras[0] ? `<small>${data(compras[0].data)} · ${escEst(compras[0].participante_nome || '')}</small>` : ''}</div>
            </div>
            ${estoque.locais?.length ? `
            <div class="est-item-onde"><span>Onde está</span>${estoque.locais.map(l => `
                <span class="est-local-chip ${l.local_tipo === 'DIVERGENCIA' ? 'divergencia' : ''}">${escEst(l.app)} · ${escEst(l.local_nome)} <b>${qtdEst(l.saldo)}</b></span>`).join('')}
            </div>` : '<div class="fis-vazio">Sem saldo nos locais do GCS.</div>'}
            ${omie?.length ? `
            <div class="ficha-item-omie">
                <div><b>Posição do Omie em ${data(omie[0].data_posicao)}</b> <small>(referência provisória, até a contagem)</small></div>
                <table class="fis-tabela">
                    <thead><tr><th>Empresa</th><th>Local</th><th>Produto no Omie</th><th class="fis-num">Saldo</th><th class="fis-num">CMC</th></tr></thead>
                    <tbody>${omie.map(o => `
                        <tr><td>${escEst(o.app)}</td><td>${escEst(o.local_nome)}</td><td title="${escEst(o.descricao || '')}">${escEst(o.codigo || '')} ${escEst(o.descricao || '')}</td>
                            <td class="fis-num">${qtdEst(o.saldo)}</td><td class="fis-num">${o.cmc != null ? dinheiro(o.cmc) : '—'}</td></tr>`).join('')}
                    </tbody>
                </table>
                ${mediaOmie != null ? `<small>CMC médio no Omie: <b>${dinheiro(mediaOmie)}</b></small>` : ''}
            </div>` : ''}`
    }

    const movimentos = estoque?.movimentos || []
    const linhasNotas = (notas || []).map(n => {
        const q = Number(n.quantidade) || 0, entrada = n.direcao === 'ENTRADA'
        return `
            <tr class="${n.status === 'CANCELADA' ? 'fis-estornado' : ''}">
                <td>${data(n.data)}</td>
                <td>${etiquetaEst(entrada ? 'Compra' : 'Saída', entrada ? '#1f7a3d' : '#2563eb')}${n.status === 'CANCELADA' ? ' <small>(cancelada)</small>' : ''}</td>
                <td><span class="fis-link" onclick="abrirDocumentoFiscal('${escEst(n.id)}')">${n.modelo === 'NFSE' ? 'NFS-e' : 'NF-e'} ${escEst(n.numero || '')}</span> <small>${escEst(n.app || '')}</small></td>
                <td title="${escEst(n.participante_nome || '')}">${escEst(n.participante_nome || '')}${n.orcamento ? ` <small>${escEst(n.orcamento)}</small>` : ''}</td>
                <td class="fis-num ${entrada ? 'fis-positivo' : 'fis-negativo'}"><b>${entrada ? '+' : '−'}${qtdEst(q)}</b></td>
                <td class="fis-num">${dinheiro(n.valor_unitario)}</td>
                <td>${escEst(n.cfop || '')}</td>
            </tr>`
    }).join('')
    const blocoMovEstoque = !acesso.estoque ? '' : `
        <b class="ficha-item-sub">Estoque do GCS</b>
        ${movimentos.length ? `
        <div class="fis-tabela-rolagem ficha-item-rolagem">
            <table class="fis-tabela fin-extrato est-item-mov">
                <thead><tr><th>Data</th><th>Tipo</th><th>Local</th><th class="fis-num">Qtd</th><th class="fis-num">Custo unit.</th><th>Origem / documento</th><th>Observação</th><th>Usuário</th><th></th></tr></thead>
                <tbody>${movimentos.map(linhaMovimentoItemEst).join('')}</tbody>
            </table>
        </div>${movimentos.length >= 100 ? '<small>últimos 100 movimentos</small>' : ''}` : '<div class="fis-vazio">Nenhum movimento de estoque no GCS ainda.</div>'}`
    const blocoNotas = !acesso.notas ? '' : `
        <b class="ficha-item-sub">Notas com este item (compras e saídas)</b>
        ${linhasNotas ? `
        <div class="fis-tabela-rolagem ficha-item-rolagem">
            <table class="fis-tabela">
                <thead><tr><th>Data</th><th>Tipo</th><th>Nota</th><th>Fornecedor / cliente</th><th class="fis-num">Qtd</th><th class="fis-num">Valor unit.</th><th>CFOP</th></tr></thead>
                <tbody>${linhasNotas}</tbody>
            </table>
        </div>${(notas || []).length >= 60 ? '<small>últimas 60 notas</small>' : ''}` : '<div class="fis-vazio">Nenhuma nota do GCS com este item.</div>'}`
    const abaMov = acesso.estoque || acesso.notas ? blocoMovEstoque + blocoNotas : '<div class="fis-vazio">Sem acesso ao estoque e ao Fiscal.</div>'

    const abas = [['dados', 'Dados'], ['precos', 'Preços'], ['estoque', 'Estoque'], ['mov', 'Movimentações']]
    popup({
        titulo: `${i.codigo || i.id} · ${i.descricao || 'Item'}`,
        elemento: `
            <div class="fis-painel popup-consulta ficha-item" data-ficha-item="${escEst(i.id)}">
                <div class="fin-abas" role="tablist">${abas.map(([k, n], x) =>
                    `<button type="button" role="tab" data-aba="${k}" aria-selected="${x === 0}" onclick="mostrarAbaFichaItem(this)">${n}</button>`).join('')}</div>
                <div class="ficha-item-aba" data-painel-ficha="dados">${abaDados}</div>
                <div class="ficha-item-aba" data-painel-ficha="precos" hidden>${abaPrecos}</div>
                <div class="ficha-item-aba" data-painel-ficha="estoque" hidden>${abaEstoque}</div>
                <div class="ficha-item-aba" data-painel-ficha="mov" hidden>${abaMov}</div>
            </div>`
    })
}
