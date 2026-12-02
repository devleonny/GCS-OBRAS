// Fiscal (servidor: SCRIPTS/fiscal.js, SCRIPTS/fiscal/*; banco: migrations/fiscal-estoque.sql).
// - Notas recebidas: importar XML ou buscar na SEFAZ (Focus), ligar cada item ao cadastro do GCS
//   (o de-para aprende: a próxima nota do fornecedor já vem ligada), manifestar e lançar no estoque.
//   A entrada não cria item sozinha: a pessoa liga a um item do cadastro ou cria o item (formulário do
//   cadastro, já com os dados da nota). Cada item tem o seu CFOP de entrada, editável até a entrada.
// - Notas emitidas: NF-e e NFS-e pela Focus NFe, com prévia dos impostos (perfis de operação copiados
//   das notas do Omie), rascunho, emissão, consulta e cancelamento. NF-e autorizada dá saída no estoque.
// - Configuração: empresas, perfis de operação (CFOP/CST/alíquotas) e serviços (LC 116/ISS/retenções).
// Chamadas pelas rotas em apiModuloFiscal (js/estoque.js).

// Perfis que nas notas só consultam e na separação só escolhem o transporte (gerente desde 16/11/2026).
// Sem fiscal.operar (Central de Acessos): só consulta e separa frete/volumes (antes: perfis log e gerente).
const soConsultaFis = () => !pode('fiscal.operar')
const escFis = valor => escaparAtributo(valor ?? '')
const apiFiscal = (rota, corpo) => apiModuloFiscal(`fiscal/${rota}`, corpo)
const soDigFis = v => String(v ?? '').replace(/\D/g, '')

const STATUS_FISCAL = {
    RESUMO: { cor: '#d97706', texto: 'Só resumo' },
    COMPLETA: { cor: '#15803d', texto: 'XML completo' },
    RASCUNHO: { cor: '#64748b', texto: 'Rascunho' },
    PROCESSANDO: { cor: '#2563eb', texto: 'Processando' },
    AUTORIZADA: { cor: '#15803d', texto: 'Autorizada' },
    REJEITADA: { cor: '#b91c1c', texto: 'Rejeitada' },
    DENEGADA: { cor: '#7f1d1d', texto: 'Denegada' },
    CANCELADA: { cor: '#b91c1c', texto: 'Cancelada' }
}
const ESTOQUE_FISCAL = {
    PENDENTE_VINCULO: { cor: '#d97706', texto: 'Itens a vincular' },
    PRONTO: { cor: '#2563eb', texto: 'Pronta p/ lançar' },
    LANCADO: { cor: '#15803d', texto: 'Lançada' },
    NAO_MOVIMENTA: { cor: '#64748b', texto: 'Não movimenta' }
}
const MANIFESTACAO_FISCAL = {
    PENDENTE: { cor: '#d97706', texto: 'Sem manifestação' },
    CIENCIA: { cor: '#2563eb', texto: 'Ciência' },
    CONFIRMACAO: { cor: '#15803d', texto: 'Confirmada' },
    DESCONHECIMENTO: { cor: '#b91c1c', texto: 'Desconhecida' },
    NAO_REALIZADA: { cor: '#7f1d1d', texto: 'Não realizada' }
}
// Devoluções (gcs migrations/fiscal-devolucoes.sql).
const DEVOLUCAO_FISCAL = {
    FORNECEDOR: { cor: '#b45309', texto: 'Devolução ao fornecedor', explica: 'Devolução de compra ao fornecedor' },
    CLIENTE: { cor: '#b45309', texto: 'Devolução do cliente', explica: 'Devolução emitida pelo cliente, da nossa venda' },
    CLIENTE_ENTRADA: { cor: '#b45309', texto: 'Devolução (entrada própria)', explica: 'NF-e de entrada própria: devolução da nossa venda' }
}
// Coluna "Devolvida" das listas (gcs migrations/fiscal-devolvida-filtro.sql): Sim = a nota tem devolução válida ligada.
const celulaDevolvidaFis = d => `<td class="fin-centro">${d.devolvida === 'Sim' ? etiquetaEst('Devolvida', '#8e44ad') : ''}</td>`
const ORIGENS_MERCADORIA = {
    0: '0 · Nacional', 1: '1 · Estrangeira (importação direta)', 2: '2 · Estrangeira (mercado interno)',
    3: '3 · Nacional, importação > 40%', 4: '4 · Nacional, processos básicos', 5: '5 · Nacional, importação ≤ 40%',
    6: '6 · Estrangeira direta, sem similar', 7: '7 · Estrangeira interna, sem similar', 8: '8 · Nacional, importação > 70%'
}

// Botão de tirar uma linha (categoria, departamento, parcela, item): lixeira, vermelha ao passar o mouse.
const iconeLixeiraFis = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
const etiquetaFis = (mapa, chave) => chave ? etiquetaEst(mapa[chave]?.texto || chave, mapa[chave]?.cor) : ''
const dataFis = v => v ? new Date(v).toLocaleDateString('pt-BR') : ''
const dataHoraFis = v => v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
const docFormatadoFis = v => {
    const d = soDigFis(v)
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
    return v || ''
}

// ================================================================ NOTAS RECEBIDAS
// Mesmo layout das NF-e/NFS-e emitidas e das faturas (css/financeiro.css, .fin-tela): tela inteira, barra de
// ações com Excel, cartões compactos, caixinhas na 1ª coluna (seleção atravessa páginas), total do Valor no pé,
// paginação no rodapé, funil/arrastar colunas (js/tabelas-cabecalho.js) e duplo clique abre a nota.

const POR_PAGINA_REC_FIS = 50
const selecaoRecFis = new Map()   // id -> valor_total (total das marcadas de outras páginas)
let somaFiltroRecFis = null, assinaturaSomaRecFis = null
let filtroExtraRecFis = null
// Seletor do topo: NF-e (notas de compra) ou CT-e (fretes, gcs migrations/fiscal-ctes.sql). Lembrado na sessão.
let modoRecFis = 'NFE'

function seletorModoRecFis() {
    // Mesmo seletor segmentado da empresa nos Fluxos de Vendas/Serviços (.fluxo-chave-empresa, css/fluxo_kanban.css).
    return `<div class="fluxo-chave-empresa" role="group" aria-label="Tipo de documento">
        ${[['NFE', 'NF-e'], ['ITENS', 'Itens das NF-e'], ['CTE', 'CT-e']].map(([m, nome]) => `<button type="button" class="${modoRecFis === m ? 'ativo' : ''}"
            aria-pressed="${modoRecFis === m}" onclick="trocarModoRecFis('${m}')">${nome}</button>`).join('')}</div>`
}

function trocarModoRecFis(modo) {
    if (modo === modoRecFis) return
    modoRecFis = modo
    telaNotasRecebidas()
}

async function telaNotasRecebidas() {
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    if (modoRecFis === 'CTE') return telaCtesRecebidosFis()
    if (modoRecFis === 'ITENS') return telaItensRecebidosFis()
    selecaoRecFis.clear()
    const consulta = soConsultaFis()
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fin-uma-linha fis-emitidas fis-recebidas">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Notas recebidas</h2>
                    ${seletorModoRecFis()}
                    <div class="fin-barra">
                        <button type="button" onclick="document.querySelector('[data-arquivos-xml]').click()">${iconeFin('salvar')} Importar XML</button>
                        <button type="button" onclick="buscarNotasSefaz()" title="Busca na SEFAZ (pela Focus NFe) as notas emitidas contra os CNPJs do grupo">${iconeFin('repetir')} Buscar na SEFAZ</button>
                        ${consulta ? '' : `<button type="button" onclick="devolucaoPorChaveFis()" title="Devolver uma compra ao fornecedor ou registrar a devolução de uma venda, pela chave da nota">${iconeFin('voltar')} Devolução</button>`}
                        <button type="button" onclick="baixarLoteDocsFis('recebidas')" title="Baixa num ZIP o PDF (DANFE) e o XML das notas marcadas">${iconeFin('baixar')} PDF/XML</button>
                        <button type="button" onclick="baixarExcelRecebidasFis()" title="Com notas marcadas, baixa só as marcadas; sem marcação, todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>
                        <span data-limpar-rec-fis></span>
                    </div>
                </header>
                ${corpoComIndicadoresFis('recebidas', 'data-tabela-rec-fis')}
            </section>
            <input type="file" accept=".xml,text/xml" multiple hidden data-arquivos-xml onchange="importarXmlsRecebidos(this)">
        </div>`
    contadoresFiscal()
    await abrirTabelaRecebidas()
}

async function abrirTabelaRecebidas(filtroExtra = null) {
    const area = document.querySelector('[data-tabela-rec-fis]')
    if (!area) return telaNotasRecebidas()
    filtroExtraRecFis = filtroExtra
    marcarIndicadoresFis()
    const limpar = document.querySelector('[data-limpar-rec-fis]')
    if (limpar) limpar.innerHTML = filtroExtra ? `<button type="button" onclick="abrirTabelaRecebidas()">${iconeFin('fechar')} Limpar filtro</button>` : ''
    try {
        delete controles.notasRecebidas
        somaFiltroRecFis = null
        assinaturaSomaRecFis = null
        area.innerHTML = await modTab({
            base: 'vw_fiscal_documentos',
            pag: 'notasRecebidas',
            body: 'bodyNotasRecebidas',
            criarLinha: 'criarLinhaNotaRecebida',
            caber: true,
            limite: POR_PAGINA_REC_FIS,
            funcaoAdicional: ['aposCarregarRecebidasFis'],
            filtrosFixos: { direcao: { op: '=', value: 'entrada' }, ...(filtroExtra || {}) },
            ordenar: [{ path: 'emissao', direcao: 'desc' }],
            colunas: {
                '': {},
                'Emissão': { chave: 'dia', tipoPesquisa: 'data' },
                'Empresa': { chave: 'app', tipoPesquisa: 'select' },
                'Nº': { chave: 'numero', tipoPesquisa: 'nota' },
                'Fornecedor': { chave: 'participante_nome' },
                'CPF/CNPJ': { chave: 'participante_documento' },
                'UF': { chave: 'participante_uf', tipoPesquisa: 'select' },
                'Valor': { chave: 'valor_total', tipoPesquisa: 'valor' },
                'CFOP': { chave: 'cfops' },
                'CFOP entrada': { chave: 'cfop_entrada' },
                ...colunasImpostosTelaFis(IMPOSTOS_NFE_FIS),
                'Itens': { chave: 'itens', tipoPesquisa: 'valor' },
                'Não vinculados': { chave: 'itens_pendentes', tipoPesquisa: 'valor' },
                'Estoque': { chave: 'estoque_status', tipoPesquisa: 'select' },
                'Manifestação': { chave: 'manifestacao', tipoPesquisa: 'select' },
                'Situação': { chave: 'status', tipoPesquisa: 'select' },
                'Devolvida': { chave: 'devolvida', tipoPesquisa: 'select' }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-rec-fis></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-rec-fis hidden></div>')
        await paginacao('notasRecebidas')
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao abrir as notas recebidas: ${escFis(err.message)}` })
    }
}

async function aposCarregarRecebidasFis() {
    const tabela = document.getElementById('bodyNotasRecebidas')?.closest('table')
    if (!tabela) return
    const th = tabela.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todas-rec]'))
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todas-rec title="Marcar todas desta página" onclick="event.stopPropagation(); marcarTodasRecFis(this)">'
    const filtro = tabela.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.notasRecebidas?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (chave === 'valor_total') { td.dataset.totalRec = 'S'; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('notasRecebidas', { prefKey: 'notas_recebidas' })
    desenharSelecaoRecFis()
    desenharRodapeRecFis()
    await somarFiltroRecFis()
}

async function somarFiltroRecFis() {
    const ctrl = controles.notasRecebidas
    if (!ctrl) return
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos)
    const assinatura = JSON.stringify(filtros)
    if (assinatura === assinaturaSomaRecFis) return escreverTotalRecFis()
    assinaturaSomaRecFis = assinatura
    let soma = null
    try { soma = Number((await contarPorCampo({ base: 'vw_fiscal_documentos', path: 'valor_total', modo: 'soma', filtros }))?.total || 0) } catch { }
    if (assinatura !== assinaturaSomaRecFis) return
    somaFiltroRecFis = soma
    escreverTotalRecFis()
}

function escreverTotalRecFis() {
    // Indicador "Valor no filtro" do painel lateral: sempre o total do filtro (a seleção fica só no pé).
    const ind = document.querySelector('[data-ind-valor-recebidas]')
    if (ind) ind.innerHTML = somaFiltroRecFis == null ? '—' : dinheiro(somaFiltroRecFis)
    const td = document.querySelector('[data-total-rec]')
    if (!td) return
    const n = selecaoRecFis.size
    if (n) {
        const soma = [...selecaoRecFis.values()].reduce((s, v) => s + (Number(v) || 0), 0)
        td.title = `Soma das ${n} nota(s) marcada(s). Desmarque todas para ver o total do filtro.`
        td.innerHTML = `<small class="fin-total-rotulo">${n} marcada${n === 1 ? '' : 's'}</small> <span class="fin-sigma">Σ</span> ${dinheiro(Math.round(soma * 100) / 100)}`
        td.classList.add('fin-total-selecao')
    } else {
        td.title = 'Total de todas as notas do filtro'
        td.innerHTML = `<span class="fin-sigma">Σ</span> ${somaFiltroRecFis == null ? '—' : dinheiro(somaFiltroRecFis)}`
        td.classList.remove('fin-total-selecao')
    }
}

function marcarNotaRecFis(caixa) {
    if (caixa.checked) selecaoRecFis.set(caixa.value, Number(caixa.dataset.valor) || 0)
    else selecaoRecFis.delete(caixa.value)
    desenharSelecaoRecFis()
}

function marcarTodasRecFis(caixa) {
    document.querySelectorAll('#bodyNotasRecebidas [data-marcar-rec]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) selecaoRecFis.set(c.value, Number(c.dataset.valor) || 0)
        else selecaoRecFis.delete(c.value)
    })
    desenharSelecaoRecFis()
}

function limparSelecaoRecFis() {
    selecaoRecFis.clear()
    document.querySelectorAll('#bodyNotasRecebidas [data-marcar-rec]').forEach(c => { c.checked = false })
    desenharSelecaoRecFis()
}

async function selecionarTodasFiltroRecFis() {
    const ctrl = controles.notasRecebidas
    if (!ctrl) return
    overlayAguarde()
    try {
        const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_documentos', filtros, pagina, limite: 2000 })
            ;(r?.resultados || []).forEach(d => selecaoRecFis.set(String(d.id), Number(d.valor_total) || 0))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        document.querySelectorAll('#bodyNotasRecebidas [data-marcar-rec]').forEach(c => { c.checked = selecaoRecFis.has(c.value) })
        desenharSelecaoRecFis()
    } catch (err) {
        popup({ mensagem: `Falha ao marcar as notas do filtro: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoRecFis() {
    const pagina = [...document.querySelectorAll('#bodyNotasRecebidas [data-marcar-rec]')]
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todas = document.querySelector('[data-marcar-todas-rec]')
    if (todas) {
        todas.checked = paginaToda
        todas.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-rec-fis]')
    if (aviso) {
        const n = selecaoRecFis.size
        const total = Number(document.getElementById('resultados_notasRecebidas')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? 'nota' : 'notas'}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparSelecaoRecFis()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodasFiltroRecFis()">selecionar todas as ${plural(total)} deste filtro</a>`
            : `Você selecionou ${n === total ? 'todas as ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    escreverTotalRecFis()
}

function desenharRodapeRecFis() {
    const alvo = document.querySelector('[data-rodape-rec-fis]')
    const ctrl = controles.notasRecebidas
    if (!alvo || !ctrl) return
    const total = Number(document.getElementById('resultados_notasRecebidas')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_REC_FIS + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_REC_FIS)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaRecFis(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} nota${total === 1 ? '' : 's'}</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaRecFis(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaRecFis(n) {
    const ctrl = controles.notasRecebidas
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeRecFis()
    ctrl.pagina = pagina
    await paginacao('notasRecebidas')
}

async function baixarExcelRecebidasFis() {
    const ctrl = controles.notasRecebidas
    if (!ctrl) return
    overlayAguarde()
    try {
        const marcadas = [...selecaoRecFis.keys()]
        const filtros = marcadas.length
            ? { direcao: { op: '=', value: 'entrada' }, id: { modo: 'OR', regras: marcadas.map(id => ({ op: '=', value: id })) } }
            : combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        const linhas = []
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_documentos', filtros, ordenar: ctrl.ordenar || [{ path: 'emissao', direcao: 'desc' }], pagina, limite: 2000 })
            linhas.push(...(r?.resultados || []))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        const data = v => v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null
        const texto = (mapa, s) => mapa?.[s]?.texto || mapa?.[String(s || '').toLowerCase()]?.texto || s || ''
        await baixarExcelRelatorioGCS({
            titulo: 'Notas recebidas',
            resumo: `${linhas.length} nota(s)`,
            filtrosTexto: marcadas.length ? `Notas marcadas na tela: ${marcadas.length}` : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todas as notas)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Emissão', largura: 12, tipo: 'data', valor: d => data(d.emissao) },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Nº', largura: 10, centro: true, valor: d => d.numero || '' },
                { titulo: 'Série', largura: 7, centro: true, valor: d => d.serie || '' },
                { titulo: 'Fornecedor', largura: 42, valor: d => d.participante_nome || '' },
                { titulo: 'CPF/CNPJ', largura: 19, valor: d => d.participante_documento ? docFormatadoFis(d.participante_documento) : '' },
                { titulo: 'UF', largura: 6, centro: true, valor: d => d.participante_uf || '' },
                { titulo: 'Valor', largura: 15, tipo: 'moeda', soma: true, valor: d => Number(d.valor_total) || 0 },
                { titulo: 'CFOP', largura: 10, centro: true, valor: d => d.cfops || '' },
                { titulo: 'CFOP entrada', largura: 12, centro: true, valor: d => d.cfop_entrada || '' },
                { titulo: 'CFOP entrada: origem', largura: 14, centro: true, valor: d => !d.cfop_entrada ? '' : d.cfop_entrada_sugerido ? 'Sugerido' : 'Gravado' },
                ...colunasImpostosExcelFis(IMPOSTOS_NFE_FIS),
                { titulo: 'Itens', largura: 8, centro: true, valor: d => Number(d.itens) || 0 },
                { titulo: 'Não vinculados', largura: 14, centro: true, valor: d => Number(d.itens_pendentes) || 0 },
                { titulo: 'Estoque', largura: 16, valor: d => texto(ESTOQUE_FISCAL, d.estoque_status) },
                { titulo: 'Manifestação', largura: 16, valor: d => texto(MANIFESTACAO_FISCAL, d.manifestacao) },
                { titulo: 'Situação', largura: 14, valor: d => texto(STATUS_FISCAL, d.status) },
                { titulo: 'Devolvida', largura: 11, centro: true, valor: d => d.devolvida || '' },
                { titulo: 'Chave', largura: 48, valor: d => d.chave || '' }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}

// ---------------------------------------------------------------- Painel lateral dos indicadores
// Notas recebidas e NF-e/NFS-e emitidas: os contadores ficam no painel retrátil da direita, o mesmo do
// Créditos IBS/CBS e das Faturas (.fin-painel). Aberto até a pessoa recolher (lembrado por tela).
const painelIndFisAberto = { recebidas: true, emitidas: true }

function corpoComIndicadoresFis(chave, atributoTabela) {
    const aberto = painelIndFisAberto[chave] !== false
    return `
        <div class="fin-corpo${aberto ? '' : ' recolhido'}" data-corpo-ind-fis="${chave}">
            <div class="fin-tabela-area" ${atributoTabela}></div>
            <div class="fin-lateral fis-cred-lateral">
                <button type="button" class="fin-recolher" onclick="alternarPainelIndFis('${chave}')" aria-expanded="${aberto}"
                    title="${aberto ? 'Recolher' : 'Mostrar'} os indicadores">${iconeFin('seta')}</button>
                <aside class="fin-painel fis-cred-painel">
                    <div class="fin-painel-cabeca" title="Indicadores">
                        <span class="fin-avatar">Σ</span>
                        <div class="fin-painel-texto"><b>Indicadores</b><small>Pendências de todas as notas. Clique para filtrar.</small></div>
                    </div>
                    <div class="fis-cred-inds" data-cartoes-${chave}><small>Calculando…</small></div>
                </aside>
            </div>
        </div>`
}

function alternarPainelIndFis(chave) {
    const corpo = document.querySelector(`[data-corpo-ind-fis="${chave}"]`)
    if (!corpo) return
    const aberto = corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !aberto)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(aberto))
    if (botao) botao.title = `${aberto ? 'Recolher' : 'Mostrar'} os indicadores`
    painelIndFisAberto[chave] = aberto
}

// Clique no indicador filtra a tabela; clicar de novo no que está ativo tira o filtro.
function filtrarIndFis(chave, campo, valor) {
    const atual = chave === 'emitidas' ? filtroExtraEmitFis : chave === 'ctes' ? filtroExtraCteFis : filtroExtraRecFis
    const mesmo = atual && Object.keys(atual).length === 1 && atual[campo]?.value === valor
    const filtro = mesmo ? null : { [campo]: { op: '=', value: valor } }
    return chave === 'emitidas' ? abrirTabelaEmitidas(filtro) : chave === 'ctes' ? abrirTabelaCtesFis(filtro) : abrirTabelaRecebidas(filtro)
}

function marcarIndicadoresFis() {
    document.querySelectorAll('[data-ind-fis]').forEach(b => {
        const atual = b.dataset.indFis === 'emitidas' ? filtroExtraEmitFis : b.dataset.indFis === 'ctes' ? filtroExtraCteFis : filtroExtraRecFis
        const ativo = Boolean(atual && Object.keys(atual).length === 1 && atual[b.dataset.campo]?.value === b.dataset.valor)
        b.classList.toggle('ativo', ativo)
        b.setAttribute('aria-pressed', String(ativo))
    })
}

async function contadoresFiscal() {
    const alvo = document.querySelector('[data-cartoes-recebidas], [data-cartoes-emitidas]')
    if (!alvo) return
    const recebidas = alvo.dataset.cartoesRecebidas !== undefined
    try {
        const { contadores: todos } = await apiFiscal('painel')
        // Telas presas a um modelo (NF-e ou NFS-e Emitidas) contam só os documentos daquele modelo.
        const c = (!recebidas && modeloEmitidasFis && todos.saida_por_modelo?.[modeloEmitidasFis]) || todos
        const chave = recebidas ? 'recebidas' : 'emitidas'
        const qtd = n => Number(n || 0).toLocaleString('pt-BR')
        const cartao = (n, texto, cor, campo, valor, explica) => `
            <button type="button" class="fis-cred-ind" style="--cor: ${cor}" data-ind-fis="${chave}" data-campo="${campo}" data-valor="${valor}"
                onclick="filtrarIndFis('${chave}', '${campo}', '${valor}')" title="${escFis(explica)} Clique para filtrar (de novo, tira o filtro).">
                <span>${texto}</span><b>${qtd(n)}</b><small>${escFis(explica)}</small></button>`
        const orgao = modeloEmitidasFis === 'NFSE' ? 'da prefeitura' : modeloEmitidasFis === 'NFE' ? 'da SEFAZ' : 'da SEFAZ/prefeitura'
        alvo.innerHTML = (recebidas
            ? `
                ${cartao(c.entrada_pendente_vinculo, 'Com itens a vincular', '#d97706', 'estoque_status', 'pendente_vinculo', 'Itens da nota ainda sem o produto do cadastro.')}
                ${cartao(c.entrada_pronta, 'Prontas para lançar', '#2563eb', 'estoque_status', 'pronto', 'Itens vinculados; falta dar a entrada no estoque.')}
                ${cartao(c.entrada_sem_manifestacao, 'Sem confirmação', '#7c3aed', 'manifestacao', 'pendente', 'Falta a manifestação do destinatário.')}
                ${cartao(c.entrada_resumo, 'Só com resumo', '#64748b', 'status', 'resumo', 'Veio só o resumo da SEFAZ: falta o XML completo.')}`
            : `
                ${cartao(c.saida_rascunho, 'Rascunhos', '#64748b', 'status', 'rascunho', 'Notas começadas e ainda não enviadas.')}
                ${cartao(c.saida_processando, 'Processando', '#2563eb', 'status', 'processando', `Enviadas, aguardando a resposta ${orgao}.`)}
                ${cartao(c.saida_rejeitada, 'Rejeitadas', '#b91c1c', 'status', 'rejeitada', 'Voltaram com erro: corrigir e reenviar.')}`)
            + `<div class="fis-cred-ind" style="--cor: #15803d" title="Soma do Valor de todas as notas dos filtros da tabela">
                <span>Valor no filtro</span><b data-ind-valor-${chave}>—</b><small>Soma das notas dos filtros da tabela.</small></div>`
        marcarIndicadoresFis()
        if (recebidas) escreverTotalRecFis(); else escreverTotalEmitFis()
    } catch (err) {
        alvo.innerHTML = `<div class="fis-alerta">${escFis(err.message)}</div>`
    }
}

function criarLinhaNotaRecebida(d) {
    const pend = Number(d.itens_pendentes || 0)
    const id = escFis(d.id)
    const abrir = `abrirDocumentoFiscal('${id}')`
    return `
        <tr class="fin-linha" ondblclick="${abrir}" title="Duplo clique abre a nota">
            <td class="fin-col-marcar">
                <input type="checkbox" class="fin-marcar" data-marcar-rec value="${id}" data-valor="${Number(d.valor_total) || 0}" ${selecaoRecFis.has(String(d.id)) ? 'checked' : ''}
                    onclick="event.stopPropagation(); marcarNotaRecFis(this)" ondblclick="event.stopPropagation()" aria-label="Marcar nota">
            </td>
            <td class="fin-centro">${dataFis(d.emissao)}</td>
            <td class="fin-centro">${escFis(d.app)}</td>
            <td class="fin-centro fin-doc">${d.numero ? `<span class="fis-link" onclick="event.stopPropagation(); ${abrir}" title="Abrir a nota">${escFis(d.numero)}</span>` : `<span class="fis-link" onclick="event.stopPropagation(); ${abrir}" title="Abrir a nota">abrir</span>`}</td>
            ${celulaFornecedorFis(d)}
            <td class="fin-centro fin-doc">${docFormatadoFis(d.participante_documento)}</td>
            <td class="fin-centro">${escFis(d.participante_uf || '')}</td>
            <td class="fis-num">${d.valor_total != null ? dinheiro(d.valor_total) : ''}</td>
            <td class="fin-centro">${escFis(d.cfops || '')}</td>
            ${celulaCfopEntradaListaFis(d)}
            ${celulasImpostosTelaFis(IMPOSTOS_NFE_FIS, d)}
            <td class="fin-centro">${Number(d.itens) || ''}</td>
            <td class="fin-centro">${pend ? `<span class="fis-pendente">${pend}</span>` : ''}</td>
            <td>${etiquetaFis(ESTOQUE_FISCAL, d.estoque_status)}</td>
            <td>${etiquetaFis(MANIFESTACAO_FISCAL, d.manifestacao)}</td>
            <td>${etiquetaFis(STATUS_FISCAL, d.status)}</td>
            ${celulaDevolvidaFis(d)}
        </tr>`
}

// CFOP de entrada: o gravado no lançamento ou, antes dele, a sugestão guardada pelo servidor (azul, em itálico).
const celulaCfopEntradaListaFis = d => d.cfop_entrada_sugerido
    ? `<td class="fin-centro fis-cfop-sugerido" title="Sugestão: ainda não gravado (grava ao lançar a nota)">${escFis(d.cfop_entrada || '')}</td>`
    : `<td class="fin-centro">${escFis(d.cfop_entrada || '')}</td>`

// Fornecedor numa linha só: o nome corta com reticências e a etiqueta de devolução fica ao lado.
const celulaFornecedorFis = d => `
            <td class="fin-obs fin-nome" title="${escFis(d.participante_nome || '')}"><span class="fin-uma-celula"><span class="fin-obs-txt">${escFis(d.participante_nome || '')}</span>${d.devolucao_tipo ? etiquetaFis(DEVOLUCAO_FISCAL, d.devolucao_tipo) : ''}</span></td>`

// ---------------------------------------------------------------- Itens das NF-e recebidas
// Variação da lista de notas explodida pelos itens (gcs migrations/fiscal-itens-view.sql, vw_fiscal_documento_itens):
// mesmas colunas da nota + código, descrição, NCM, quantidade, valores e impostos do próprio item. Excel igual.
const POR_PAGINA_IT_REC_FIS = 50
const selecaoItRecFis = new Map()   // id do item -> valor_total
let filtroExtraItRecFis = null
let somaFiltroItRecFis = null, assinaturaSomaItRecFis = null
const VINCULO_ITEM_FIS = {
    PENDENTE: { cor: '#d97706', texto: 'Não vinculado' },
    VINCULADO: { cor: '#15803d', texto: 'Vinculado' },
    IGNORADO: { cor: '#64748b', texto: 'Não é estoque' }
}
// Mesmos nomes de DESTINOS_FIS (declarado mais abaixo no arquivo).
const DESTINO_ITEM_FIS = {
    ESTOQUE: { cor: '#2563eb', texto: 'Estoque' },
    USO_CONSUMO: { cor: '#7c3aed', texto: 'Uso e consumo' },
    SERVICO: { cor: '#0f766e', texto: 'Aplicação em serviço' },
    NAO_GERAR: { cor: '#64748b', texto: 'Não gerar estoque' }
}
const qtdItemFis = v => v == null || v === '' ? '' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 4 })

async function telaItensRecebidosFis() {
    selecaoItRecFis.clear()
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fin-uma-linha fis-emitidas fis-recebidas">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Notas recebidas</h2>
                    ${seletorModoRecFis()}
                    <div class="fin-barra">
                        <button type="button" onclick="baixarExcelItensRecFis()" title="Com itens marcados, baixa só os marcados; sem marcação, todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>
                        <span data-limpar-it-rec-fis></span>
                    </div>
                </header>
                ${corpoComIndicadoresFis('itens', 'data-tabela-it-rec-fis')}
            </section>
        </div>`
    contadoresItRecFis()
    await abrirTabelaItensRecFis()
}

async function abrirTabelaItensRecFis(filtroExtra = null) {
    const area = document.querySelector('[data-tabela-it-rec-fis]')
    if (!area) return telaItensRecebidosFis()
    filtroExtraItRecFis = filtroExtra
    marcarIndItRecFis()
    const limpar = document.querySelector('[data-limpar-it-rec-fis]')
    if (limpar) limpar.innerHTML = filtroExtra ? `<button type="button" onclick="abrirTabelaItensRecFis()">${iconeFin('fechar')} Limpar filtro</button>` : ''
    try {
        delete controles.itensRecebidos
        assinaturaSomaItRecFis = null
        area.innerHTML = await modTab({
            base: 'vw_fiscal_documento_itens',
            pag: 'itensRecebidos',
            body: 'bodyItensRecebidos',
            criarLinha: 'criarLinhaItemRecebido',
            caber: true,
            limite: POR_PAGINA_IT_REC_FIS,
            funcaoAdicional: ['aposCarregarItensRecFis'],
            filtrosFixos: { direcao: { op: '=', value: 'entrada' }, ...(filtroExtra || {}) },
            ordenar: [{ path: 'emissao', direcao: 'desc' }, { path: 'n_item', direcao: 'asc' }],
            colunas: {
                '': {},
                'Emissão': { chave: 'dia', tipoPesquisa: 'data' },
                'Empresa': { chave: 'app', tipoPesquisa: 'select' },
                'Nº': { chave: 'numero', tipoPesquisa: 'nota' },
                'Fornecedor': { chave: 'participante_nome' },
                'CPF/CNPJ': { chave: 'participante_documento' },
                'UF': { chave: 'participante_uf', tipoPesquisa: 'select' },
                'Item': { chave: 'n_item', tipoPesquisa: 'valor' },
                'Código': { chave: 'codigo' },
                'Descrição': { chave: 'descricao' },
                'NCM': { chave: 'ncm' },
                'Un.': { chave: 'unidade', tipoPesquisa: 'select' },
                'Qtd': { chave: 'quantidade', tipoPesquisa: 'valor' },
                'Valor unit.': { chave: 'valor_unitario', tipoPesquisa: 'valor' },
                'Valor': { chave: 'valor_total', tipoPesquisa: 'valor' },
                'Total da nota': { chave: 'valor_nota', tipoPesquisa: 'valor' },
                'CFOP': { chave: 'cfop' },
                'CFOP entrada': { chave: 'cfop_entrada' },
                ...colunasImpostosTelaFis(IMPOSTOS_NFE_FIS),
                'Vínculo': { chave: 'vinculo', tipoPesquisa: 'select' },
                'Item do GCS': { chave: 'item_descricao' },
                'Destino': { chave: 'destino', tipoPesquisa: 'select' },
                'Estoque': { chave: 'estoque_status', tipoPesquisa: 'select' },
                'Manifestação': { chave: 'manifestacao', tipoPesquisa: 'select' },
                'Situação': { chave: 'status', tipoPesquisa: 'select' }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-it-rec-fis></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-it-rec-fis hidden></div>')
        await paginacao('itensRecebidos')
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao abrir os itens das notas recebidas: ${escFis(err.message)}` })
    }
}

async function aposCarregarItensRecFis() {
    const tabela = document.getElementById('bodyItensRecebidos')?.closest('table')
    if (!tabela) return
    const th = tabela.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todas-it-rec]'))
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todas-it-rec title="Marcar todos desta página" onclick="event.stopPropagation(); marcarTodasItRecFis(this)">'
    const filtro = tabela.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.itensRecebidos?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (chave === 'valor_total') { td.dataset.totalItRec = 'S'; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('itensRecebidos', { prefKey: 'notas_recebidas_itens' })
    desenharSelecaoItRecFis()
    desenharRodapeItRecFis()
    const ctrl = controles.itensRecebidos
    const filtros = combinarFiltros(ctrl?.filtros, ctrl?.filtrosFixos)
    const assinatura = JSON.stringify(filtros)
    if (assinatura === assinaturaSomaItRecFis) return escreverTotalItRecFis()
    assinaturaSomaItRecFis = assinatura
    somaFiltroItRecFis = null
    escreverTotalItRecFis()
    let soma = null
    try { soma = Number((await contarPorCampo({ base: 'vw_fiscal_documento_itens', path: 'valor_total', modo: 'soma', filtros }))?.total || 0) } catch { }
    if (assinatura !== assinaturaSomaItRecFis) return
    somaFiltroItRecFis = soma
    escreverTotalItRecFis()
}

function escreverTotalItRecFis() {
    const ind = document.querySelector('[data-ind-valor-itens]')
    if (ind) ind.innerHTML = somaFiltroItRecFis == null ? '—' : dinheiro(somaFiltroItRecFis)
    const td = document.querySelector('[data-total-it-rec]')
    if (!td) return
    const n = selecaoItRecFis.size
    if (n) {
        const soma = [...selecaoItRecFis.values()].reduce((s, v) => s + (Number(v) || 0), 0)
        td.title = `Soma dos ${n} item(ns) marcado(s). Desmarque todos para ver o total do filtro.`
        td.innerHTML = `<small class="fin-total-rotulo">${n} marcado${n === 1 ? '' : 's'}</small> <span class="fin-sigma">Σ</span> ${dinheiro(Math.round(soma * 100) / 100)}`
        td.classList.add('fin-total-selecao')
    } else {
        td.title = 'Total de todos os itens do filtro'
        td.innerHTML = `<span class="fin-sigma">Σ</span> ${somaFiltroItRecFis == null ? '—' : dinheiro(somaFiltroItRecFis)}`
        td.classList.remove('fin-total-selecao')
    }
}

function marcarItemRecFis(caixa) {
    if (caixa.checked) selecaoItRecFis.set(caixa.value, Number(caixa.dataset.valor) || 0)
    else selecaoItRecFis.delete(caixa.value)
    desenharSelecaoItRecFis()
}

function marcarTodasItRecFis(caixa) {
    document.querySelectorAll('#bodyItensRecebidos [data-marcar-it-rec]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) selecaoItRecFis.set(c.value, Number(c.dataset.valor) || 0)
        else selecaoItRecFis.delete(c.value)
    })
    desenharSelecaoItRecFis()
}

function limparSelecaoItRecFis() {
    selecaoItRecFis.clear()
    document.querySelectorAll('#bodyItensRecebidos [data-marcar-it-rec]').forEach(c => { c.checked = false })
    desenharSelecaoItRecFis()
}

async function selecionarTodosFiltroItRecFis() {
    const ctrl = controles.itensRecebidos
    if (!ctrl) return
    overlayAguarde()
    try {
        const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_documento_itens', filtros, pagina, limite: 2000 })
            ;(r?.resultados || []).forEach(d => selecaoItRecFis.set(String(d.id), Number(d.valor_total) || 0))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        document.querySelectorAll('#bodyItensRecebidos [data-marcar-it-rec]').forEach(c => { c.checked = selecaoItRecFis.has(c.value) })
        desenharSelecaoItRecFis()
    } catch (err) {
        popup({ mensagem: `Falha ao marcar os itens do filtro: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoItRecFis() {
    const pagina = [...document.querySelectorAll('#bodyItensRecebidos [data-marcar-it-rec]')]
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todas = document.querySelector('[data-marcar-todas-it-rec]')
    if (todas) {
        todas.checked = paginaToda
        todas.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-it-rec-fis]')
    if (aviso) {
        const n = selecaoItRecFis.size
        const total = Number(document.getElementById('resultados_itensRecebidos')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? 'item' : 'itens'}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparSelecaoItRecFis()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodosFiltroItRecFis()">selecionar todos os ${plural(total)} deste filtro</a>`
            : `Você selecionou ${n === total ? 'todos os ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    escreverTotalItRecFis()
}

function desenharRodapeItRecFis() {
    const alvo = document.querySelector('[data-rodape-it-rec-fis]')
    const ctrl = controles.itensRecebidos
    if (!alvo || !ctrl) return
    const total = Number(document.getElementById('resultados_itensRecebidos')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_IT_REC_FIS + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_IT_REC_FIS)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaItRecFis(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} ite${total === 1 ? 'm' : 'ns'}</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaItRecFis(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaItRecFis(n) {
    const ctrl = controles.itensRecebidos
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeItRecFis()
    ctrl.pagina = pagina
    await paginacao('itensRecebidos')
}

// Indicadores do painel: vínculo dos itens de todas as notas recebidas (clique filtra) + valor do filtro.
async function contadoresItRecFis() {
    const alvo = document.querySelector('[data-cartoes-itens]')
    if (!alvo) return
    try {
        const filtros = { direcao: { op: '=', value: 'entrada' } }
        const r = await contarPorCampo({ base: 'vw_fiscal_documento_itens', path: 'vinculo', filtros }) || {}
        if (!document.querySelector('[data-cartoes-itens]')) return
        const qtd = n => Number(n || 0).toLocaleString('pt-BR')
        const cartao = (valor, texto, cor, explica) => `
            <button type="button" class="fis-cred-ind" style="--cor: ${cor}" data-ind-it-rec="${valor}"
                onclick="filtrarIndItRecFis('${valor}')" title="${escFis(explica)} Clique para filtrar (de novo, tira o filtro).">
                <span>${texto}</span><b>${qtd(r[valor])}</b><small>${escFis(explica)}</small></button>`
        alvo.innerHTML = `
            ${cartao('PENDENTE', 'Não vinculados', '#d97706', 'Itens ainda sem o produto do cadastro.')}
            ${cartao('VINCULADO', 'Vinculados', '#15803d', 'Itens ligados a um produto do cadastro.')}
            ${cartao('IGNORADO', 'Não são estoque', '#64748b', 'Marcados como não estoque (frete, serviço, uso imediato).')}
            <div class="fis-cred-ind" style="--cor: #15803d" title="Soma do Valor de todos os itens dos filtros da tabela">
                <span>Valor no filtro</span><b data-ind-valor-itens>—</b><small>Soma dos itens dos filtros da tabela.</small></div>`
        marcarIndItRecFis()
        escreverTotalItRecFis()
    } catch (err) {
        alvo.innerHTML = `<div class="fis-alerta">${escFis(err.message)}</div>`
    }
}

function filtrarIndItRecFis(valor) {
    const atual = filtroExtraItRecFis
    const mesmo = atual && Object.keys(atual).length === 1 && atual.vinculo?.value === valor
    return abrirTabelaItensRecFis(mesmo ? null : { vinculo: { op: '=', value: valor } })
}

function marcarIndItRecFis() {
    document.querySelectorAll('[data-ind-it-rec]').forEach(b => {
        const ativo = filtroExtraItRecFis?.vinculo?.value === b.dataset.indItRec
        b.classList.toggle('ativo', ativo)
        b.setAttribute('aria-pressed', String(ativo))
    })
}

function criarLinhaItemRecebido(d) {
    const id = escFis(d.id)
    const abrir = `abrirDocumentoFiscal('${escFis(d.documento_id)}')`
    const gcs = d.item_id ? `${escFis(d.item_id)} · ${escFis(d.item_descricao || '')}` : ''
    return `
        <tr class="fin-linha" ondblclick="${abrir}" title="Duplo clique abre a nota">
            <td class="fin-col-marcar">
                <input type="checkbox" class="fin-marcar" data-marcar-it-rec value="${id}" data-valor="${Number(d.valor_total) || 0}" ${selecaoItRecFis.has(String(d.id)) ? 'checked' : ''}
                    onclick="event.stopPropagation(); marcarItemRecFis(this)" ondblclick="event.stopPropagation()" aria-label="Marcar item">
            </td>
            <td class="fin-centro">${dataFis(d.emissao)}</td>
            <td class="fin-centro">${escFis(d.app)}</td>
            <td class="fin-centro fin-doc"><span class="fis-link" onclick="event.stopPropagation(); ${abrir}" title="Abrir a nota">${escFis(d.numero || 'abrir')}</span></td>
            ${celulaFornecedorFis(d)}
            <td class="fin-centro fin-doc">${docFormatadoFis(d.participante_documento)}</td>
            <td class="fin-centro">${escFis(d.participante_uf || '')}</td>
            <td class="fin-centro">${escFis(d.n_item ?? '')}</td>
            <td class="fin-centro fin-doc">${escFis(d.codigo || '')}</td>
            <td class="fin-obs" title="${escFis(d.descricao || '')}"><span class="fin-obs-txt">${escFis(d.descricao || '')}</span></td>
            <td class="fin-centro">${escFis(d.ncm || '')}</td>
            <td class="fin-centro">${escFis(d.unidade || '')}</td>
            <td class="fis-num">${qtdItemFis(d.quantidade)}</td>
            <td class="fis-num">${d.valor_unitario != null ? dinheiro(d.valor_unitario) : ''}</td>
            <td class="fis-num">${d.valor_total != null ? dinheiro(d.valor_total) : ''}</td>
            <td class="fis-num">${d.valor_nota != null ? dinheiro(d.valor_nota) : ''}</td>
            <td class="fin-centro">${escFis(d.cfop || '')}</td>
            ${celulaCfopEntradaListaFis(d)}
            ${celulasImpostosTelaFis(IMPOSTOS_NFE_FIS, d)}
            <td>${etiquetaFis(VINCULO_ITEM_FIS, d.vinculo)}</td>
            <td class="fin-obs" title="${gcs}"><span class="fin-obs-txt">${gcs}</span></td>
            <td>${etiquetaFis(DESTINO_ITEM_FIS, d.destino)}</td>
            <td>${etiquetaFis(ESTOQUE_FISCAL, d.estoque_status)}</td>
            <td>${etiquetaFis(MANIFESTACAO_FISCAL, d.manifestacao)}</td>
            <td>${etiquetaFis(STATUS_FISCAL, d.status)}</td>
        </tr>`
}

async function baixarExcelItensRecFis() {
    const ctrl = controles.itensRecebidos
    if (!ctrl) return
    overlayAguarde()
    try {
        const marcados = [...selecaoItRecFis.keys()]
        const filtros = marcados.length
            ? { direcao: { op: '=', value: 'entrada' }, id: { modo: 'OR', regras: marcados.map(id => ({ op: '=', value: id })) } }
            : combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        const linhas = []
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_documento_itens', filtros, ordenar: ctrl.ordenar || [{ path: 'emissao', direcao: 'desc' }], pagina, limite: 2000 })
            linhas.push(...(r?.resultados || []))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 100)
        const data = v => v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null
        const texto = (mapa, s) => mapa?.[s]?.texto || mapa?.[String(s || '').toUpperCase()]?.texto || s || ''
        const num = v => v == null || v === '' ? null : Number(v)
        const notas = new Set(linhas.map(d => d.documento_id)).size
        await baixarExcelRelatorioGCS({
            titulo: 'Itens das notas recebidas',
            resumo: `${linhas.length} item(ns) de ${notas} nota(s)`,
            filtrosTexto: marcados.length ? `Itens marcados na tela: ${marcados.length}` : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todos os itens)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Emissão', largura: 12, tipo: 'data', valor: d => data(d.emissao) },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Nº', largura: 10, centro: true, valor: d => d.numero || '' },
                { titulo: 'Série', largura: 7, centro: true, valor: d => d.serie || '' },
                { titulo: 'Fornecedor', largura: 42, valor: d => d.participante_nome || '' },
                { titulo: 'CPF/CNPJ', largura: 19, valor: d => d.participante_documento ? docFormatadoFis(d.participante_documento) : '' },
                { titulo: 'UF', largura: 6, centro: true, valor: d => d.participante_uf || '' },
                { titulo: 'Item', largura: 6, centro: true, valor: d => num(d.n_item) },
                { titulo: 'Código', largura: 16, valor: d => d.codigo || '' },
                { titulo: 'EAN', largura: 15, valor: d => d.ean && d.ean !== 'SEM GTIN' ? d.ean : '' },
                { titulo: 'Descrição', largura: 48, valor: d => d.descricao || '' },
                { titulo: 'NCM', largura: 11, centro: true, valor: d => d.ncm || '' },
                { titulo: 'CEST', largura: 10, centro: true, valor: d => d.cest || '' },
                { titulo: 'Unidade', largura: 8, centro: true, valor: d => d.unidade || '' },
                { titulo: 'Quantidade', largura: 11, valor: d => num(d.quantidade) },
                { titulo: 'Valor unitário', largura: 15, tipo: 'moeda', valor: d => num(d.valor_unitario) },
                { titulo: 'Valor', largura: 15, tipo: 'moeda', soma: true, valor: d => Number(d.valor_total) || 0 },
                { titulo: 'Total da nota', largura: 15, tipo: 'moeda', valor: d => num(d.valor_nota) },
                { titulo: 'Desconto', largura: 13, tipo: 'moeda', soma: true, valor: d => num(d.desconto) },
                { titulo: 'Frete', largura: 13, tipo: 'moeda', soma: true, valor: d => num(d.frete) },
                { titulo: 'CFOP', largura: 8, centro: true, valor: d => d.cfop || '' },
                { titulo: 'CFOP entrada', largura: 12, centro: true, valor: d => d.cfop_entrada || '' },
                { titulo: 'CFOP entrada: origem', largura: 14, centro: true, valor: d => !d.cfop_entrada ? '' : d.cfop_entrada_sugerido ? 'Sugerido' : 'Gravado' },
                { titulo: 'CST ICMS', largura: 9, centro: true, valor: d => d.cst_icms || '' },
                ...colunasImpostosExcelFis(IMPOSTOS_NFE_FIS),
                { titulo: 'Vínculo', largura: 14, valor: d => texto(VINCULO_ITEM_FIS, d.vinculo) },
                { titulo: 'Código do GCS', largura: 12, centro: true, valor: d => d.item_id || '' },
                { titulo: 'Item do GCS', largura: 42, valor: d => d.item_descricao || '' },
                { titulo: 'Destino', largura: 18, valor: d => texto(DESTINO_ITEM_FIS, d.destino) },
                { titulo: 'Estoque', largura: 16, valor: d => texto(ESTOQUE_FISCAL, d.estoque_status) },
                { titulo: 'Manifestação', largura: 16, valor: d => texto(MANIFESTACAO_FISCAL, d.manifestacao) },
                { titulo: 'Situação', largura: 14, valor: d => texto(STATUS_FISCAL, d.status) },
                { titulo: 'Chave', largura: 48, valor: d => d.chave || '' }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}

async function importarXmlsRecebidos(input) {
    const arquivos = [...(input.files || [])]
    input.value = ''
    if (!arquivos.length) return
    overlayAguarde()
    try {
        const xmls = await Promise.all(arquivos.map(async a => ({ nome: a.name, conteudo: await a.text() })))
        const { resultados } = await apiFiscal('recebidas/importar-xml', { xmls })
        removerOverlay()
        const linhas = resultados.map(r => `
            <tr>
                <td>${escFis(r.arquivo || '')}</td>
                <td>${r.mensagem
                    ? `<span class="fis-negativo">${escFis(r.mensagem)}</span>`
                    : r.duplicada ? 'Já estava importada'
                    : `<span class="fis-positivo">NF ${escFis(r.numero)} · ${escFis(r.emitente || '')}</span>`}</td>
                <td>${r.id ? `<button type="button" class="fis-mini" onclick="abrirDocumentoFiscal('${escFis(r.id)}')">Abrir</button>` : ''}</td>
            </tr>`).join('')
        popup({ titulo: 'Importação de XML', elemento: `<div class="fis-painel"><table class="fis-tabela"><tbody>${linhas}</tbody></table></div>` })
        contadoresFiscal()
        if (controles.notasRecebidas) paginacao('notasRecebidas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function buscarNotasSefaz() {
    overlayAguarde()
    try {
        const { resultado, ctes = [] } = await apiFiscal('recebidas/sincronizar')
        removerOverlay()
        const porApp = new Map(ctes.filter(r => r.app).map(r => [r.app, r]))
        const linhas = resultado.map(r => {
            const c = porApp.get(r.app)
            const cte = !c ? '' : c.mensagem ? ` · CT-e: ${escFis(c.mensagem)}` : ` · CT-e: ${c.novos} novos${c.completos ? `, ${c.completos} com XML completo` : ''}`
            return `<li><b>${escFis(r.app)}</b>: ${r.mensagem
                ? escFis(r.mensagem)
                : `NF-e: ${r.novas} novas, ${r.completas} com XML completo, ${r.canceladas} canceladas`}${cte}</li>`
        }).join('')
        popup({ titulo: 'Busca na SEFAZ', mensagem: `<ul class="fis-lista">${linhas}</ul>` })
        if (modoRecFis === 'CTE') {
            contadoresCtesFis()
            if (controles.ctesRecebidos) paginacao('ctesRecebidos')
        } else {
            contadoresFiscal()
            if (controles.notasRecebidas) paginacao('notasRecebidas')
        }
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ================================================================ CT-e RECEBIDOS
// Aba CT-e da tela de Notas Recebidas (gcs: fiscal_ctes / vw_fiscal_ctes, rotas fiscal/cte e fiscal/cte/arquivo).
// Vêm da Focus junto com as NF-e ("Buscar na SEFAZ" e a rotina de 30 min). Não mexem no estoque nem pedem
// vínculo de itens: ficam guardados com o XML e o DACTE, ligados às NF-e que transportam.

const POR_PAGINA_CTE_FIS = 50
let filtroExtraCteFis = null
let somaFiltroCteFis = null, assinaturaSomaCteFis = null
const selecaoCteFis = new Map()   // id -> valor_total (a seleção atravessa páginas, como nas notas)

const SITUACAO_CTE_FIS = {
    AUTORIZADO: { cor: '#15803d', texto: 'Autorizado' },
    CANCELADO: { cor: '#b91c1c', texto: 'Cancelado' },
    DENEGADO: { cor: '#7f1d1d', texto: 'Denegado' }
}
const XML_CTE_FIS = {
    COMPLETO: { cor: '#15803d', texto: 'XML completo' },
    RESUMO: { cor: '#d97706', texto: 'Só resumo' }
}
const PAGA_FRETE_FIS = {
    GRUPO: { cor: '#2563eb', texto: 'Empresa do grupo' },
    TERCEIRO: { cor: '#64748b', texto: 'Terceiro' }
}
// Fatura a pagar do frete (só quando o grupo paga): vw_fiscal_ctes.fatura.
const FATURA_CTE_FIS = {
    LANCADA: { cor: '#15803d', texto: 'Lançada' },
    OMIE: { cor: '#0e7490', texto: 'Já no Financeiro' },
    NAO: { cor: '#64748b', texto: 'Não gera' },
    PENDENTE: { cor: '#d97706', texto: 'Falta lançar' }
}
const PAPEL_TOMADOR_FIS = { REMETENTE: 'Remetente', EXPEDIDOR: 'Expedidor', RECEBEDOR: 'Recebedor', DESTINATARIO: 'Destinatário', OUTROS: 'Outro' }
const TIPO_CTE_FIS = { 0: 'Normal', 1: 'Complemento de valores', 2: 'Anulação', 3: 'Substituto' }
const MODAL_CTE_FIS = { '01': 'Rodoviário', '02': 'Aéreo', '03': 'Aquaviário', '04': 'Ferroviário', '05': 'Dutoviário', '06': 'Multimodal' }

async function telaCtesRecebidosFis() {
    selecaoCteFis.clear()
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fis-emitidas fis-recebidas">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Notas recebidas</h2>
                    ${seletorModoRecFis()}
                    <div class="fin-barra">
                        <button type="button" onclick="buscarNotasSefaz()" title="Busca na SEFAZ (pela Focus NFe) as NF-e e os CT-e emitidos contra os CNPJs do grupo">${iconeFin('repetir')} Buscar na SEFAZ</button>
                        <button type="button" onclick="baixarLoteDocsFis('ctes')" title="Baixa num ZIP o PDF (DACTE) e o XML dos CT-e marcados">${iconeFin('baixar')} PDF/XML</button>
                        <button type="button" onclick="baixarExcelCtesFis()" title="Com CT-e marcados, baixa só os marcados; sem marcação, todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>
                        <span data-limpar-cte-fis></span>
                    </div>
                </header>
                ${corpoComIndicadoresFis('ctes', 'data-tabela-cte-fis')}
            </section>
        </div>`
    contadoresCtesFis()
    await abrirTabelaCtesFis()
}

async function abrirTabelaCtesFis(filtroExtra = null) {
    const area = document.querySelector('[data-tabela-cte-fis]')
    if (!area) return telaCtesRecebidosFis()
    filtroExtraCteFis = filtroExtra
    marcarIndicadoresFis()
    const limpar = document.querySelector('[data-limpar-cte-fis]')
    if (limpar) limpar.innerHTML = filtroExtra ? `<button type="button" onclick="abrirTabelaCtesFis()">${iconeFin('fechar')} Limpar filtro</button>` : ''
    try {
        delete controles.ctesRecebidos
        assinaturaSomaCteFis = null
        area.innerHTML = await modTab({
            base: 'vw_fiscal_ctes',
            pag: 'ctesRecebidos',
            body: 'bodyCtesRecebidos',
            criarLinha: 'criarLinhaCteFis',
            caber: true,
            limite: POR_PAGINA_CTE_FIS,
            funcaoAdicional: ['aposCarregarCtesFis'],
            filtrosFixos: filtroExtra || null,
            ordenar: [{ path: 'emissao', direcao: 'desc' }],
            colunas: {
                '': {},
                'Emissão': { chave: 'dia', tipoPesquisa: 'data' },
                'Empresa': { chave: 'app', tipoPesquisa: 'select' },
                'Nº': { chave: 'numero', tipoPesquisa: 'nota' },
                'Transportadora': { chave: 'emitente_nome', principal: true },
                'Trajeto': { chave: 'trajeto' },
                'Quem paga': { chave: 'paga_frete', tipoPesquisa: 'select', opcoes: ['GRUPO', 'TERCEIRO'], rotulos: { GRUPO: 'Empresa do grupo', TERCEIRO: 'Terceiro' } },
                'Tomador': { chave: 'tomador_nome' },
                'NF-e': { chave: 'notas_numeros' },
                'Valor': { chave: 'valor_total', tipoPesquisa: 'valor' },
                'XML': { chave: 'status', tipoPesquisa: 'select', opcoes: ['COMPLETO', 'RESUMO'], rotulos: { COMPLETO: 'XML completo', RESUMO: 'Só resumo' } },
                'Situação': { chave: 'situacao', tipoPesquisa: 'select', opcoes: ['AUTORIZADO', 'CANCELADO', 'DENEGADO'], rotulos: { AUTORIZADO: 'Autorizado', CANCELADO: 'Cancelado', DENEGADO: 'Denegado' } },
                'Fatura': { chave: 'fatura', tipoPesquisa: 'select', opcoes: Object.keys(FATURA_CTE_FIS), rotulos: Object.fromEntries(Object.entries(FATURA_CTE_FIS).map(([k, v]) => [k, v.texto])) }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-cte-fis></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-cte-fis hidden></div>')
        await paginacao('ctesRecebidos')
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao abrir os CT-e: ${escFis(err.message)}` })
    }
}

function criarLinhaCteFis(d) {
    const id = escFis(d.id)
    const abrir = `abrirCteFis('${id}')`
    const qtd = Number(d.qtd_nfes) || 0
    const noGcs = Number(d.notas_gcs) || 0
    // Só as notas do GCS têm número aqui; as do Omie (vendas) aparecem ao abrir o CT-e.
    const outras = qtd - noGcs
    const nfes = `${noGcs ? escFis(d.notas_numeros) : ''}${outras > 0
        ? ` <small title="Abra o CT-e para ver as notas (as vendas emitidas pelo Omie aparecem lá)">${noGcs ? '+' : ''}${outras} NF-e</small>` : ''}`
    return `
        <tr class="fin-linha" ondblclick="${abrir}" title="Duplo clique abre o CT-e">
            <td class="fin-col-marcar">
                <input type="checkbox" class="fin-marcar" data-marcar-cte value="${id}" data-valor="${Number(d.valor_total) || 0}" ${selecaoCteFis.has(String(d.id)) ? 'checked' : ''}
                    onclick="event.stopPropagation(); marcarCteFis(this)" ondblclick="event.stopPropagation()" aria-label="Marcar CT-e">
            </td>
            <td class="fin-centro">${dataFis(d.emissao)}</td>
            <td class="fin-centro">${escFis(d.app)}</td>
            <td class="fin-centro fin-doc"><span class="fis-link" onclick="event.stopPropagation(); ${abrir}" title="Abrir o CT-e">${escFis(d.numero || 'abrir')}</span></td>
            <td class="fin-obs fin-nome" title="${escFis(d.emitente_nome || '')}"><span class="fin-obs-txt">${escFis(d.emitente_nome || '')}</span></td>
            <td class="fin-obs" title="${escFis(d.trajeto || '')}"><span class="fin-obs-txt">${escFis(d.trajeto || '')}</span></td>
            <td>${etiquetaFis(PAGA_FRETE_FIS, d.paga_frete)}</td>
            <td class="fin-obs" title="${escFis(`${d.tomador_nome || ''}${d.tomador_papel ? ` (${PAPEL_TOMADOR_FIS[d.tomador_papel] || d.tomador_papel})` : ''}`)}"><span class="fin-obs-txt">${escFis(d.tomador_nome || '')}</span></td>
            <td class="fin-centro">${nfes}</td>
            <td class="fis-num">${d.valor_total != null ? dinheiro(d.valor_total) : ''}</td>
            <td>${etiquetaFis(XML_CTE_FIS, d.status)}</td>
            <td>${etiquetaFis(SITUACAO_CTE_FIS, d.situacao)}</td>
            <td title="${escFis(d.fatura === 'OMIE' ? `Fatura com o mesmo número: ${d.fatura_outra || ''}` : '')}">${d.fatura ? etiquetaFis(FATURA_CTE_FIS, d.fatura) : ''}</td>
        </tr>`
}

async function aposCarregarCtesFis() {
    const tabela = document.getElementById('bodyCtesRecebidos')?.closest('table')
    if (!tabela) return
    const th = tabela.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todos-cte]'))
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todos-cte title="Marcar todos desta página" onclick="event.stopPropagation(); marcarTodosCteFis(this)">'
    const filtro = tabela.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.ctesRecebidos?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (chave === 'valor_total') { td.dataset.totalCte = 'S'; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('ctesRecebidos', { prefKey: 'ctes_recebidos' })
    desenharSelecaoCteFis()
    desenharRodapeCteFis()
    await somarFiltroCteFis()
}

async function somarFiltroCteFis() {
    const ctrl = controles.ctesRecebidos
    if (!ctrl) return
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos)
    const assinatura = JSON.stringify(filtros)
    if (assinatura !== assinaturaSomaCteFis) {
        assinaturaSomaCteFis = assinatura
        let soma = null
        try { soma = Number((await contarPorCampo({ base: 'vw_fiscal_ctes', path: 'valor_total', modo: 'soma', filtros }))?.total || 0) } catch { }
        if (assinatura !== assinaturaSomaCteFis) return
        somaFiltroCteFis = soma
    }
    escreverTotalCteFis()
}

function escreverTotalCteFis() {
    // Indicador do painel: sempre o total do filtro; o pé mostra a soma dos marcados quando houver.
    const texto = somaFiltroCteFis == null ? '—' : dinheiro(somaFiltroCteFis)
    const ind = document.querySelector('[data-ind-valor-ctes]')
    if (ind) ind.innerHTML = texto
    const td = document.querySelector('[data-total-cte]')
    if (!td) return
    const n = selecaoCteFis.size
    if (n) {
        const soma = [...selecaoCteFis.values()].reduce((s, v) => s + (Number(v) || 0), 0)
        td.title = `Soma dos ${n} CT-e marcado(s). Desmarque todos para ver o total do filtro.`
        td.innerHTML = `<small class="fin-total-rotulo">${n} marcado${n === 1 ? '' : 's'}</small> <span class="fin-sigma">Σ</span> ${dinheiro(Math.round(soma * 100) / 100)}`
        td.classList.add('fin-total-selecao')
    } else {
        td.title = 'Total de todos os CT-e do filtro'
        td.innerHTML = `<span class="fin-sigma">Σ</span> ${texto}`
        td.classList.remove('fin-total-selecao')
    }
}

function marcarCteFis(caixa) {
    if (caixa.checked) selecaoCteFis.set(caixa.value, Number(caixa.dataset.valor) || 0)
    else selecaoCteFis.delete(caixa.value)
    desenharSelecaoCteFis()
}

function marcarTodosCteFis(caixa) {
    document.querySelectorAll('#bodyCtesRecebidos [data-marcar-cte]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) selecaoCteFis.set(c.value, Number(c.dataset.valor) || 0)
        else selecaoCteFis.delete(c.value)
    })
    desenharSelecaoCteFis()
}

function limparSelecaoCteFis() {
    selecaoCteFis.clear()
    document.querySelectorAll('#bodyCtesRecebidos [data-marcar-cte]').forEach(c => { c.checked = false })
    desenharSelecaoCteFis()
}

async function selecionarTodosFiltroCteFis() {
    const ctrl = controles.ctesRecebidos
    if (!ctrl) return
    overlayAguarde()
    try {
        const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_ctes', filtros, pagina, limite: 2000 })
            ;(r?.resultados || []).forEach(d => selecaoCteFis.set(String(d.id), Number(d.valor_total) || 0))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        document.querySelectorAll('#bodyCtesRecebidos [data-marcar-cte]').forEach(c => { c.checked = selecaoCteFis.has(c.value) })
        desenharSelecaoCteFis()
    } catch (err) {
        popup({ mensagem: `Falha ao marcar os CT-e do filtro: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoCteFis() {
    const pagina = [...document.querySelectorAll('#bodyCtesRecebidos [data-marcar-cte]')]
    const marcados = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcados === pagina.length
    const todos = document.querySelector('[data-marcar-todos-cte]')
    if (todos) {
        todos.checked = paginaToda
        todos.indeterminate = marcados > 0 && marcados < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-cte-fis]')
    if (aviso) {
        const n = selecaoCteFis.size
        const total = Number(document.getElementById('resultados_ctesRecebidos')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} CT-e`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparSelecaoCteFis()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodosFiltroCteFis()">selecionar todos os ${plural(total)} deste filtro</a>`
            : `Você selecionou ${n === total ? 'todos os ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    escreverTotalCteFis()
}

function desenharRodapeCteFis() {
    const alvo = document.querySelector('[data-rodape-cte-fis]')
    const ctrl = controles.ctesRecebidos
    if (!alvo || !ctrl) return
    const total = Number(document.getElementById('resultados_ctesRecebidos')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_CTE_FIS + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_CTE_FIS)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaCteFis(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} CT-e</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaCteFis(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaCteFis(n) {
    const ctrl = controles.ctesRecebidos
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeCteFis()
    ctrl.pagina = pagina
    await paginacao('ctesRecebidos')
}

async function contadoresCtesFis() {
    const alvo = document.querySelector('[data-cartoes-ctes]')
    if (!alvo) return
    try {
        const { contadores: c } = await apiFiscal('painel')
        const n = c.ctes || {}
        const qtd = v => Number(v || 0).toLocaleString('pt-BR')
        const cartao = (v, texto, cor, campo, valor, explica) => `
            <button type="button" class="fis-cred-ind" style="--cor: ${cor}" data-ind-fis="ctes" data-campo="${campo}" data-valor="${valor}"
                onclick="filtrarIndFis('ctes', '${campo}', '${valor}')" title="${escFis(explica)} Clique para filtrar (de novo, tira o filtro).">
                <span>${texto}</span><b>${qtd(v)}</b><small>${escFis(explica)}</small></button>`
        alvo.innerHTML = `
            ${cartao(n.pagos_grupo, 'Frete pago pelo grupo', '#2563eb', 'paga_frete', 'grupo', 'O tomador do frete é uma empresa do grupo.')}
            ${cartao(n.fatura_pendente, 'Falta lançar a fatura', '#d97706', 'fatura', 'PENDENTE', 'O grupo paga o frete e ainda não há fatura a pagar.')}
            ${cartao(n.pagos_terceiro, 'Frete pago por terceiro', '#64748b', 'paga_frete', 'terceiro', 'Fornecedor ou cliente pagou (só informativo).')}
            ${cartao(n.resumo, 'Só com resumo', '#d97706', 'status', 'resumo', 'O XML ainda não veio; a próxima busca tenta de novo.')}
            ${cartao(n.cancelados, 'Cancelados', '#b91c1c', 'situacao', 'cancelado', 'Cancelados pela transportadora.')}
            <div class="fis-cred-ind" style="--cor: #15803d" title="Soma do Valor de todos os CT-e dos filtros da tabela">
                <span>Valor no filtro</span><b data-ind-valor-ctes>—</b><small>Soma dos fretes dos filtros da tabela.</small></div>`
        marcarIndicadoresFis()
        somarFiltroCteFis()
    } catch (err) {
        alvo.innerHTML = `<div class="fis-alerta">${escFis(err.message)}</div>`
    }
}

async function abrirCteFis(id) {
    overlayAguarde()
    try {
        const { cte: c, nfes, fatura = null } = await apiFiscal('cte', { id })
        const pedeFatura = c.tomador_app && c.situacao === 'AUTORIZADO' && !Number(c.faturas)
        const opcoesFin = pedeFatura ? await carregarOpcoesFin().catch(() => null) : null
        removerOverlay()
        const anterior = document.querySelector(`[data-cte-fis="${CSS.escape(id)}"]`)?.closest('.popup')?.id
        if (anterior) removerPopup(anterior)
        const pessoa = (nome, doc) => nome ? `${escFis(nome)}${doc ? ` <small>${docFormatadoFis(doc)}</small>` : ''}` : ''
        const tomador = c.tomador_nome
            ? `${pessoa(c.tomador_nome, c.tomador_documento)}${c.tomador_papel ? ` <small>(${PAPEL_TOMADOR_FIS[c.tomador_papel] || c.tomador_papel})</small>` : ''}`
            : ''
        const linhaNota = ({ chave, nota }) => {
            if (!nota) return `<tr><td class="fin-doc">${escFis(chave)}</td><td colspan="3"><small>Não está no GCS</small></td></tr>`
            const abrir = nota.fonte === 'OMIE' ? `abrirDANFE('${escFis(nota.id)}')` : `abrirDocumentoFiscal('${escFis(nota.id)}')`
            const tipo = nota.fonte === 'OMIE' ? 'Emitida (Omie)' : nota.direcao === 'SAIDA' ? 'Emitida' : 'Recebida'
            return `<tr>
                <td class="fin-doc"><span class="fis-link" onclick="${abrir}" title="Abrir a nota">${escFis(nota.numero || 'abrir')}</span> <small>${tipo}</small></td>
                <td>${escFis(nota.participante_nome || '')}</td>
                <td class="fis-num">${nota.valor_total != null ? dinheiro(nota.valor_total) : ''}</td>
                <td class="fin-doc"><small>${escFis(chave)}</small></td></tr>`
        }
        const componentes = Array.isArray(c.componentes) ? c.componentes : []
        const tom = { AUTORIZADO: 'ok', CANCELADO: 'neutro', DENEGADO: 'erro' }[c.situacao] || 'rascunho'
        const botao = (texto, acao) => `<button type="button" class="fis-mini" onclick="${acao}">${texto}</button>`
        const impostos = [['Frete', c.valor_total], ['A receber', Number(c.valor_receber) !== Number(c.valor_total) ? c.valor_receber : null],
            ['ICMS', c.valor_icms], ['IBS', c.valor_ibs], ['CBS', c.valor_cbs], ['Valor da carga', c.valor_carga]]
        const html = `
            <div class="fis-painel fis-doc fis-nota" data-cte-fis="${escFis(c.id)}">
                <div class="fis-nota-topo ${tom}">
                    <div class="fis-nota-titulo">
                        <b>CT-e ${c.numero ? `nº ${escFis(c.numero)}${c.serie ? ` <small>série ${escFis(c.serie)}</small>` : ''}` : '<small>(só o resumo)</small>'}</b>
                        <div class="fis-nota-etiquetas">
                            ${etiquetaFis(SITUACAO_CTE_FIS, c.situacao)} ${etiquetaFis(XML_CTE_FIS, c.status)} ${etiquetaFis(PAGA_FRETE_FIS, c.paga_frete)}
                        </div>
                        <small>${escFis([c.natureza_operacao, MODAL_CTE_FIS[c.modal], c.tipo_cte != null && String(c.tipo_cte) !== '0' ? TIPO_CTE_FIS[c.tipo_cte] : ''].filter(Boolean).join(' · '))}</small>
                    </div>
                    <div class="fis-nota-valor">
                        <span>Valor do frete</span>
                        <b>${c.valor_total != null ? dinheiro(c.valor_total) : '—'}</b>
                    </div>
                </div>

                ${resumoDocumentoFis(c, [
                    ['Transportadora', pessoa(c.emitente_nome, c.emitente_documento)],
                    ['Quem paga (tomador)', tomador],
                    ['Empresa', escFis(c.app)],
                    ['Emissão', dataHoraFis(c.emissao)],
                    ['Remetente', pessoa(c.remetente_nome, c.remetente_documento)],
                    ['Destinatário', pessoa(c.destinatario_nome, c.destinatario_documento)],
                    ['Trajeto', escFis(c.trajeto || '')],
                    ['CFOP', escFis(c.cfop || '')],
                    ['Produto', escFis(c.produto_predominante || '')]
                ])}

                <div class="fis-chave">Chave <code>${escFis(c.chave)}</code></div>

                <div class="fis-nota-impostos">${impostos.filter(([, v]) => v != null && v !== '').map(([k, v]) => `<div><span>${k}</span><b>${dinheiro(v)}</b></div>`).join('')}</div>

                <div class="fis-acoes-claras fis-nota-acoes">
                    ${botao('DACTE', `baixarArquivoFiscal('${escFis(c.id)}', 'pdf', 'cte/arquivo')`)}
                    ${c.tem_xml ? botao('XML', `baixarArquivoFiscal('${escFis(c.id)}', 'xml', 'cte/arquivo')`) : ''}
                </div>

                ${htmlFaturaCteFis(c, fatura || {}, opcoesFin)}

                <div class="fis-secao">
                    <div class="fis-secao-topo"><b>NF-e transportadas</b> <span class="fis-contador">${nfes.length}</span></div>
                    ${nfes.length
                        ? `<div class="fis-tabela-rolagem"><table class="fis-tabela">
                            <thead><tr><th>Nota</th><th>Participante</th><th class="fis-num">Valor</th><th>Chave</th></tr></thead>
                            <tbody>${nfes.map(linhaNota).join('')}</tbody></table></div>`
                        : `<div class="fis-info">${c.status === 'RESUMO' ? 'O XML ainda não veio: as notas aparecem quando ele chegar.' : 'O CT-e não informa NF-e (pode transportar outro tipo de documento).'}</div>`}
                </div>

                ${componentes.length ? `
                <div class="fis-secao">
                    <div class="fis-secao-topo"><b>Composição do frete</b></div>
                    <div class="fis-tabela-rolagem"><table class="fis-tabela"><tbody>
                        ${componentes.map(p => `<tr><td>${escFis(p.nome)}</td><td class="fis-num">${dinheiro(p.valor || 0)}</td></tr>`).join('')}
                    </tbody></table></div>
                </div>` : ''}

                ${c.observacao ? `<div class="fis-secao"><div class="fis-secao-topo"><b>Observações</b></div><div class="fis-info">${escFis(c.observacao)}</div></div>` : ''}
            </div>`
        popup({ titulo: 'CT-e recebido', elemento: html })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// Fatura a pagar do frete (26/11/2026): só quando o tomador é empresa do grupo. Mesma pergunta da nota recebida
// ("Gerar fatura a pagar?", sem padrão). O CT-e não traz vencimento: o usuário informa. Categoria sugerida
// 2.01.02 Frete; departamento sugerido = ORC das NF-e transportadas. Fatura do Omie com o mesmo número: avisa.
function htmlFaturaCteFis(c, { titulos = [], outras = [], rateio = [] }, opcoesFin) {
    if (!c.tomador_app) return ''
    const linhaTitulo = t => `
        <tr><td>${escFis(t.parcela_texto || t.numero_documento || '')}</td><td>${dataFin(t.vencimento)}</td><td class="fis-num">${dinheiro(t.valor)}</td>
            <td class="fis-num">${Number(t.pago) ? dinheiro(t.pago) : ''}</td>
            <td>${etiquetaEst(SITUACOES_FIN[t.situacao]?.texto || t.situacao, SITUACOES_FIN[t.situacao]?.cor)}</td>
            <td>${escFis(t.categoria || '')}</td>
            <td><button type="button" class="fis-mini" onclick="abrirFaturaFin('${escFis(t.id)}')">Abrir</button></td></tr>`
    const tabela = (lista, comOrigem = false) => `
        <table class="fis-tabela">
            <thead><tr><th>${comOrigem ? 'Número' : 'Parcela'}</th><th>Vencimento</th><th class="fis-num">Valor</th><th class="fis-num">Pago</th><th>Situação</th><th>Categoria</th><th></th></tr></thead>
            <tbody>${lista.map(t => linhaTitulo(comOrigem ? { ...t, parcela_texto: `${t.numero_documento || ''} · ${ORIGENS_FIN[t.origem] || t.origem}` } : t)).join('')}</tbody>
        </table>`
    if (titulos.length)
        return `
            <div class="fis-secao fin-entrada feita">
                <div class="fis-secao-topo">
                    <b>Fatura a pagar do frete</b>
                    <small>${c.fatura_em ? `lançada em ${dataHoraFis(c.fatura_em)} por ${escFis(c.fatura_por || '')}` : ''}</small>
                    <button type="button" class="fis-mini" onclick="desfazerFaturaCteFis('${escFis(c.id)}')">Desfazer</button>
                </div>
                ${tabela(titulos)}
            </div>`
    if (c.situacao !== 'AUTORIZADO') return ''
    const avisoOutras = outras.length ? `
        <div class="fis-alerta">Já existe fatura a pagar com o número deste CT-e (o Omie lançava sozinho). Só lance outra se for uma cobrança diferente.</div>
        ${tabela(outras, true)}` : ''
    if (c.gerar_fatura === false)
        return `
            <div class="fis-secao fin-entrada feita">
                <div class="fis-secao-topo">
                    <b>Fatura a pagar do frete</b>
                    <small>respondido "Não" em ${dataHoraFis(c.fatura_em)} por ${escFis(c.fatura_por || '')}</small>
                    <button type="button" class="fis-mini" onclick="desfazerFaturaCteFis('${escFis(c.id)}')">Mudar resposta</button>
                </div>
                ${avisoOutras}
            </div>`
    const total = Number(c.valor_receber || c.valor_total || 0)
    const frete = (opcoesFin?.categorias || []).find(x => x.codigo === '2.01.02' && !x.excluida)
    const bloco = !opcoesFin
        ? '<div class="fis-alerta">Sem acesso às categorias do Financeiro: peça a alguém do financeiro para lançar esta fatura.</div>'
        : `
            <div class="fis-grade">
                <label class="fis-campo fis-largo"><span>Categoria *</span><select class="fis-input" name="categoria_id">${opcoesCategoriasFin(opcoesFin.categorias, 'PAGAR', frete?.id)}</select></label>
                <label class="fis-campo"><span>Forma</span><select class="fis-input" name="forma_pagamento" onchange="formaContaFin(this, '${escFis(c.tomador_app)}')"><option value=""></option>${FORMAS_FIN.filter(([v]) => v !== 'OMIE').map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
                <label class="fis-campo"><span>Conta</span><select class="fis-input" name="conta_id">${opcoesContasFin(opcoesFin.contas, c.tomador_app)}</select></label>
            </div>
            <small class="fis-dica">O CT-e não traz vencimento: informe pelo boleto/fatura da transportadora.</small>
            ${editorParcelasFin([], total)}
            ${editorRateioFin(opcoesFin.departamentos, rateio, { total })}
            ${rateio.length ? '<small class="fis-dica">Departamento sugerido pelas NF-e transportadas: confira.</small>' : ''}`
    return `
        <div class="fis-secao fin-entrada" data-fatura-cte="${escFis(c.id)}" data-outras="${outras.length}">
            <div class="fis-secao-topo"><b>Fatura a pagar do frete</b> <small>${escFis(c.tomador_app)} paga este frete (${dinheiro(total)})</small></div>
            ${avisoOutras}
            ${simNaoFin('gerar_fatura', 'Gerar fatura a pagar?', 'alternarFaturaCteFis(this)')}
            <div data-se="gerar_fatura" hidden>${bloco}</div>
            <div class="fis-acoes-claras"><button type="button" class="fis-botao" onclick="salvarFaturaCteFis('${escFis(c.id)}')">Salvar</button></div>
        </div>`
}

function alternarFaturaCteFis(input) {
    const alvo = input.closest('[data-fatura-cte]').querySelector('[data-se="gerar_fatura"]')
    alvo.hidden = input.value !== 'sim'
    const parcelas = alvo.querySelector('[data-parcelas]')
    if (parcelas && !alvo.hidden) somarParcelasFin(parcelas)
}

async function salvarFaturaCteFis(id) {
    const caixa = document.querySelector(`[data-fatura-cte="${CSS.escape(id)}"]`)
    const gerar = lerSimNaoFin(caixa, 'gerar_fatura')
    if (gerar === null) return popup({ mensagem: 'Responda: gerar fatura a pagar?' })
    const v = n => caixa.querySelector(`[name="${n}"]`)?.value || ''
    const dados = { id, gerar }
    if (gerar) {
        if (!caixa.querySelector('[name="categoria_id"]')) return popup({ mensagem: 'Sem acesso às categorias do Financeiro.' })
        const parcelas = lerParcelasFin(caixa)
        const faltas = [!v('categoria_id') && 'Escolha a categoria.', parcelas.some(p => !p.vencimento) && 'Informe o vencimento de cada parcela.'].filter(Boolean)
        if (faltas.length) return popup({ mensagem: faltas.join('<br>') })
        if (Number(caixa.dataset.outras) > 0) {
            const ok = await confirmarPopup({ titulo: 'Fatura com o mesmo número', mensagem: 'Já existe fatura a pagar com o número deste CT-e. Lançar outra mesmo assim (cobrança diferente)?', textoConfirmar: 'Lançar outra' })
            if (!ok) return
            dados.mesmo_com_outra = true
        }
        Object.assign(dados, { categoria_id: v('categoria_id'), forma_pagamento: v('forma_pagamento'), conta_id: v('conta_id') || null, parcelas, rateio: lerRateioFin(caixa) })
    }
    try {
        overlayAguarde()
        const r = await apiFiscal('cte/fatura', dados)
        removerOverlay()
        popup({ mensagem: gerar ? `${r.faturas} fatura(s) a pagar lançada(s).` : 'Gravado: este CT-e não gera fatura.', imagem: 'imagens/concluido.png', tempo: 4 })
        abrirCteFis(id)
        contadoresCtesFis()
        if (controles.ctesRecebidos) paginacao('ctesRecebidos')
        if (document.querySelector('.fluxo-pagina') && typeof carregarFluxo === 'function') carregarFluxo()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function desfazerFaturaCteFis(id) {
    const motivo = await pedirTextoPopup({ titulo: 'Fatura do CT-e', mensagem: 'Por que desfazer? (as faturas a pagar deste CT-e são canceladas e a pergunta volta)', textoConfirmar: 'Desfazer' })
    if (motivo === null) return
    try {
        overlayAguarde()
        const r = await apiFiscal('cte/desfazer-fatura', { id, motivo })
        removerOverlay()
        popup({ mensagem: `Desfeito: ${r.faturas} fatura(s) cancelada(s).`, imagem: 'imagens/concluido.png', tempo: 4 })
        abrirCteFis(id)
        contadoresCtesFis()
        if (controles.ctesRecebidos) paginacao('ctesRecebidos')
        if (document.querySelector('.fluxo-pagina') && typeof carregarFluxo === 'function') carregarFluxo()
    } catch (err) {
        removerOverlay()
        popup({ titulo: err.status === 409 ? 'Não dá para desfazer' : undefined, mensagem: mensagemErroEst(err) })
    }
}

async function baixarExcelCtesFis() {
    const ctrl = controles.ctesRecebidos
    if (!ctrl) return
    overlayAguarde()
    try {
        const marcados = [...selecaoCteFis.keys()]
        const filtros = marcados.length
            ? { id: { modo: 'OR', regras: marcados.map(id => ({ op: '=', value: id })) } }
            : combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        const linhas = []
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_ctes', filtros, ordenar: ctrl.ordenar || [{ path: 'emissao', direcao: 'desc' }], pagina, limite: 2000 })
            linhas.push(...(r?.resultados || []))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        const data = v => v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null
        const texto = (mapa, s) => mapa?.[s]?.texto || s || ''
        await baixarExcelRelatorioGCS({
            titulo: 'CT-e recebidos',
            resumo: `${linhas.length} CT-e`,
            filtrosTexto: marcados.length ? `CT-e marcados na tela: ${marcados.length}` : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todos os CT-e)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Emissão', largura: 12, tipo: 'data', valor: d => data(d.dia) },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Nº', largura: 11, centro: true, valor: d => d.numero || '' },
                { titulo: 'Transportadora', largura: 38, valor: d => d.emitente_nome || '' },
                { titulo: 'CNPJ transportadora', largura: 19, valor: d => d.emitente_documento ? docFormatadoFis(d.emitente_documento) : '' },
                { titulo: 'Trajeto', largura: 36, valor: d => d.trajeto || '' },
                { titulo: 'Quem paga', largura: 16, valor: d => texto(PAGA_FRETE_FIS, d.paga_frete) },
                { titulo: 'Tomador', largura: 36, valor: d => d.tomador_nome || '' },
                { titulo: 'Remetente', largura: 36, valor: d => d.remetente_nome || '' },
                { titulo: 'Destinatário', largura: 36, valor: d => d.destinatario_nome || '' },
                { titulo: 'NF-e no GCS', largura: 14, valor: d => d.notas_numeros || '' },
                { titulo: 'Qtd. NF-e', largura: 9, centro: true, valor: d => Number(d.qtd_nfes) || 0 },
                { titulo: 'Valor', largura: 14, tipo: 'moeda', soma: true, valor: d => Number(d.valor_total) || 0 },
                { titulo: 'Valor a receber', largura: 14, tipo: 'moeda', soma: true, valor: d => numOuVazioFis(d.valor_receber) },
                { titulo: 'Valor da carga', largura: 15, tipo: 'moeda', soma: true, valor: d => numOuVazioFis(d.valor_carga) },
                { titulo: 'CFOP', largura: 9, centro: true, valor: d => d.cfop || '' },
                { titulo: 'ICMS', largura: 12, tipo: 'moeda', soma: true, valor: d => Number(d.valor_icms) || 0 },
                { titulo: 'IBS', largura: 11, tipo: 'moeda', soma: true, valor: d => numOuVazioFis(d.valor_ibs) },
                { titulo: 'CBS', largura: 11, tipo: 'moeda', soma: true, valor: d => numOuVazioFis(d.valor_cbs) },
                { titulo: 'Situação', largura: 12, valor: d => texto(SITUACAO_CTE_FIS, d.situacao) },
                { titulo: 'Fatura a pagar', largura: 18, valor: d => d.fatura === 'OMIE' ? `Já no Financeiro: ${d.fatura_outra || ''}` : texto(FATURA_CTE_FIS, d.fatura) },
                { titulo: 'Chave', largura: 48, valor: d => d.chave || '' }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}

// ---------------------------------------------------------------- documento (recebido ou emitido)

async function abrirDocumentoFiscal(id) {
    overlayAguarde()
    try {
        const dados = await apiFiscal('documento', { id })
        // Nota emitida que pertence a uma venda do kanban: traz o bloco "Venda no fluxo" (tela única).
        const contexto = dados.documento.direcao === 'SAIDA'
            ? await apiModuloFiscal('fluxo-itens/detalhe', { nota: id }).catch(() => null)
            : null
        // Nota recebida: categorias/contas do Financeiro para "Gerar faturas a pagar?".
        const opcoesFin = dados.documento.direcao === 'ENTRADA' ? await carregarOpcoesFin().catch(() => null) : null
        removerOverlay()
        // Reabre no lugar: fecha a janela anterior do mesmo documento.
        const anterior = document.querySelector(`[data-doc-fiscal="${CSS.escape(id)}"]`)?.closest('.popup')?.id
        if (anterior) removerPopup(anterior)
        const html = dados.documento.direcao === 'ENTRADA' ? htmlNotaRecebida(dados, opcoesFin) : htmlNotaEmitida(dados, contexto)
        popup({ titulo: dados.documento.direcao === 'ENTRADA' ? 'Nota recebida' : 'Nota emitida', elemento: html })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function resumoDocumentoFis(d, campos) {
    return `<div class="fis-resumo">${campos.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`
}

function htmlNotaRecebida({ documento: d, itens, movimentos, pagamentos, titulos = [], locais = [], cobranca = null, devolucoes = [], origem_devolucao = null }, opcoesFin = null) {
    const lancada = d.estoque_status === 'LANCADO' || Boolean(d.entrada_em)
    // Item com "Não gerar estoque" ou "Aplicação em serviço" não precisa de vínculo: não conta como pendente.
    const pendentes = itens.filter(i => i.vinculo === 'PENDENTE' && !semEstoqueFis(destinoItemFis(i))).length
    const editavel = !soConsultaFis()
    const podeMexer = editavel && !lancada && d.status !== 'CANCELADA'
    // Guarda os itens para o assistente de vínculo e o "criar item" (sem nova ida ao servidor).
    for (const i of itens) ITENS_NOTA_FIS.set(String(i.id), { ...i, documento_id: d.id, participante_uf: d.participante_uf })
    const linhas = itens.map(i => {
        let vinculo
        if (i.vinculo === 'PENDENTE' && !lancada && editavel) {
            vinculo = htmlPendenteFis(i, d)
        } else if (i.vinculo === 'VINCULADO') {
            const qtdEstoque = Number(i.quantidade) * Number(i.fator || 1)
            vinculo = `
                <div class="fis-vinculo ok">
                    <b>${escFis(i.item_codigo)}</b> ${escFis(i.item_descricao)}
                    <small>${Number(i.fator) !== 1 ? `${qtdEst(i.quantidade)} ${escFis(i.unidade)} × ${qtdEst(i.fator)} = ` : ''}${qtdEst(qtdEstoque)} ${escFis(i.item_unidade || '')} no estoque
                    · ${escFis({ DEPARA: 'de-para', EAN: 'pelo EAN', MANUAL: 'manual', EMISSAO: '', DEVOLUCAO: 'pela nota de origem' }[i.vinculo_origem] || '')}</small>
                    ${lancada ? '' : `<button type="button" class="fis-mini" onclick="painelVincularItem('${escFis(i.id)}', '${escFis(d.id)}')">Trocar</button>
                    <button type="button" class="fis-mini" onclick="vincularItemFiscal('${escFis(i.id)}', '${escFis(d.id)}', 'DESVINCULAR')">Desfazer</button>`}
                </div>`
        } else if (i.vinculo === 'IGNORADO') {
            vinculo = `<div class="fis-vinculo ignorado">Não é item de estoque
                ${lancada ? '' : `<button type="button" class="fis-mini" onclick="vincularItemFiscal('${escFis(i.id)}', '${escFis(d.id)}', 'DESVINCULAR')">Desfazer</button>`}</div>`
        } else {
            vinculo = `<div class="fis-vinculo pendente"><small class="fis-pendente">Sem vínculo</small></div>`
        }
        const semEstoque = semEstoqueFis(destinoItemFis(i))
        return `
            <tr data-linha-item="${escFis(i.id)}" data-vinculo="${escFis(i.vinculo)}" class="${semEstoque ? 'fis-sem-estoque' : ''}"
                ${i.vinculo === 'PENDENTE' && !semEstoque ? `data-item-pendente="${escFis(i.id)}"` : ''}>
                <td class="fis-num">${i.n_item}</td>
                <td class="fis-descricao">${escFis(i.descricao)}<small>${i.codigo ? `Cód. ${escFis(i.codigo)} · ` : ''}NCM ${escFis(i.ncm || '—')}${i.ean ? ` · EAN ${escFis(i.ean)}` : ''}</small></td>
                <td>${celulaDestinoFis(i, { editavel: podeMexer })}</td>
                <td>${celulaCfopEntradaFis(i, { editavel: podeMexer })}</td>
                <td class="fis-num">${qtdEst(i.quantidade)} ${escFis(i.unidade)}</td>
                <td class="fis-num">${i.valor_unitario != null ? dinheiro(i.valor_unitario) : ''}</td>
                <td class="fis-num">${i.valor_total != null ? dinheiro(i.valor_total) : ''}</td>
                <td>${vinculo}</td>
            </tr>`
    }).join('')
    // Só sai da nota com todos os itens resolvidos (quem pode vincular; nota ainda sem entrada no estoque).
    // A guarda fica ligada sempre que dá para mexer: trocar o destino pode criar ou tirar pendências.
    const podeGuardar = !lancada && editavel && !['RESUMO', 'CANCELADA'].includes(d.status)
    const guarda = pendentes && podeGuardar

    // Nota que entrou pelo Omie (carga de 02/12/2026): sem manifestação no GCS.
    const manifestar = d.origem === 'OMIE' ? '' : ['CIENCIA', 'CONFIRMACAO', 'DESCONHECIMENTO', 'NAO_REALIZADA']
        .filter(t => t !== d.manifestacao)
        .map(t => `<button type="button" class="fis-mini" onclick="manifestarNotaFiscal('${escFis(d.id)}', '${t}')">${MANIFESTACAO_FISCAL[t].texto}</button>`).join('')

    // Mesmo visual da nota emitida: cabeçalho com lateral colorida (verde = lançada no estoque,
    // laranja = itens a vincular, cinza = cancelada, azul = demais), grade, faixa de ações e cartões.
    const tom = d.status === 'CANCELADA' ? 'neutro' : lancada ? 'ok' : pendentes ? 'andando' : 'rascunho'
    return `
        <div class="fis-painel fis-doc fis-nota" data-doc-fiscal="${escFis(d.id)}" ${podeGuardar ? 'data-guarda-fechar="podeFecharNotaRecebidaFis"' : ''}>
            <div class="fis-nota-topo ${tom}">
                <div class="fis-nota-titulo">
                    <b>${escFis(d.participante_nome || 'Fornecedor')}</b>
                    <div class="fis-nota-etiquetas">
                        ${etiquetaFis(STATUS_FISCAL, d.status)}
                        ${etiquetaFis(MANIFESTACAO_FISCAL, d.manifestacao)}
                        ${etiquetaFis(ESTOQUE_FISCAL, d.estoque_status)}
                        ${etiquetaFis(DEVOLUCAO_FISCAL, d.devolucao_tipo)}
                    </div>
                    <small>NF-e ${escFis(d.numero || '—')}${d.serie ? ` · série ${escFis(d.serie)}` : ''}</small>
                </div>
                <div class="fis-nota-valor">
                    <span>Total da nota</span>
                    <b>${d.valor_total != null ? dinheiro(d.valor_total) : '—'}</b>
                </div>
            </div>

            ${resumoDocumentoFis(d, [
                ['Emissão', dataHoraFis(d.emissao)],
                ['Empresa', escFis(d.app)],
                [d.devolucao_tipo === 'CLIENTE' ? 'CNPJ do cliente' : 'CNPJ do fornecedor', `${docFormatadoFis(d.participante_documento)}${d.participante_uf ? ` <small>${escFis(d.participante_uf)}</small>` : ''}`],
                ['Natureza', escFis(d.natureza_operacao || '')]
            ])}

            ${d.chave ? `<div class="fis-chave">Chave <code>${escFis(d.chave)}</code></div>` : ''}
            ${(d.mensagens || []).length ? `<div class="fis-alerta">${d.mensagens.map(escFis).join('<br>')}</div>` : ''}
            ${pagamentos?.length ? `<div class="fis-info">Pagamento lançado com esta chave: ${pagamentos.map(p => `<b>${escFis(p.id)}</b> (${escFis(p.status || '')})`).join(', ')}</div>` : ''}

            <div class="fis-acoes-claras fis-nota-acoes">
                ${d.tem_xml ? `<button type="button" class="fis-mini" onclick="baixarArquivoFiscal('${escFis(d.id)}', 'xml')">XML</button>` : ''}
                <button type="button" class="fis-mini" onclick="baixarArquivoFiscal('${escFis(d.id)}', 'danfe')">DANFE</button>
                ${d.status === 'COMPLETA' && d.devolucao_tipo !== 'CLIENTE' && !soConsultaFis()
                    ? `<button type="button" class="fis-mini" onclick="abrirDevolucaoFis({ id: '${escFis(d.id)}', lado: 'COMPRA' })" title="Emite a NF-e de devolução com os impostos desta compra">Devolver ao fornecedor</button>` : ''}
                <span class="fis-separador"></span>
                ${manifestar ? `<small class="fis-nota-acoes-rotulo">Manifestar</small> ${manifestar}` : ''}
            </div>

            ${guarda ? `
                <div class="fis-faixa-vinculo">
                    <div>
                        <b>${pendentes} ${pendentes === 1 ? 'item ainda não está ligado' : 'itens ainda não estão ligados'} ao cadastro do GCS</b>
                        <small>Ligue cada um a um item do cadastro, crie o item com os dados da nota ou escolha "Não gerar estoque" no destino. A entrada só é feita com tudo resolvido.</small>
                    </div>
                    <button type="button" class="fis-botao" onclick="assistenteVinculoFis('${escFis(d.id)}')">Resolver agora</button>
                </div>` : ''}

            ${blocoDevolucaoFis(d, devolucoes, origem_devolucao)}

            ${htmlEntradaNotaFis(d, { itens, pendentes, titulos, locais, cobranca, opcoesFin })}

            ${d.status === 'RESUMO'
                ? '<div class="fis-vazio">A SEFAZ só mandou o resumo. Dê <b>Ciência</b> para liberar o XML completo, ou importe o XML que o fornecedor enviou.</div>'
                : `
            <div class="fis-secao">
                <div class="fis-secao-topo">
                    <b>Itens</b> <span class="fis-contador">${itens.length}</span>
                    ${pendentes ? `<small class="fis-pendente">${pendentes} sem vínculo: os que vão para o estoque precisam estar ligados ao cadastro</small>` : '<small class="fis-secao-info">todos resolvidos</small>'}
                    ${podeMexer && itens.length > 1 ? `
                        <span class="fis-direita fis-todos-destino">
                            <small>Todos:</small>
                            ${DESTINOS_FIS.map(x => `<button type="button" class="fis-mini" onclick="destinoTodosItensFis('${escFis(d.id)}', '${x.id}')" title="${escFis(x.dica)}">${escFis(x.rotulo)}</button>`).join('')}
                            <button type="button" class="fis-mini" onclick="cfopTodosItensFis('${escFis(d.id)}')" title="Mesmo CFOP de entrada em todos os itens">CFOP igual</button>
                        </span>` : ''}
                </div>
                <div class="fis-tabela-rolagem">
                    <table class="fis-tabela">
                        <thead><tr><th>#</th><th>Descrição na nota</th><th title="Para onde o item vai na entrada">Destino</th><th title="CFOP da nossa entrada (o do fornecedor fica embaixo)">CFOP entrada</th><th class="fis-num">Qtd</th><th class="fis-num">Unit.</th><th class="fis-num">Total</th><th>Item do GCS</th></tr></thead>
                        <tbody>${linhas}</tbody>
                    </table>
                </div>
            </div>`}
            ${movimentos?.length ? `
                <details class="fis-secao"><summary><b>Movimentos de estoque</b> <span class="fis-contador">${movimentos.length}</span></summary>
                    <table class="fis-tabela"><tbody>${movimentos.map(m => linhaMovimentoEst(m, { comItem: true, acoes: false })).join('')}</tbody></table>
                </details>` : ''}
            ${historicoFiscal(d)}
        </div>`
}

// ---------------------------------------------------------------- entrada da nota recebida
// O destino é por item (coluna Destino: Estoque | Uso e consumo | Aplicação em serviço | Não gerar estoque) e "Gerar faturas a pagar?"
// é obrigatória (sem padrão). Faturas: parcelas do XML (cobr/dup) quando o fornecedor mandou; senão o usuário
// informa. Desfazer: estorna o estoque e cancela as faturas; se alguma fatura tem pagamento, o servidor bloqueia
// e diz qual (desfaz-se o pagamento antes).
function htmlEntradaNotaFis(d, { itens = [], pendentes, titulos, locais, cobranca, opcoesFin }) {
    if (d.status === 'RESUMO' || d.status === 'CANCELADA') return ''
    // Lançada no Omie (faturas e estoque ficaram lá): no GCS só consulta e devolução; sem desfazer.
    if (d.origem === 'OMIE') return `
        <div class="fis-secao fin-entrada feita">
            <div class="fis-secao-topo">
                <b>Entrada da nota</b>
                <small>feita no Omie: as faturas a pagar e o estoque desta nota ficaram lá</small>
            </div>
        </div>`
    const feita = d.entrada_em || d.estoque_status === 'LANCADO'
    const conta = x => itens.filter(i => destinoItemFis(i) === x).length
    if (feita) {
        const local = locais.find(l => l.id === d.estoque_local_id && l.tipo !== 'USO_CONSUMO')
        const estoque = d.estoque_status === 'LANCADO'
            ? [conta('ESTOQUE') ? `${conta('ESTOQUE')} no estoque${local ? ` (${escFis(local.nome)})` : ''}` : '',
               conta('USO_CONSUMO') ? `${conta('USO_CONSUMO')} em uso e consumo` : '',
               conta('SERVICO') ? `${conta('SERVICO')} para aplicação em serviço` : '',
               conta('NAO_GERAR') ? `${conta('NAO_GERAR')} sem estoque` : ''].filter(Boolean).join(' · ') || 'Sim'
            : 'Não'
        return `
            <div class="fis-secao fin-entrada feita">
                <div class="fis-secao-topo">
                    <b>Entrada da nota</b>
                    <small>${d.entrada_em ? `feita em ${dataHoraFis(d.entrada_em)} por ${escFis(d.entrada_por || '')}` : 'lançada no estoque antes do Financeiro'}</small>
                    <button type="button" class="fis-mini" onclick="desfazerEntradaNotaFis('${escFis(d.id)}')">Desfazer entrada</button>
                </div>
                <div class="fin-entrada-resumo">
                    <div><span>Estoque</span><b>${estoque}</b></div>
                    ${d.devolucao_tipo === 'CLIENTE'
                        ? `<div><span>Faturas da venda</span><b>${d.devolucao_financeiro ? 'Acertadas' : d.gerar_faturas === false ? 'Não' : '—'}</b></div>`
                        : `<div><span>Faturas a pagar</span><b>${titulos.length ? `${titulos.length} parcela(s)` : d.gerar_faturas === false ? 'Não' : '—'}</b></div>`}
                </div>
                ${titulos.length ? `
                <table class="fis-tabela">
                    <thead><tr><th>Parcela</th><th>Vencimento</th><th class="fis-num">Valor</th><th class="fis-num">Pago</th><th>Situação</th><th></th></tr></thead>
                    <tbody>${titulos.map(t => `
                        <tr><td>${escFis(t.parcela_texto)}</td><td>${dataFin(t.vencimento)}</td><td class="fis-num">${dinheiro(t.valor)}</td><td class="fis-num">${Number(t.pago) ? dinheiro(t.pago) : ''}</td>
                            <td>${etiquetaEst(SITUACOES_FIN[t.situacao]?.texto || t.situacao, SITUACOES_FIN[t.situacao]?.cor)}</td>
                            <td><button type="button" class="fis-mini" onclick="abrirFaturaFin('${escFis(t.id)}')">Abrir</button></td></tr>`).join('')}
                    </tbody>
                </table>` : ''}
            </div>`
    }
    // Parcelas sugeridas: as duplicatas do XML; o total a bater é o líquido da fatura (se as duplicatas somam ele) ou o total da nota.
    const dups = cobranca?.duplicatas || []
    const somaDups = Math.round(dups.reduce((a, x) => a + Number(x.valor || 0), 0) * 100) / 100
    const total = dups.length && Math.abs(somaDups - Number(cobranca?.fatura?.valor_liquido || 0)) <= 0.01 ? somaDups : Number(d.valor_total || 0)
    const formaXml = cobranca?.pagamentos?.[0]?.forma
    const devolucaoCliente = d.devolucao_tipo === 'CLIENTE'
    const blocoFaturas = devolucaoCliente
        ? '<small class="fis-dica">Abate o valor da devolução nas faturas a receber da nossa venda, da última parcela para a primeira. O que o cliente já pagou vira uma fatura a pagar a ele (crédito). Venda feita pelo Omie: as faturas estão lá, acerte por lá.</small>'
        : !opcoesFin
        ? '<div class="fis-alerta">Sem acesso às categorias do Financeiro: peça a alguém do financeiro para dar esta entrada.</div>'
        : `
            <div class="fis-grade">
                <label class="fis-campo fis-largo"><span>Categoria *</span><select class="fis-input" name="categoria_id">${opcoesCategoriasFin(opcoesFin.categorias, 'PAGAR')}</select></label>
                <label class="fis-campo"><span>Forma</span><select class="fis-input" name="forma_pagamento" onchange="formaContaFin(this, '${escFis(d.app)}')"><option value=""></option>${FORMAS_FIN.filter(([v]) => v !== 'OMIE').map(([v, n]) => `<option value="${v}" ${formaXml === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
                <label class="fis-campo"><span>${formaXml === '03' ? 'Cartão *' : 'Conta'}</span><select class="fis-input" name="conta_id">${opcoesContaPelaFormaFin(opcoesFin.contas, d.app, formaXml)}</select></label>
            </div>
            ${dups.length ? `<small class="fis-dica">Parcelas que o fornecedor pôs na nota (${dups.length}): confira.</small>` : '<small class="fis-dica">A nota não traz parcelas: informe os vencimentos.</small>'}
            ${editorParcelasFin(dups.map(x => ({ vencimento: x.vencimento, valor: x.valor })), total)}
            ${editorRateioFin(opcoesFin.departamentos, [], { total })}`
    return `
        <div class="fis-secao fin-entrada" data-entrada-nota="${escFis(d.id)}" data-devolucao="${escFis(d.devolucao_tipo || '')}">
            <div class="fis-secao-topo"><b>Dar entrada</b> <small>escolha o destino de cada item na lista abaixo e responda sobre as faturas</small></div>
            <div class="fin-entrada-grade">
                <div class="fin-entrada-bloco">
                    <div class="fin-pergunta"><span class="fin-pergunta-rotulo">Estoque <small>(pelo destino de cada item)</small></span></div>
                    <div class="fis-destino-resumo" data-resumo-destinos="${escFis(d.id)}">${resumoDestinosFis(itens)}</div>
                    ${pendentes ? `<div class="fis-alerta">Faltam ${pendentes} item(ns) sem vínculo: vincule, crie o item ou escolha "Não gerar estoque".</div>` : ''}
                    <label class="fis-campo"><span>Local dos itens "Estoque"</span><select class="fis-input" name="local_id">${locais.filter(l => l.tipo === 'NORMAL').map(l => `<option value="${escFis(l.id)}" ${l.padrao ? 'selected' : ''}>${escFis(l.nome)}${l.padrao ? ' (padrão)' : ''}</option>`).join('')}</select></label>
                    <small class="fis-dica">Os itens "Uso e consumo" vão para o local <b>Uso e consumo</b> da ${escFis(d.app || 'empresa')} e saem pelas requisições conferidas pela Logística.</small>
                </div>
                <div class="fin-entrada-bloco">
                    ${simNaoFin('gerar_faturas', devolucaoCliente ? 'Abater nas faturas a receber da venda?' : 'Gerar faturas a pagar?', 'alternarEntradaFis(this)')}
                    <div data-se="gerar_faturas" hidden>${blocoFaturas}</div>
                </div>
            </div>
            <div class="fis-acoes-claras"><button type="button" class="fis-botao" onclick="darEntradaNotaFis('${escFis(d.id)}')">Dar entrada</button></div>
        </div>`
}

function alternarEntradaFis(input) {
    const caixa = input.closest('[data-entrada-nota]')
    const alvo = caixa.querySelector(`[data-se="${input.name}"]`)
    if (alvo) alvo.hidden = input.value !== 'sim'
    const parcelas = alvo?.querySelector('[data-parcelas]')
    if (parcelas && !alvo.hidden) somarParcelasFin(parcelas)
}

async function darEntradaNotaFis(id) {
    const caixa = document.querySelector(`[data-entrada-nota="${CSS.escape(id)}"]`)
    const gerar_faturas = lerSimNaoFin(caixa, 'gerar_faturas')
    const faltas = []
    // Devolução do cliente: a pergunta é "abater nas faturas da venda?" (sem categoria nem parcelas).
    const devolucaoCliente = caixa.dataset.devolucao === 'CLIENTE'
    if (gerar_faturas === null) faltas.push(devolucaoCliente ? 'Responda: abater nas faturas a receber da venda?' : 'Responda: gerar faturas a pagar?')
    const v = n => caixa.querySelector(`[name="${n}"]`)?.value || ''
    if (gerar_faturas && !devolucaoCliente && !v('categoria_id')) faltas.push('Escolha a categoria das faturas.')
    // Itens: todos resolvidos e com CFOP de entrada válido (o que está na tela vai junto).
    const nota = caixa.closest('[data-doc-fiscal]')
    const pendentes = nota?.querySelectorAll('[data-item-pendente]').length || 0
    if (pendentes) faltas.push(`Resolva ${pendentes === 1 ? 'o item sem vínculo' : `os ${pendentes} itens sem vínculo`} (vincular, criar o item ou "Não gerar estoque").`)
    // Destino de cada item: o marcado no toggle (gravado ou sugerido).
    const destinos = {}
    for (const caixaDestino of nota?.querySelectorAll('[data-destino-item]') || []) {
        const ativo = caixaDestino.value
        if (!ativo) { faltas.push(`Escolha o destino do item ${caixaDestino.dataset.nItem} (Estoque, Uso e consumo, Aplicação em serviço ou Não gerar estoque).`); continue }
        destinos[caixaDestino.dataset.destinoItem] = ativo
    }
    const gerar_estoque = Object.values(destinos).some(x => x === 'ESTOQUE')
    const cfops = {}
    for (const input of nota?.querySelectorAll('[data-cfop-entrada]') || []) {
        const c = soDigFis(input.value)
        if (!CFOP_ENTRADA_FIS.test(c)) { faltas.push(`CFOP de entrada do item ${input.dataset.nItem}: 4 dígitos começando por 1, 2 ou 3.`); continue }
        cfops[input.dataset.cfopEntrada] = c
    }
    if (faltas.length) return popup({ mensagem: `<ul class="fis-lista-erros">${faltas.map(f => `<li>${escFis(f)}</li>`).join('')}</ul>` })
    try {
        overlayAguarde()
        const r = await apiFiscal('recebidas/dar-entrada', {
            id, gerar_faturas, destinos, cfops, local_id: gerar_estoque ? v('local_id') : undefined,
            ...(gerar_faturas && !devolucaoCliente ? {
                categoria_id: v('categoria_id'), forma_pagamento: v('forma_pagamento'), conta_id: v('conta_id') || null,
                parcelas: lerParcelasFin(caixa), rateio: lerRateioFin(caixa)
            } : {})
        })
        removerOverlay()
        const n = r.destinos || {}
        const partes = [
            [n.ESTOQUE ? `${n.ESTOQUE} no estoque` : '', n.USO_CONSUMO ? `${n.USO_CONSUMO} em uso e consumo` : '', n.SERVICO ? `${n.SERVICO} para aplicação em serviço` : '', n.NAO_GERAR ? `${n.NAO_GERAR} sem estoque` : '']
                .filter(Boolean).join(', ') || 'sem estoque',
            devolucaoCliente ? (gerar_faturas ? `${r.faturas} fatura(s) acertada(s)` : 'faturas da venda sem mudança')
                : gerar_faturas ? `${r.faturas} fatura(s) a pagar` : 'sem faturas']
        popup({ mensagem: `Entrada feita: ${partes.join(' · ')}.${r.avisos?.length ? `<br>${r.avisos.map(escFis).join('<br>')}` : ''}`, imagem: 'imagens/concluido.png', tempo: 5 })
        abrirDocumentoFiscal(id)
        contadoresFiscal()
        if (controles.notasRecebidas) paginacao('notasRecebidas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function desfazerEntradaNotaFis(id) {
    const motivo = await pedirTextoPopup({ titulo: 'Desfazer entrada', mensagem: 'Por que desfazer a entrada? (o estoque é estornado e as faturas a pagar canceladas)', textoConfirmar: 'Desfazer' })
    if (motivo === null) return
    try {
        overlayAguarde()
        const r = await apiFiscal('recebidas/desfazer-entrada', { id, motivo })
        removerOverlay()
        popup({ mensagem: `Entrada desfeita: ${r.estornados} movimento(s) de estoque estornado(s), ${r.faturas} fatura(s) cancelada(s).`, imagem: 'imagens/concluido.png', tempo: 5 })
        abrirDocumentoFiscal(id)
        contadoresFiscal()
        if (controles.notasRecebidas) paginacao('notasRecebidas')
    } catch (err) {
        removerOverlay()
        // 409 = fatura com pagamento registrado: a mensagem do servidor diz qual e o que fazer.
        popup({ titulo: err.status === 409 ? 'Entrada não pode ser desfeita' : undefined, mensagem: mensagemErroEst(err) })
    }
}

// ---------------------------------------------------------------- pagamento na emissão
// Condição de pagamento (js/condicao_pagamento.js): vem do pedido (que vem da empresa do cliente). Vai na
// nota (NF-e: fatura/duplicatas; NFS-e: no texto) e, autorizada, vira as faturas a receber do Financeiro.
// Vencimentos pela emissão calculados no dia em que a nota sai; datas fixas valem como estão.
function blocoPagamentoFis(numero, pagamento = {}) {
    return `
        <fieldset class="fis-passo" data-pagamento-emissao>
            <legend><span class="fis-num-passo">${numero}</span> Pagamento <small>— sai na nota e vira as faturas a receber</small></legend>
            ${htmlCondicaoPag(Object.keys(pagamento || {}).length ? pagamento : null)}
        </fieldset>`
}

function previaPagamentoFis(el) {
    iniciarCondicoesPag(el?.closest?.('[data-pagamento-emissao]') || document)
}

function lerPagamentoFis(form) {
    const caixa = form.querySelector('[data-pagamento-emissao] [data-condicao-pag]')
    if (!caixa) return undefined
    const { condicao } = lerCondicaoPag(caixa)
    return condicao?.forma ? condicao : undefined
}

// Problemas da condição na tela (sem forma é tratado à parte em salvarEmissaoFis).
function errosPagamentoFis(form) {
    const caixa = form.querySelector('[data-pagamento-emissao] [data-condicao-pag]')
    return caixa ? lerCondicaoPag(caixa).erros.filter(e => !/forma de pagamento/i.test(e)) : []
}

function historicoFiscal(d) {
    const ev = Array.isArray(d.eventos) ? d.eventos : []
    if (!ev.length) return ''
    return `
        <details class="fis-secao"><summary><b>Histórico</b> <span class="fis-contador">${ev.length}</span></summary>
            <ul class="fis-lista">${ev.slice().reverse().map(e => `<li><small>${dataHoraFis(e.em)} · ${escFis(e.por)}</small> ${escFis(e.acao)}${e.detalhe ? ` <small>— ${escFis(e.detalhe)}</small>` : ''}</li>`).join('')}</ul>
        </details>`
}

async function baixarArquivoFiscal(id, tipo, rota = 'arquivo') {
    try {
        overlayAguarde()
        const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
        const r = await fetch(`${api}/fiscal/${rota}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ id, tipo })
        })
        removerOverlay()
        if (!r.ok) {
            const j = await r.json().catch(() => ({}))
            throw new Error(j.mensagem || 'Arquivo não disponível')
        }
        const blob = await r.blob()
        const url = URL.createObjectURL(blob)
        if (tipo === 'xml') {
            const a = document.createElement('a')
            a.href = url
            a.download = (r.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/) || [])[1] || `${id}.xml`
            a.click()
        } else {
            window.open(url, '_blank')
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
        removerOverlay()
        popup({ mensagem: escFis(err.message) })
    }
}

// ---------------------------------------------------------------- vínculo de itens
// Cada item da nota recebida termina resolvido: ligado a um item do cadastro (sugestão, busca ou item criado
// com os dados da nota) ou marcado "não é estoque". Quem pode vincular não fecha a nota com item pendente
// (data-guarda-fechar → podeFecharNotaRecebidaFis). O servidor manda as 3 melhores sugestões de cada pendente.

const ITENS_NOTA_FIS = new Map()
const CFOP_ENTRADA_FIS = /^[123]\d{3}$/
const ORIGEM_CFOP_FIS = {
    PRODUTO: 'o mesmo usado antes neste produto do fornecedor',
    CADASTRO: 'item do cadastro é de USO E CONSUMO',
    HISTORICO: 'o mais usado na empresa para este CFOP do fornecedor',
    PADRAO: 'convertido do CFOP do fornecedor'
}

const pendentesDaNotaFis = documentoId =>
    [...document.querySelectorAll(`[data-doc-fiscal="${CSS.escape(documentoId)}"] [data-item-pendente]`)].map(tr => tr.dataset.itemPendente)

// Unidades que querem dizer a mesma coisa (UN = UND = PC...): aí o fator é 1 e o vínculo sai num clique.
function unidadeNormalFis(u) {
    const s = String(u || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '')
    const grupos = { UN: ['UN', 'UND', 'UNID', 'UNIDADE', 'UNIDADES', 'UNI', 'U', 'PC', 'PCS', 'PECA', 'PECAS', 'PEC'], M: ['M', 'MT', 'MTS', 'METRO', 'METROS', 'MTR'],
        CX: ['CX', 'CAIXA', 'CXA'], RL: ['RL', 'ROLO', 'ROL'], KG: ['KG', 'QUILO', 'KILO'], PAR: ['PAR', 'PR', 'PARES'], KIT: ['KIT', 'KT', 'CJ', 'CONJ', 'CONJUNTO'] }
    return Object.entries(grupos).find(([, l]) => l.includes(s))?.[0] || s
}
const unidadesIguaisFis = (a, b) => !b || unidadeNormalFis(a) === unidadeNormalFis(b)

// Por que o item foi sugerido (comparando com o produto da nota) e o quanto ele parece.
function motivosSugestaoFis(s, i) {
    const so = v => String(v ?? '').replace(/\D/g, '')
    const cod = String(i.codigo || '').trim().toUpperCase()
    const motivos = []
    if (i.ean && s.ean && so(i.ean) === so(s.ean)) motivos.push(['forte', 'EAN igual'])
    if (cod && [s.partnumber, s.modelo, s.codigo].some(v => String(v || '').trim().toUpperCase() === cod)) motivos.push(['forte', 'código do fornecedor'])
    if (i.ncm && s.ncm && so(i.ncm) === so(s.ncm)) motivos.push(['', 'NCM igual'])
    return motivos
}

function forcaSugestaoFis(s, i) {
    if (motivosSugestaoFis(s, i).some(([t]) => t === 'forte')) return { classe: 'alta', texto: 'Mesmo produto' }
    const p = Number(s.pontos || 0)
    if (p >= 55) return { classe: 'alta', texto: 'Muito parecido' }
    if (p >= 35) return { classe: 'media', texto: 'Parecido' }
    return { classe: 'baixa', texto: 'Pouco parecido' }
}

function chipsMotivosFis(s, i) {
    const chips = motivosSugestaoFis(s, i).map(([tipo, texto]) => `<span class="fis-chip-motivo ${tipo}">${escFis(texto)}</span>`)
    if (!unidadesIguaisFis(i.unidade, s.unidade))
        chips.push(`<span class="fis-chip-motivo aviso" title="A nota vem em ${escFis(i.unidade)} e o estoque controla em ${escFis(s.unidade)}">${escFis(i.unidade)} → ${escFis(s.unidade)}</span>`)
    return chips.join('')
}

// Célula "Item do GCS" de um item pendente: a melhor sugestão já na linha, com "Usar".
function htmlPendenteFis(i, d) {
    const s = i.sugestoes?.[0]
    const args = `'${escFis(i.id)}', '${escFis(d.id)}'`
    const forca = s ? forcaSugestaoFis(s, i) : null
    return `
        <div class="fis-vinculo pendente">
            ${s ? `
            <div class="fis-sug-linha ${forca.classe}" title="Sugestão do GCS para este produto">
                <span class="fis-forca ${forca.classe}">${forca.texto}</span>
                <span class="fis-sug-item"><b>${escFis(s.codigo)}</b> ${escFis(s.descricao)}</span>
                <span class="fis-sug-chips">${chipsMotivosFis(s, i)}</span>
                <button type="button" class="fis-botao" onclick="usarSugestaoFis(${args}, '${escFis(s.id)}')">Usar</button>
            </div>` : '<small class="fis-sug-nada">Nenhum item parecido no cadastro: busque ou crie o item.</small>'}
            <div class="fis-vinculo-acoes">
                <button type="button" class="fis-mini" onclick="painelVincularItem(${args})">${s ? 'Ver outras opções' : 'Buscar no cadastro'}</button>
                <button type="button" class="fis-mini" onclick="criarItemDaNotaFis(${args})" title="Cadastra o item com a descrição, unidade e NCM da nota e já liga">Criar item</button>
                <button type="button" class="fis-mini" onclick="vincularItemFiscal(${args}, 'IGNORAR')" title="Frete, serviço, material de uso imediato…">Não é estoque</button>
            </div>
        </div>`
}

// "Usar" da linha: mesma unidade → liga direto (fator 1); unidade diferente → assistente com o item escolhido.
async function usarSugestaoFis(documentoItemId, documentoId, itemId) {
    const i = ITENS_NOTA_FIS.get(String(documentoItemId))
    const s = i?.sugestoes?.find(x => String(x.id) === String(itemId))
    if (s && unidadesIguaisFis(i.unidade, s.unidade))
        return vincularItemFiscal(documentoItemId, documentoId, 'VINCULAR', { item_id: itemId, fator: 1, lembrar: true })
    return painelVincularItem(documentoItemId, documentoId, '', itemId)
}

function assistenteVinculoFis(documentoId) {
    const [primeiro] = pendentesDaNotaFis(documentoId)
    if (primeiro) painelVincularItem(primeiro, documentoId)
}

// × da nota recebida com item pendente: não fecha; oferece resolver.
async function podeFecharNotaRecebidaFis(janela) {
    const id = janela.querySelector('[data-doc-fiscal]')?.dataset.docFiscal
    const pendentes = id ? pendentesDaNotaFis(id) : []
    if (!pendentes.length) return true
    // Três saídas: resolver (abre o assistente), sair sem dar entrada (a nota fica pendente, no cartão
    // "com itens a vincular") ou continuar na nota (× do aviso). Dar entrada continua exigindo tudo resolvido.
    const escolha = await new Promise(resolve => {
        const chave = crypto.randomUUID()
        const aviso = popup({
            titulo: 'Ainda há itens sem vínculo',
            mensagem: `${pendentes.length === 1 ? 'Falta <b>1 item</b>' : `Faltam <b>${pendentes.length} itens</b>`} desta nota sem ligação com o cadastro do GCS.<br>
                <small>Para dar entrada, ligue cada um a um item do cadastro, crie o item ou escolha "Não gerar estoque" no destino.
                Se não for dar entrada agora, saia: a nota fica em "com itens a vincular".</small>`,
            botoes: [
                { id: `sair-${chave}`, texto: 'Sair sem dar entrada', img: 'cancel' },
                { id: `resolver-${chave}`, texto: 'Resolver agora' }
            ]
        })
        let feito = false
        const finalizar = valor => {
            if (feito) return
            feito = true
            observador.disconnect()
            removerPopup(aviso)
            resolve(valor)
        }
        const observador = new MutationObserver(() => { if (!document.getElementById(aviso)) finalizar('ficar') })
        observador.observe(document.body, { childList: true })
        document.getElementById(`sair-${chave}`).addEventListener('click', () => finalizar('sair'), { once: true })
        document.getElementById(`resolver-${chave}`).addEventListener('click', () => finalizar('resolver'), { once: true })
    })
    if (escolha === 'resolver') assistenteVinculoFis(id)
    return escolha === 'sair'
}

// ---- assistente (um item por vez, com sugestões, busca, conversão de unidade e "criar item")

function htmlCandidatosFis(lista, nota, args) {
    if (!lista.length) return `
        <div class="fis-assist-vazio">
            <b>Nada parecido no cadastro.</b>
            <span>Tente outro termo (modelo, part number, marca) ou crie o item com os dados da nota.</span>
            <button type="button" class="fis-botao" onclick="criarItemDaNotaFis(${args})">Criar item com os dados da nota</button>
        </div>`
    return lista.map((c, n) => {
        const forca = forcaSugestaoFis(c, nota)
        const info = [c.fabricante, c.modelo, c.partnumber && c.partnumber !== c.modelo ? `PN ${c.partnumber}` : ''].filter(Boolean).map(escFis).join(' · ')
        return `
            <button type="button" class="fis-cand${n === 0 ? ' primeiro' : ''}" data-cand="${escFis(c.id)}" data-unidade="${escFis(c.unidade || '')}"
                data-rotulo="${escFis(`${c.codigo} · ${c.descricao}`)}" onclick="selecionarCandidatoFis(this)" ondblclick="selecionarCandidatoFis(this, true)">
                <span class="fis-cand-marca" aria-hidden="true"></span>
                <span class="fis-cand-corpo">
                    <span class="fis-cand-topo"><b>${escFis(c.codigo)}</b><span class="fis-forca ${forca.classe}">${forca.texto}</span></span>
                    <span class="fis-cand-desc">${escFis(c.descricao)}</span>
                    ${info ? `<span class="fis-cand-info">${info}</span>` : ''}
                    <span class="fis-cand-chips">
                        ${chipsMotivosFis(c, nota)}
                        <span class="fis-chip">Un. ${escFis(c.unidade || '—')}</span>
                        ${c.ncm ? `<span class="fis-chip">NCM ${escFis(c.ncm)}</span>` : ''}
                        ${c.saldo != null ? `<span class="fis-chip">Saldo ${qtdEst(c.saldo)}</span>` : ''}
                    </span>
                </span>
            </button>`
    }).join('')
}

async function painelVincularItem(documentoItemId, documentoId, texto = '', escolhido = '') {
    overlayAguarde()
    try {
        const { itens, item } = await apiFiscal('itens/sugestoes', { documento_item_id: documentoItemId, texto: texto || undefined })
        removerOverlay()
        const nota = { ...(ITENS_NOTA_FIS.get(String(documentoItemId)) || {}), ...(item || {}) }
        const anterior = document.querySelector('[data-painel-vinculo]')?.closest('.popup')?.id
        if (anterior) removerPopup(anterior)

        const args = `'${escFis(documentoItemId)}', '${escFis(documentoId)}'`
        const pendentes = pendentesDaNotaFis(documentoId)
        const pos = pendentes.indexOf(String(documentoItemId))
        // Pular: o seguinte; no último, volta ao primeiro que ainda falta.
        const proximo = (pos >= 0 ? pendentes[pos + 1] : null) || pendentes.find(p => p !== String(documentoItemId)) || null
        const anteriorItem = pos > 0 ? pendentes[pos - 1] : null
        const nav = (alvo, rotulo) => `<button type="button" class="fis-mini" ${alvo ? `onclick="painelVincularItem('${escFis(alvo)}', '${escFis(documentoId)}')"` : 'disabled'}>${rotulo}</button>`
        const chip = (r, v) => v ? `<span class="fis-chip"><small>${r}</small> ${v}</span>` : ''

        popup({
            titulo: 'Ligar item da nota ao cadastro',
            elemento: `
                <div class="fis-painel fis-assist" data-painel-vinculo data-doc="${escFis(documentoId)}" data-item="${escFis(documentoItemId)}">
                    ${pendentes.length ? `
                    <div class="fis-assist-passo">
                        <span>${pos >= 0 ? `<b>${pos + 1}</b> de <b>${pendentes.length}</b> itens a resolver` : `${pendentes.length} item(ns) a resolver`}</span>
                        <div class="fis-assist-passo-barra"><i style="width: ${pos >= 0 ? Math.round(((pos + 1) / pendentes.length) * 100) : 0}%"></i></div>
                        <div class="fis-assist-nav">${nav(anteriorItem, '‹ Anterior')}${nav(proximo, 'Pular ›')}</div>
                    </div>` : ''}

                    <div class="fis-assist-nota">
                        <span class="fis-assist-rotulo">Item ${escFis(nota.n_item ?? '')} na nota do fornecedor</span>
                        <b class="fis-assist-desc">${escFis(nota.descricao || '')}</b>
                        <div class="fis-assist-chips">
                            ${chip('Cód.', escFis(nota.codigo || ''))}
                            ${chip('Qtd', nota.quantidade != null ? `${qtdEst(nota.quantidade)} ${escFis(nota.unidade || '')}` : '')}
                            ${chip('Unit.', nota.valor_unitario != null ? dinheiro(nota.valor_unitario) : '')}
                            ${chip('NCM', escFis(nota.ncm || ''))}
                            ${chip('EAN', escFis(nota.ean || ''))}
                            ${chip('CFOP forn.', escFis(nota.cfop || ''))}
                        </div>
                    </div>

                    <label class="fis-assist-busca">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                        <input class="fis-input" data-busca-vinculo value="${escFis(texto)}" autocomplete="off"
                            placeholder="Buscar no cadastro: descrição, código, modelo, part number, marca…"
                            oninput="buscarCandidatosFis(this)" onkeydown="if (event.key === 'Enter') buscarCandidatosFis(this, true)">
                    </label>

                    <div class="fis-assist-titulo-lista">
                        <b data-titulo-lista>${texto ? 'Resultado da busca' : 'Sugestões do GCS'}</b>
                        <small data-qtd-lista>${itens.length ? `${itens.length} item(ns) · clique para escolher, duplo clique liga direto` : ''}</small>
                    </div>
                    <div class="fis-assist-lista" data-lista-vinculo>${htmlCandidatosFis(itens, nota, args)}</div>

                    <div class="fis-assist-conf" data-conf-vinculo hidden>
                        <div class="fis-assist-escolhido"><small>Escolhido</small> <b data-escolhido-texto></b></div>
                        <div class="fis-assist-fator">
                            <span>1 <b>${escFis(nota.unidade || 'un.')}</b> da nota =</span>
                            <input class="fis-input" name="fator" type="number" min="0.0001" step="any" value="1">
                            <span><b data-unidade-item></b> no estoque</span>
                        </div>
                        <small class="fis-dica" data-dica-fator></small>
                        <label class="fis-check"><input type="checkbox" name="lembrar" checked> Lembrar nas próximas notas deste fornecedor (a próxima já chega ligada)</label>
                    </div>

                    <div class="fis-assist-rodape">
                        <button type="button" class="fis-mini" onclick="criarItemDaNotaFis(${args})" title="Cadastra o item com a descrição, unidade e NCM da nota e já liga">+ Criar item com os dados da nota</button>
                        <button type="button" class="fis-mini" onclick="vincularItemFiscal(${args}, 'IGNORAR', {}, { seguir: true })" title="Frete, serviço, material de uso imediato…">Não é estoque</button>
                        <span class="fis-separador"></span>
                        <button type="button" class="fis-botao" data-confirmar-vinculo disabled onclick="confirmarVinculoItem(this)">Ligar ao item</button>
                    </div>
                </div>`
        })
        const painel = document.querySelector('[data-painel-vinculo]')
        const alvo = escolhido && painel?.querySelector(`[data-cand="${CSS.escape(String(escolhido))}"]`)
        if (alvo) selecionarCandidatoFis(alvo)
        else if (texto) painel?.querySelector('[data-busca-vinculo]')?.focus()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// Busca enquanto digita (espera a pessoa parar 350 ms); Enter busca na hora.
let buscaVinculoFis = null
function buscarCandidatosFis(input, agora = false) {
    clearTimeout(buscaVinculoFis)
    buscaVinculoFis = setTimeout(async () => {
        const painel = input.closest('[data-painel-vinculo]')
        if (!painel) return
        const { item: documentoItemId, doc: documentoId } = painel.dataset
        const texto = input.value.trim()
        const lista = painel.querySelector('[data-lista-vinculo]')
        lista.classList.add('carregando')
        try {
            const { itens, item } = await apiFiscal('itens/sugestoes', { documento_item_id: documentoItemId, texto: texto || undefined })
            if (input.value.trim() !== texto) return
            const nota = { ...(ITENS_NOTA_FIS.get(String(documentoItemId)) || {}), ...(item || {}) }
            lista.innerHTML = htmlCandidatosFis(itens, nota, `'${escFis(documentoItemId)}', '${escFis(documentoId)}'`)
            painel.querySelector('[data-titulo-lista]').textContent = texto ? 'Resultado da busca' : 'Sugestões do GCS'
            painel.querySelector('[data-qtd-lista]').textContent = itens.length ? `${itens.length} item(ns) · clique para escolher, duplo clique liga direto` : ''
            painel.querySelector('[data-conf-vinculo]').hidden = true
            painel.querySelector('[data-confirmar-vinculo]').disabled = true
        } catch (err) {
            lista.innerHTML = `<div class="fis-alerta">${escFis(err.message)}</div>`
        } finally {
            lista.classList.remove('carregando')
        }
    }, agora ? 0 : 350)
}

function selecionarCandidatoFis(botao, ligar = false) {
    const painel = botao.closest('[data-painel-vinculo]')
    painel.querySelectorAll('.fis-cand.selecionado').forEach(b => b.classList.remove('selecionado'))
    botao.classList.add('selecionado')
    const nota = ITENS_NOTA_FIS.get(String(painel.dataset.item)) || {}
    const unidadeItem = botao.dataset.unidade || 'UN'
    const iguais = unidadesIguaisFis(nota.unidade, botao.dataset.unidade)
    const conf = painel.querySelector('[data-conf-vinculo]')
    conf.hidden = false
    conf.classList.toggle('pede-fator', !iguais)
    conf.querySelector('[data-escolhido-texto]').textContent = botao.dataset.rotulo
    conf.querySelector('[data-unidade-item]').textContent = unidadeItem
    const fator = conf.querySelector('[name="fator"]')
    fator.value = 1
    conf.querySelector('[data-dica-fator]').textContent = iguais ? ''
        : `A nota vem em ${nota.unidade || '?'} e o estoque controla em ${unidadeItem}: quantas ${unidadeItem} vêm em 1 ${nota.unidade || 'unidade da nota'}? (ex.: caixa com 10 → 10)`
    painel.querySelector('[data-confirmar-vinculo]').disabled = false
    if (!iguais) { fator.focus(); fator.select() }
    else conf.scrollIntoView({ block: 'nearest' })
    if (ligar && iguais) confirmarVinculoItem(painel.querySelector('[data-confirmar-vinculo]'))
}

async function confirmarVinculoItem(botao) {
    const painel = botao.closest('[data-painel-vinculo]')
    const escolhido = painel.querySelector('.fis-cand.selecionado')?.dataset.cand
    if (!escolhido) return
    const fator = Number(painel.querySelector('[name="fator"]').value)
    if (!(fator > 0)) return popup({ mensagem: 'Informe quantas unidades do estoque vêm em 1 unidade da nota (maior que zero).' })
    const lembrar = painel.querySelector('[name="lembrar"]').checked
    const { item: documentoItemId, doc: documentoId } = painel.dataset
    removerPopup(painel.closest('.popup')?.id)
    await vincularItemFiscal(documentoItemId, documentoId, 'VINCULAR', { item_id: escolhido, fator, lembrar }, { seguir: true })
}

// Cadastro do item com os dados da nota (composicoes.js → cadastrarItem); salvo, já liga e segue para o próximo.
async function criarItemDaNotaFis(documentoItemId, documentoId) {
    const i = ITENS_NOTA_FIS.get(String(documentoItemId))
    if (!i) return popup({ mensagem: 'Reabra a nota e tente de novo.' })
    const assistente = document.querySelector('[data-painel-vinculo]')?.closest('.popup')?.id
    if (assistente) removerPopup(assistente)
    const limpo = v => escaparAtributo(String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim())
    await cadastrarItem(null, {
        previa: { descricao: limpo(i.descricao), unidade: limpo(i.unidade) || 'UN', ncm: soDigFis(i.ncm), tipo: 'VENDA' },
        depois: id => vincularItemFiscal(documentoItemId, documentoId, 'VINCULAR', { item_id: id, fator: 1, lembrar: true }, { seguir: true })
    })
}

// seguir: depois de resolver, o assistente abre o próximo item pendente da nota (ou avisa que acabou).
async function vincularItemFiscal(documentoItemId, documentoId, acao, extra = {}, { seguir = false } = {}) {
    try {
        overlayAguarde()
        const r = await apiFiscal('itens/vincular', { documento_item_id: documentoItemId, acao, lembrar: true, ...extra })
        removerOverlay()
        if (seguir) {
            const assistente = document.querySelector('[data-painel-vinculo]')?.closest('.popup')?.id
            if (assistente) removerPopup(assistente)
        }
        await abrirDocumentoFiscal(documentoId)
        const avisos = []
        if (r.outras) avisos.push(`O de-para também ligou ${r.outras} item(ns) pendente(s) em outras notas deste fornecedor.`)
        if (r.completou?.length) avisos.push(`O cadastro do item ganhou ${r.completou.join(', ')} vindo(s) da nota.`)
        const restantes = pendentesDaNotaFis(documentoId)
        if (seguir && restantes.length) await painelVincularItem(restantes[0], documentoId)
        else if (seguir) avisos.unshift('<b>Todos os itens da nota estão resolvidos.</b> Agora é só dar entrada.')
        if (avisos.length) popup({ mensagem: avisos.join('<br>'), imagem: 'imagens/concluido.png', tempo: 6 })
        if (controles.notasRecebidas) paginacao('notasRecebidas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---- Destino do item na entrada: Estoque | Uso e consumo | Não gerar estoque (imobilizado entra no último).
// O toggle também troca o CFOP de entrada: Estoque → x102 (ST x403); Uso e consumo → x556 (ST x407);
// Aplicação em serviço → x128 (não há variante com ST); Não gerar estoque mantém o CFOP (imobilizado: digite 1551/2551).
const DESTINOS_FIS = [
    { id: 'ESTOQUE', rotulo: 'Estoque', normal: '102', st: '403', dica: 'Entra no estoque (local escolhido na entrada)' },
    { id: 'USO_CONSUMO', rotulo: 'Uso e consumo', normal: '556', st: '407', dica: 'Entra no local "Uso e consumo" e sai pelas requisições conferidas pela Logística' },
    { id: 'SERVICO', rotulo: 'Aplicação em serviço', normal: '128', st: '128', dica: 'Material comprado para aplicar na prestação de serviço (CFOP 1128/2128). Não movimenta estoque e não precisa de vínculo' },
    { id: 'NAO_GERAR', rotulo: 'Não gerar estoque', dica: 'Não movimenta estoque e não precisa de vínculo (imobilizado, serviço, material entregue direto)' }
]
const ORIGEM_DESTINO_FIS = {
    IGNORADO: 'item marcado "não é estoque"',
    PRODUTO: 'o mesmo destino usado antes neste produto do fornecedor',
    CADASTRO: 'pelo tipo do item no cadastro',
    CFOP: 'pelo CFOP de entrada'
}
const ST_ENTRADA_FIS = new Set(['403', '406', '407'])
const ST_FORNECEDOR_FIS = new Set(['401', '402', '403', '404', '405'])

const destinoItemFis = i => i.destino || i.destino_sugerido || null
// Destinos que não movimentam estoque (e dispensam o vínculo ao cadastro).
const semEstoqueFis = destino => destino === 'NAO_GERAR' || destino === 'SERVICO'

// Novo CFOP para o destino: mantém o 1º dígito (dentro/fora do estado) e o ST do CFOP atual;
// sem CFOP válido, parte do CFOP do fornecedor (5→1, 6→2, 7→3). null = manter o CFOP.
function cfopDoDestinoFis(destino, cfopAtual, cfopFornecedor) {
    const d = DESTINOS_FIS.find(x => x.id === destino)
    if (!d?.normal) return null
    const atual = soDigFis(cfopAtual), forn = soDigFis(cfopFornecedor).slice(0, 4)
    let inicio, st
    if (CFOP_ENTRADA_FIS.test(atual)) {
        inicio = atual[0]
        const conhecido = ['102', '403', '556', '407', '551', '406'].includes(atual.slice(1))
        st = conhecido ? ST_ENTRADA_FIS.has(atual.slice(1)) : ST_FORNECEDOR_FIS.has(forn.slice(1))
    } else if (/^[567]\d{3}$/.test(forn)) {
        inicio = { 5: '1', 6: '2', 7: '3' }[forn[0]]
        st = ST_FORNECEDOR_FIS.has(forn.slice(1))
    } else return null
    return inicio + (st ? d.st : d.normal)
}

function celulaDestinoFis(i, { editavel }) {
    const atual = destinoItemFis(i)
    if (!editavel) {
        const d = DESTINOS_FIS.find(x => x.id === i.destino)
        return d ? `<span class="fis-destino-fixo">${escFis(d.rotulo)}</span>` : '<small>—</small>'
    }
    const dica = i.destino ? '' : ORIGEM_DESTINO_FIS[i.destino_origem] ? `Sugestão: ${ORIGEM_DESTINO_FIS[i.destino_origem]}` : 'Escolha o destino'
    return `
        <select class="fis-input fis-destino${i.destino ? '' : ' sugerido'}" data-destino-item="${escFis(i.id)}" data-n-item="${escFis(i.n_item)}"
            data-tipo="${escFis(atual || '')}" data-salvo="${escFis(i.destino || '')}" title="${escFis(dica)}" onchange="trocarDestinoFis(this)">
            ${atual ? '' : '<option value="">Escolha…</option>'}
            ${DESTINOS_FIS.map(d => `<option value="${d.id}" ${d.id === atual ? 'selected' : ''} title="${escFis(d.dica)}">${escFis(d.rotulo)}</option>`).join('')}
        </select>`
}

function resumoDestinosFis(itens) {
    const conta = x => itens.filter(i => destinoItemFis(i) === x).length
    const sem = itens.filter(i => !destinoItemFis(i)).length
    return DESTINOS_FIS.map(d => `<span class="fis-destino-chip" data-tipo="${d.id}">${escFis(d.rotulo)} <b>${conta(d.id)}</b></span>`).join('')
        + (sem ? `<span class="fis-destino-chip falta">Sem destino <b>${sem}</b></span>` : '')
}

// Depois de trocar destinos: marca o toggle, o CFOP, a pendência de vínculo da linha e o resumo da entrada.
function aplicarDestinoNaTelaFis(itemId, destino, cfop) {
    const item = ITENS_NOTA_FIS.get(String(itemId))
    if (item) { item.destino = destino; if (cfop) item.cfop_entrada = cfop }
    const caixa = document.querySelector(`[data-destino-item="${CSS.escape(String(itemId))}"]`)
    if (caixa) {
        caixa.classList.remove('sugerido')
        caixa.querySelector('option[value=""]')?.remove()
        caixa.value = destino
        caixa.dataset.tipo = destino
        caixa.dataset.salvo = destino
    }
    const input = document.querySelector(`[data-cfop-entrada="${CSS.escape(String(itemId))}"]`)
    if (input && cfop) {
        input.value = cfop
        input.dataset.salvo = cfop
        input.classList.remove('sugerido', 'invalido')
        input.classList.add('salvo')
    }
    const tr = document.querySelector(`[data-linha-item="${CSS.escape(String(itemId))}"]`)
    if (tr) {
        tr.classList.toggle('fis-sem-estoque', semEstoqueFis(destino))
        if (tr.dataset.vinculo === 'PENDENTE' && !semEstoqueFis(destino)) tr.setAttribute('data-item-pendente', itemId)
        else tr.removeAttribute('data-item-pendente')
    }
    const nota = tr?.closest('[data-doc-fiscal]')
    const resumo = nota?.querySelector('[data-resumo-destinos]')
    if (resumo) {
        const ids = [...nota.querySelectorAll('[data-linha-item]')].map(l => l.dataset.linhaItem)
        resumo.innerHTML = resumoDestinosFis(ids.map(id => ITENS_NOTA_FIS.get(String(id))).filter(Boolean))
    }
}

async function trocarDestinoFis(caixa) {
    const itemId = caixa?.dataset.destinoItem
    const destino = caixa?.value
    if (!itemId || !destino) return
    const item = ITENS_NOTA_FIS.get(String(itemId))
    const input = document.querySelector(`[data-cfop-entrada="${CSS.escape(String(itemId))}"]`)
    const cfop = cfopDoDestinoFis(destino, input?.value || item?.cfop_entrada, item?.cfop)
    try {
        await apiFiscal('itens/destino', { documento_item_id: itemId, destino, cfop: cfop || undefined })
        aplicarDestinoNaTelaFis(itemId, destino, cfop)
    } catch (err) {
        // Volta para o que estava (gravado ou sugerido).
        caixa.value = caixa.dataset.salvo || caixa.dataset.tipo || ''
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function destinoTodosItensFis(documentoId, destino) {
    const nota = document.querySelector(`[data-doc-fiscal="${CSS.escape(documentoId)}"]`)
    const caixas = [...(nota?.querySelectorAll('[data-destino-item]') || [])]
    try {
        overlayAguarde()
        await apiFiscal('itens/destino', { documento_id: documentoId, todos: true, destino })
        // CFOP de cada item conforme o destino (cada um tem o seu 1º dígito e ST).
        for (const caixa of caixas) {
            const itemId = caixa.dataset.destinoItem
            const item = ITENS_NOTA_FIS.get(String(itemId))
            const input = nota.querySelector(`[data-cfop-entrada="${CSS.escape(String(itemId))}"]`)
            const cfop = cfopDoDestinoFis(destino, input?.value || item?.cfop_entrada, item?.cfop)
            if (cfop && cfop !== soDigFis(input?.value)) await apiFiscal('itens/cfop', { documento_item_id: itemId, cfop })
            aplicarDestinoNaTelaFis(itemId, destino, cfop)
        }
        removerOverlay()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ---- CFOP de entrada por item (o do fornecedor fica embaixo, só para consulta)

function celulaCfopEntradaFis(i, { editavel }) {
    const fornecedor = `<small class="fis-cfop-forn" title="CFOP que o fornecedor pôs na nota">forn. ${escFis(i.cfop || '—')}</small>`
    if (!editavel) return `<div class="fis-cfop"><b>${escFis(i.cfop_entrada || '—')}</b>${fornecedor}</div>`
    const valor = i.cfop_entrada || i.cfop_entrada_sugerido || ''
    const dica = i.cfop_entrada ? 'CFOP de entrada deste item' : ORIGEM_CFOP_FIS[i.cfop_entrada_origem] ? `Sugestão: ${ORIGEM_CFOP_FIS[i.cfop_entrada_origem]}` : 'Informe o CFOP de entrada'
    return `
        <div class="fis-cfop">
            <input class="fis-input fis-cfop-input${i.cfop_entrada ? '' : ' sugerido'}" data-cfop-entrada="${escFis(i.id)}" data-n-item="${escFis(i.n_item)}"
                data-salvo="${escFis(i.cfop_entrada || '')}" value="${escFis(valor)}" inputmode="numeric" maxlength="4" placeholder="1102"
                title="${escFis(dica)}" oninput="this.value = this.value.replace(/\\D/g, '')" onchange="salvarCfopEntradaFis(this)">
            ${fornecedor}
        </div>`
}

async function salvarCfopEntradaFis(input) {
    const cfop = soDigFis(input.value)
    input.classList.remove('invalido', 'salvo')
    if (!CFOP_ENTRADA_FIS.test(cfop)) {
        input.classList.add('invalido')
        input.title = 'CFOP de entrada: 4 dígitos começando por 1 (dentro do estado), 2 (outro estado) ou 3 (exterior)'
        return
    }
    try {
        await apiFiscal('itens/cfop', { documento_item_id: input.dataset.cfopEntrada, cfop })
        input.dataset.salvo = cfop
        input.classList.remove('sugerido')
        input.classList.add('salvo')
        input.title = 'CFOP de entrada deste item'
        const item = ITENS_NOTA_FIS.get(String(input.dataset.cfopEntrada))
        if (item) item.cfop_entrada = cfop
    } catch (err) {
        input.classList.add('invalido')
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function cfopTodosItensFis(documentoId) {
    const nota = document.querySelector(`[data-doc-fiscal="${CSS.escape(documentoId)}"]`)
    const primeiro = nota?.querySelector('[data-cfop-entrada]')?.value || ''
    const texto = await pedirTextoPopup({
        titulo: 'CFOP igual para todos',
        mensagem: 'CFOP de entrada para <b>todos</b> os itens desta nota (4 dígitos, começando por 1, 2 ou 3):',
        textoConfirmar: 'Aplicar', minimo: 4, maximo: 4, valor: primeiro
    })
    if (texto === null) return
    const cfop = soDigFis(texto)
    if (!CFOP_ENTRADA_FIS.test(cfop)) return popup({ mensagem: 'CFOP de entrada: 4 dígitos começando por 1 (dentro do estado), 2 (outro estado) ou 3 (exterior).' })
    try {
        overlayAguarde()
        await apiFiscal('itens/cfop', { documento_id: documentoId, todos: true, cfop })
        removerOverlay()
        for (const input of nota?.querySelectorAll('[data-cfop-entrada]') || []) {
            input.value = cfop
            input.dataset.salvo = cfop
            input.classList.remove('sugerido', 'invalido')
            input.classList.add('salvo')
            const item = ITENS_NOTA_FIS.get(String(input.dataset.cfopEntrada))
            if (item) item.cfop_entrada = cfop
        }
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function lancarNotaEstoque(id) {
    try {
        overlayAguarde()
        const r = await apiFiscal('recebidas/lancar-estoque', { id })
        removerOverlay()
        popup({ mensagem: `Entrada lançada: ${r.lancados} item(ns) no estoque.`, imagem: 'imagens/concluido.png', tempo: 4 })
        abrirDocumentoFiscal(id)
        contadoresFiscal()
        if (controles.notasRecebidas) paginacao('notasRecebidas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function estornarNotaEstoque(id) {
    const motivo = await pedirTextoPopup({ titulo: 'Estornar entrada', mensagem: 'Motivo do estorno da entrada:', textoConfirmar: 'Estornar' })
    if (motivo === null) return
    try {
        overlayAguarde()
        await apiFiscal('recebidas/estornar-estoque', { id, motivo })
        removerOverlay()
        abrirDocumentoFiscal(id)
        if (controles.notasRecebidas) paginacao('notasRecebidas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function manifestarNotaFiscal(id, tipo) {
    let justificativa
    if (tipo === 'NAO_REALIZADA') {
        justificativa = await pedirTextoPopup({ titulo: 'Operação não realizada', mensagem: 'Justificativa:', minimo: 15, textoConfirmar: 'Enviar à SEFAZ' })
        if (justificativa === null) return
    } else {
        const textos = {
            CIENCIA: 'Dar ciência da nota (libera o XML completo; não confirma a compra).',
            CONFIRMACAO: 'Confirmar a operação (a mercadoria foi recebida). É definitivo na SEFAZ.',
            DESCONHECIMENTO: 'Desconhecer a operação (a empresa não fez esta compra). É definitivo na SEFAZ.'
        }
        const ok = await confirmarPopup({ titulo: MANIFESTACAO_FISCAL[tipo].texto, mensagem: textos[tipo], textoConfirmar: 'Enviar à SEFAZ' })
        if (!ok) return
    }
    try {
        overlayAguarde()
        await apiFiscal('recebidas/manifestar', { id, tipo, justificativa })
        removerOverlay()
        abrirDocumentoFiscal(id)
        contadoresFiscal()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ================================================================ NOTAS EMITIDAS

// Menus "Vendas e NF-e" e "Serviços e NFS-e" (js/esquema_botoes.js): a mesma lista, presa a um modelo.
// O modelo fica guardado para o "Limpar filtro" dos contadores não trazer as duas de volta.
let modeloEmitidasFis = null
function telaNotasNFe() { return telaNotasEmitidas('NFE') }
function telaNotasNFSe() { return telaNotasEmitidas('NFSE') }

// Layout da janela do Financeiro (css/financeiro.css, .fin-tela): tela inteira, barra de ações com Excel,
// caixinhas na 1ª coluna (seleção atravessa páginas), total do Valor no pé e paginação no rodapé.
const POR_PAGINA_EMIT_FIS = 50
let filtroExtraEmitFis = null
const selecaoEmitFis = new Map()   // id -> valor_total (para o total das marcadas de outras páginas)
let somaFiltroEmitFis = null, assinaturaSomaEmitFis = null

async function telaNotasEmitidas(modelo = null) {
    modeloEmitidasFis = ['NFE', 'NFSE'].includes(modelo) ? modelo : null
    const titulo = { NFE: 'NF-e emitidas', NFSE: 'NFS-e emitidas' }[modeloEmitidasFis] || 'Notas emitidas'
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    selecaoEmitFis.clear()
    const consulta = soConsultaFis()
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fis-emitidas">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>${titulo}</h2>
                    <div class="fin-barra">
                        ${modeloEmitidasFis !== 'NFSE' && !consulta ? `<button type="button" onclick="formularioEmissaoNFe()">${iconeFin('incluir')} NF-e</button>` : ''}
                        ${modeloEmitidasFis !== 'NFE' && !consulta ? `<button type="button" onclick="formularioEmissaoNFSe()">${iconeFin('incluir')} NFS-e</button>` : ''}
                        ${modeloEmitidasFis !== 'NFSE' && !consulta ? `<button type="button" onclick="devolucaoEmitidasFis()" title="Com uma nota marcada, registra a devolução dela; sem marcação, pede a chave da nota (venda ou compra)">${iconeFin('voltar')} Devolução</button>` : ''}
                        <button type="button" onclick="baixarLoteDocsFis('emitidas')" title="Baixa num ZIP o PDF (DANFE/DANFSe) e o XML das notas marcadas">${iconeFin('baixar')} PDF/XML</button>
                        <button type="button" onclick="baixarExcelEmitidasFis()" title="Com notas marcadas, baixa só as marcadas; sem marcação, todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>
                        <span data-limpar-emit-fis></span>
                    </div>
                </header>
                ${corpoComIndicadoresFis('emitidas', 'data-tabela-emit-fis')}
            </section>
        </div>`
    contadoresFiscal()
    await abrirTabelaEmitidas()
}

async function abrirTabelaEmitidas(filtroExtra = null) {
    // vw_fiscal_emitidas: notas de saída do GCS + notas emitidas pelo Omie (fonte OMIE; serviço = NFSE).
    const area = document.querySelector('[data-tabela-emit-fis]')
    if (!area) return telaNotasEmitidas(modeloEmitidasFis)
    filtroExtraEmitFis = filtroExtra
    marcarIndicadoresFis()
    const limpar = document.querySelector('[data-limpar-emit-fis]')
    if (limpar) limpar.innerHTML = filtroExtra ? `<button type="button" onclick="abrirTabelaEmitidas()">${iconeFin('fechar')} Limpar filtro</button>` : ''
    const filtroModelo = modeloEmitidasFis ? { modelo: { op: '=', value: modeloEmitidasFis } } : {}
    const nfse = modeloEmitidasFis === 'NFSE'
    try {
        delete controles.notasEmitidas
        somaFiltroEmitFis = null
        assinaturaSomaEmitFis = null
        area.innerHTML = await modTab({
            base: 'vw_fiscal_emitidas',
            pag: 'notasEmitidas',
            body: 'bodyNotasEmitidas',
            criarLinha: 'criarLinhaNotaEmitida',
            caber: true,
            limite: POR_PAGINA_EMIT_FIS,
            funcaoAdicional: ['aposCarregarEmitidasFis'],
            filtrosFixos: { ...filtroModelo, ...(filtroExtra || {}) },
            ordenar: [{ path: 'criado_em', direcao: 'desc' }],
            colunas: {
                '': {},
                'Data': { chave: 'dia', tipoPesquisa: 'data' },
                'Empresa': { chave: 'app', tipoPesquisa: 'select' },
                // Nas telas presas a um modelo (NF-e ou NFS-e) a coluna repetiria sempre o mesmo valor.
                ...(modeloEmitidasFis ? {} : { 'Modelo': { chave: 'modelo', tipoPesquisa: 'select' } }),
                'Nº': { chave: 'numero', tipoPesquisa: 'nota' },
                [nfse ? 'Tomador' : 'Destinatário']: { chave: 'participante_nome' },
                'Nome fantasia': { chave: 'nome_fantasia' },
                'CPF/CNPJ': { chave: 'participante_documento' },
                ...(nfse ? {} : { 'Operação': { chave: 'natureza_operacao' }, 'CFOP': { chave: 'cfops' } }),
                'Orçamento': { chave: 'orcamento' },
                'Valor': { chave: 'valor_total', tipoPesquisa: 'valor' },
                ...colunasImpostosTelaFis(impostosEmitFis()),
                'Situação': { chave: 'status', tipoPesquisa: 'select' },
                ...(nfse ? {} : { 'Estoque': { chave: 'estoque_status', tipoPesquisa: 'select' } }),
                'Origem': { chave: 'ambiente', tipoPesquisa: 'select' },
                // NFS-e não tem devolução (o caminho é cancelar).
                ...(nfse ? {} : { 'Devolvida': { chave: 'devolvida', tipoPesquisa: 'select' } })
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-emit-fis></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-emit-fis hidden></div>')
        await paginacao('notasEmitidas')
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao abrir as notas emitidas: ${escFis(err.message)}` })
    }
}

async function aposCarregarEmitidasFis() {
    const tabela = document.getElementById('bodyNotasEmitidas')?.closest('table')
    if (!tabela) return
    // Caixinha "marcar a página" no cabeçalho da 1ª coluna (e nada na linha de filtros dela).
    const th = tabela.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todas-emit]'))
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todas-emit title="Marcar todas desta página" onclick="event.stopPropagation(); marcarTodasEmitFis(this)">'
    const filtro = tabela.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    // Pé com o total do Valor + linha de enchimento (totais e paginação ficam no pé da janela).
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.notasEmitidas?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (chave === 'valor_total') { td.dataset.totalEmit = 'S'; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('notasEmitidas', { prefKey: `notas_emitidas_${(modeloEmitidasFis || 'todas').toLowerCase()}` })
    desenharSelecaoEmitFis()
    desenharRodapeEmitFis()
    await somarFiltroEmitFis()
}

async function somarFiltroEmitFis() {
    const ctrl = controles.notasEmitidas
    if (!ctrl) return
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos)
    const assinatura = JSON.stringify(filtros)
    if (assinatura === assinaturaSomaEmitFis) return escreverTotalEmitFis()
    assinaturaSomaEmitFis = assinatura
    let soma = null
    try { soma = Number((await contarPorCampo({ base: 'vw_fiscal_emitidas', path: 'valor_total', modo: 'soma', filtros }))?.total || 0) } catch { }
    if (assinatura !== assinaturaSomaEmitFis) return
    somaFiltroEmitFis = soma
    escreverTotalEmitFis()
}

function escreverTotalEmitFis() {
    // Indicador "Valor no filtro" do painel lateral: sempre o total do filtro (a seleção fica só no pé).
    const ind = document.querySelector('[data-ind-valor-emitidas]')
    if (ind) ind.innerHTML = somaFiltroEmitFis == null ? '—' : dinheiro(somaFiltroEmitFis)
    const td = document.querySelector('[data-total-emit]')
    if (!td) return
    const n = selecaoEmitFis.size
    if (n) {
        const soma = [...selecaoEmitFis.values()].reduce((s, v) => s + (Number(v) || 0), 0)
        td.title = `Soma das ${n} nota(s) marcada(s). Desmarque todas para ver o total do filtro.`
        td.innerHTML = `<small class="fin-total-rotulo">${n} marcada${n === 1 ? '' : 's'}</small> <span class="fin-sigma">Σ</span> ${dinheiro(Math.round(soma * 100) / 100)}`
        td.classList.add('fin-total-selecao')
    } else {
        td.title = 'Total de todas as notas do filtro'
        td.innerHTML = `<span class="fin-sigma">Σ</span> ${somaFiltroEmitFis == null ? '—' : dinheiro(somaFiltroEmitFis)}`
        td.classList.remove('fin-total-selecao')
    }
}

function marcarNotaEmitFis(caixa) {
    if (caixa.checked) selecaoEmitFis.set(caixa.value, Number(caixa.dataset.valor) || 0)
    else selecaoEmitFis.delete(caixa.value)
    desenharSelecaoEmitFis()
}

function marcarTodasEmitFis(caixa) {
    document.querySelectorAll('#bodyNotasEmitidas [data-marcar-emit]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) selecaoEmitFis.set(c.value, Number(c.dataset.valor) || 0)
        else selecaoEmitFis.delete(c.value)
    })
    desenharSelecaoEmitFis()
}

function limparSelecaoEmitFis() {
    selecaoEmitFis.clear()
    document.querySelectorAll('#bodyNotasEmitidas [data-marcar-emit]').forEach(c => { c.checked = false })
    desenharSelecaoEmitFis()
}

async function selecionarTodasFiltroEmitFis() {
    const ctrl = controles.notasEmitidas
    if (!ctrl) return
    overlayAguarde()
    try {
        const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_emitidas', filtros, pagina, limite: 2000 })
            ;(r?.resultados || []).forEach(d => selecaoEmitFis.set(String(d.id), Number(d.valor_total) || 0))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        document.querySelectorAll('#bodyNotasEmitidas [data-marcar-emit]').forEach(c => { c.checked = selecaoEmitFis.has(c.value) })
        desenharSelecaoEmitFis()
    } catch (err) {
        popup({ mensagem: `Falha ao marcar as notas do filtro: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoEmitFis() {
    const pagina = [...document.querySelectorAll('#bodyNotasEmitidas [data-marcar-emit]')]
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todas = document.querySelector('[data-marcar-todas-emit]')
    if (todas) {
        todas.checked = paginaToda
        todas.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-emit-fis]')
    if (aviso) {
        const n = selecaoEmitFis.size
        const total = Number(document.getElementById('resultados_notasEmitidas')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? 'nota' : 'notas'}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparSelecaoEmitFis()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodasFiltroEmitFis()">selecionar todas as ${plural(total)} deste filtro</a>`
            : `Você selecionou ${n === total ? 'todas as ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    escreverTotalEmitFis()
}

function desenharRodapeEmitFis() {
    const alvo = document.querySelector('[data-rodape-emit-fis]')
    const ctrl = controles.notasEmitidas
    if (!alvo || !ctrl) return
    const total = Number(document.getElementById('resultados_notasEmitidas')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_EMIT_FIS + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_EMIT_FIS)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaEmitFis(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} nota${total === 1 ? '' : 's'}</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaEmitFis(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaEmitFis(n) {
    const ctrl = controles.notasEmitidas
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeEmitFis()
    ctrl.pagina = pagina
    await paginacao('notasEmitidas')
}

const ORIGEM_EMIT_FIS = { homologacao: 'Homologação', producao: 'Produção', omie: 'Omie' }

// Impostos das notas (colunas de vw_fiscal_documentos / vw_fiscal_emitidas, lidas do XML — fiscal_totais_xml).
// NF-e: bases e valores de ICMS, ICMS ST, PIS, COFINS e IPI. NFS-e: base, ISS, ISS retido, total retido.
const IMPOSTOS_NFE_FIS = [
    ['Valor do ICMS', 'valor_icms', true], ['Base de Cálculo do ICMS', 'base_icms'],
    ['Valor do ICMS ST', 'valor_icms_st', true], ['Base do ICMS ST', 'base_icms_st'],
    ['Valor do PIS', 'valor_pis', true], ['Base do PIS', 'base_pis'],
    ['Valor do COFINS', 'valor_cofins', true], ['Base do COFINS', 'base_cofins'],
    ['Valor do IPI', 'valor_ipi', true], ['Base do IPI', 'base_ipi']
]
const IMPOSTOS_NFSE_FIS = [
    ['Base do ISS', 'base_iss'], ['Valor do ISS', 'valor_iss', true], ['ISS retido', 'iss_retido', true], ['Total retido', 'total_retido', true]
]
const impostosEmitFis = () => modeloEmitidasFis === 'NFSE' ? IMPOSTOS_NFSE_FIS
    : modeloEmitidasFis === 'NFE' ? IMPOSTOS_NFE_FIS : [...IMPOSTOS_NFE_FIS, ['Valor do ISS', 'valor_iss', true]]
const numOuVazioFis = v => v == null || v === '' ? null : Number(v)
const colunasImpostosExcelFis = lista => lista.map(([titulo, chave]) =>
    ({ id: chave, titulo, largura: 15, tipo: 'moeda', soma: true, valor: d => numOuVazioFis(d[chave]) }))
// Na tela vão só os valores (as bases ficam no Excel). Chave = coluna da view (filtro por valor).
const colunasImpostosTelaFis = lista => Object.fromEntries(lista.filter(x => x[2])
    .map(([titulo, chave]) => [titulo.replace('Valor do ', ''), { chave, tipoPesquisa: 'valor' }]))
const celulasImpostosTelaFis = (lista, d) => lista.filter(x => x[2])
    .map(([, chave]) => `<td class="fis-num">${d[chave] != null && Number(d[chave]) ? dinheiro(d[chave]) : ''}</td>`).join('')

async function baixarExcelEmitidasFis() {
    const ctrl = controles.notasEmitidas
    if (!ctrl) return
    const nfse = modeloEmitidasFis === 'NFSE'
    const titulo = { NFE: 'NF-e emitidas', NFSE: 'NFS-e emitidas' }[modeloEmitidasFis] || 'Notas emitidas'
    overlayAguarde()
    try {
        const marcadas = [...selecaoEmitFis.keys()]
        const filtros = marcadas.length
            ? { ...(ctrl.filtrosFixos?.modelo ? { modelo: ctrl.filtrosFixos.modelo } : {}), id: { modo: 'OR', regras: marcadas.map(id => ({ op: '=', value: id })) } }
            : combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        const linhas = []
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_emitidas', filtros, ordenar: ctrl.ordenar || [{ path: 'criado_em', direcao: 'desc' }], pagina, limite: 2000 })
            linhas.push(...(r?.resultados || []))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        const data = v => v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null
        const textoStatus = s => STATUS_FISCAL?.[s]?.texto || STATUS_FISCAL?.[String(s || '').toLowerCase()]?.texto || s || ''
        const textoEstoque = s => ESTOQUE_FISCAL?.[s]?.texto || ESTOQUE_FISCAL?.[String(s || '').toLowerCase()]?.texto || s || ''
        await baixarExcelRelatorioGCS({
            titulo,
            resumo: `${linhas.length} nota(s)`,
            filtrosTexto: marcadas.length ? `Notas marcadas na tela: ${marcadas.length}` : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todas as notas)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Data', largura: 12, tipo: 'data', valor: d => data(d.emissao || d.criado_em) },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                ...(modeloEmitidasFis ? [] : [{ titulo: 'Modelo', largura: 9, centro: true, valor: d => d.modelo === 'NFSE' ? 'NFS-e' : 'NF-e' }]),
                { titulo: 'Nº', largura: 10, centro: true, valor: d => d.numero || '' },
                { titulo: 'Série', largura: 7, centro: true, valor: d => d.serie || '' },
                { titulo: nfse ? 'Tomador' : 'Destinatário', largura: 42, valor: d => d.participante_nome || '' },
                { titulo: 'Nome fantasia', largura: 32, valor: d => d.nome_fantasia || '' },
                { titulo: 'CPF/CNPJ', largura: 19, valor: d => d.participante_documento ? docFormatadoFis(d.participante_documento) : '' },
                ...(nfse ? [] : [
                    { titulo: 'Operação', largura: 30, quebra: true, valor: d => d.natureza_operacao || '' },
                    { titulo: 'CFOP', largura: 10, centro: true, valor: d => d.modelo === 'NFSE' ? '' : d.cfops || '' }
                ]),
                { titulo: 'Orçamento', largura: 16, valor: d => listaOrcamentosEmitFis(d.orcamento).join(', ') },
                { titulo: 'Valor', largura: 15, tipo: 'moeda', soma: true, valor: d => Number(d.valor_total) || 0 },
                ...colunasImpostosExcelFis(modeloEmitidasFis === 'NFSE' ? IMPOSTOS_NFSE_FIS : modeloEmitidasFis === 'NFE' ? IMPOSTOS_NFE_FIS : [...IMPOSTOS_NFE_FIS, ...IMPOSTOS_NFSE_FIS]),
                { titulo: 'Situação', largura: 14, valor: d => textoStatus(d.status) },
                ...(nfse ? [] : [{ titulo: 'Estoque', largura: 14, valor: d => textoEstoque(d.estoque_status) }]),
                { titulo: 'Origem', largura: 13, valor: d => ORIGEM_EMIT_FIS[d.ambiente] || d.ambiente || '' },
                ...(nfse ? [] : [{ titulo: 'Devolvida', largura: 11, centro: true, valor: d => d.devolvida || '' }])
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}

// ZIP com PDF e/ou XML das notas marcadas (rota fiscal/lote). A seleção atravessa páginas e o aviso
// "selecionar todas deste filtro" marca o filtro inteiro. O que não veio (NFS-e do Omie, nota sem XML no
// backup...) fica listado no LEIA-ME.txt dentro do ZIP.
function selecaoLoteDocsFis(lista) {
    return lista === 'recebidas' ? selecaoRecFis : lista === 'ctes' ? selecaoCteFis : selecaoEmitFis
}

function baixarLoteDocsFis(lista) {
    const n = selecaoLoteDocsFis(lista).size
    const cte = lista === 'ctes'
    if (!n) return popup({ titulo: 'Baixar PDF/XML', mensagem: cte
        ? 'Marque os CT-e nas caixinhas da 1ª coluna.<br><small>Para pegar todos de um filtro, marque a página toda e clique em "selecionar todos deste filtro".</small>'
        : 'Marque as notas nas caixinhas da 1ª coluna.<br><small>Para pegar todas de um filtro, marque a página toda e clique em "selecionar todas deste filtro".</small>' })
    const chave = crypto.randomUUID()
    const opcao = (valor, texto, marcado = false) =>
        `<label class="fis-check" style="margin-top:4px"><input type="radio" name="arquivos-${chave}" value="${valor}" ${marcado ? 'checked' : ''}> ${texto}</label>`
    const idPopup = popup({
        titulo: 'Baixar PDF/XML',
        mensagem: `<div style="text-align:left; display:flex; flex-direction:column">
            <b>${n.toLocaleString('pt-BR')} ${cte ? `CT-e marcado${n === 1 ? '' : 's'}` : `nota${n === 1 ? '' : 's'} marcada${n === 1 ? '' : 's'}`}</b>
            ${opcao('ambos', 'PDF e XML', true)}${opcao('xml', 'Só XML (rápido)')}${opcao('pdf', 'Só PDF')}</div>`,
        botoes: [{ texto: 'Baixar ZIP', img: 'baixar', funcao: `executarLoteDocsFis('${lista}', '${chave}')` }]
    })
    document.getElementById(idPopup)?.setAttribute('data-lote-docs', chave)
}

async function executarLoteDocsFis(lista, chave) {
    const arquivos = document.querySelector(`input[name="arquivos-${chave}"]:checked`)?.value || 'ambos'
    const janela = document.querySelector(`[data-lote-docs="${chave}"]`)
    if (janela) removerPopup(janela.id)
    const ids = [...selecaoLoteDocsFis(lista).keys()]
    try {
        overlayAguarde()
        const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
        const r = await fetch(`${api}/fiscal/${lista === 'ctes' ? 'cte/lote' : 'lote'}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ ids, arquivos })
        })
        if (!r.ok) {
            const j = await r.json().catch(() => ({}))
            throw new Error(j.mensagem || `Falha ao gerar o ZIP (${r.status})`)
        }
        const blob = await r.blob()
        removerOverlay()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = (r.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/) || [])[1] || (lista === 'ctes' ? 'ctes.zip' : 'notas.zip')
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
        removerOverlay()
        popup({ mensagem: escFis(err.message) })
    }
}

// Excel no padrão do relatório de faturas (logo, título, quem/quando gerou, filtros; cabeçalho verde,
// autofiltro, moeda/data formatadas, total por SUBTOTAL e linhas zebradas). Serve para qualquer listagem:
// colunas = [{ id?, titulo, largura, tipo: 'moeda'|'data', soma, centro, quebra, cor: linha => argb, valor: linha => valor }].
// Antes de montar, abre a escolha de colunas/ordem/layout salvo (js/excel_layout.js); tela = chave dos layouts
// (padrão: o título). escolherColunas: false baixa direto. Cancelar = não baixa nada.
async function baixarExcelRelatorioGCS({ titulo, resumo = '', filtrosTexto = '', colunas, linhas, nomeArquivo = null, tela = null, escolherColunas = true }) {
    if (escolherColunas && typeof escolherColunasExcel === 'function') {
        const escolhidas = await escolherColunasExcel({ tela: tela || titulo, titulo, colunas, quantidade: linhas.length })
        if (!escolhidas) return removerOverlay()
        colunas = escolhidas
        overlayAguarde()
    }
    const n = colunas.length
    const letra = i => { let s = ''; for (let x = i + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s }
    const ultima = letra(n - 1)
    const VERDE = 'FF1F6B3A', VERDE_CLARO = 'FFF1F7F3', CINZA = 'FF5F6B64', BORDA = 'FFD5DED8'
    const MOEDA = '"R$" #,##0.00;[Red]-"R$" #,##0.00'
    const livro = new ExcelJS.Workbook()
    livro.creator = 'GCS'
    const ws = livro.addWorksheet(titulo.slice(0, 31), {
        pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
        views: [{ state: 'frozen', ySplit: 6, showGridLines: false }]
    })
    // Largura: a pedida, mas nunca menor que o título em negrito + a setinha do autofiltro (≈3 caracteres).
    // Título maior que 30 caracteres quebra em linhas e a altura do cabeçalho acompanha.
    const larguras = colunas.map(c => Math.max(c.largura || 14, Math.min(30, Math.ceil(String(c.titulo || '').length * 1.15) + 4)))
    const linhasCab = Math.max(1, ...colunas.map((c, i) => Math.ceil(String(c.titulo || '').length * 1.15 / Math.max(1, larguras[i] - 4))))
    larguras.forEach((l, i) => { ws.getColumn(i + 1).width = l })
    try {
        const blob = await (await fetch('imagens/logo-gcs-quadrado.png')).blob()
        const base64 = await new Promise((ok, falha) => {
            const leitor = new FileReader()
            leitor.onloadend = () => ok(String(leitor.result).split(',')[1])
            leitor.onerror = falha
            leitor.readAsDataURL(blob)
        })
        ws.addImage(livro.addImage({ base64, extension: 'png' }), { tl: { col: 0.2, row: 0.05 }, ext: { width: 88, height: 88 } })
    } catch { }
    ;[30, 20, 20].forEach((h, i) => { ws.getRow(i + 1).height = h })
    // Título/gerado/filtros na coluna C. Com poucas colunas (ou estreitas) a área C..última não comporta
    // o texto: aí não mescla nem quebra — o texto transborda para as células vazias da direita, sem
    // espremer. Só quebra (e a linha cresce) quando a área é larga e o texto (filtros) é maior ainda.
    const areaTopo = larguras.slice(2).reduce((s, l) => s + l, 0)
    const linhaTopo = (numero, texto, fonte) => {
        const tamanho = String(texto || '').length * (fonte.size || 10) / 10 * (fonte.bold ? 1.2 : 1)
        const quebrar = n > 3 && areaTopo >= 50 && tamanho > areaTopo
        if (n > 3 && areaTopo >= Math.min(tamanho, 50)) ws.mergeCells(`C${numero}:${ultima}${numero}`)
        const cel = ws.getCell(`C${numero}`)
        cel.value = texto
        cel.font = fonte
        cel.alignment = { vertical: 'middle', wrapText: quebrar }
        if (quebrar) ws.getRow(numero).height = Math.max(ws.getRow(numero).height || 20, Math.ceil(tamanho / areaTopo) * ((fonte.size || 10) * 1.35 + 2))
    }
    const agora = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })
    linhaTopo(1, `Relatório · ${titulo}`, { size: 18, bold: true, color: { argb: VERDE } })
    linhaTopo(2, `Gerado em ${agora}${acesso?.usuario ? ` por ${acesso.usuario}` : ''}${resumo ? ` · ${resumo}` : ''}`, { size: 10, color: { argb: CINZA } })
    linhaTopo(3, filtrosTexto, { size: 10, color: { argb: CINZA } })
    ws.getRow(4).height = 5
    for (let i = 1; i <= n; i++) ws.getCell(4, i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE } }
    ws.getRow(5).height = 8

    const LINHA_CAB = 6
    const cab = ws.getRow(LINHA_CAB)
    cab.values = colunas.map(c => c.titulo)
    cab.height = Math.max(24, linhasCab * 15 + 8)
    cab.eachCell(cel => {
        cel.font = { bold: true, color: { argb: 'FFFFFFFF' } }
        cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE } }
        cel.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    })
    linhas.forEach((d, k) => {
        const row = ws.getRow(LINHA_CAB + 1 + k)
        row.values = colunas.map(c => c.valor(d))
        colunas.forEach((c, i) => {
            const cel = row.getCell(i + 1)
            if (c.tipo === 'moeda') cel.numFmt = MOEDA
            if (c.tipo === 'data') cel.numFmt = 'dd/mm/yyyy'
            cel.alignment = { vertical: 'middle', wrapText: !!c.quebra, ...(c.tipo === 'data' || c.centro ? { horizontal: 'center' } : {}) }
            if (k % 2) cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE_CLARO } }
            cel.border = { bottom: { style: 'hair', color: { argb: BORDA } } }
            if (c.cor) cel.font = { bold: true, color: { argb: c.cor(d) || CINZA } }
        })
    })
    const fim = LINHA_CAB + linhas.length
    const tot = ws.getRow(fim + 1)
    tot.height = 22
    colunas.forEach((c, i) => {
        const cel = tot.getCell(i + 1)
        if (i === 0 && !c.soma) cel.value = 'Total'
        if (c.soma && linhas.length)
            cel.value = { formula: `SUBTOTAL(9,${letra(i)}${LINHA_CAB + 1}:${letra(i)}${fim})`, result: Math.round(linhas.reduce((s, d) => s + (Number(c.valor(d)) || 0), 0) * 100) / 100 }
        if (c.tipo === 'moeda') cel.numFmt = MOEDA
        cel.font = { bold: true, color: { argb: VERDE } }
        cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCEBE0' } }
        cel.border = { top: { style: 'medium', color: { argb: VERDE } } }
        cel.alignment = { vertical: 'middle' }
    })
    ws.autoFilter = { from: { row: LINHA_CAB, column: 1 }, to: { row: Math.max(fim, LINHA_CAB), column: n } }
    ws.pageSetup.printTitlesRow = `${LINHA_CAB}:${LINHA_CAB}`

    const buffer = await livro.xlsx.writeBuffer()
    const arquivo = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(arquivo)
    const hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).replaceAll('/', '-')
    a.download = `${nomeArquivo || titulo} ${hoje}.xlsx`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

// Orçamento(s) da nota: as notas de lote trazem centenas de ORCs (um por linha). Na célula vai o 1º
// e "+N"; a lista inteira fica no título (passar o mouse).
const listaOrcamentosEmitFis = v => String(v || '').split(/[\n,;]+/).map(x => x.trim()).filter(Boolean)
function celulaOrcamentosEmitFis(v) {
    const lista = listaOrcamentosEmitFis(v)
    if (!lista.length) return '<td class="fis-col-orc"></td>'
    const titulo = lista.length > 1 ? `${lista.length} orçamentos: ${lista.join(', ')}` : lista[0]
    return `<td class="fis-col-orc" title="${escFis(titulo)}"><span>${escFis(lista[0])}</span>${lista.length > 1 ? `<small class="fis-orc-mais">+${lista.length - 1}</small>` : ''}</td>`
}

// Linhas do Omie da página aberta, para a janela de detalhes da lupa (sem ida ao servidor).
const notasOmieEmitidasFis = new Map()
// Todas as linhas já carregadas (qualquer página), para as ações sobre a nota marcada.
const dadosEmitFis = new Map()

// Devolução pela barra: uma nota marcada = devolução dela; nenhuma = pede a chave (venda ou compra).
function devolucaoEmitidasFis() {
    if (!selecaoEmitFis.size) return devolucaoPorChaveFis()
    if (selecaoEmitFis.size > 1)
        return popup({ titulo: 'Devolução', mensagem: `Há ${selecaoEmitFis.size} notas marcadas. Marque só a nota que está voltando (ou desmarque todas para informar a chave).` })
    const id = [...selecaoEmitFis.keys()][0]
    const d = dadosEmitFis.get(id)
    if (d) {
        const motivo = d.modelo === 'NFSE' ? 'NFS-e não tem devolução: o caminho é cancelar a nota.'
            : d.status !== 'AUTORIZADA' ? `A nota nº ${escFis(d.numero || '')} não está autorizada (${escFis(STATUS_FISCAL[d.status]?.texto || d.status || '')}).`
            : d.fonte === 'OMIE' && !/^venda/i.test(d.natureza_operacao || '') ? `A nota nº ${escFis(d.numero || '')} do Omie não é de venda (${escFis(d.natureza_operacao || '')}).`
            : null
        if (motivo) return popup({ titulo: 'Devolução', mensagem: motivo })
    }
    abrirDevolucaoFis({ id, lado: 'VENDA' })
}

function criarLinhaNotaEmitida(d) {
    if (d.fonte === 'OMIE') notasOmieEmitidasFis.set(String(d.id), d)
    dadosEmitFis.set(String(d.id), d)
    const id = escFis(d.id)
    const abrir = d.fonte === 'OMIE' ? `abrirNotaOmieFis('${id}')` : `abrirDocumentoFiscal('${id}')`
    const nfse = modeloEmitidasFis === 'NFSE'
    return `
        <tr class="fin-linha" ondblclick="${abrir}" title="Duplo clique abre a nota">
            <td class="fin-col-marcar">
                <input type="checkbox" class="fin-marcar" data-marcar-emit value="${id}" data-valor="${Number(d.valor_total) || 0}" ${selecaoEmitFis.has(String(d.id)) ? 'checked' : ''}
                    onclick="event.stopPropagation(); marcarNotaEmitFis(this)" ondblclick="event.stopPropagation()" aria-label="Marcar nota">
            </td>
            <td class="fin-centro">${dataFis(d.emissao || d.criado_em)}</td>
            <td class="fin-centro">${escFis(d.app)}</td>
            ${modeloEmitidasFis ? '' : `<td class="fin-centro">${d.modelo === 'NFSE' ? 'NFS-e' : 'NF-e'}</td>`}
            <td class="fin-centro fin-doc">${d.numero ? `<span class="fis-link" onclick="event.stopPropagation(); ${abrir}" title="Abrir a nota">${escFis(d.numero)}</span>` : ''}</td>
            <td class="fin-obs fin-nome" title="${escFis(d.participante_nome || '')}"><span class="fin-obs-txt">${escFis(d.participante_nome || '')}</span></td>
            <td class="fin-obs fin-nome" title="${escFis(d.nome_fantasia || '')}"><span class="fin-obs-txt">${escFis(d.nome_fantasia || '')}</span></td>
            <td class="fin-centro fin-doc">${docFormatadoFis(d.participante_documento)}</td>
            ${nfse ? '' : `<td class="fin-obs" title="${escFis(d.natureza_operacao || '')}"><span class="fin-obs-txt">${escFis(d.natureza_operacao || '')}</span></td>`}
            ${nfse ? '' : `<td class="fin-centro">${d.modelo === 'NFSE' ? '' : escFis(d.cfops || '')}</td>`}
            ${celulaOrcamentosEmitFis(d.orcamento)}
            <td class="fis-num">${d.valor_total != null ? dinheiro(d.valor_total) : ''}</td>
            ${celulasImpostosTelaFis(impostosEmitFis(), d)}
            <td>${etiquetaFis(STATUS_FISCAL, d.status)}</td>
            ${nfse ? '' : `<td>${etiquetaFis(ESTOQUE_FISCAL, d.estoque_status)}</td>`}
            <td>${d.ambiente === 'homologacao' ? etiquetaEst('Homologação', '#d97706') : d.ambiente === 'producao' ? etiquetaEst('Produção', '#15803d') : d.ambiente === 'omie' ? etiquetaEst('Omie', '#7c3aed') : escFis(d.ambiente || '')}</td>
            ${nfse ? '' : celulaDevolvidaFis(d)}
        </tr>`
}

// Lupa da nota emitida pelo Omie: resumo com DANFE/XML e, nas vendas autorizadas, "Registrar devolução".
// DANFE e XML pela rota fiscal/omie/arquivo: backup guardado no GCS, o Omie só se faltar. Nota lançada à mão
// (id não numérico: NFS-e do Emissor Nacional) vem do Nacional pela chave.
function abrirNotaOmieFis(id) {
    const d = notasOmieEmitidasFis.get(String(id))
    if (!d) return baixarArquivoFiscal(String(id), 'pdf', 'omie/arquivo')
    const nfse = d.modelo === 'NFSE'
    const lancadaNoGcs = !/^\d+$/.test(String(d.id))
    const podeDevolver = !nfse && d.status === 'AUTORIZADA' && /^venda/i.test(d.natureza_operacao || '') &&
        !soConsultaFis()
    const html = `
        <div class="fis-painel fis-doc" data-nota-omie="${escFis(d.id)}">
            ${resumoDocumentoFis(d, [
                ['Nota', `${nfse ? 'NFS-e' : 'NF-e'} nº ${escFis(d.numero || '')}`],
                ['Emissão', dataFis(d.emissao || d.criado_em)],
                ['Empresa', escFis(d.app || '')],
                ['Destinatário', `${escFis(d.participante_nome || '')} ${docFormatadoFis(d.participante_documento)}`],
                ['Operação', escFis(d.natureza_operacao || '')],
                ['Valor', d.valor_total != null ? dinheiro(d.valor_total) : ''],
                ['Situação', etiquetaFis(STATUS_FISCAL, d.status)]
            ])}
            <div class="fis-acoes-claras fis-nota-acoes" style="margin-top: 12px;">
                <button type="button" class="fis-mini" onclick="baixarArquivoFiscal('${escFis(d.id)}', 'pdf', 'omie/arquivo')">${nfse ? 'DANFSe' : 'DANFE'}</button>
                <button type="button" class="fis-mini" onclick="baixarArquivoFiscal('${escFis(d.id)}', 'xml', 'omie/arquivo')">XML</button>
                ${podeDevolver ? `<button type="button" class="fis-mini" title="Nota de entrada própria com os itens desta venda" onclick="removerPopup(this.closest('.popup')?.id); abrirDevolucaoFis({ id: '${escFis(d.id)}', lado: 'VENDA' })">Registrar devolução</button>` : ''}
            </div>
        </div>`
    popup({ titulo: lancadaNoGcs ? (nfse ? 'Nota lançada no GCS (Nacional)' : 'Nota lançada no GCS') : 'Nota emitida pelo Omie', elemento: html })
}

// contexto (opcional): detalhe do item do Fluxo de Vendas (gcs /fluxo-itens/detalhe) — acrescenta o bloco
// "Venda no fluxo" (tela única da venda: kanban e NF-e Emitidas).
function htmlNotaEmitida({ documento: d, itens, movimentos, devolucoes = [], origem_devolucao = null }, contexto = null) {
    const entrada = d.payload?.entrada || {}
    const o = entrada.opcoes || {}
    // Acesso log: só consulta (DANFE, XML, espelho, situação, histórico). O transporte da separação ele
    // ajusta pelo menu ⋮ do cartão ("Editar NF-e"), que abre o formulário travado.
    const soConsulta = soConsultaFis()
    const editavel = !soConsulta && ['RASCUNHO', 'REJEITADA'].includes(d.status)
    const nfse = d.modelo === 'NFSE'
    const t = d.valor_impostos || {}
    const impostos = nfse
        ? [['Serviço', t.servico], ['ISS', t.iss], ['Retido', t.total_retido], ['Líquido', t.liquido]]
        : [['Produtos', t.produtos], ['Desconto', t.desconto], ['Frete', t.frete], ['ICMS', t.icms], ['ICMS ST', t.st], ['IPI devolvido', t.ipi_devolvido], ['DIFAL', t.difal], ['PIS', t.pis], ['COFINS', t.cofins], ['IBS', t.ibs], ['CBS', t.cbs]]
    const tom = { AUTORIZADA: 'ok', REJEITADA: 'erro', DENEGADA: 'erro', CANCELADA: 'neutro', PROCESSANDO: 'andando' }[d.status] || 'rascunho'
    const transp = o.transportador
    const infos = [o.informacoes_complementares, o.numero_pedido ? `Pedido de compra nº ${o.numero_pedido}.` : ''].filter(Boolean).join(' ')
    // Sem ORC gravado na nota (rascunho antigo editado fora do kanban): o do item do fluxo, se houver.
    const orc = String(d.orcamento || contexto?.item?.contrato || '')
    const botao = (texto, acao, principal = false) => `<button type="button" class="${principal === 'perigo' ? 'fis-mini fis-perigo' : principal ? 'fis-botao' : 'fis-mini'}" onclick="${acao}">${texto}</button>`
    const fretes = { 9: 'Sem frete', 0: 'Emitente (CIF)', 1: 'Destinatário (FOB)', 2: 'Terceiros' }

    return `
        <div class="fis-painel fis-doc fis-nota" data-doc-fiscal="${escFis(d.id)}">
            <div class="fis-nota-topo ${tom}">
                <div class="fis-nota-titulo">
                    <b>${nfse ? 'NFS-e' : 'NF-e'} ${d.numero ? `nº ${escFis(d.numero)}${d.serie ? ` <small>série ${escFis(d.serie)}</small>` : ''}` : '<small>(sem número)</small>'}</b>
                    <div class="fis-nota-etiquetas">
                        ${etiquetaFis(STATUS_FISCAL, d.status)}
                        ${d.ambiente === 'homologacao' ? etiquetaEst('Homologação', '#d97706') : etiquetaEst('Produção', '#15803d')}
                        ${etiquetaFis(ESTOQUE_FISCAL, d.estoque_status)}
                        ${etiquetaFis(DEVOLUCAO_FISCAL, d.devolucao_tipo)}
                    </div>
                    <small>${escFis(d.natureza_operacao || '')}</small>
                </div>
                <div class="fis-nota-valor">
                    <span>Total da nota</span>
                    <b>${d.valor_total != null ? dinheiro(d.valor_total) : '—'}</b>
                </div>
            </div>

            ${resumoDocumentoFis(d, [
                ['Destinatário', `${escFis(d.participante_nome || '—')} <small>${docFormatadoFis(d.participante_documento)}${d.participante_uf ? ` · ${escFis(d.participante_uf)}` : ''}</small>`],
                ['Empresa', escFis(d.app)],
                // Rateio: cada departamento com o percentual (é assim que os recebimentos foram divididos).
                Array.isArray(entrada.rateio) && entrada.rateio.length > 1
                    ? ['Departamentos', entrada.rateio.map(r => `${escFis(r.departamento)} <small>${Number(r.percentual).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%${r.modo === 'valor' && r.valor ? ` · ${dinheiro(r.valor)}` : ''}</small>`).join(' · ')]
                    : ['Orçamento', escFis(orc || '—')],
                ['Criada', `${dataHoraFis(d.criado_em)} <small>${escFis(d.criado_por || '')}</small>`],
                ['Autorizada', d.emissao ? dataHoraFis(d.emissao) : '']
            ])}

            ${d.chave ? `<div class="fis-chave">Chave <code>${escFis(d.chave)}</code>${d.protocolo ? ` <span>· protocolo <code>${escFis(d.protocolo)}</code></span>` : ''}</div>` : ''}
            ${(d.mensagens || []).length ? `<div class="fis-alerta">${d.mensagens.map(escFis).join('<br>')}</div>` : ''}

            <div class="fis-nota-impostos">${impostos.filter(([, v]) => v).map(([k, v]) => `<div><span>${k}</span><b>${dinheiro(v)}</b></div>`).join('')}</div>

            ${blocoDevolucaoFis(d, devolucoes, origem_devolucao)}

            <div class="fis-acoes-claras fis-nota-acoes">
                ${editavel ? botao('Emitir', `emitirDocumentoFiscal('${escFis(d.id)}')`, true) + botao('Editar', `editarRascunhoFiscal('${escFis(d.id)}')`) : ''}
                ${d.status === 'AUTORIZADA' ? botao(nfse ? 'DANFSe' : 'DANFE', `baixarArquivoFiscal('${escFis(d.id)}', 'danfe')`) + botao('XML', `baixarArquivoFiscal('${escFis(d.id)}', 'xml')`) : ''}
                ${d.status !== 'AUTORIZADA' && (nfse ? entrada.servico_id : entrada.itens) ? botao('Espelho', `espelhoNotaItemFluxo('${escFis(d.id)}')`) : ''}
                ${d.status === 'PROCESSANDO' || d.status === 'AUTORIZADA' ? botao('Atualizar situação', `consultarDocumentoFiscal('${escFis(d.id)}')`) : ''}
                ${contexto?.item?.orcamento_id ? botao('Histórico do Orçamento', `abrirEsquema('${escFis(contexto.item.orcamento_id)}')`) : /^ORC_/.test(orc) ? botao('Histórico do Orçamento', `abrirEsquemaPorContratoFis('${escFis(orc)}')`) : ''}
                ${!editavel && !soConsulta ? botao('Duplicar', `duplicarDocumentoFiscal('${escFis(d.id)}')`) : ''}
                ${!nfse && d.status === 'AUTORIZADA' && !d.devolucao_tipo && !soConsulta
                    ? botao('Registrar devolução', `abrirDevolucaoFis({ id: '${escFis(d.id)}', lado: 'VENDA' })`) : ''}
                <span class="fis-separador"></span>
                ${d.status === 'AUTORIZADA' && !soConsulta ? botao('Cancelar nota', `cancelarDocumentoFiscal('${escFis(d.id)}')`, 'perigo') : ''}
                ${editavel ? botao('Excluir rascunho', `excluirRascunhoFiscal('${escFis(d.id)}')`, 'perigo') : ''}
            </div>

            ${itens.length ? `
                <div class="fis-secao">
                    <div class="fis-secao-topo"><b>Itens</b> <span class="fis-contador">${itens.length}</span></div>
                    <div class="fis-tabela-rolagem"><table class="fis-tabela">
                        <thead><tr><th>#</th><th>Descrição</th><th>NCM</th><th>CFOP</th><th class="fis-num">Qtd</th><th class="fis-num">Unit.</th><th class="fis-num">Total</th><th class="fis-num">ICMS</th><th class="fis-num">PIS+COFINS</th></tr></thead>
                        <tbody>${itens.map(i => `
                            <tr>
                                <td class="fis-num">${i.n_item}</td>
                                <td class="fis-descricao">${escFis(i.descricao)}<small>${escFis(i.codigo || '')}</small></td>
                                <td><small>${escFis(i.ncm || '')}</small></td><td>${escFis(i.cfop || '')}</td>
                                <td class="fis-num">${qtdEst(i.quantidade)} ${escFis(i.unidade || '')}</td>
                                <td class="fis-num">${dinheiro(i.valor_unitario || 0)}</td><td class="fis-num"><b>${dinheiro(i.valor_total || 0)}</b></td>
                                <td class="fis-num">${i.impostos?.icms ? dinheiro(i.impostos.icms) : ''}</td>
                                <td class="fis-num">${i.impostos?.pis || i.impostos?.cofins ? dinheiro((i.impostos.pis || 0) + (i.impostos.cofins || 0)) : ''}</td>
                            </tr>`).join('')}</tbody>
                    </table></div>
                </div>` : ''}

            ${!nfse && (transp || o.volumes) ? `
                <div class="fis-secao">
                    <div class="fis-secao-topo"><b>Transporte</b></div>
                    ${resumoDocumentoFis(d, [
                        ['Frete por conta de', escFis(fretes[o.modalidade_frete ?? 9] || '')],
                        ['Transportadora', transp ? `${escFis(transp.nome || '')} <small>${docFormatadoFis(transp.documento)}</small>` : '—'],
                        ['Volumes', escFis(o.volumes || '—')]
                    ])}
                </div>` : ''}

            ${infos ? `<div class="fis-secao"><div class="fis-secao-topo"><b>Informações complementares</b></div><div class="fis-texto">${escFis(infos)}</div></div>` : ''}
            ${nfse && entrada.dados?.descricao ? `<div class="fis-secao"><div class="fis-secao-topo"><b>Serviço</b></div><div class="fis-texto">${escFis(entrada.dados.descricao).replace(/\n/g, '<br>')}</div>${entrada.dados.rodape ? `<div class="fis-texto fis-dica">${escFis(entrada.dados.rodape).replace(/\n/g, '<br>')}</div>` : ''}</div>` : ''}
            ${movimentos?.length ? `
                <details class="fis-secao"><summary><b>Movimentos de estoque</b> <span class="fis-contador">${movimentos.length}</span></summary>
                    <table class="fis-tabela"><tbody>${movimentos.map(m => linhaMovimentoEst(m, { comItem: true, acoes: false })).join('')}</tbody></table>
                </details>` : ''}
            ${historicoFiscal(d)}
            ${contexto && typeof blocoItemFluxoHtml === 'function' ? blocoItemFluxoHtml(contexto) : ''}
        </div>`
}

// Histórico do Orçamento a partir do código ORC da nota (o histórico abre pelo id do orçamento).
async function abrirEsquemaPorContratoFis(contrato) {
    try {
        const { resultados } = await pesquisarDB({ base: 'vw_fluxo_itens', filtros: { contrato: { op: '=', value: contrato } }, limite: 1 })
        const orcamentoId = resultados?.[0]?.orcamento_id
        if (!orcamentoId) return popup({ mensagem: `Orçamento ${escFis(contrato)} não encontrado.` })
        abrirEsquema(orcamentoId)
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function editarRascunhoFiscal(id) {
    const { documento } = await apiFiscal('documento', { id })
    const anterior = document.querySelector(`[data-doc-fiscal="${CSS.escape(id)}"]`)?.closest('.popup')?.id
    if (anterior) removerPopup(anterior)
    const entrada = documento.payload?.entrada || {}
    if (entrada.devolucao) return abrirDevolucaoFis({ ...origemDaDevolucaoFis(documento), inicial: { ...entrada, id } })
    if (documento.modelo === 'NFSE') formularioEmissaoNFSe({ ...entrada, id })
    else formularioEmissaoNFe({ ...entrada, id })
}

async function duplicarDocumentoFiscal(id) {
    const { documento } = await apiFiscal('documento', { id })
    const entrada = { ...(documento.payload?.entrada || {}) }
    delete entrada.id
    if (entrada.devolucao) return abrirDevolucaoFis({ ...origemDaDevolucaoFis(documento), inicial: entrada })
    if (documento.modelo === 'NFSE') formularioEmissaoNFSe(entrada)
    else formularioEmissaoNFe(entrada)
}

// Nota emitida fora do kanban (01/12/2026): cartões de requisição abertos do mesmo destinatário/ORC (lojas de um
// pedido em lote, remessas) só andam se a nota for ligada a eles. Pergunta de qual é; null = cancelou a emissão.
function escolherCartaoNotaFis(cartoes, d) {
    return new Promise(resolve => {
        const chave = crypto.randomUUID()
        const linha = (c, i) => `
            <label style="display: flex; gap: 0.6rem; align-items: flex-start; padding: 0.5rem 0.6rem; border: 1px solid #ddd; border-radius: 6px; cursor: pointer;">
                <input type="radio" name="cartao-${chave}" value="${escFis(c.id)}" ${i === 0 && cartoes.length === 1 ? 'checked' : ''} style="margin-top: 0.2rem;">
                <span style="display: flex; flex-direction: column; gap: 0.1rem;">
                    <b>${escFis(c.contrato || 'Sem orçamento')} · ${escFis(c.cliente || 'Cliente não informado')}</b>
                    <small>${escFis(c.entrega_cidade || c.cidade || '')}${c.empresa ? ` · ${escFis(c.empresa)}` : ''} · ${c.etapa === 'requisicao' ? 'Requisição' : 'Separado'} · ${dinheiro(c.valor || 0)}</small>
                </span>
            </label>`
        const id = popup({
            titulo: 'De qual cartão é esta nota?', modal: true,
            elemento: `
                <div style="display: flex; flex-direction: column; gap: 0.5rem; padding: 1rem; width: min(34rem, 86vw); text-align: left;">
                    <span>Esta NF-e (${dinheiro(d.valor_total || 0)}, ${escFis(d.participante_nome || '')}) não saiu de um cartão do kanban.
                        Escolha o cartão a que ela pertence: quando for autorizada, ele vai para Faturado.</span>
                    <div style="display: flex; flex-direction: column; gap: 0.4rem; max-height: 50vh; overflow: auto;">
                        ${cartoes.map(linha).join('')}
                        <label style="display: flex; gap: 0.6rem; align-items: center; padding: 0.5rem 0.6rem; border: 1px dashed #ccc; border-radius: 6px; cursor: pointer;">
                            <input type="radio" name="cartao-${chave}" value=""> <span>Nenhum: a nota não é de cartão</span>
                        </label>
                    </div>
                    <small id="aviso-${chave}" style="color: #b91c1c;"></small>
                </div>`,
            botoes: [
                { id: `cancelar-${chave}`, texto: 'Cancelar', img: 'cancel' },
                { id: `confirmar-${chave}`, texto: 'Continuar' }
            ]
        })
        const observador = new MutationObserver(() => { if (!document.getElementById(id)) finalizar(null) })
        function finalizar(valor) {
            observador.disconnect()
            removerPopup(id)
            resolve(valor)
        }
        document.getElementById(`cancelar-${chave}`).addEventListener('click', () => finalizar(null), { once: true })
        document.getElementById(`confirmar-${chave}`).addEventListener('click', () => {
            const marcado = document.querySelector(`input[name="cartao-${chave}"]:checked`)
            if (!marcado) {
                document.getElementById(`aviso-${chave}`).textContent = 'Escolha um cartão ou "Nenhum".'
                return
            }
            finalizar(marcado.value)
        })
        observador.observe(document.body, { childList: true })
    })
}

async function emitirDocumentoFiscal(id) {
    const { documento: d } = await apiFiscal('documento', { id })
    // Fora do kanban: ligar ao cartão da loja/requisição antes de emitir (gcs fluxo-itens/cartoes-para-nota).
    let cartoes = [], escolhido = ''
    try { cartoes = (await apiModuloFiscal('fluxo-itens/cartoes-para-nota', { fiscal_id: id }))?.cartoes || [] } catch (err) { console.error('cartoes-para-nota', err) }
    if (cartoes.length) {
        escolhido = await escolherCartaoNotaFis(cartoes, d)
        if (escolhido == null) return
    }
    const ok = await confirmarPopup({
        titulo: 'Emitir nota',
        mensagem: `${d.modelo === 'NFSE' ? 'NFS-e' : 'NF-e'} da <b>${escFis(d.app)}</b> para <b>${escFis(d.participante_nome)}</b>, ${dinheiro(d.valor_total || 0)}.<br>
            Ambiente: <b>${d.ambiente === 'producao' ? 'PRODUÇÃO (vale como nota fiscal)' : 'homologação (teste, sem valor fiscal)'}</b>`,
        textoConfirmar: 'Emitir'
    })
    if (!ok) return
    try {
        overlayAguarde()
        // Só depois do "Emitir": cancelar a confirmação não mexe no cartão.
        if (escolhido) await apiModuloFiscal('fluxo-itens/ligar-nota', { id: escolhido, fiscal_id: id })
        const r = await apiFiscal('emissao/emitir', { id })
        removerOverlay()
        if (r.avisos?.length) popup({ mensagem: r.avisos.map(escFis).join('<br>') })
        abrirDocumentoFiscal(id)
        if (controles.notasEmitidas) paginacao('notasEmitidas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
        if (controles.notasEmitidas) paginacao('notasEmitidas')
    }
}

async function consultarDocumentoFiscal(id) {
    try {
        overlayAguarde()
        await apiFiscal('emissao/consultar', { id })
        removerOverlay()
        abrirDocumentoFiscal(id)
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function cancelarDocumentoFiscal(id) {
    const justificativa = await pedirTextoPopup({ titulo: 'Cancelar nota', mensagem: 'Justificativa do cancelamento:', minimo: 15, maximo: 255, textoConfirmar: 'Cancelar nota' })
    if (justificativa === null) return
    try {
        overlayAguarde()
        await apiFiscal('emissao/cancelar', { id, justificativa })
        removerOverlay()
        abrirDocumentoFiscal(id)
        if (controles.notasEmitidas) paginacao('notasEmitidas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function excluirRascunhoFiscal(id) {
    const ok = await confirmarPopup({ titulo: 'Excluir rascunho', mensagem: 'O rascunho é apagado.', textoConfirmar: 'Excluir' })
    if (!ok) return
    try {
        await apiFiscal('emissao/excluir', { id })
        const janela = document.querySelector(`[data-doc-fiscal="${CSS.escape(id)}"]`)?.closest('.popup')?.id
        if (janela) removerPopup(janela)
        if (controles.notasEmitidas) paginacao('notasEmitidas')
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ================================================================ EMISSÃO (formulários)

let opcoesEmissaoFiscal = null
async function carregarOpcoesEmissao(forcar = false) {
    if (!opcoesEmissaoFiscal || forcar) opcoesEmissaoFiscal = await apiFiscal('emissao/opcoes')
    return opcoesEmissaoFiscal
}

const campoFis = (rotulo, conteudo, classe = '') => `<label class="fis-campo ${classe}"><span>${rotulo}</span>${conteudo}</label>`
const inputFis = (nome, valor = '', extra = '') => `<input class="fis-input" name="${nome}" value="${escFis(valor)}" ${extra}>`
const opcoesFis = (lista, valor) => lista.map(([v, t]) => `<option value="${escFis(v)}" ${String(v) === String(valor ?? '') ? 'selected' : ''}>${escFis(t)}</option>`).join('')

// Indicador de IE quando o cadastro não diz: "ISENTO" = isento (2); com IE = contribuinte (1, inclusive
// produtor rural com CPF); sem IE (todo CPF comum) = não contribuinte (9). Antes vinha sempre 1 e a nota
// de pessoa física era barrada por "contribuinte sem Inscrição Estadual".
function indicadorPadraoFis(dest = {}) {
    const ie = String(dest.inscricao_estadual || '').trim().toUpperCase()
    if (/^ISENT/.test(ie)) return '2'
    return ie ? '1' : '9'
}

// Endereços do cliente (js/enderecos.js): o destinatário/tomador fica sempre com o endereço fiscal do CNPJ;
// na NF-e, um endereço secundário escolhido vai como "Local de entrega" (d_entrega, grupo G da nota). Até
// 26/11/2026 escolher um secundário trocava o endereço do destinatário e a SEFAZ recusava a IE de outra UF.

function blocoDestinatarioFis(dest = {}, { nfse = false } = {}) {
    return `
        <fieldset class="fis-passo" data-bloco-destinatario data-preenchido="${escFis(soDigFis(dest.documento || ''))}">
            <legend><span class="fis-num-passo">2</span> ${nfse ? 'Tomador' : 'Destinatário'} <small>— digite o CPF/CNPJ: o GCS completa pelo cadastro e pelas notas anteriores</small></legend>
            <div class="fis-grade">
                ${campoFis('CPF / CNPJ', inputFis('d_documento', docFormatadoFis(dest.documento), `inputmode="numeric" onchange="buscarParticipanteFis(this)" ${ATRIBUTOS_SUGESTAO_FIS}`), 'fis-destaque')}
                ${campoFis('Nome / razão social', inputFis('d_nome', dest.nome, `placeholder="Digite para buscar no cadastro…" ${ATRIBUTOS_SUGESTAO_FIS}`), 'fis-largo')}
                ${nfse ? '' : campoFis('Contribuinte do ICMS?', `<select class="fis-input" name="d_indicador_ie" onchange="agendarPreviaFis()">${opcoesFis([['1', '1 · Contribuinte (tem IE)'], ['2', '2 · Isento'], ['9', '9 · Não contribuinte']], dest.indicador_ie || indicadorPadraoFis(dest))}</select>`)}
                ${nfse ? '' : campoFis('Inscrição estadual', inputFis('d_inscricao_estadual', dest.inscricao_estadual))}
                ${campoFis('CEP', inputFis('d_cep', dest.cep, 'inputmode="numeric" maxlength="9"'))}
                ${campoFis('Logradouro', inputFis('d_logradouro', dest.logradouro), 'fis-largo')}
                ${campoFis('Número', inputFis('d_numero', dest.numero))}
                ${campoFis('Complemento', inputFis('d_complemento', dest.complemento))}
                ${campoFis('Bairro', inputFis('d_bairro', dest.bairro))}
                ${campoFis('Município', inputFis('d_municipio', dest.municipio))}
                ${campoFis('UF', inputFis('d_uf', dest.uf, 'maxlength="2" style="text-transform: uppercase" onchange="agendarPreviaFis()"'))}
                ${campoFis('Código IBGE', inputFis('d_codigo_municipio', dest.codigo_municipio, 'inputmode="numeric" maxlength="7"'))}
                ${campoFis('E-mail', inputFis('d_email', dest.email, 'type="email"'))}
                ${campoFis('Telefone', inputFis('d_telefone', dest.telefone, 'inputmode="numeric"'))}
            </div>
            ${nfse ? '' : entregaEnderecoHtml({ campo: 'd_entrega', contexto: 'nota', clienteDe: '[name="d_cliente_id"]', foto: dest.entrega })}
            <input type="hidden" name="d_cliente_id" value="${escFis(dest.cliente_id || '')}">
            <div class="fis-aviso" data-aviso-destinatario></div>
        </fieldset>`
}

// ---------------- sugestões do destinatário/tomador enquanto digita (nome, razão social ou CPF/CNPJ)
// A lista fica no body com posição fixa (os popups rolam e cortariam um menu dentro do formulário).
const ATRIBUTOS_SUGESTAO_FIS = 'autocomplete="off" oninput="sugerirParticipanteFis(this)" onkeydown="teclaSugestaoFis(event, this)" onblur="fecharSugestoesFis()"'
let sugestaoFis = { timer: null, seq: 0, input: null, lista: [], ativo: -1 }

function sugerirParticipanteFis(input) {
    clearTimeout(sugestaoFis.timer)
    const termo = input.value.trim()
    // Apagou o nome ou o CPF/CNPJ: o cliente saiu, então o resto do bloco sai junto.
    if (!termo) {
        fecharSugestoesFis()
        return limparDestinatarioFis(input.closest('.fis-form'))
    }
    // CPF/CNPJ completo segue pelo onchange (buscarParticipanteFis); aqui só o começo do número.
    if (input.name === 'd_documento' && [11, 14].includes(soDigFis(termo).length)) return fecharSugestoesFis()
    if (termo.length < 2 || (input.name === 'd_documento' && soDigFis(termo).length < 3)) return fecharSugestoesFis()
    sugestaoFis.timer = setTimeout(async () => {
        const seq = ++sugestaoFis.seq
        try {
            const { participantes = [] } = await apiFiscal('participante', { texto: termo })
            if (seq !== sugestaoFis.seq || document.activeElement !== input) return
            mostrarSugestoesFis(input, participantes)
        } catch (err) {
            console.error(err)
        }
    }, 250)
}

function mostrarSugestoesFis(input, lista) {
    sugestaoFis = { ...sugestaoFis, input, lista, ativo: -1 }
    let caixa = document.getElementById('fis-sugestoes')
    if (!caixa) {
        caixa = document.createElement('div')
        caixa.id = 'fis-sugestoes'
        caixa.className = 'fis-sugestoes'
        caixa.dataset.flutuante = 'S' // janelas.js: clicar aqui não minimiza a janela
        // mousedown (antes do blur do campo) para o clique valer.
        caixa.addEventListener('mousedown', e => {
            e.preventDefault()
            const item = e.target.closest('[data-indice]')
            if (item) escolherSugestaoFis(Number(item.dataset.indice))
        })
        document.body.appendChild(caixa)
        // Rolou a janela/popup: a lista (fixa) ficaria solta longe do campo.
        window.addEventListener('scroll', e => { if (!caixa.hidden && !caixa.contains(e.target)) fecharSugestoesFis() }, true)
        window.addEventListener('resize', () => fecharSugestoesFis())
    }
    caixa.innerHTML = lista.length
        ? lista.map((p, i) => `
            <div class="fis-sugestao" data-indice="${i}">
                <b>${escFis(p.nome || '')}</b>${p.inativo ? ' <small class="fis-negativo">inativo</small>' : ''}
                <small>${[docFormatadoFis(p.documento), p.fantasia, p.cidade].filter(Boolean).map(escFis).join(' · ')}</small>
            </div>`).join('')
        : '<div class="fis-sugestao-vazia">Nada encontrado no cadastro nem em notas anteriores.</div>'
    const r = input.getBoundingClientRect()
    const largura = Math.max(r.width, 360)
    caixa.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - largura - 4))}px`
    caixa.style.width = `${largura}px`
    const embaixo = window.innerHeight - r.bottom
    if (embaixo < 240 && r.top > embaixo) {
        caixa.style.top = ''
        caixa.style.bottom = `${window.innerHeight - r.top + 2}px`
    } else {
        caixa.style.bottom = ''
        caixa.style.top = `${r.bottom + 2}px`
    }
    caixa.hidden = false
}

function fecharSugestoesFis() {
    clearTimeout(sugestaoFis.timer)
    sugestaoFis.seq++
    const caixa = document.getElementById('fis-sugestoes')
    if (caixa) caixa.hidden = true
    sugestaoFis.lista = []
    sugestaoFis.ativo = -1
}

function teclaSugestaoFis(e, input) {
    const caixa = document.getElementById('fis-sugestoes')
    const aberta = caixa && !caixa.hidden && sugestaoFis.input === input && sugestaoFis.lista.length
    if (!aberta) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = sugestaoFis.lista.length
        sugestaoFis.ativo = (sugestaoFis.ativo + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
        caixa.querySelectorAll('.fis-sugestao').forEach((el, i) => el.classList.toggle('ativa', i === sugestaoFis.ativo))
        caixa.querySelector('.fis-sugestao.ativa')?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && sugestaoFis.ativo >= 0) {
        e.preventDefault()
        escolherSugestaoFis(sugestaoFis.ativo)
    } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        fecharSugestoesFis()
    }
}

// Escolhido: grava o CPF/CNPJ e completa o resto como se tivesse digitado o documento.
function escolherSugestaoFis(indice) {
    const p = sugestaoFis.lista[indice]
    const input = sugestaoFis.input
    fecharSugestoesFis()
    if (!p || !input) return
    const form = input.closest('.fis-form')
    const doc = form?.querySelector('[name="d_documento"]')
    const nome = form?.querySelector('[name="d_nome"]')
    if (!doc) return
    if (nome) nome.value = p.nome || ''
    const clienteId = form.querySelector('[name="d_cliente_id"]')
    if (clienteId) clienteId.value = ''
    doc.value = docFormatadoFis(p.documento)
    buscarParticipanteFis(doc)
}

function lerDestinatarioFis(form) {
    const v = n => form.querySelector(`[name="d_${n}"]`)?.value?.trim() ?? ''
    return {
        documento: soDigFis(v('documento')), nome: v('nome'), indicador_ie: v('indicador_ie') || undefined,
        inscricao_estadual: v('inscricao_estadual'), cep: soDigFis(v('cep')), logradouro: v('logradouro'), numero: v('numero'),
        complemento: v('complemento'), bairro: v('bairro'), municipio: v('municipio'), uf: v('uf').toUpperCase(),
        codigo_municipio: soDigFis(v('codigo_municipio')), email: v('email'), telefone: soDigFis(v('telefone')),
        cliente_id: v('cliente_id') || undefined,
        entrega: (() => { try { return v('entrega') ? JSON.parse(v('entrega')) : undefined } catch { return undefined } })()
    }
}

// Esvazia o bloco Destinatário/Tomador (menos os campos em "manter") e volta o indicador de IE ao padrão.
function limparDestinatarioFis(form, manter = []) {
    if (!form) return
    form.querySelectorAll('[name^="d_"]').forEach(campo => {
        if (manter.includes(campo.name.slice(2))) return
        if (campo.name === 'd_indicador_ie') campo.value = '9'
        else campo.value = ''
    })
    const aviso = form.querySelector('[data-aviso-destinatario]')
    if (aviso) aviso.innerHTML = ''
    const bloco = form.querySelector('[data-bloco-destinatario]')
    if (bloco) bloco.dataset.preenchido = ''
    renderEntregaEndereco(form.querySelector('[data-end-entrega]'))
    agendarPreviaFis()
}

async function buscarParticipanteFis(input) {
    const form = input.closest('.fis-form')
    const doc = soDigFis(input.value)
    const aviso = form.querySelector('[data-aviso-destinatario]')
    if (!(doc.length === 11 || doc.length === 14)) {
        aviso.innerHTML = doc ? '<span class="fis-negativo">CPF/CNPJ incompleto</span>' : ''
        return
    }
    aviso.innerHTML = '<small>Buscando…</small>'
    try {
        const { participante: p } = await apiFiscal('participante', { documento: doc })
        input.value = docFormatadoFis(doc)
        // Os dados do cliente anterior não podem ficar misturados com os do novo documento.
        // Sem cadastro, o nome digitado fica se não veio do cliente anterior.
        const bloco = form.querySelector('[data-bloco-destinatario]')
        const anterior = bloco?.dataset.preenchido
        if (anterior && anterior !== doc) limparDestinatarioFis(form, ['documento'])
        else if (p?.fonte) limparDestinatarioFis(form, ['documento', 'nome'])
        if (!p?.fonte) {
            aviso.innerHTML = '<small>Não encontrado no cadastro nem em notas anteriores: preencha os dados.</small>'
            return
        }
        for (const [k, v] of Object.entries(p)) {
            const campo = form.querySelector(`[name="d_${k}"]`)
            if (campo && v != null && v !== '' && k !== 'documento') campo.value = k === 'indicador_ie' ? String(v) : v
        }
        // Sem indicador no cadastro: pelo IE (com IE = 1, ISENTO = 2, sem IE = 9).
        const indicador = form.querySelector('[name="d_indicador_ie"]')
        if (indicador && !p.indicador_ie) indicador.value = indicadorPadraoFis({ ...p, documento: doc })
        if (bloco) bloco.dataset.preenchido = doc
        renderEntregaEndereco(form.querySelector('[data-end-entrega]'))
        aviso.innerHTML = `<small class="fis-positivo">Dados ${p.fonte === 'fiscal' ? 'de notas anteriores' : 'do cadastro de clientes'}: confira.</small>`
        agendarPreviaFis()
    } catch (err) {
        aviso.innerHTML = `<span class="fis-negativo">${escFis(err.message)}</span>`
    }
}

// ---------------------------------------------------------------- NF-e

// Um formulário de NF-e por vez: o código lê [data-form-nfe] / [data-itens-nfe] da página e um
// segundo aberto misturaria os itens. Se já existe um (mesmo minimizado), ele volta para a frente.
let abrindoEmissaoNFe = false
async function formularioEmissaoNFe(inicial = {}) {
    const aberto = document.querySelector('[data-form-nfe]')
    if (aberto) return trazerJanelaParaFrente(aberto)
    if (abrindoEmissaoNFe) return
    abrindoEmissaoNFe = true
    let op
    try {
        overlayAguarde()
        op = await carregarOpcoesEmissao()
        removerOverlay()
    } catch (err) {
        removerOverlay()
        return popup({ mensagem: mensagemErroEst(err) })
    } finally {
        abrindoEmissaoNFe = false
    }
    const empresas = op.empresas.filter(e => e.emite_nfe)
    const app = inicial.app || empresas.find(e => e.app === 'AC')?.app || empresas[0]?.app
    const o = inicial.opcoes || {}
    // Kanban: "previa" = clique no cartão em Requisição (só olhar, o cartão não anda);
    // "logistica" = separação feita pelo acesso log (só transportadora e volumes ficam abertos).
    const trava = inicial.fluxo_item ? (inicial.previa ? 'previa' : soConsultaFis() ? 'logistica' : '') : ''
    const avisoTrava = {
        previa: 'Prévia da separação: nada é salvo e o cartão continua em Requisição. Para separar, arraste o cartão para Separado.',
        logistica: 'Informe o frete, a transportadora e os volumes. Os dados da nota e os tributários ficam com o faturamento.'
    }[trava]
    const elemento = `
        <div class="fis-form fis-form-emissao" data-form-nfe data-id="${escFis(inicial.id || '')}" data-fluxo-item="${escFis(inicial.fluxo_item || '')}" data-trava="${trava}" oninput="agendarPreviaFis()" onchange="agendarPreviaFis()">
            ${avisoTrava ? `<div class="fis-aviso fis-aviso-trava">${escFis(avisoTrava)}</div>` : ''}
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">1</span> Empresa e operação</legend>
                <div class="fis-grade">
                    ${campoFis('Empresa', `<select class="fis-input" name="app" onchange="trocarEmpresaNFe(this)">${opcoesFis(empresas.map(e => [e.app, `${e.app} · ${e.razao_social}`]), app)}</select>`, 'fis-largo')}
                    ${campoFis('Operação', comAjustePerfilFis(`<select class="fis-input" name="operacao_id" onchange="mostrarPrazoRetornoNFe(this)"></select>`, 'operacao'), 'fis-largo')}
                </div>
                <div class="fis-aviso" data-aviso-empresa></div>
            </fieldset>
            ${blocoDestinatarioFis(inicial.destinatario)}
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">3</span> Itens <small>— do cadastro do GCS (NCM e origem vêm do item)</small></legend>
                <div class="fis-tabela-rolagem">
                    <table class="fis-tabela fis-itens-emissao">
                        <thead><tr><th>Cód.</th><th>Item</th><th>NCM</th><th>Origem</th><th>Un.</th><th>Qtd</th><th>Valor unit.</th><th>Desconto</th><th>Total</th><th></th></tr></thead>
                        <tbody data-itens-nfe></tbody>
                    </table>
                </div>
                <button type="button" class="fis-mini" onclick="adicionarItemNFe()">+ Item</button>
            </fieldset>
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">4</span> Transporte <small>— ${inicial.fluxo_item ? 'transportadora e volumes obrigatórios na separação' : 'o valor do frete fica para o envio (Logística)'}</small></legend>
                <div class="fis-grade">
                    ${campoFis('Frete por conta de', `<select class="fis-input" name="modalidade_frete">${opcoesFis([['9', 'Sem frete'], ['0', 'Emitente (CIF)'], ['1', 'Destinatário (FOB)'], ['2', 'Terceiros']], o.modalidade_frete ?? (inicial.fluxo_item ? '0' : '9'))}</select>`)}
                    ${campoFis(`Transportadora${inicial.fluxo_item ? ' *' : ''}`, `<select class="fis-input" name="transportadora" onchange="trocarTransportadoraNFe(this)">
                        <option value="">Selecione</option>
                        <option value="SEM_TRANSPORTE" ${o.sem_transporte ? 'selected' : ''}>SEM TRANSPORTE</option>
                        ${(op.transportadoras || []).map(t => `<option value="${escFis(t.id)}" ${String(o.transportador?.id || '') === String(t.id) ? 'selected' : ''}>${escFis(t.razao_social || t.nome)}${t.cnpj ? ` · ${escFis(docFormatadoFis(t.cnpj))}` : ''}</option>`).join('')}
                    </select>`, 'fis-largo')}
                    ${campoFis(`Volumes${inicial.fluxo_item ? ' *' : ''}`, inputFis('volumes', o.volumes || '', 'type="number" min="1" step="1" inputmode="numeric"'))}
                </div>
            </fieldset>
            ${blocoPagamentoFis(5, o.pagamento || inicial.pagamento || {})}
            ${blocoRateioFis(6, rateioInicialFis(inicial))}
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">7</span> Complementos</legend>
                <div class="fis-grade">
                    ${campoFis('Consumidor final', `<select class="fis-input" name="consumidor_final">${opcoesFis([['', 'Automático (pela IE)'], ['1', 'Sim'], ['0', 'Não']], o.consumidor_final ?? '')}</select>`)}
                    ${inicial.fluxo_item
                        // Separação (kanban): o orçamento da nota é o do pedido que originou o item (liga a nota ao
                        // ORC). Os Departamentos (passo 6) já nascem com ele em 100% e podem ser rateados.
                        ? campoFis('Orçamento <small>(origem do pedido)</small>', inputFis('orcamento', inicial.orcamento, 'readonly title="Fixo: orçamento do pedido de origem"'))
                        : ''}
                    ${campoFis('Nº do pedido do cliente',
                        inputFis('numero_pedido', o.numero_pedido ?? inicial.numero_pedido ?? '',
                            `maxlength="60" placeholder="${escFis(inicial.situacao_pedido ? `${inicial.situacao_pedido}: informe o número, se houver` : 'Se houver')}"`))}
                    <span data-prazo-retorno style="display: none">
                        ${campoFis('Prazo de retorno <small>(fim do contrato; controle em Remessas a retornar)</small>', inputFis('prazo_retorno', o.prazo_retorno || '', 'type="date"'))}
                    </span>
                </div>
                ${campoFis('Chave(s) da NF-e referenciada <small>(retorno, devolução; uma por linha)</small>', `<textarea class="fis-input" name="referenciadas" rows="2">${escFis((o.referenciadas || []).join('\n'))}</textarea>`)}
                ${campoFis('Informações complementares', `<textarea class="fis-input" name="informacoes_complementares" rows="2">${escFis(o.informacoes_complementares || '')}</textarea>`)}
            </fieldset>
            <div class="fis-previa" data-previa></div>
        </div>`
    popup({
        titulo: trava === 'previa' ? 'Prévia da separação' : inicial.fluxo_item ? 'Separar: dados da NF-e' : inicial.id ? 'Editar NF-e' : 'Emitir NF-e',
        linhas: [{ elemento }],
        conteudoRodape: '<div class="fis-rodape-nfe" data-rodape-total-nfe></div>',
        // Aberta pelo kanban (Requisição → Separado): só salva; a emissão é o arraste para Faturado.
        botoes: trava === 'previa'
            ? [{ texto: 'Espelho', img: 'pdf', funcao: 'espelhoEmissaoFis(this)' }]
            : inicial.fluxo_item
            ? [
                { texto: 'Espelho', img: 'pdf', funcao: 'espelhoEmissaoFis(this)' },
                { texto: 'Salvar', img: 'salvo', funcao: 'salvarEmissaoFis(false, this)' }
            ]
            : [
                { texto: 'Espelho', img: 'pdf', funcao: 'espelhoEmissaoFis(this)' },
                { texto: 'Salvar rascunho', img: 'salvo', funcao: 'salvarEmissaoFis(false, this)' },
                { texto: 'Emitir', img: 'concluido', funcao: 'salvarEmissaoFis(true, this)' }
            ]
    })
    const form = document.querySelector('[data-form-nfe]')
    totalRateioFis = null
    somarRateioFis(form)
    trocarEmpresaNFe(form.querySelector('[name="app"]'), inicial.operacao_id)
    for (const item of inicial.itens?.length ? inicial.itens : [{}]) adicionarItemNFe(item)
    previaPagamentoFis(form.querySelector('[name="pag_forma"]'))
    if (trava) travarFormNFe(form, trava === 'logistica' ? ['modalidade_frete', 'transportadora', 'volumes'] : [])
    // Logística vê só o passo 4 (Transporte); os demais continuam no formulário (travados) para salvar.
    if (trava === 'logistica')
        form.querySelectorAll('.fis-passo, [data-previa]').forEach(el => {
            if (!el.querySelector('[name="transportadora"]')) el.style.display = 'none'
        })
    agendarPreviaFis()
}

// Separação "SEM TRANSPORTE": a nota sai sem transportadora e com frete "Sem frete" (9).
// Voltando para uma transportadora, o frete não pode ficar em "Sem frete": volta para Emitente (CIF).
function trocarTransportadoraNFe(select) {
    const frete = select.form?.querySelector('[name="modalidade_frete"]') || select.closest('[data-form-nfe]')?.querySelector('[name="modalidade_frete"]')
    if (!frete) return
    if (select.value === 'SEM_TRANSPORTE') frete.value = '9'
    else if (select.value && frete.value === '9') frete.value = '0'
    agendarPreviaFis()
}

// Trava o formulário: campos só leitura (menos os liberados) e sem os botões de incluir/remover.
// O servidor confere de novo (gcs: /fluxo-itens/logistica usa só transportadora e volumes da tela).
function travarFormNFe(form, liberados = []) {
    form.querySelectorAll('input:not([type="hidden"]), select, textarea').forEach(el => {
        if (!liberados.includes(el.name)) el.disabled = true
    })
    form.querySelectorAll('button').forEach(b => { b.style.display = 'none' })
}

// ---------------------------------------------------------------- ajustar o perfil sem sair da nota
// Botão "Ajustar" ao lado de Operação (NF-e/devolução) e Serviço (NFS-e), só para quem tem a Configuração
// fiscal (o servidor confere de novo no config/salvar). Abre o mesmo formulário da Configuração, com o aviso
// de que muda o PERFIL: vale para todas as notas daqui em diante. A nota aberta já sai com o ajuste porque a
// prévia e a emissão recalculam pelo cadastro do momento (emitirDocumento → salvarRascunho no servidor).
function comAjustePerfilFis(select, tipo) {
    if (typeof pode !== 'function' || !pode('fiscal.config')) return select
    const titulo = tipo === 'servico' ? 'Ajustar a configuração fiscal deste serviço' : 'Ajustar a configuração fiscal desta operação'
    return `<div class="fis-com-ajuste">${select}<button type="button" class="fis-mini" title="${titulo} (vale para as próximas notas também)" onclick="ajustarPerfilDaNotaFis(this, '${tipo}')">Ajustar</button></div>`
}

function avisoPerfilDaNotaFis(nome) {
    return `<div class="fis-alerta fis-alerta-perfil">⚠️ <b>Esta é a configuração do perfil, não só desta nota.</b>
        O que você salvar vale para <b>todas as notas emitidas com “${escFis(nome || 'este perfil')}” daqui em diante</b>, por qualquer pessoa.
        As notas já emitidas não mudam. A nota aberta já sai com o ajuste.</div>`
}

async function ajustarPerfilDaNotaFis(botao, tipo) {
    const form = botao.closest('.fis-form')
    const id = form?.querySelector(`[name="${tipo === 'servico' ? 'servico_id' : 'operacao_id'}"]`)?.value
    if (!id) return popup({ mensagem: tipo === 'servico' ? 'Escolha o serviço primeiro.' : 'Escolha a operação primeiro.' })
    overlayAguarde()
    try {
        estadoConfigFis.dados = await apiFiscal('config')
        removerOverlay()
    } catch (err) {
        removerOverlay()
        return popup({ mensagem: mensagemErroEst(err) })
    }
    if (tipo === 'servico') formularioServicoFiscal(id, true)
    else formularioOperacaoFiscal(id, true)
}

// Depois de salvar o perfil pela nota: recarrega as opções e refaz a nota aberta com o perfil novo.
async function voltarParaNotaFis(tipo, anterior) {
    const form = formEmissaoAberto()
    await carregarOpcoesEmissao(true).catch(() => null)
    if (!form || !opcoesEmissaoFiscal) return
    if (tipo === 'servico') {
        const select = form.querySelector('[name="servico_id"]')
        const novo = opcoesEmissaoFiscal.servicos.find(s => s.id === select?.value)
        if (!select || !novo) return agendarPreviaFis()
        const chave = s => JSON.stringify([Number(s?.aliquota_iss), !!s?.iss_retido, s?.retencoes || {}])
        // Retenções mudaram no perfil: a nota passa a seguir o padrão novo; senão mantém o que a pessoa marcou.
        const dados = chave(anterior) !== chave(novo) ? {} : {
            iss_retido: !!form.querySelector('[name="iss_retido"]')?.checked,
            retencoes: Object.fromEntries(['pis', 'cofins', 'csll', 'ir', 'inss']
                .map(t => [t, form.querySelector(`[name="reter_${t}"]`)?.checked]).filter(([, x]) => x !== undefined))
        }
        trocarEmpresaNFSe(form.querySelector('[name="app"]'), select.value, dados)
    } else {
        const select = form.querySelector('[name="operacao_id"]')
        const o = opcoesEmissaoFiscal.operacoes.find(x => x.id === select?.value)
        const opcao = select?.selectedOptions?.[0]
        if (o && opcao) opcao.textContent = `${o.descricao} (${o.cfop_interno}/${o.cfop_interestadual})`
    }
    agendarPreviaFis()
    popup({ mensagem: 'Perfil salvo. A prévia da nota foi refeita com a configuração nova.', imagem: 'imagens/concluido.png', tempo: 3 })
}

function trocarEmpresaNFe(select, operacaoInicial) {
    const form = select.closest('.fis-form')
    const app = select.value
    const op = opcoesEmissaoFiscal
    const empresa = op.empresas.find(e => e.app === app)
    const lista = op.operacoes.filter(o => o.app === app && Number(o.finalidade) !== 4)
    const atual = operacaoInicial || form.querySelector('[name="operacao_id"]').value?.replace(/^[A-Z]+_/, `${app}_`)
    form.querySelector('[name="operacao_id"]').innerHTML = opcoesFis(lista.map(o => [o.id, `${o.descricao} (${o.cfop_interno}/${o.cfop_interestadual})`]), lista.some(o => o.id === atual) ? atual : lista[0]?.id)
    form.querySelector('[data-aviso-empresa]').innerHTML = avisoEmpresaFis(empresa)
    mostrarPrazoRetornoNFe(form.querySelector('[name="operacao_id"]'))
}

// Remessa em comodato/locação: o prazo de retorno é o do contrato (demonstração e conserto têm o legal,
// 60 e 180 dias, calculado no servidor). Vai em opcoes.prazo_retorno e alimenta Remessas a retornar.
function mostrarPrazoRetornoNFe(select) {
    const form = select?.closest('.fis-form') || select?.closest('[data-form-nfe]')
    const caixa = form?.querySelector('[data-prazo-retorno]')
    if (!caixa) return
    const op = (opcoesEmissaoFiscal?.operacoes || []).find(o => o.id === select.value)
    caixa.style.display = op?.codigo === 'REMESSA_COMODATO' ? '' : 'none'
}

function avisoEmpresaFis(empresa) {
    if (!empresa) return ''
    return `${empresa.ambiente === 'producao' ? etiquetaEst('PRODUÇÃO', '#b91c1c') : etiquetaEst('Homologação (teste)', '#d97706')}
        ${empresa.crt === 1 ? etiquetaEst('Simples Nacional', '#7c3aed') : etiquetaEst('Regime normal', '#2563eb')}
        ${empresa.focus ? '' : '<small class="fis-pendente">Sem token da Focus: salva como rascunho, emissão fica para depois.</small>'}`
}

let sequenciaItemFis = 0
function adicionarItemNFe(item = {}) {
    const corpo = document.querySelector('[data-itens-nfe]')
    if (!corpo) return
    const n = ++sequenciaItemFis
    const tr = document.createElement('tr')
    tr.dataset.linha = n
    // Código numa coluna própria (antes ficava embaixo da descrição e desalinhava as linhas);
    // saldo e "sem NCM" ficam na dica do código.
    tr.innerHTML = `
        <td class="fis-item-cod" data-item-info>${item.item_id ? botaoFichaItem(item.item_id) + escFis(item.codigo || item.item_id) : ''}</td>
        <td class="fis-item-cel">
            <input type="hidden" name="item_id" value="${escFis(item.item_id || '')}">
            <input type="hidden" name="codigo" value="${escFis(item.codigo || '')}">
            <input class="fis-input" name="descricao" value="${escFis(item.descricao || '')}" placeholder="Buscar item do cadastro…" autocomplete="off"
                data-escolhida="${item.item_id ? escFis(item.descricao || '') : ''}" title="Só itens do cadastro: digite e tecle Enter para buscar"
                oninput="marcarPendenteFis(this)" onkeydown="if (event.key === 'Enter') { event.preventDefault(); buscarItemEmissaoFis(this) }"
                onchange="if (this.value.trim() !== this.dataset.escolhida) buscarItemEmissaoFis(this)" onblur="voltarEscolhidoFis(this)">
        </td>
        <td><input class="fis-input fis-curto" name="ncm" value="${escFis(item.ncm || '')}" maxlength="10" autocomplete="off" placeholder="Buscar…"
                data-escolhida="${escFis(item.ncm || '')}" title="Só NCM da tabela oficial: digite o código ou parte da descrição e tecle Enter"
                oninput="marcarPendenteFis(this)" onkeydown="if (event.key === 'Enter') { event.preventDefault(); buscarNcmEmissaoFis(this) }"
                onchange="if (this.value.trim() !== this.dataset.escolhida) buscarNcmEmissaoFis(this)" onblur="voltarEscolhidoFis(this)"></td>
        <td><select class="fis-input fis-curto" name="origem">${opcoesFis(Object.entries(ORIGENS_MERCADORIA), item.origem ?? '0')}</select></td>
        <td><input class="fis-input fis-curto" name="unidade" value="${escFis(item.unidade || 'UN')}" readonly tabindex="-1" title="Unidade do cadastro do item"></td>
        <td><input class="fis-input fis-curto" name="quantidade" type="number" min="0" step="any" value="${escFis(item.quantidade || 1)}"></td>
        <td><input class="fis-input fis-curto" name="valor_unitario" type="number" min="0" step="0.0001" value="${escFis(item.valor_unitario || '')}"></td>
        <td><input class="fis-input fis-curto" name="desconto" type="number" min="0" step="0.01" value="${escFis(item.desconto || '')}"></td>
        <td class="fis-num" data-total-item></td>
        <td><button type="button" class="fis-remover-linha" title="Remover" aria-label="Remover" onclick="this.closest('tr').remove(); agendarPreviaFis()">${iconeLixeiraFis}</button></td>`
    corpo.appendChild(tr)
}

// Descrição e NCM da linha só valem escolhidos na busca (cadastro / tabela oficial). Digitar só serve para
// pesquisar: o texto fica marcado enquanto não for escolhido e, ao sair do campo, volta ao que estava escolhido.
function marcarPendenteFis(input) {
    input.classList.toggle('fis-pendente-busca', input.value.trim() !== (input.dataset.escolhida || ''))
}

function voltarEscolhidoFis(input) {
    if (input.value.trim() === (input.dataset.escolhida || '')) return
    input.value = input.dataset.escolhida || ''
    input.classList.remove('fis-pendente-busca')
}

// NCM: janela de escolha só com a tabela oficial (8 dígitos vigentes), por código ou descrição.
let ncmsBuscadosEmissaoFis = []

function cartoesNcmEmissaoFis(ncms, linha, termo) {
    if (!ncms.length) return `<div class="fis-escolha-vazio">Nenhum NCM vigente para <b>${escFis(termo)}</b>.<br><small>Tente o começo do código (ex.: 8517) ou outra palavra.</small></div>`
    return ncms.map((n, i) => `
        <button type="button" class="fis-escolha-item${i === 0 ? ' ativo' : ''}" data-indice="${i}"
            onclick="usarNcmEmissaoFis('${linha}', ${i}, this)" onmouseenter="marcarEscolhaItemFis(this)">
            <span class="fis-escolha-cod">${escFis(n.formatado || n.codigo)}</span>
            <span class="fis-escolha-texto">
                <b>${escFis(String(n.descricao || '').replace(/^[-\s]+/, ''))}</b>
                ${n.posicao ? `<small>${escFis(n.posicao.length > 140 ? n.posicao.slice(0, 140) + '…' : n.posicao)}</small>` : ''}
            </span>
            <span class="fis-escolha-usar">Usar →</span>
        </button>`).join('')
}

async function pesquisarEscolhaNcmFis(input) {
    const caixa = input.closest('[data-escolher-ncm]')
    const termo = input.value.trim()
    if (!caixa || termo.length < 2) return
    const lista = caixa.querySelector('[data-escolha-lista]')
    lista.classList.add('carregando')
    try {
        const { ncms } = await apiFiscal('ncm', { texto: termo, limite: 30 })
        ncmsBuscadosEmissaoFis = ncms
        lista.innerHTML = cartoesNcmEmissaoFis(ncms, caixa.dataset.escolherNcm, termo)
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    } finally {
        lista.classList.remove('carregando')
    }
}

function teclaEscolhaNcmFis(event, input) {
    const lista = input.closest('[data-escolher-ncm]')?.querySelector('[data-escolha-lista]')
    if (!lista) return
    const cartoes = [...lista.querySelectorAll('.fis-escolha-item')]
    const atual = cartoes.findIndex(b => b.classList.contains('ativo'))
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (!cartoes.length) return
        const prox = cartoes[Math.max(0, Math.min(cartoes.length - 1, atual + (event.key === 'ArrowDown' ? 1 : -1)))]
        marcarEscolhaItemFis(prox)
        prox.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter') {
        event.preventDefault()
        if (input.value.trim() !== input.dataset.ultimo) {
            input.dataset.ultimo = input.value.trim()
            pesquisarEscolhaNcmFis(input)
        } else if (atual >= 0) cartoes[atual].click()
    }
}

async function buscarNcmEmissaoFis(input) {
    const termo = input.value.trim()
    if (termo.length < 2) return
    const linha = soDigFis(input.closest('tr').dataset.linha)
    const aberta = document.querySelector(`[data-escolher-ncm="${linha}"]`)
    if (input.dataset.buscando || aberta) {
        aberta?.querySelector('.fis-escolha-busca input')?.focus()
        return
    }
    input.dataset.buscando = '1'
    try {
        const { ncms } = await apiFiscal('ncm', { texto: termo, limite: 30 })
        ncmsBuscadosEmissaoFis = ncms
        popup({
            titulo: 'Escolher NCM',
            elemento: `
                <div class="fis-escolha" data-escolher-ncm="${linha}">
                    <div class="fis-escolha-busca">
                        <input class="fis-input" value="${escFis(termo)}" data-ultimo="${escFis(termo)}" placeholder="Código (ex.: 8517) ou descrição…"
                            autocomplete="off" onkeydown="teclaEscolhaNcmFis(event, this)">
                    </div>
                    <div class="fis-escolha-lista" data-escolha-lista>${cartoesNcmEmissaoFis(ncms, linha, termo)}</div>
                    <div class="fis-escolha-dica"><kbd>↑</kbd><kbd>↓</kbd> escolher · <kbd>Enter</kbd> usar ou buscar de novo · só a tabela oficial vigente</div>
                </div>`
        })
        const campo = [...document.querySelectorAll(`[data-escolher-ncm="${linha}"] .fis-escolha-busca input`)].pop()
        campo?.focus()
        campo?.select()
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    } finally {
        delete input.dataset.buscando
    }
}

function usarNcmEmissaoFis(linha, indice, botao) {
    const n = ncmsBuscadosEmissaoFis[indice]
    removerPopup(botao.closest('.popup')?.id)
    if (!n) return
    const campo = document.querySelector(`[data-itens-nfe] tr[data-linha="${CSS.escape(linha)}"] [name="ncm"]`)
    if (!campo) return
    campo.value = n.formatado || n.codigo
    campo.dataset.escolhida = campo.value
    campo.classList.remove('fis-pendente-busca')
    agendarPreviaFis()
}

// Última lista de itens buscados na emissão (o botão "Usar" aponta pelo índice).
let itensBuscadosEmissaoFis = []

// Janela "Escolher item": busca no topo (refaz a pesquisa sem fechar), cartões clicáveis com
// código, descrição, fabricante/modelo, NCM e saldo; ↑/↓ escolhem e Enter usa o item marcado.
function cartoesItensEmissaoFis(itens, linha, termo) {
    if (!itens.length) return `<div class="fis-escolha-vazio">Nada encontrado para <b>${escFis(termo)}</b>.<br><small>Tente outra parte do nome, o código ou o modelo.</small></div>`
    return itens.map((c, i) => {
        const extra = [c.fabricante, c.modelo].filter(Boolean).map(escFis).join(' · ')
        const saldo = c.saldo != null ? Number(c.saldo) : null
        return `
            <button type="button" class="fis-escolha-item${i === 0 ? ' ativo' : ''}" data-indice="${i}"
                onclick="usarItemEmissaoFis('${linha}', ${i}, this)" onmouseenter="marcarEscolhaItemFis(this)">
                <span class="fis-escolha-cod">${escFis(c.codigo || '—')}</span>
                <span class="fis-escolha-texto">
                    <b>${escFis(c.descricao)}</b>
                    ${extra ? `<small>${extra}</small>` : ''}
                </span>
                <span class="fis-escolha-dados">
                    ${c.ncm ? `<span class="fis-escolha-ncm" title="NCM">NCM ${escFis(c.ncm)}</span>` : '<span class="fis-escolha-ncm sem" title="Item sem NCM no cadastro">sem NCM</span>'}
                    ${saldo != null ? `<span class="fis-escolha-saldo${saldo > 0 ? ' tem' : ''}" title="Saldo em estoque">${qtdEst(saldo)} ${escFis(c.unidade || 'UN')}</span>` : ''}
                </span>
                <span class="fis-escolha-usar">Usar →</span>
            </button>`
    }).join('')
}

function marcarEscolhaItemFis(el) {
    el.parentElement.querySelectorAll('.fis-escolha-item.ativo').forEach(b => b.classList.remove('ativo'))
    el.classList.add('ativo')
}

// Empresa da nota em edição: o saldo da busca é só o dela.
const appEmissaoFis = () => document.querySelector('[data-form-nfe] [name="app"]')?.value || undefined

async function pesquisarEscolhaItemFis(input) {
    const caixa = input.closest('[data-escolher-item]')
    const termo = input.value.trim()
    if (!caixa || termo.length < 2) return
    const lista = caixa.querySelector('[data-escolha-lista]')
    lista.classList.add('carregando')
    try {
        const { itens } = await apiFiscal('itens/sugestoes', { texto: termo, limite: 12, app: appEmissaoFis() })
        itensBuscadosEmissaoFis = itens
        lista.innerHTML = cartoesItensEmissaoFis(itens, caixa.dataset.escolherItem, termo)
        caixa.querySelector('[data-escolha-contagem]').textContent = contagemEscolhaFis(itens.length)
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    } finally {
        lista.classList.remove('carregando')
    }
}

function teclaEscolhaItemFis(event, input) {
    const lista = input.closest('[data-escolher-item]')?.querySelector('[data-escolha-lista]')
    if (!lista) return
    const cartoes = [...lista.querySelectorAll('.fis-escolha-item')]
    const atual = cartoes.findIndex(b => b.classList.contains('ativo'))
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (!cartoes.length) return
        const prox = cartoes[Math.max(0, Math.min(cartoes.length - 1, atual + (event.key === 'ArrowDown' ? 1 : -1)))]
        marcarEscolhaItemFis(prox)
        prox.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter') {
        event.preventDefault()
        // Texto mudou desde a última busca: pesquisa de novo; senão usa o cartão marcado.
        if (input.value.trim() !== input.dataset.ultimo) {
            input.dataset.ultimo = input.value.trim()
            pesquisarEscolhaItemFis(input)
        } else if (atual >= 0) cartoes[atual].click()
    }
}

const contagemEscolhaFis = n => n ? `${n} ${n === 1 ? 'item' : 'itens'}${n >= 12 ? ' (refine a busca para ver outros)' : ''}` : ''

async function buscarItemEmissaoFis(input) {
    const termo = input.value.trim()
    if (termo.length < 2) return
    const linha = soDigFis(input.closest('tr').dataset.linha)
    // Enter abre a janela e o foco vai para a busca dela; o campo da linha perde o foco e dispara o
    // onchange, que chamaria esta função de novo. Uma janela por linha: se já existe (ou está abrindo), não abre outra.
    const aberta = document.querySelector(`[data-escolher-item="${linha}"]`)
    if (input.dataset.buscando || aberta) {
        aberta?.querySelector('.fis-escolha-busca input')?.focus()
        return
    }
    input.dataset.buscando = '1'
    try {
        const { itens } = await apiFiscal('itens/sugestoes', { texto: termo, limite: 12, app: appEmissaoFis() })
        itensBuscadosEmissaoFis = itens
        popup({
            titulo: 'Escolher item',
            elemento: `
                <div class="fis-escolha" data-escolher-item="${linha}">
                    <div class="fis-escolha-busca">
                        <input class="fis-input" value="${escFis(termo)}" data-ultimo="${escFis(termo)}" placeholder="Nome, código ou modelo…"
                            autocomplete="off" onkeydown="teclaEscolhaItemFis(event, this)">
                        <span data-escolha-contagem>${contagemEscolhaFis(itens.length)}</span>
                    </div>
                    <div class="fis-escolha-lista" data-escolha-lista>${cartoesItensEmissaoFis(itens, linha, termo)}</div>
                    <div class="fis-escolha-dica"><kbd>↑</kbd><kbd>↓</kbd> escolher · <kbd>Enter</kbd> usar ou buscar de novo</div>
                </div>`
        })
        const campo = [...document.querySelectorAll(`[data-escolher-item="${linha}"] .fis-escolha-busca input`)].pop()
        campo?.focus()
        campo?.select()
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    } finally {
        delete input.dataset.buscando
    }
}

function usarItemEmissaoFis(linha, indice, botao) {
    const c = itensBuscadosEmissaoFis[indice]
    removerPopup(botao.closest('.popup')?.id)
    if (!c) return
    const tr = document.querySelector(`[data-itens-nfe] tr[data-linha="${CSS.escape(linha)}"]`)
    if (!tr) return
    const set = (n, v) => { const el = tr.querySelector(`[name="${n}"]`); if (el && v != null) el.value = v }
    set('item_id', c.id)
    set('codigo', c.codigo)
    set('descricao', c.descricao)
    set('ncm', c.ncm || '')
    set('unidade', c.unidade || 'UN')
    if (c.origem != null && c.origem !== '') set('origem', String(c.origem))
    for (const n of ['descricao', 'ncm']) {
        const el = tr.querySelector(`[name="${n}"]`)
        el.dataset.escolhida = el.value
        el.classList.remove('fis-pendente-busca')
    }
    const info = tr.querySelector('[data-item-info]')
    info.innerHTML = c.id ? botaoFichaItem(c.id) + escFis(c.codigo || '') : escFis(c.codigo || '')
    info.title = [c.saldo != null ? `Saldo ${qtdEst(c.saldo)}` : '', c.ncm ? '' : 'SEM NCM no cadastro'].filter(Boolean).join(' · ')
    info.classList.toggle('fis-negativo', !c.ncm)
    agendarPreviaFis()
}

function lerEmissaoNFe(form) {
    const v = n => form.querySelector(`[name="${n}"]`)?.value?.trim() ?? ''
    const itens = [...form.querySelectorAll('[data-itens-nfe] tr')].map(tr => {
        const c = n => tr.querySelector(`[name="${n}"]`)?.value?.trim() ?? ''
        return {
            item_id: c('item_id') || undefined, codigo: c('codigo') || undefined, descricao: c('descricao'),
            ncm: soDigFis(c('ncm')), origem: c('origem'), unidade: c('unidade'),
            quantidade: Number(c('quantidade')) || 0, valor_unitario: Number(c('valor_unitario')) || 0, desconto: Number(c('desconto')) || 0
        }
    }).filter(i => i.descricao || i.item_id)
    const transportadora = (opcoesEmissaoFiscal?.transportadoras || []).find(t => String(t.id) === v('transportadora'))
    const semTransporte = v('transportadora') === 'SEM_TRANSPORTE'
    const rateio = lerRateioFis(form.querySelector('[data-rateio]'))
    return {
        modelo: 'NFE',
        app: v('app'),
        operacao_id: v('operacao_id'),
        destinatario: lerDestinatarioFis(form),
        itens,
        opcoes: {
            modalidade_frete: semTransporte ? '9' : v('modalidade_frete'),
            sem_transporte: semTransporte || undefined,
            consumidor_final: v('consumidor_final') === '' ? undefined : v('consumidor_final'),
            referenciadas: v('referenciadas').split(/\s+/).map(soDigFis).filter(Boolean),
            informacoes_complementares: v('informacoes_complementares'),
            // Só na remessa em comodato/locação (campo visível só nela).
            prazo_retorno: form.querySelector('[data-prazo-retorno]')?.style.display !== 'none' ? (v('prazo_retorno') || undefined) : undefined,
            // Bloco de transporte da nota (o valor do frete é calculado depois, no envio).
            transportador: transportadora ? {
                id: transportadora.id, nome: transportadora.razao_social || transportadora.nome, documento: soDigFis(transportadora.cnpj),
                inscricao_estadual: transportadora.inscricao_estadual || '', endereco: enderecoComNumero(transportadora),
                municipio: String(transportadora.cidade || '').replace(/\s*\([A-Z]{2}\)\s*$/, ''), uf: transportadora.estado || ''
            } : undefined,
            volumes: Number(v('volumes')) || undefined,
            // Nº do pedido do cliente: rodapé da nota (informações complementares).
            numero_pedido: v('numero_pedido') || undefined,
            // Forma e parcelas: fatura/duplicatas da nota e contas a receber no Financeiro.
            pagamento: lerPagamentoFis(form)
        },
        // Separação: o orçamento fica o do pedido (mesmo com rateio). Nota avulsa: o departamento ou 'RATEIO'.
        orcamento: form.querySelector('[name="orcamento"]') ? v('orcamento') : (rateio.length === 1 ? rateio[0].departamento : rateio.length ? 'RATEIO' : ''),
        rateio
    }
}

// ---------------------------------------------------------------- departamentos (rateio)
// Seção própria da NF-e avulsa e da NFS-e: divide a nota entre departamentos (contratos ORC e setores da
// lista do Financeiro, vw_fin_departamentos). As faturas a receber da nota autorizada saem divididas por
// este rateio (gcs SCRIPTS/financeiro.js gerarReceberDaNota). Lista FECHADA como no Financeiro: o texto
// só busca; o departamento entra clicando num item. Um só = 100%.
// Cada linha aceita % ou R$: o que o usuário mexeu por último manda (data-modo) e o outro é calculado
// sobre o total da nota; se o total mudar, a linha em R$ mantém o valor e a linha em % mantém o percentual.
// O percentual vai com 6 casas (o valor em R$ bate no centavo). "Colar da planilha": várias linhas de uma vez.

const normalFis = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const destinosFis = () => opcoesEmissaoFiscal?.destinos || []
const rotuloDestinoFis = d => d ? `${d.id}${d.cliente ? ` · ${d.cliente}` : d.tipo === 'SETOR' ? ' · setor' : ''}${d.cidade ? ` (${d.cidade})` : ''}` : ''
const r2Fis = v => Math.round((Number(v) + Number.EPSILON) * 100) / 100
const r6Fis = v => Math.round(Number(v) * 1e6) / 1e6
// Percentual no campo: até 4 casas (o cálculo usa a precisão toda).
const pctCampoFis = v => String(Number(Number(v).toFixed(4)))
const pctTextoFis = v => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 4 })
// Base do valor por departamento: o que a prévia calculou (NF-e: total da nota; NFS-e: líquido a receber).
let totalRateioFis = null

function rateioInicialFis(inicial = {}) {
    if (Array.isArray(inicial.rateio) && inicial.rateio.length) return inicial.rateio
    return inicial.orcamento && inicial.orcamento !== 'RATEIO' ? [{ departamento: inicial.orcamento, percentual: 100 }] : []
}

function blocoRateioFis(numero, linhas = []) {
    const lista = linhas.length ? linhas : [{ departamento: '', percentual: 100 }]
    return `
        <fieldset class="fis-passo" data-rateio>
            <legend><span class="fis-num-passo">${numero}</span> Departamentos <small>— contrato (ORC) ou setor; vários = rateio em % ou em R$. Os recebimentos desta nota são divididos assim</small></legend>
            <div class="fis-rateio">
                <div class="fis-rateio-cab"><span>Departamento</span><span>%</span><span>Valor (R$)</span><span></span></div>
                <div data-rateio-linhas>${lista.map(linhaRateioFis).join('')}</div>
                <div class="fis-rateio-rodape">
                    <span>
                        <button type="button" class="fis-mini" onclick="adicionarRateioFis(this)">+ Departamento</button>
                        <button type="button" class="fis-mini" onclick="abrirColarRateioFis()" title="Colar várias linhas (ORC e valor) de uma planilha">Colar da planilha</button>
                        <button type="button" class="fis-mini" onclick="dividirRateioFis(this)" title="Mesmo percentual para todos os departamentos">Dividir igual</button>
                    </span>
                    <small data-rateio-soma></small>
                </div>
            </div>
        </fieldset>`
}

function linhaRateioFis(l = {}) {
    const dep = destinosFis().find(d => d.id === l.departamento)
    // Departamento salvo que saiu da lista: fica visível (o servidor recusa ao salvar e diz qual é).
    const id = dep ? dep.id : (l.departamento || '')
    const modo = l.modo === 'valor' && l.valor != null ? 'valor' : 'pct'
    return `
        <div class="fis-rateio-linha" data-modo="${modo}">
            <div class="fin-escolha" data-valor="${escFis(id)}">
                <input class="fis-input" name="rateio_busca" value="${escFis(dep ? rotuloDestinoFis(dep) : id)}" placeholder="Buscar contrato, cliente ou setor…" autocomplete="off"
                    onfocus="this.select(); buscarDestinoFis(this)" oninput="buscarDestinoFis(this)" onblur="setTimeout(() => fecharBuscaDestinoFis(this), 150)">
                <div class="fin-escolha-lista" hidden></div>
            </div>
            <input class="fis-input fis-curto" name="rateio_percentual" type="number" min="0" max="100" step="any" placeholder="%"
                value="${l.percentual != null && l.percentual !== '' ? pctCampoFis(l.percentual) : ''}" oninput="editarRateioFis(this, 'pct')">
            <input class="fis-input fis-curto fis-num" name="rateio_valor" type="number" min="0" step="0.01" placeholder="R$"
                value="${modo === 'valor' ? escFis(l.valor) : ''}" oninput="editarRateioFis(this, 'valor')">
            <button type="button" class="fis-remover-linha" title="Tirar departamento" aria-label="Tirar departamento" onclick="removerRateioFis(this)">${iconeLixeiraFis}</button>
        </div>`
}

// Mexeu no % ou no R$: essa linha passa a ser guiada por ele; o outro campo é recalculado.
function editarRateioFis(input, modo) {
    input.closest('.fis-rateio-linha').dataset.modo = modo
    somarRateioFis(input)
}

function adicionarRateioFis(botao) {
    const bloco = botao.closest('[data-rateio]')
    const linhas = bloco.querySelector('[data-rateio-linhas]')
    // A linha nova já vem com o que falta para 100%.
    const soma = lerRateioFis(bloco, true).reduce((s, l) => s + l.percentual, 0)
    linhas.insertAdjacentHTML('beforeend', linhaRateioFis({ departamento: '', percentual: soma < 100 ? r6Fis(100 - soma) : '' }))
    somarRateioFis(bloco)
    linhas.lastElementChild.querySelector('[name="rateio_busca"]').focus()
}

function removerRateioFis(botao) {
    const bloco = botao.closest('[data-rateio]')
    botao.closest('.fis-rateio-linha').remove()
    if (!bloco.querySelector('.fis-rateio-linha')) bloco.querySelector('[data-rateio-linhas]').insertAdjacentHTML('beforeend', linhaRateioFis({ percentual: 100 }))
    somarRateioFis(bloco)
    agendarPreviaFis()
}

function dividirRateioFis(botao) {
    const bloco = botao.closest('[data-rateio]')
    const linhas = [...bloco.querySelectorAll('.fis-rateio-linha')]
    if (!linhas.length) return
    const parte = r6Fis(100 / linhas.length)
    linhas.forEach((l, i) => {
        l.dataset.modo = 'pct'
        l.querySelector('[name="rateio_percentual"]').value = pctCampoFis(i === linhas.length - 1 ? r6Fis(100 - parte * (linhas.length - 1)) : parte)
    })
    somarRateioFis(bloco)
}

function buscarDestinoFis(input) {
    const caixa = input.closest('.fin-escolha')
    const lista = caixa.querySelector('.fin-escolha-lista')
    const termo = normalFis(input.value).trim()
    const todos = destinosFis()
    // O que já está escolhido não filtra (ao focar, mostra tudo de novo). Os já usados em outra linha saem.
    const filtro = termo && termo !== normalFis(rotuloDestinoFis(todos.find(d => d.id === caixa.dataset.valor))) ? termo.split(/\s+/) : []
    const usados = new Set([...input.closest('[data-rateio]').querySelectorAll('.fin-escolha')].filter(c => c !== caixa).map(c => c.dataset.valor))
    const achados = todos
        .filter(d => !usados.has(d.id) && filtro.every(p => normalFis(`${d.id} ${d.cliente || ''} ${d.cidade || ''}`).includes(p)))
        .slice(0, 40)
    lista.innerHTML = achados.map(d => `
        <button type="button" class="fin-escolha-item" onmousedown="event.preventDefault(); escolherDestinoFis(this, '${escFis(d.id)}')">
            <b>${escFis(d.id)}</b> <span>${escFis(d.cliente || (d.tipo === 'SETOR' ? 'Setor' : ''))}${d.cidade ? ` · ${escFis(d.cidade)}` : ''}</span>
        </button>`).join('') || '<div class="fin-escolha-vazio">Nada encontrado: só contratos e setores da lista do Financeiro.</div>'
    lista.hidden = false
}

function escolherDestinoFis(botao, id) {
    const caixa = botao.closest('.fin-escolha')
    caixa.dataset.valor = id
    caixa.querySelector('input').value = rotuloDestinoFis(destinosFis().find(d => d.id === id))
    caixa.querySelector('.fin-escolha-lista').hidden = true
    somarRateioFis(caixa)
    agendarPreviaFis()
}

// Saiu do campo sem escolher: volta para o que estava escolhido (texto solto não fica).
function fecharBuscaDestinoFis(input) {
    const caixa = input.closest('.fin-escolha')
    if (!caixa) return
    caixa.querySelector('.fin-escolha-lista').hidden = true
    const dep = destinosFis().find(d => d.id === caixa.dataset.valor)
    input.value = dep ? rotuloDestinoFis(dep) : (caixa.dataset.valor || '')
}

// Linhas do rateio. todas = true: inclui as sem departamento e não arredonda (para somar e conferir).
// Senão: só as com departamento, percentual em 6 casas e o resíduo do arredondamento no maior (soma 100 exato).
function lerRateioFis(raiz, todas = false) {
    const total = totalRateioFis
    const linhas = [...(raiz?.querySelectorAll('.fis-rateio-linha') || [])].map(l => {
        const modo = l.dataset.modo === 'valor' ? 'valor' : 'pct'
        const valorCampo = Number(l.querySelector('[name="rateio_valor"]')?.value) || 0
        const pctCampo = Number(l.querySelector('[name="rateio_percentual"]')?.value) || 0
        const percentual = modo === 'valor' ? (total ? valorCampo * 100 / total : null) : pctCampo
        return {
            departamento: l.querySelector('.fin-escolha')?.dataset.valor || '',
            modo,
            percentual: percentual ?? 0,
            semTotal: percentual == null,
            valor: modo === 'valor' ? r2Fis(valorCampo) : total ? r2Fis(total * pctCampo / 100) : null
        }
    })
    if (todas) return linhas
    const r = linhas.filter(l => l.departamento)
    if (r.length === 1) return [{ departamento: r[0].departamento, percentual: 100 }]
    r.forEach(l => l.percentual = r6Fis(l.percentual))
    const soma = r.reduce((s, l) => s + l.percentual, 0)
    if (r.length && Math.abs(100 - soma) < 0.001) {
        const maior = r.reduce((a, l) => l.percentual > a.percentual ? l : a)
        maior.percentual = r6Fis(maior.percentual + 100 - soma)
    }
    // modo/valor voltam no Editar (a linha em R$ reabre em R$).
    return r.map(l => ({ departamento: l.departamento, percentual: l.percentual, ...(l.modo === 'valor' ? { modo: 'valor', valor: l.valor } : {}) }))
}

function somarRateioFis(el) {
    const form = el?.closest?.('.fis-form') || formEmissaoAberto()
    const bloco = form?.querySelector('[data-rateio]')
    if (!bloco) return
    const total = totalRateioFis
    const ativo = document.activeElement
    const linhas = [...bloco.querySelectorAll('.fis-rateio-linha')]
    const unica = linhas.length === 1
    for (const l of linhas) {
        const pct = l.querySelector('[name="rateio_percentual"]')
        const val = l.querySelector('[name="rateio_valor"]')
        // Um departamento só: 100% do total, sem o que digitar.
        pct.readOnly = val.readOnly = unica
        if (unica) {
            l.dataset.modo = 'pct'
            pct.value = 100
            val.value = total != null ? total.toFixed(2) : ''
            continue
        }
        if (total == null) continue
        // Recalcula só o campo que não manda (e nunca o que o usuário está digitando).
        if (l.dataset.modo === 'valor') {
            if (pct !== ativo) pct.value = val.value === '' ? '' : pctCampoFis((Number(val.value) || 0) * 100 / total)
        } else if (val !== ativo) {
            val.value = pct.value === '' ? '' : r2Fis(total * (Number(pct.value) || 0) / 100).toFixed(2)
        }
    }
    const todas = lerRateioFis(bloco, true)
    const alvo = bloco.querySelector('[data-rateio-soma]')
    if (todas.some(l => l.semTotal)) {
        alvo.className = 'fis-pendente'
        alvo.textContent = 'Aguardando o total da nota para converter os valores em %…'
        return
    }
    const soma = todas.reduce((s, l) => s + l.percentual, 0)
    const ok = Math.abs(soma - 100) < 0.001
    const somaValor = total != null ? r2Fis(total * soma / 100) : null
    alvo.className = ok ? 'fis-positivo' : 'fis-negativo'
    alvo.textContent = ok
        ? `Soma 100% ✓${total != null ? ` · ${dinheiroTexto(total)}` : ''}`
        : `Soma ${pctTextoFis(soma)}%${total != null ? ` (${dinheiroTexto(somaValor)} de ${dinheiroTexto(total)})` : ''} · ${soma < 100 ? 'faltam' : 'sobram'} ${pctTextoFis(Math.abs(100 - soma))}%${total != null ? ` (${dinheiroTexto(Math.abs(r2Fis(total - somaValor)))})` : ''}`
}

// Erros do rateio antes de salvar (o servidor confere de novo).
function errosRateioFis(form) {
    const bloco = form.querySelector('[data-rateio]')
    if (!bloco) return []
    const todas = lerRateioFis(bloco, true)
    const preenchidas = todas.filter(l => l.departamento)
    const erros = []
    if (todas.length > 1 && preenchidas.length < todas.length)
        erros.push('Há linha de departamento sem departamento escolhido: escolha na lista ou tire a linha.')
    if (preenchidas.length > 1) {
        if (preenchidas.some(l => l.semTotal)) erros.push('O rateio está em R$ e o total da nota ainda não foi calculado: confira os dados da nota e tente de novo.')
        else {
            const soma = preenchidas.reduce((s, l) => s + l.percentual, 0)
            if (Math.abs(soma - 100) >= 0.001) erros.push(`O rateio entre departamentos precisa somar 100% do total (está em ${pctTextoFis(soma)}%).`)
            if (preenchidas.some(l => !(l.percentual > 0))) erros.push('Cada departamento do rateio precisa de um percentual ou valor maior que zero.')
        }
    }
    return erros
}

// ---------------- colar da planilha
// Uma linha por departamento: o ORC (orc123, ORC 123, ORC_123) ou o nome do setor e o valor em R$
// (1.234,56 · 1234.56 · R$ 1.234,56) ou o percentual (com %). Colunas separadas por tab (Excel), ; ou espaço.
// Departamento repetido soma. A colagem substitui as linhas da seção.

function numeroColadoFis(texto) {
    let t = String(texto || '').replace(/R\$|\s/gi, '')
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
    const n = Number(t)
    return Number.isFinite(n) ? n : null
}

function interpretarColagemRateioFis(texto) {
    const deps = destinosFis()
    const chave = id => normalFis(id).replace(/[\s_-]/g, '')
    const porChave = new Map(deps.map(d => [chave(d.id), d]))
    // Setores pelo nome (o mais longo primeiro: "ASSISTENCIA TECNICA" antes de "ASSISTENCIA").
    const setores = deps.filter(d => d.tipo === 'SETOR').sort((a, b) => b.id.length - a.id.length)
    const linhas = []
    for (const bruta of String(texto || '').split(/\r?\n/)) {
        const original = bruta.trim()
        if (!original) continue
        let id = null, dep = null, resto = original
        const orc = original.match(/orc[\s_-]*(\d+)/i)
        if (orc) {
            id = `ORC_${orc[1]}`
            dep = porChave.get(chave(id)) || null
            resto = original.replace(orc[0], ' ')
        } else {
            const norm = normalFis(original)
            dep = setores.find(s => norm.startsWith(normalFis(s.id))) || null
            if (dep) { id = dep.id; resto = original.slice(dep.id.length) }
        }
        const num = resto.match(/(R\$\s*)?-?\d[\d.,]*\s*(%)?/i)
        const valor = num ? numeroColadoFis(num[0].replace('%', '')) : null
        const modo = num?.[2] ? 'pct' : 'valor'
        // Linha sem departamento e sem número (cabeçalho, título): ignora.
        if (!id && valor == null) continue
        let erro = ''
        if (!id) erro = 'departamento não reconhecido'
        else if (!dep) erro = 'fora da lista do Financeiro'
        else if (valor == null) erro = 'sem valor'
        else if (!(valor > 0)) erro = 'valor tem que ser maior que zero'
        linhas.push({ original, id: dep?.id || id, dep, valor, modo, erro })
    }
    // Repetidos: soma (no mesmo tipo: R$ com R$, % com %).
    const juntas = []
    for (const l of linhas) {
        const igual = !l.erro && juntas.find(j => !j.erro && j.id === l.id)
        if (!igual) { juntas.push({ ...l, vezes: 1 }); continue }
        if (igual.modo !== l.modo) { juntas.push({ ...l, erro: 'repetido com R$ e % misturados' }); continue }
        igual.valor = igual.modo === 'pct' ? r6Fis(igual.valor + l.valor) : r2Fis(igual.valor + l.valor)
        igual.vezes++
    }
    return juntas
}

function abrirColarRateioFis() {
    popup({
        titulo: 'Colar departamentos da planilha',
        elemento: `
            <div class="fis-colar-rateio" data-colar-rateio>
                <small>Uma linha por departamento: o ORC (ex.: <b>orc123</b>, <b>ORC_123</b>) ou o nome do setor e o valor em R$
                    (<b>1.234,56</b>) ou o percentual (<b>25%</b>). Copie as duas colunas do Excel e cole aqui.
                    Departamento repetido soma. Substitui o rateio atual.</small>
                <textarea class="fis-input" rows="10" placeholder="ORC_6224&#9;12.500,00&#10;ORC_6231&#9;7.500,00" oninput="previaColarRateioFis(this)"></textarea>
                <div data-colar-previa></div>
            </div>`,
        botoes: [{ texto: 'Usar estas linhas', img: 'concluido', funcao: 'aplicarColarRateioFis(this)' }]
    })
    setTimeout(() => document.querySelector('[data-colar-rateio] textarea')?.focus(), 50)
}

function previaColarRateioFis(area) {
    const alvo = area.closest('[data-colar-rateio]').querySelector('[data-colar-previa]')
    const linhas = interpretarColagemRateioFis(area.value)
    if (!linhas.length) { alvo.innerHTML = ''; return }
    const boas = linhas.filter(l => !l.erro)
    const somaValor = r2Fis(boas.filter(l => l.modo === 'valor').reduce((s, l) => s + l.valor, 0))
    const somaPct = r6Fis(boas.filter(l => l.modo === 'pct').reduce((s, l) => s + l.valor, 0))
    const total = totalRateioFis
    const resumo = [
        somaValor ? `${dinheiroTexto(somaValor)} em R$` : '',
        somaPct ? `${pctTextoFis(somaPct)}% em percentual` : '',
        total != null ? `total da nota ${dinheiroTexto(total)}` : 'total da nota ainda não calculado'
    ].filter(Boolean).join(' · ')
    alvo.innerHTML = `
        <table class="fis-tabela">
            <thead><tr><th>Departamento</th><th>Cliente</th><th class="fis-num">Valor</th><th></th></tr></thead>
            <tbody>${linhas.map(l => `
                <tr>
                    <td><b>${escFis(l.id || '—')}</b>${l.vezes > 1 ? ` <small>(${l.vezes} linhas somadas)</small>` : ''}</td>
                    <td><small>${escFis(l.dep?.cliente || (l.dep?.tipo === 'SETOR' ? 'Setor' : ''))}</small></td>
                    <td class="fis-num">${l.valor == null ? '' : l.modo === 'pct' ? `${pctTextoFis(l.valor)}%` : dinheiroTexto(l.valor)}</td>
                    <td>${l.erro ? `<small class="fis-negativo">${escFis(l.erro)}: “${escFis(l.original)}”</small>` : '<small class="fis-positivo">✓</small>'}</td>
                </tr>`).join('')}
            </tbody>
        </table>
        <small>${boas.length} de ${linhas.length} linha(s) reconhecida(s) · ${resumo}</small>`
}

function aplicarColarRateioFis(botao) {
    const caixa = botao.closest('.popup')?.querySelector('[data-colar-rateio]')
    const linhas = interpretarColagemRateioFis(caixa?.querySelector('textarea')?.value)
    const form = formEmissaoAberto()
    const bloco = form?.querySelector('[data-rateio]')
    if (!bloco) return popup({ mensagem: 'O formulário da nota foi fechado.' })
    if (!linhas.length) return popup({ mensagem: 'Cole pelo menos uma linha com o departamento e o valor.' })
    const ruins = linhas.filter(l => l.erro)
    if (ruins.length)
        return popup({ mensagem: `Corrija antes de usar:<ul class="fis-lista-erros">${ruins.map(l => `<li>“${escFis(l.original)}”: ${escFis(l.erro)}</li>`).join('')}</ul>` })
    bloco.querySelector('[data-rateio-linhas]').innerHTML = linhas
        .map(l => linhaRateioFis(l.modo === 'pct'
            ? { departamento: l.id, percentual: l.valor }
            : { departamento: l.id, modo: 'valor', valor: l.valor, percentual: totalRateioFis ? l.valor * 100 / totalRateioFis : '' }))
        .join('')
    removerPopup(caixa.closest('.popup')?.id)
    somarRateioFis(bloco)
    agendarPreviaFis()
}

// ---------------------------------------------------------------- NFS-e

async function formularioEmissaoNFSe(inicial = {}) {
    let op
    try {
        overlayAguarde()
        op = await carregarOpcoesEmissao()
        removerOverlay()
    } catch (err) {
        removerOverlay()
        return popup({ mensagem: mensagemErroEst(err) })
    }
    const empresas = op.empresas.filter(e => e.emite_nfse)
    const app = inicial.app || empresas.find(e => e.app === 'AC')?.app || empresas[0]?.app
    const d = inicial.dados || {}
    const elemento = `
        <div class="fis-form fis-form-emissao" data-form-nfse data-id="${escFis(inicial.id || '')}" data-fluxo-item="${escFis(inicial.fluxo_item || '')}" oninput="agendarPreviaFis()" onchange="agendarPreviaFis()">
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">1</span> Empresa e serviço</legend>
                <div class="fis-grade">
                    ${campoFis('Empresa', `<select class="fis-input" name="app" onchange="trocarEmpresaNFSe(this)">${opcoesFis(empresas.map(e => [e.app, `${e.app} · ${e.razao_social}`]), app)}</select>`, 'fis-largo')}
                    ${campoFis('Serviço', comAjustePerfilFis(`<select class="fis-input" name="servico_id" onchange="trocarServicoNFSe(this)"></select>`, 'servico'), 'fis-largo')}
                </div>
                <div class="fis-aviso" data-aviso-empresa></div>
            </fieldset>
            ${blocoDestinatarioFis(inicial.destinatario, { nfse: true })}
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">3</span> Serviço prestado</legend>
                <div class="fis-grade">
                    ${campoFis('Valor do serviço (R$)', inputFis('valor', d.valor || '', 'type="number" min="0" step="0.01"'), 'fis-destaque')}
                    ${campoFis('Competência', inputFis('data_competencia', d.data_competencia || new Date().toLocaleDateString('en-CA'), 'type="date"'))}
                    ${campoFis('Município da prestação (IBGE)', inputFis('codigo_municipio_prestacao', d.codigo_municipio_prestacao || '', 'inputmode="numeric" maxlength="7" placeholder="vazio = do tomador"'))}
                    ${campoFis('Chamado', inputFis('chamado', inicial.chamado))}
                </div>
                ${campoFis(`Discriminação do serviço <small>(padrão da empresa na Configuração fiscal)</small>
                    <a href="#" class="fis-dica" onclick="event.preventDefault(); descricaoPadraoNFSe(this.closest('.fis-form'), true)">usar o padrão da empresa</a>`,
                    `<textarea class="fis-input" name="descricao" rows="4" data-referencia="${escFis(d.descricao_referencia || '')}" ${d.descricao ? '' : 'data-auto="1"'}>${escFis(d.descricao || '')}</textarea>`)}
                ${campoFis(`Rodapé da nota <small>(padrão da empresa na Configuração fiscal; vai no fim da descrição, depois do pagamento)</small>
                    <a href="#" class="fis-dica" onclick="event.preventDefault(); rodapePadraoNFSe(this.closest('.fis-form'), true)">usar o padrão da empresa</a>`,
                    `<textarea class="fis-input" name="rodape" rows="3" maxlength="1000" ${d.rodape == null ? 'data-auto="1"' : ''}>${escFis(d.rodape || '')}</textarea>`)}
                <div class="fis-retencoes" data-retencoes></div>
            </fieldset>
            ${blocoPagamentoFis(4, d.pagamento || inicial.pagamento || {})}
            ${blocoRateioFis(5, rateioInicialFis(inicial))}
            <div class="fis-previa" data-previa></div>
        </div>`
    // Rodada de serviço do Fluxo (js/fluxo_kanban.js): só salva; o cartão vai para Separado e Faturar emite.
    popup({
        titulo: inicial.fluxo_item ? 'Faturar serviço: dados da NFS-e' : inicial.id ? 'Editar NFS-e' : 'Emitir NFS-e',
        linhas: [{ elemento }],
        botoes: inicial.fluxo_item
            ? [
                { texto: 'Espelho', img: 'pdf', funcao: 'espelhoEmissaoFis(this)' },
                { texto: 'Salvar', img: 'concluido', funcao: 'salvarEmissaoFis(false, this)' }
            ]
            : [
                { texto: 'Espelho', img: 'pdf', funcao: 'espelhoEmissaoFis(this)' },
                { texto: 'Salvar rascunho', img: 'salvo', funcao: 'salvarEmissaoFis(false, this)' },
                { texto: 'Emitir', img: 'concluido', funcao: 'salvarEmissaoFis(true, this)' }
            ]
    })
    const form = document.querySelector('[data-form-nfse]')
    totalRateioFis = null
    somarRateioFis(form)
    trocarEmpresaNFSe(form.querySelector('[name="app"]'), inicial.servico_id, d)
    previaPagamentoFis(form.querySelector('[name="pag_forma"]'))
}

function trocarEmpresaNFSe(select, servicoInicial, dados = {}) {
    const form = select.closest('.fis-form')
    const app = select.value
    const op = opcoesEmissaoFiscal
    const lista = op.servicos.filter(s => s.app === app)
    const atual = servicoInicial || form.querySelector('[name="servico_id"]').value
    form.querySelector('[name="servico_id"]').innerHTML = opcoesFis(lista.map(s => [s.id, `${s.codigo_lc116} · ${s.descricao} (ISS ${String(s.aliquota_iss).replace('.', ',')}%)`]), lista.some(s => s.id === atual) ? atual : lista[0]?.id)
    const empresa = op.empresas.find(e => e.app === app)
    form.querySelector('[data-aviso-empresa]').innerHTML = `${avisoEmpresaFis(empresa)}
        ${empresa?.nfse_padrao === 'municipal' ? '<small class="fis-pendente">Esta empresa emite pelo sistema da prefeitura (não pelo padrão nacional).</small>' : ''}`
    descricaoPadraoNFSe(form)
    rodapePadraoNFSe(form)
    trocarServicoNFSe(form.querySelector('[name="servico_id"]'), dados)
}

// Rodapé da NFS-e: traz o texto da empresa (fiscal_empresas.nfse_rodape). Ao trocar de empresa só substitui
// se o campo ainda estiver com o padrão anterior (ou vazio): o que o usuário escreveu não se perde.
// "forcar" = link "usar o padrão da empresa".
function rodapePadraoNFSe(form, forcar = false) {
    const campo = form?.querySelector('[name="rodape"]')
    if (!campo) return
    const app = form.querySelector('[name="app"]')?.value
    const padrao = opcoesEmissaoFiscal?.empresas?.find(e => e.app === app)?.nfse_rodape || ''
    const intocado = campo.dataset.auto === '1' || campo.value.trim() === (campo.dataset.padrao || '').trim()
    if (forcar || intocado) {
        campo.value = padrao
        delete campo.dataset.auto
        agendarPreviaFis()
    }
    campo.dataset.padrao = padrao
}

// Discriminação do serviço: texto da empresa (fiscal_empresas.nfse_descricao) e, vindo do fluxo, a linha do
// contrato/pedido (data-referencia), igual ao que o servidor monta. Troca com a empresa só se não foi mexido.
function descricaoPadraoNFSe(form, forcar = false) {
    const campo = form?.querySelector('[name="descricao"]')
    if (!campo) return
    const app = form.querySelector('[name="app"]')?.value
    const texto = (opcoesEmissaoFiscal?.empresas?.find(e => e.app === app)?.nfse_descricao || '').trim()
    const ref = campo.dataset.referencia || ''
    const padrao = texto ? [texto, ref].filter(Boolean).join('\n') : ref ? `Serviços prestados - ${ref}` : ''
    const intocado = campo.dataset.auto === '1' || campo.value.trim() === (campo.dataset.padrao || '').trim()
    if (forcar || intocado) {
        campo.value = padrao
        delete campo.dataset.auto
        agendarPreviaFis()
    }
    campo.dataset.padrao = padrao
}

function trocarServicoNFSe(select, dados = {}) {
    const form = select.closest('.fis-form')
    const s = opcoesEmissaoFiscal.servicos.find(x => x.id === select.value)
    const alvo = form.querySelector('[data-retencoes]')
    if (!s) { alvo.innerHTML = ''; return }
    const ret = s.retencoes || {}
    const marcado = (t, padrao) => (dados.retencoes?.[t] ?? padrao) ? 'checked' : ''
    alvo.innerHTML = `
        <span>Reter:</span>
        <label class="fis-check"><input type="checkbox" name="iss_retido" ${marcado('iss', dados.iss_retido ?? s.iss_retido)}> ISS ${String(s.aliquota_iss).replace('.', ',')}%</label>
        ${['pis', 'cofins', 'csll', 'ir', 'inss'].filter(t => Number(ret[t]?.aliquota)).map(t => `
            <label class="fis-check"><input type="checkbox" name="reter_${t}" ${marcado(t, ret[t]?.reter)}> ${t.toUpperCase()} ${String(ret[t].aliquota).replace('.', ',')}%</label>`).join('')}`
    const desc = form.querySelector('[name="descricao"]')
    if (!desc.value && s.discriminacao_padrao) desc.value = s.discriminacao_padrao
    agendarPreviaFis()
}

function lerEmissaoNFSe(form) {
    const v = n => form.querySelector(`[name="${n}"]`)?.value?.trim() ?? ''
    const marcado = n => form.querySelector(`[name="${n}"]`)?.checked
    const destinatario = lerDestinatarioFis(form)
    const rateio = lerRateioFis(form.querySelector('[data-rateio]'))
    const retencoes = {}
    for (const t of ['pis', 'cofins', 'csll', 'ir', 'inss']) {
        const el = form.querySelector(`[name="reter_${t}"]`)
        if (el) retencoes[t] = el.checked
    }
    return {
        modelo: 'NFSE',
        app: v('app'),
        servico_id: v('servico_id'),
        destinatario,
        dados: {
            valor: Number(v('valor')) || 0,
            descricao: v('descricao'),
            descricao_referencia: form.querySelector('[name="descricao"]')?.dataset.referencia || '',
            rodape: v('rodape'),
            data_competencia: v('data_competencia'),
            codigo_municipio_prestacao: soDigFis(v('codigo_municipio_prestacao')) || destinatario.codigo_municipio,
            iss_retido: marcado('iss_retido'),
            retencoes,
            // Vencimentos vão no texto da NFS-e (a DPS nacional não tem grupo de cobrança) e viram contas a receber.
            pagamento: lerPagamentoFis(form)
        },
        // Departamentos: o servidor grava orcamento = o departamento (um só) ou 'RATEIO' (vários).
        orcamento: rateio.length === 1 ? rateio[0].departamento : rateio.length ? 'RATEIO' : '',
        rateio,
        chamado: v('chamado')
    }
}

// ---------------------------------------------------------------- prévia e salvar

// Rodapé do formulário de NF-e (lado esquerdo): quantos itens e o total da nota. Na hora mostra a soma
// das linhas (produtos − desconto); quando a prévia do servidor volta, troca pelo total com frete,
// ST, IPI etc. ("totalServidor").
function rodapeTotalNFeFis(form, totalServidor) {
    const alvo = form.closest('.popup')?.querySelector('[data-rodape-total-nfe]')
    if (!alvo) return
    let itens = 0, soma = 0
    form.querySelectorAll('[data-itens-nfe] tr').forEach(tr => {
        const v = n => Number(tr.querySelector(`[name="${n}"]`)?.value) || 0
        if (!tr.querySelector('[name="item_id"]')?.value && !tr.querySelector('[name="descricao"]')?.value.trim()) return
        itens++
        soma += v('quantidade') * v('valor_unitario') - v('desconto')
    })
    const total = totalServidor != null && Number.isFinite(Number(totalServidor)) ? Number(totalServidor) : soma
    alvo.innerHTML = `
        <span class="fis-rodape-itens"><b>${itens}</b> ${itens === 1 ? 'item' : 'itens'}</span>
        <span class="fis-rodape-total" title="${totalServidor != null ? 'Total da nota (prévia com impostos e frete)' : 'Soma dos itens; a prévia confirma o total'}">
            <small>Total da nota</small><b>${dinheiro(total)}</b>
        </span>`
}

let temporizadorPreviaFis = null
function agendarPreviaFis() {
    clearTimeout(temporizadorPreviaFis)
    temporizadorPreviaFis = setTimeout(atualizarPreviaFis, 600)
}

function formEmissaoAberto() {
    return document.querySelector('[data-form-nfe], [data-form-nfse], [data-form-devolucao]')
}

function lerEmissaoFis(form) {
    if (form.matches('[data-form-devolucao]')) return lerDevolucaoFis(form)
    return form.matches('[data-form-nfse]') ? lerEmissaoNFSe(form) : lerEmissaoNFe(form)
}

async function atualizarPreviaFis() {
    const form = formEmissaoAberto()
    if (!form) return
    const alvo = form.querySelector('[data-previa]')
    somarRateioFis(form)
    const entrada = lerEmissaoFis(form)
    // Total por linha na hora (a prévia do servidor confirma os impostos).
    form.querySelectorAll('[data-itens-nfe] tr').forEach(tr => {
        const q = Number(tr.querySelector('[name="quantidade"]').value) || 0
        const u = Number(tr.querySelector('[name="valor_unitario"]').value) || 0
        const d = Number(tr.querySelector('[name="desconto"]').value) || 0
        tr.querySelector('[data-total-item]').textContent = q && u ? dinheiroTexto(q * u - d) : ''
    })
    rodapeTotalNFeFis(form)
    // Devolução: total de cada linha (quantidade × valor unitário da origem); sem quantidade, nada a calcular.
    form.querySelectorAll('[data-devolver]').forEach(input => {
        const q = Number(input.value) || 0
        const celula = input.closest('tr')?.querySelector('[data-total-item]')
        if (celula) celula.textContent = q ? dinheiroTexto(q * Number(input.dataset.unitario || 0)) : ''
    })
    if (entrada.devolucao && !entrada.devolucao.itens.length) {
        alvo.innerHTML = '<div class="fis-vazio">Informe a quantidade a devolver de ao menos um item.</div>'
        return
    }
    if (!entrada.app || (entrada.modelo === 'NFE' && !entrada.devolucao && !entrada.itens.length)) {
        alvo.innerHTML = ''
        totalRateioFis = null
        somarRateioFis(form)
        return
    }
    try {
        const r = await apiFiscal('emissao/previa', entrada)
        if (formEmissaoAberto() !== form) return
        const t = r.totais || {}
        // Valor de cada departamento: o que vai virar recebimento (NFS-e: líquido; NF-e: total da nota).
        totalRateioFis = Number(r.modelo === 'NFSE' ? (t.liquido ?? t.servico) : t.nota) || null
        somarRateioFis(form)
        if (r.modelo !== 'NFSE') rodapeTotalNFeFis(form, t.nota)
        const linhas = r.modelo === 'NFSE'
            ? [['Serviço', t.servico], ['ISS', t.iss], ...Object.entries(t.retencoes || {}).filter(([, x]) => x.valor).map(([k, x]) => [`${k.toUpperCase()}${x.reter ? ' (retido)' : ''}`, x.valor]), ['Total retido', t.total_retido], ['Líquido a receber', t.liquido]]
            : [['Produtos', t.produtos], ['Desconto', t.desconto], ['Frete', t.frete], ['Seguro', t.seguro], ['Outras despesas', t.outras], ['ICMS', t.icms], ['ICMS ST', t.st], ['IPI devolvido', t.ipi_devolvido], ['DIFAL', t.difal], ['PIS', t.pis], ['COFINS', t.cofins], ['IBS', t.ibs], ['CBS', t.cbs], ['Total da nota', t.nota]]
        alvo.innerHTML = `
            <div class="fis-totais">${linhas.filter(([, v]) => v).map(([k, v]) => `<div><span>${k}</span><b>${dinheiro(v)}</b></div>`).join('')}</div>
            ${r.erros?.length ? `<div class="fis-erros"><b>Falta corrigir:</b><ul>${r.erros.map(e => `<li>${escFis(e)}</li>`).join('')}</ul></div>` : '<div class="fis-ok">Pronta para emitir.</div>'}
            ${r.avisos?.length ? `<div class="fis-alerta">${r.avisos.map(escFis).join('<br>')}</div>` : ''}
            ${r.itens?.length ? `<small class="fis-dica">CFOP ${[...new Set(r.itens.map(i => i.cfop))].join(', ')}</small>` : ''}`
    } catch (err) {
        alvo.innerHTML = `<div class="fis-erros">${mensagemErroEst(err)}</div>`
    }
}

// Espelho (PDF): NF-e = DANFE de pré-visualização da Focus; NFS-e = DANFSe montada no servidor (gcs
// fiscal/espelho_nfse.js). Com o que está no formulário (mesmo sem salvar),
// com os dados reais e "SEM VALOR FISCAL", para mostrar ao cliente antes de faturar. Abre em outra aba.
async function espelhoEmissaoFis(botao) {
    const form = formEmissaoAberto()
    if (!form) return
    const entrada = lerEmissaoFis(form)
    if (entrada.modelo === 'NFSE') {
        if (!entrada.app || !entrada.servico_id) return popup({ mensagem: 'Escolha a empresa e o serviço para gerar o espelho.' })
    } else if (!(entrada.itens?.length || entrada.devolucao?.itens?.length)) return popup({ mensagem: entrada.devolucao ? 'Informe a quantidade a devolver para gerar o espelho.' : 'Inclua pelo menos um item para gerar o espelho.' })
    const aba = window.open('', '_blank') // aberta já no clique: depois do await o navegador bloquearia
    try {
        overlayAguarde()
        const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
        const resposta = await fetch(`${api}/fiscal/emissao/espelho`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(entrada)
        })
        removerOverlay()
        if (!resposta.ok) {
            const r = await resposta.json().catch(() => ({}))
            throw Object.assign(new Error(r.mensagem || `Falha ao gerar o espelho (${resposta.status})`), { erros: r.erros })
        }
        const url = URL.createObjectURL(await resposta.blob())
        if (aba) aba.location = url
        else window.open(url, '_blank')
        setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000)
    } catch (err) {
        removerOverlay()
        aba?.close()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function salvarEmissaoFis(emitir, botao) {
    const form = formEmissaoAberto()
    if (!form) return
    const entrada = lerEmissaoFis(form)
    const id = form.dataset.id || null
    if (entrada.devolucao && !entrada.devolucao.itens.length)
        return popup({ mensagem: 'Informe a quantidade a devolver de ao menos um item.' })
    // Devolução não tem cobrança (o servidor põe "sem pagamento" e acerta as faturas da nota de origem).
    if (!entrada.devolucao && !(entrada.opcoes?.pagamento || entrada.dados?.pagamento))
        return popup({ mensagem: 'Escolha a forma de pagamento (ou "Sem pagamento" para remessa, comodato, devolução…).' })
    if (entrada.modelo === 'NFE') {
        const o = entrada.opcoes || {}
        const faltas = []
        faltas.push(...errosPagamentoFis(form).map(e => `Pagamento: ${e}`))
        if (form.dataset.fluxoItem && !o.transportador && !o.sem_transporte) faltas.push('Escolha a transportadora (ou "SEM TRANSPORTE").')
        if (form.dataset.fluxoItem && !(Number.isInteger(o.volumes) && o.volumes >= 1)) faltas.push('Informe os volumes (número inteiro, a partir de 1).')
        if (o.transportador && String(o.modalidade_frete) === '9') faltas.push('Com transportadora, escolha por conta de quem é o frete (não pode ser "Sem frete").')
        faltas.push(...errosRateioFis(form))
        if (faltas.length) return popup({ mensagem: `<ul class="fis-lista-erros">${faltas.map(f => `<li>${escFis(f)}</li>`).join('')}</ul>` })
    }
    if (entrada.modelo === 'NFSE') {
        const faltas = errosRateioFis(form)
        if (faltas.length) return popup({ mensagem: `<ul class="fis-lista-erros">${faltas.map(f => `<li>${escFis(f)}</li>`).join('')}</ul>` })
    }
    if (form.dataset.trava === 'previa') return
    try {
        overlayAguarde()
        // Separação pelo acesso log: o servidor monta a nota e só aproveita transportadora e volumes.
        if (form.dataset.trava === 'logistica') {
            const r = await apiModuloFiscal('fluxo-itens/logistica', { id: form.dataset.fluxoItem, fiscal_id: id, entrada })
            form.dataset.id = r.id
            removerOverlay()
            removerPopup(botao?.closest('.popup')?.id)
            return popup({ mensagem: 'Separação salva.', imagem: 'imagens/concluido.png', tempo: 3 })
        }
        const r = await apiFiscal('emissao/rascunho', { id, ...entrada })
        form.dataset.id = r.id
        // Kanban (js/fluxo_kanban.js): o rascunho salvo leva o item para Separado.
        if (form.dataset.fluxoItem)
            await apiModuloFiscal('fluxo-itens/separar', { id: form.dataset.fluxoItem, fiscal_id: r.id, numero_pedido: entrada.opcoes?.numero_pedido })
        removerOverlay()
        if (!emitir) {
            removerPopup(botao?.closest('.popup')?.id)
            popup({ mensagem: `Rascunho salvo.${r.erros?.length ? ' Ainda há pendências para emitir.' : ''}`, imagem: 'imagens/concluido.png', tempo: 3 })
            if (controles.notasEmitidas) paginacao('notasEmitidas')
            return
        }
        if (r.erros?.length) {
            atualizarPreviaFis()
            return popup({ mensagem: `Rascunho salvo, mas falta corrigir:<ul class="fis-lista-erros">${r.erros.map(e => `<li>${escFis(e)}</li>`).join('')}</ul>` })
        }
        removerPopup(botao?.closest('.popup')?.id)
        await emitirDocumentoFiscal(r.id)
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ================================================================ DEVOLUÇÕES
// Três casos (gcs migrations/fiscal-devolucoes.sql):
// - Devolver ao fornecedor: NF-e de saída a partir da nota recebida (botão na nota ou "Devolução" pela chave).
// - Devolução que o cliente emite: chega nas Recebidas, se liga sozinha à nossa venda e a entrada pergunta
//   "Abater nas faturas a receber da venda?".
// - Cliente sem IE: NF-e de entrada própria a partir da nossa venda (nota do GCS ou do Omie).
// A tela só escolhe a operação e as quantidades; itens, valores, impostos (proporcionais à quantidade),
// destinatário e nota referenciada vêm da nota de origem, montados no servidor. A nota sai sem cobrança:
// autorizada, abate as faturas da nota de origem e o que já foi pago vira crédito (Financeiro).

const LADO_DEVOLUCAO_FIS = {
    COMPRA: { titulo: 'Devolver ao fornecedor', quem: 'Fornecedor', qtd: 'Comprado', explica: 'NF-e de saída para o fornecedor, com o ICMS, a ST e o IPI da compra na proporção do que volta. Autorizada, tira os itens do estoque e abate as faturas a pagar da compra; o que já foi pago vira uma fatura a receber do fornecedor.' },
    VENDA: { titulo: 'Devolução de venda (nota de entrada própria)', quem: 'Cliente', qtd: 'Vendido', explica: 'Para cliente sem Inscrição Estadual (pessoa física, órgão público). Se o cliente tem IE, quem emite a devolução é ele: a nota dele chega em Notas Recebidas e se liga sozinha a esta venda. Autorizada, devolve os itens ao estoque e abate as faturas a receber da venda; o que já foi recebido vira uma fatura a pagar ao cliente.' }
}

function origemDaDevolucaoFis(documento) {
    const dev = documento.payload?.entrada?.devolucao || {}
    return { id: dev.origem_id || null, chave: dev.chave || documento.devolucao_chave || null, lado: documento.devolucao_tipo === 'FORNECEDOR' ? 'COMPRA' : 'VENDA' }
}

async function devolucaoPorChaveFis() {
    const chave = await pedirTextoPopup({
        titulo: 'Devolução',
        mensagem: 'Chave de acesso da NF-e que está voltando (44 dígitos).<br><small>Compra: a nota que o fornecedor emitiu para nós. Venda: a nota que emitimos (pelo GCS ou pelo Omie).</small>',
        textoConfirmar: 'Continuar', minimo: 44, maximo: 60
    })
    if (chave === null) return
    if (soDigFis(chave).length !== 44) return popup({ mensagem: 'A chave tem 44 dígitos.' })
    abrirDevolucaoFis({ chave: soDigFis(chave) })
}

// { id } (nota do GCS ou venda do Omie) ou { chave }; inicial = rascunho a editar ou devolução a duplicar.
async function abrirDevolucaoFis({ id = null, chave = null, lado = null, inicial = null } = {}) {
    let origem
    try {
        overlayAguarde()
        const [r] = await Promise.all([apiFiscal('devolucao/origem', { id, chave, lado }), carregarOpcoesEmissao()])
        origem = r
        removerOverlay()
    } catch (err) {
        removerOverlay()
        return popup({ titulo: 'Devolução', mensagem: mensagemErroEst(err) })
    }
    // Fecha a nota de onde a devolução foi aberta (ela reabre atualizada depois).
    document.querySelectorAll('[data-doc-fiscal]').forEach(el => {
        const p = el.closest('.popup')?.id
        if (p && [origem.origem.documento_id, inicial?.id].includes(el.dataset.docFiscal)) removerPopup(p)
    })
    formularioDevolucaoFis(origem, inicial || {})
}

function formularioDevolucaoFis({ origem, participante: part = {}, itens, operacoes, operacao_sugerida, devolucoes = [] }, inicial = {}) {
    const lado = LADO_DEVOLUCAO_FIS[origem.lado]
    const escolhidos = new Map((inicial.devolucao?.itens || []).map(i => [Number(i.n_item), Number(i.quantidade) || 0]))
    const o = inicial.opcoes || {}
    // Editando o próprio rascunho: o que ele já reservou volta a ficar disponível.
    const maximo = i => Math.max(0, Number(i.disponivel) + (inicial.id ? (escolhidos.get(i.n_item) || 0) : 0))
    const linhas = itens.map(i => {
        const max = maximo(i)
        const valor = escolhidos.has(i.n_item) ? escolhidos.get(i.n_item) : ''
        return `
            <tr>
                <td class="fis-num">${i.n_item}</td>
                <td class="fis-descricao">${escFis(i.descricao)}<small>${i.codigo ? `Cód. ${escFis(i.codigo)} · ` : ''}NCM ${escFis(i.ncm || '—')} · CFOP ${escFis(i.cfop || '—')}</small></td>
                <td class="fis-num">${qtdEst(i.quantidade)} ${escFis(i.unidade || '')}</td>
                <td class="fis-num">${Number(i.devolvida) ? qtdEst(i.devolvida) : ''}</td>
                <td class="fis-num">${dinheiro(i.valor_unitario || 0)}</td>
                <td><input class="fis-input fis-qtd-devolver" type="number" min="0" max="${max}" step="any" inputmode="decimal"
                        data-devolver="${i.n_item}" data-unitario="${Number(i.valor_unitario) || 0}" data-maximo="${max}"
                        value="${escFis(valor)}" ${max > 0 ? '' : 'disabled title="Já devolvido por inteiro"'} placeholder="0"></td>
                <td class="fis-num" data-total-item></td>
                <td>${i.item_id
                    ? `<small>${escFis(i.item_codigo || '')} ${escFis(i.item_descricao || '')}${Number(i.fator) !== 1 ? ` · × ${qtdEst(i.fator)} no estoque` : ''}</small>`
                    : '<small class="fis-pendente">não mexe no estoque</small>'}</td>
            </tr>`
    }).join('')
    const transportadoras = opcoesEmissaoFiscal?.transportadoras || []
    const elemento = `
        <div class="fis-form fis-form-emissao" data-form-devolucao data-id="${escFis(inicial.id || '')}" data-app="${escFis(origem.app)}"
             data-origem-id="${escFis(origem.documento_id || origem.omie_id || '')}" data-chave="${escFis(origem.chave)}"
             data-participante="${escFis(part.documento || '')}" oninput="agendarPreviaFis()" onchange="agendarPreviaFis()">
            <div class="fis-aviso">${escFis(lado.explica)}</div>
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">1</span> Nota de origem</legend>
                <div class="fis-resumo">
                    <div><span>NF-e</span><b>${escFis(origem.numero || '—')}${origem.serie ? ` <small>série ${escFis(origem.serie)}</small>` : ''}${origem.fonte === 'OMIE' ? ` ${etiquetaEst('Omie', '#7c3aed')}` : ''}</b></div>
                    <div><span>Emissão</span><b>${dataFis(origem.emissao)}</b></div>
                    <div><span>Empresa</span><b>${escFis(origem.app)}</b></div>
                    <div><span>${lado.quem}</span><b>${escFis(part.nome || '')} <small>${docFormatadoFis(part.documento)}${part.uf ? ` · ${escFis(part.uf)}` : ''}</small></b></div>
                    <div><span>Total da nota</span><b>${origem.valor_total != null ? dinheiro(origem.valor_total) : '—'}</b></div>
                </div>
                <div class="fis-chave">Chave <code>${escFis(origem.chave)}</code></div>
                ${devolucoes.filter(d => d.id !== inicial.id).length ? `<div class="fis-alerta">Esta nota já tem devolução: ${devolucoes.filter(d => d.id !== inicial.id).map(d =>
                    `<span class="fis-link" onclick="abrirDocumentoFiscal('${escFis(d.id)}')">${escFis(DEVOLUCAO_FISCAL[d.devolucao_tipo]?.texto || 'Devolução')} ${escFis(d.numero || '(rascunho)')} · ${escFis(STATUS_FISCAL[d.status]?.texto || d.status)} · ${dinheiro(d.valor_total || 0)}</span>`).join('; ')}. A coluna "Já devolvido" desconta o que ela levou.</div>` : ''}
            </fieldset>
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">2</span> Operação</legend>
                <div class="fis-grade">
                    ${campoFis('Operação', comAjustePerfilFis(`<select class="fis-input" name="operacao_id">${opcoesFis(operacoes.map(x => [x.id, `${x.descricao} (${x.cfop_interno}/${x.cfop_interestadual})`]), inicial.operacao_id || operacao_sugerida)}</select>`, 'operacao'), 'fis-largo')}
                </div>
                ${operacoes.length ? '' : '<div class="fis-erros">Nenhuma operação de devolução cadastrada para esta empresa (Configuração fiscal → Operações).</div>'}
            </fieldset>
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">3</span> Itens a devolver <small>— valores e impostos saem da nota de origem, proporcionais à quantidade</small></legend>
                <div class="fis-acoes-claras">
                    <button type="button" class="fis-mini" onclick="devolverTudoFis(this, true)">Devolver tudo</button>
                    <button type="button" class="fis-mini" onclick="devolverTudoFis(this, false)">Zerar</button>
                </div>
                <div class="fis-tabela-rolagem">
                    <table class="fis-tabela">
                        <thead><tr><th>#</th><th>Item na nota</th><th class="fis-num">${lado.qtd}</th><th class="fis-num">Já devolvido</th><th class="fis-num">Unit.</th><th>Devolver</th><th class="fis-num">Total</th><th>Estoque</th></tr></thead>
                        <tbody>${linhas}</tbody>
                    </table>
                </div>
            </fieldset>
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">4</span> Transporte</legend>
                <div class="fis-grade">
                    ${campoFis('Frete por conta de', `<select class="fis-input" name="modalidade_frete">${opcoesFis([['9', 'Sem frete'], ['0', 'Emitente (CIF)'], ['1', 'Destinatário (FOB)'], ['2', 'Terceiros']], String(o.modalidade_frete ?? '9'))}</select>`)}
                    ${campoFis('Transportadora', `<select class="fis-input" name="transportadora" onchange="trocarTransportadoraNFe(this)">
                        <option value="">Sem transportadora</option>
                        ${transportadoras.map(t => `<option value="${escFis(t.id)}" ${String(o.transportador?.id || '') === String(t.id) ? 'selected' : ''}>${escFis(t.razao_social || t.nome)}${t.cnpj ? ` · ${escFis(docFormatadoFis(t.cnpj))}` : ''}</option>`).join('')}
                    </select>`, 'fis-largo')}
                    ${campoFis('Volumes', inputFis('volumes', o.volumes || '', 'type="number" min="1" step="1" inputmode="numeric"'))}
                </div>
            </fieldset>
            <fieldset class="fis-passo">
                <legend><span class="fis-num-passo">5</span> Complementos</legend>
                ${campoFis('Informações complementares <small>(o texto "Devolução referente à NF-e…" com a chave entra sozinho)</small>', `<textarea class="fis-input" name="informacoes_complementares" rows="2">${escFis(o.informacoes_complementares || '')}</textarea>`)}
            </fieldset>
            <div class="fis-previa" data-previa></div>
        </div>`
    popup({
        titulo: inicial.id ? `Editar devolução` : lado.titulo,
        linhas: [{ elemento }],
        botoes: [
            { texto: 'Espelho', img: 'pdf', funcao: 'espelhoEmissaoFis(this)' },
            { texto: 'Salvar rascunho', img: 'salvo', funcao: 'salvarEmissaoFis(false, this)' },
            { texto: 'Emitir', img: 'concluido', funcao: 'salvarEmissaoFis(true, this)' }
        ]
    })
    agendarPreviaFis()
}

function devolverTudoFis(botao, tudo) {
    const form = botao.closest('[data-form-devolucao]')
    form.querySelectorAll('[data-devolver]:not(:disabled)').forEach(input => { input.value = tudo ? input.dataset.maximo : '' })
    agendarPreviaFis()
}

function lerDevolucaoFis(form) {
    const v = n => form.querySelector(`[name="${n}"]`)?.value?.trim() ?? ''
    const transportadora = (opcoesEmissaoFiscal?.transportadoras || []).find(t => String(t.id) === v('transportadora'))
    return {
        modelo: 'NFE',
        app: form.dataset.app,
        operacao_id: v('operacao_id'),
        destinatario: { documento: form.dataset.participante },
        devolucao: {
            origem_id: form.dataset.origemId || undefined,
            chave: form.dataset.chave,
            rascunho_id: form.dataset.id || undefined,
            itens: [...form.querySelectorAll('[data-devolver]')]
                .map(i => ({ n_item: Number(i.dataset.devolver), quantidade: Number(i.value) || 0 }))
                .filter(i => i.quantidade > 0)
        },
        opcoes: {
            modalidade_frete: v('modalidade_frete'),
            informacoes_complementares: v('informacoes_complementares'),
            transportador: transportadora ? {
                id: transportadora.id, nome: transportadora.razao_social || transportadora.nome, documento: soDigFis(transportadora.cnpj),
                inscricao_estadual: transportadora.inscricao_estadual || '', endereco: enderecoComNumero(transportadora),
                municipio: String(transportadora.cidade || '').replace(/\s*\([A-Z]{2}\)\s*$/, ''), uf: transportadora.estado || ''
            } : undefined,
            volumes: Number(v('volumes')) || undefined
        }
    }
}

// Faixa da nota: sendo devolução, de qual nota e o que fez no Financeiro; tendo devoluções, a lista delas.
function blocoDevolucaoFis(d, devolucoes = [], origem = null) {
    const partes = []
    if (d.devolucao_tipo) {
        const fin = d.devolucao_financeiro
        const abatido = (fin?.abatidas || []).reduce((a, x) => a + Number(x.abatido || 0), 0)
        const resumoFin = !fin ? ''
            : fin.aviso ? `<br><small>${escFis(fin.aviso)}</small>`
            : `<br><small>Financeiro: ${abatido ? `${dinheiro(abatido)} abatido(s) em ${fin.abatidas.length} fatura(s) da nota de origem` : ''}${abatido && fin.credito?.length ? ' · ' : ''}${fin.credito?.length ? `fatura de crédito de ${dinheiro(Number(fin.valor) - abatido)}` : ''}</small>`
        partes.push(`<div class="fis-info">${escFis(DEVOLUCAO_FISCAL[d.devolucao_tipo]?.explica || 'Devolução')}:
            ${origem ? `<span class="fis-link" onclick="abrirDocumentoFiscal('${escFis(origem.id)}')">NF-e ${escFis(origem.numero || '')}${origem.participante_nome ? ` · ${escFis(origem.participante_nome)}` : ''}</span>`
                : `NF-e de chave <code>${escFis(d.devolucao_chave || '')}</code>${d.devolucao_tipo === 'FORNECEDOR' ? '' : ' (venda do Omie)'}`}${resumoFin}</div>`)
    }
    if (devolucoes.length)
        partes.push(`
            <div class="fis-secao">
                <div class="fis-secao-topo"><b>Devoluções desta nota</b> <span class="fis-contador">${devolucoes.length}</span></div>
                <table class="fis-tabela"><tbody>${devolucoes.map(x => `
                    <tr>
                        <td>${etiquetaFis(DEVOLUCAO_FISCAL, x.devolucao_tipo)}</td>
                        <td><b>${escFis(x.numero || '(rascunho)')}</b></td>
                        <td>${etiquetaFis(STATUS_FISCAL, x.status)}</td>
                        <td class="fis-num">${dinheiro(x.valor_total || 0)}</td>
                        <td><button type="button" class="fis-mini" onclick="abrirDocumentoFiscal('${escFis(x.id)}')">Abrir</button></td>
                    </tr>`).join('')}</tbody></table>
            </div>`)
    return partes.join('')
}

// ================================================================ CONFIGURAÇÃO

const estadoConfigFis = { aba: 'empresas', dados: null }

async function telaConfigFiscal(aba = estadoConfigFis.aba) {
    estadoConfigFis.aba = aba
    overlayAguarde()
    try {
        estadoConfigFis.dados = await apiFiscal('config')
        removerOverlay()
    } catch (err) {
        removerOverlay()
        return popup({ mensagem: mensagemErroEst(err) })
    }
    const abas = { empresas: 'Empresas', operacoes: 'Operações (NF-e)', servicos: 'Serviços (NFS-e)', backup: 'Backup de XMLs' }
    tela.innerHTML = `
        <div class="pagina-conteudo fis-pagina">
            <div class="cabecalho-pagina"><h2>Configuração fiscal</h2></div>
            <div class="fis-painel">
                <nav class="fis-abas" role="group" aria-label="Seção">${Object.entries(abas).map(([k, t]) => `
                    <button type="button" class="${k === aba ? 'ativa' : ''}" aria-pressed="${k === aba}" onclick="telaConfigFiscal('${k}')">${t}</button>`).join('')}</nav>
                <div class="fis-explica">${{
                    empresas: 'Dados das empresas emitentes (vieram do cadastro do Omie). <b>Ambiente</b>: homologação emite notas de teste, sem valor fiscal; só adm/diretoria passam para produção. O token da Focus NFe fica no servidor (SCRIPTS/config.js).',
                    operacoes: 'Perfis de operação copiados das notas emitidas pelo Omie (CFOP, CST e alíquotas). Na emissão, o GCS escolhe o CFOP interno ou interestadual pela UF do destinatário e calcula ICMS, PIS/COFINS (base sem ICMS) e IBS/CBS. <b>Confira com a contabilidade antes de ir para produção.</b>',
                    servicos: 'Serviços das NFS-e (copiados das notas do Omie de mai–nov/2026): item da LC 116, código de tributação nacional, NBS, alíquota de ISS e retenções federais padrão.',
                    backup: 'XMLs e PDFs guardados no GCS: as notas emitidas e recebidas pelo GCS e, como backup, as NF-e e NFS-e emitidas pelo Omie (o servidor baixa uma a uma; as novas entram sozinhas). Os PDFs ficam em disco na VPS.'
                }[aba]}</div>
                <div data-config-fiscal>${{ empresas: htmlConfigEmpresas, operacoes: htmlConfigOperacoes, servicos: htmlConfigServicos, backup: () => '<div class="fis-vazio">Carregando…</div>' }[aba](estadoConfigFis.dados)}</div>
            </div>
        </div>`
    if (aba === 'backup') carregarBackupXmlsFis()
}

// ---------------------------------------------------------------- backup de XMLs

async function carregarBackupXmlsFis() {
    const alvo = document.querySelector('[data-config-fiscal]')
    if (!alvo) return
    try {
        const r = await apiFiscal('backup/xmls')
        const empresas = (estadoConfigFis.dados?.empresas || []).map(e => e.app)
        const hoje = new Date()
        const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
        const inicioMes = iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1))
        alvo.innerHTML = `
            <div class="fis-secao">
                <div class="fis-secao-topo"><b>Notas emitidas pelo Omie</b> ${r.rodando ? '<small class="fis-secao-info">baixando agora…</small>' : ''}</div>
                <table class="fis-tabela fis-backup-tabela">
                    <thead><tr><th>Empresa</th><th>Modelo</th><th class="fis-num">Notas</th><th class="fis-num">XMLs no GCS</th><th class="fis-num">XMLs faltam</th><th class="fis-num">XML com erro</th><th class="fis-num">PDFs no GCS</th><th class="fis-num">PDFs faltam</th></tr></thead>
                    <tbody>${r.omie.map(x => `
                        <tr><td>${escFis(x.app)}</td><td>${x.modelo === 'NFSE' ? 'NFS-e' : 'NF-e'}</td><td class="fis-num">${x.notas}</td><td class="fis-num"><b>${x.guardados}</b></td>
                            <td class="fis-num">${Number(x.notas) - Number(x.guardados) || ''}</td><td class="fis-num">${Number(x.com_erro) || ''}</td>
                            <td class="fis-num"><b>${Number(x.pdfs) || 0}</b></td><td class="fis-num">${Number(x.notas) - Number(x.pdfs || 0) || ''}</td></tr>`).join('')}</tbody>
                </table>
                <small class="fis-dica">Do GCS: ${r.gcs?.emitidas || 0} emitida(s) e ${r.gcs?.recebidas || 0} recebida(s) com XML; ${r.gcs?.pdfs || 0} PDF(s) guardados.</small>
            </div>
            <div class="fis-secao" data-exportar-xmls>
                <div class="fis-secao-topo"><b>Baixar XMLs</b> <small class="fis-secao-info">um ZIP por empresa / emitidas ou recebidas / mês</small></div>
                <div class="fis-grade">
                    ${campoFis('De', inputFis('de', inicioMes, 'type="date"'))}
                    ${campoFis('Até', inputFis('ate', iso(hoje), 'type="date"'))}
                    ${campoFis('Empresa', `<select class="fis-input" name="app"><option value="">Todas</option>${empresas.map(a => `<option value="${escFis(a)}">${escFis(a)}</option>`).join('')}</select>`)}
                    ${campoFis('Notas', `<select class="fis-input" name="tipo">${opcoesFis([['todas', 'Emitidas e recebidas'], ['emitidas', 'Só emitidas'], ['recebidas', 'Só recebidas']], 'todas')}</select>`)}
                </div>
                <div class="fis-acoes-claras"><button type="button" class="fis-botao" onclick="exportarXmlsFis(this)">Baixar ZIP</button></div>
            </div>`
    } catch (err) {
        alvo.innerHTML = `<div class="fis-erros">${mensagemErroEst(err)}</div>`
    }
}

async function exportarXmlsFis(botao) {
    const caixa = botao.closest('[data-exportar-xmls]')
    const v = n => caixa.querySelector(`[name="${n}"]`)?.value || ''
    if (!v('de') || !v('ate')) return popup({ mensagem: 'Informe o período.' })
    try {
        overlayAguarde()
        const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
        const r = await fetch(`${api}/fiscal/backup/exportar`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ de: v('de'), ate: v('ate'), app: v('app') || null, tipo: v('tipo') })
        })
        if (!r.ok) {
            const j = await r.json().catch(() => ({}))
            throw new Error(j.mensagem || `Falha ao gerar o ZIP (${r.status})`)
        }
        const blob = await r.blob()
        removerOverlay()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = (r.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/) || [])[1] || 'xmls.zip'
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
        removerOverlay()
        popup({ mensagem: escFis(err.message) })
    }
}

function htmlConfigEmpresas({ empresas }) {
    return `<div class="fis-cartoes-empresa">${empresas.map(e => `
        <div class="fis-cartao-empresa" data-empresa="${escFis(e.app)}">
            <div class="fis-secao-topo"><b>${escFis(e.app)}</b> <small>${escFis(e.razao_social)}</small></div>
            <div class="fis-chips">
                ${e.crt === 1 ? etiquetaEst('Simples Nacional', '#7c3aed') : etiquetaEst('Regime normal', '#2563eb')}
                ${etiquetaEst(`Focus homologação ${e.focus_homologacao ? '✓' : '✗'}`, e.focus_homologacao ? '#15803d' : '#94a3b8')}
                ${etiquetaEst(`Focus produção ${e.focus_producao ? '✓' : '✗'}`, e.focus_producao ? '#15803d' : '#94a3b8')}
                ${e.ativo ? '' : etiquetaEst('Desativada', '#b91c1c')}
            </div>
            <div class="fis-grade">
                ${campoFis('CNPJ', `<input class="fis-input" value="${docFormatadoFis(e.cnpj)}" disabled>`)}
                ${campoFis('Inscrição estadual', inputFis('inscricao_estadual', e.inscricao_estadual))}
                ${campoFis('Inscrição municipal', inputFis('inscricao_municipal', e.inscricao_municipal))}
                ${campoFis('CRT', `<select class="fis-input" name="crt">${opcoesFis([['1', '1 · Simples Nacional'], ['2', '2 · Simples (excesso)'], ['3', '3 · Regime normal']], e.crt)}</select>`)}
                ${campoFis('Município', `<input class="fis-input" value="${escFis(`${e.municipio}/${e.uf} (${e.codigo_municipio})`)}" disabled>`)}
                ${campoFis('Ambiente', `<select class="fis-input" name="ambiente">${opcoesFis([['homologacao', 'Homologação (teste)'], ['producao', 'PRODUÇÃO']], e.ambiente)}</select>`)}
                ${campoFis('Série NF-e', inputFis('serie_nfe', e.serie_nfe, 'type="number" min="1"'))}
                ${campoFis('NFS-e', `<select class="fis-input" name="nfse_padrao">${opcoesFis([['nacional', 'Padrão nacional'], ['municipal', 'Sistema da prefeitura']], e.nfse_padrao)}</select>`)}
            </div>
            <div class="fis-chips">
                <label class="fis-check"><input type="checkbox" name="emite_nfe" ${e.emite_nfe ? 'checked' : ''}> Emite NF-e</label>
                <label class="fis-check"><input type="checkbox" name="emite_nfse" ${e.emite_nfse ? 'checked' : ''}> Emite NFS-e</label>
                <label class="fis-check"><input type="checkbox" name="recebe_notas" ${e.recebe_notas ? 'checked' : ''}> Busca notas recebidas</label>
                <label class="fis-check"><input type="checkbox" name="ativo" ${e.ativo ? 'checked' : ''}> Ativa</label>
            </div>
            ${campoFis('Descrição padrão do serviço na NFS-e <small>(vem pronta na Discriminação do serviço; pelo fluxo, seguida do contrato/pedido; o usuário pode alterar)</small>', `<textarea class="fis-input" name="nfse_descricao" rows="3" maxlength="2000" placeholder="Ex.: Serviços de manutenção predial e instalações elétricas…">${escFis(e.nfse_descricao || '')}</textarea>`)}
            ${campoFis('Rodapé padrão da NFS-e <small>(vem pronto na emissão; o usuário pode alterar)</small>', `<textarea class="fis-input" name="nfse_rodape" rows="3" maxlength="1000" placeholder="Ex.: dados bancários, aviso de retenção, texto do Simples Nacional…">${escFis(e.nfse_rodape || '')}</textarea>`)}
            ${e.observacao ? `<small class="fis-dica">${escFis(e.observacao)}</small>` : ''}
            <div class="fis-acoes-claras"><button type="button" class="fis-botao" onclick="salvarEmpresaFiscal('${escFis(e.app)}')">Salvar ${escFis(e.app)}</button></div>
            ${htmlCertificadoFis(e)}
        </div>`).join('')}</div>`
}

// Certificado digital A1 da empresa: usado pelo GCS para consultar direto o Ambiente Nacional e a SEFAZ
// (a emissão continua com o certificado que está no painel da Focus). Enviar/remover: só adm/diretoria.
function htmlCertificadoFis(e) {
    const c = e.certificado
    const dataBR = d => d ? new Date(d).toLocaleDateString('pt-BR') : '—'
    let situacao = etiquetaEst('Sem certificado', '#94a3b8')
    if (c) {
        const dias = Math.ceil((new Date(c.valido_ate) - Date.now()) / 86400000)
        situacao = dias < 0 ? etiquetaEst(`Vencido em ${dataBR(c.valido_ate)}`, '#b91c1c')
            : dias <= 30 ? etiquetaEst(`Vence em ${dias} dia(s)`, '#d97706')
                : etiquetaEst(`Válido até ${dataBR(c.valido_ate)}`, '#15803d')
    }
    const app = escFis(e.app)
    return `
        <div class="fis-cert" data-certificado="${app}">
            <div class="fis-cert-topo">
                <b>Certificado digital A1</b> ${situacao}
                ${c ? `<button type="button" class="fis-cert-remover" onclick="removerCertificadoFis('${app}')">Remover</button>` : ''}
            </div>
            ${c ? `
            <div class="fis-cert-resumo">
                <div><span>Titular</span><b>${escFis(c.titular || '—')}</b></div>
                <div><span>CNPJ</span><b>${docFormatadoFis(c.cnpj)}</b></div>
                <div><span>Validade</span><b>${dataBR(c.valido_de)} a ${dataBR(c.valido_ate)}</b></div>
                <div><span>Enviado</span><b>${escFis(c.enviado_por || '—')} · ${new Date(c.enviado_em).toLocaleDateString('pt-BR')}</b></div>
            </div>` : ''}
            <div class="fis-cert-envio">
                <label class="fis-cert-arquivo">
                    <input type="file" name="cert_arquivo" accept=".pfx,.p12,application/x-pkcs12"
                        onchange="this.nextElementSibling.textContent = this.files[0]?.name || 'Escolher arquivo .pfx'; this.parentElement.classList.toggle('escolhido', !!this.files[0])">
                    <span>Escolher arquivo .pfx</span>
                </label>
                <input class="fis-input fis-cert-senha" type="password" name="cert_senha" placeholder="Senha do certificado" autocomplete="new-password">
                <button type="button" class="fis-cert-enviar" onclick="enviarCertificadoFis('${app}')">${c ? 'Trocar' : 'Enviar'}</button>
            </div>
            <small class="fis-dica">Guardado cifrado no servidor, para o GCS conferir no Portal Nacional e na SEFAZ as notas canceladas por fora. A emissão usa o certificado do painel da Focus: ao renovar, envie nos dois.</small>
        </div>`
}

async function enviarCertificadoFis(app) {
    const caixa = document.querySelector(`[data-certificado="${CSS.escape(app)}"]`)
    const arquivo = caixa.querySelector('[name="cert_arquivo"]').files[0]
    const senha = caixa.querySelector('[name="cert_senha"]').value
    if (!arquivo) return popup({ mensagem: 'Escolha o arquivo .pfx do certificado.' })
    if (!senha) return popup({ mensagem: 'Informe a senha do certificado.' })
    if (arquivo.size > 100 * 1024) return popup({ mensagem: 'O arquivo passa de 100 KB: não parece um certificado A1.' })
    try {
        overlayAguarde()
        const base64 = await new Promise((ok, falha) => {
            const leitor = new FileReader()
            leitor.onload = () => ok(String(leitor.result).split(',')[1] || '')
            leitor.onerror = () => falha(new Error('Não foi possível ler o arquivo'))
            leitor.readAsDataURL(arquivo)
        })
        const r = await apiFiscal('config/certificado', { app, arquivo: base64, senha, nome: arquivo.name })
        removerOverlay()
        popup({ mensagem: `Certificado da ${escFis(app)} guardado: ${escFis(r.titular || '')}, válido até ${new Date(r.valido_ate).toLocaleDateString('pt-BR')}.`, imagem: 'imagens/concluido.png', tempo: 4 })
        telaConfigFiscal('empresas')
    } catch (err) {
        removerOverlay()
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function removerCertificadoFis(app) {
    const ok = await confirmarPopup({ titulo: 'Remover certificado', mensagem: `O GCS deixa de conferir direto no Portal Nacional e na SEFAZ as notas da <b>${escFis(app)}</b>. A emissão pela Focus não muda.`, textoConfirmar: 'Remover' })
    if (!ok) return
    try {
        await apiFiscal('config/certificado/remover', { app })
        popup({ mensagem: `Certificado da ${escFis(app)} removido.`, imagem: 'imagens/concluido.png', tempo: 3 })
        telaConfigFiscal('empresas')
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

async function salvarEmpresaFiscal(app) {
    const card = document.querySelector(`[data-empresa="${CSS.escape(app)}"]`)
    const v = n => card.querySelector(`[name="${n}"]`)
    const dados = {
        app,
        inscricao_estadual: soDigFis(v('inscricao_estadual').value),
        inscricao_municipal: soDigFis(v('inscricao_municipal').value),
        crt: Number(v('crt').value),
        ambiente: v('ambiente').value,
        serie_nfe: Number(v('serie_nfe').value) || 1,
        nfse_padrao: v('nfse_padrao').value,
        nfse_rodape: v('nfse_rodape').value.trim(),
        nfse_descricao: v('nfse_descricao').value.trim(),
        emite_nfe: v('emite_nfe').checked,
        emite_nfse: v('emite_nfse').checked,
        recebe_notas: v('recebe_notas').checked,
        ativo: v('ativo').checked
    }
    if (dados.ambiente === 'producao') {
        const ok = await confirmarPopup({ titulo: 'Produção', mensagem: `Notas emitidas pela <b>${escFis(app)}</b> passam a ter <b>valor fiscal</b>. Confirme que os testes em homologação foram feitos.`, textoConfirmar: 'Passar para produção' })
        if (!ok) return
    }
    try {
        await apiFiscal('config/salvar', { tipo: 'empresa', dados })
        opcoesEmissaoFiscal = null
        popup({ mensagem: `${escFis(app)} salva.`, imagem: 'imagens/concluido.png', tempo: 3 })
        telaConfigFiscal('empresas')
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function resumoRegrasFis(r = {}, crt) {
    const icms = r.icms || {}
    return [
        crt === 1 ? `CSOSN ${icms.csosn || '—'}` : `ICMS ${icms.cst || '—'}${icms.aliquota_interna ? ` ${icms.aliquota_interna}% / ${icms.aliquota_interestadual}% / imp. ${icms.aliquota_importado}%` : ''}`,
        `PIS ${r.pis?.cst || '—'} ${r.pis?.aliquota || 0}%`,
        `COFINS ${r.cofins?.cst || '—'} ${r.cofins?.aliquota || 0}%`,
        r.ipi?.cst ? `IPI ${r.ipi.cst}` : '',
        r.ibs_cbs?.cst ? `IBS/CBS ${r.ibs_cbs.cst}/${r.ibs_cbs.classificacao}` : ''
    ].filter(Boolean).join(' · ')
}

function htmlConfigOperacoes({ operacoes, empresas }) {
    const crt = Object.fromEntries(empresas.map(e => [e.app, e.crt]))
    return `
        <div class="fis-acoes-claras"><button type="button" class="fis-botao" onclick="formularioOperacaoFiscal()">+ Nova operação</button></div>
        <div class="fis-tabela-rolagem fis-alta"><table class="fis-tabela">
            <thead><tr><th>Empresa</th><th>Operação</th><th>Natureza</th><th>CFOP</th><th>Tributação</th><th>Estoque</th><th></th></tr></thead>
            <tbody>${operacoes.map(o => `
                <tr class="${o.ativo ? '' : 'fis-estornado'}">
                    <td>${escFis(o.app)}</td>
                    <td><b>${escFis(o.descricao)}</b>${o.exige_nota_referenciada ? '<small>exige nota referenciada</small>' : ''}</td>
                    <td><small>${escFis(o.natureza_operacao)}</small></td>
                    <td>${escFis(o.cfop_interno)} / ${escFis(o.cfop_interestadual)}</td>
                    <td><small>${escFis(resumoRegrasFis(o.regras, crt[o.app]))}</small></td>
                    <td>${o.movimenta_estoque === 'SAIDA' ? 'Saída' : o.movimenta_estoque === 'ENTRADA' ? 'Entrada' : '—'}</td>
                    <td><button type="button" class="fis-mini" onclick="formularioOperacaoFiscal('${escFis(o.id)}')">Editar</button></td>
                </tr>`).join('')}</tbody>
        </table></div>`
}

function formularioOperacaoFiscal(id = null, daNota = false) {
    const { operacoes, empresas } = estadoConfigFis.dados
    const o = operacoes.find(x => x.id === id) || { app: 'AC', regras: {}, ativo: true, tipo_documento: 1, finalidade: 1, movimenta_estoque: 'SAIDA' }
    const r = o.regras || {}
    const n = (nome, valor, extra = 'type="number" step="0.01"') => inputFis(nome, valor ?? '', extra)
    popup({
        titulo: id ? `Operação ${o.descricao}` : 'Nova operação',
        linhas: [{
            elemento: `
                <div class="fis-form" data-form-operacao data-id="${escFis(o.id || '')}" data-da-nota="${daNota ? '1' : ''}">
                    ${daNota ? avisoPerfilDaNotaFis(o.descricao) : ''}
                    <div class="fis-grade">
                        ${campoFis('Empresa', `<select class="fis-input" name="app" ${id ? 'disabled' : ''}>${opcoesFis(empresas.map(e => [e.app, e.app]), o.app)}</select>`)}
                        ${campoFis('Código', inputFis('codigo', o.codigo, id ? 'disabled' : 'placeholder="ex.: VENDA_DEMO"'))}
                        ${campoFis('Descrição', inputFis('descricao', o.descricao), 'fis-largo')}
                        ${campoFis('Natureza da operação (vai na nota)', inputFis('natureza_operacao', o.natureza_operacao, 'maxlength="60"'), 'fis-largo')}
                        ${campoFis('CFOP dentro da UF', inputFis('cfop_interno', o.cfop_interno, 'maxlength="5"'))}
                        ${campoFis('CFOP fora da UF', inputFis('cfop_interestadual', o.cfop_interestadual, 'maxlength="5"'))}
                        ${campoFis('Estoque', `<select class="fis-input" name="movimenta_estoque">${opcoesFis([['SAIDA', 'Dá saída'], ['', 'Não movimenta']], o.movimenta_estoque || '')}</select>`)}
                        ${campoFis('Finalidade', `<select class="fis-input" name="finalidade">${opcoesFis([['1', 'Normal'], ['4', 'Devolução'], ['2', 'Complementar'], ['3', 'Ajuste']], o.finalidade)}</select>`)}
                    </div>
                    <label class="fis-check"><input type="checkbox" name="exige_nota_referenciada" ${o.exige_nota_referenciada ? 'checked' : ''}> Exige chave da nota de origem (retorno/devolução)</label>
                    <fieldset class="fis-passo"><legend>ICMS</legend><div class="fis-grade">
                        ${campoFis('CST (regime normal)', inputFis('icms_cst', r.icms?.cst, 'maxlength="2"'))}
                        ${campoFis('CSOSN (Simples)', inputFis('icms_csosn', r.icms?.csosn, 'maxlength="3"'))}
                        ${campoFis('Alíquota interna %', n('icms_aliquota_interna', r.icms?.aliquota_interna))}
                        ${campoFis('Interestadual %', n('icms_aliquota_interestadual', r.icms?.aliquota_interestadual))}
                        ${campoFis('Importados fora da UF %', n('icms_aliquota_importado', r.icms?.aliquota_importado))}
                        ${campoFis('Crédito Simples %', n('icms_aliquota_credito', r.icms?.aliquota_credito))}
                    </div></fieldset>
                    <fieldset class="fis-passo"><legend>PIS / COFINS / IPI</legend><div class="fis-grade">
                        ${campoFis('PIS CST', inputFis('pis_cst', r.pis?.cst, 'maxlength="2"'))}
                        ${campoFis('PIS %', n('pis_aliquota', r.pis?.aliquota))}
                        ${campoFis('COFINS CST', inputFis('cofins_cst', r.cofins?.cst, 'maxlength="2"'))}
                        ${campoFis('COFINS %', n('cofins_aliquota', r.cofins?.aliquota))}
                        ${campoFis('IPI CST', inputFis('ipi_cst', r.ipi?.cst, 'maxlength="2"'))}
                        ${campoFis('IPI enquadramento', inputFis('ipi_enquadramento', r.ipi?.enquadramento, 'maxlength="3"'))}
                    </div></fieldset>
                    <fieldset class="fis-passo"><legend>IBS / CBS (regime normal)</legend><div class="fis-grade">
                        ${campoFis('CST', inputFis('ibs_cst', r.ibs_cbs?.cst, 'maxlength="3"'))}
                        ${campoFis('cClassTrib', inputFis('ibs_classificacao', r.ibs_cbs?.classificacao, 'maxlength="6"'))}
                        ${campoFis('CBS %', n('cbs_aliquota', r.ibs_cbs?.cbs_aliquota))}
                        ${campoFis('IBS UF %', n('ibs_uf_aliquota', r.ibs_cbs?.ibs_uf_aliquota))}
                        ${campoFis('IBS Mun %', n('ibs_mun_aliquota', r.ibs_cbs?.ibs_mun_aliquota))}
                    </div></fieldset>
                    ${campoFis('Informações complementares padrão', `<textarea class="fis-input" name="informacoes_complementares" rows="2">${escFis(o.informacoes_complementares || '')}</textarea>`)}
                    <label class="fis-check"><input type="checkbox" name="ativo" ${o.ativo ? 'checked' : ''}> Ativa</label>
                </div>`
        }],
        botoes: [{ texto: 'Salvar', img: 'concluido', funcao: 'salvarOperacaoFiscal(this)' }]
    })
}

async function salvarOperacaoFiscal(botao) {
    const f = document.querySelector('[data-form-operacao]')
    const v = n => f.querySelector(`[name="${n}"]`)?.value?.trim() ?? ''
    const num = n => v(n) === '' ? undefined : Number(v(n).replace(',', '.'))
    const limpo = o => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined && x !== ''))
    const original = estadoConfigFis.dados.operacoes.find(o => o.id === f.dataset.id) || {}
    const dados = {
        id: f.dataset.id || undefined,
        app: v('app'), codigo: v('codigo'), descricao: v('descricao'), natureza_operacao: v('natureza_operacao'),
        cfop_interno: v('cfop_interno'), cfop_interestadual: v('cfop_interestadual'),
        movimenta_estoque: v('movimenta_estoque') || null, finalidade: Number(v('finalidade')), tipo_documento: 1,
        exige_nota_referenciada: f.querySelector('[name="exige_nota_referenciada"]').checked,
        informacoes_complementares: v('informacoes_complementares'),
        ativo: f.querySelector('[name="ativo"]').checked,
        ordem: original.ordem,
        regras: {
            ...(original.regras || {}),
            icms: limpo({ ...(original.regras?.icms || {}), cst: v('icms_cst'), csosn: v('icms_csosn'), aliquota_interna: num('icms_aliquota_interna'), aliquota_interestadual: num('icms_aliquota_interestadual'), aliquota_importado: num('icms_aliquota_importado'), aliquota_credito: num('icms_aliquota_credito') }),
            pis: limpo({ cst: v('pis_cst'), aliquota: num('pis_aliquota') }),
            cofins: limpo({ cst: v('cofins_cst'), aliquota: num('cofins_aliquota') }),
            ipi: limpo({ cst: v('ipi_cst'), enquadramento: v('ipi_enquadramento') }),
            ibs_cbs: limpo({ cst: v('ibs_cst'), classificacao: v('ibs_classificacao'), cbs_aliquota: num('cbs_aliquota'), ibs_uf_aliquota: num('ibs_uf_aliquota'), ibs_mun_aliquota: num('ibs_mun_aliquota') })
        }
    }
    try {
        await apiFiscal('config/salvar', { tipo: 'operacao', dados })
        opcoesEmissaoFiscal = null
        removerPopup(botao?.closest('.popup')?.id)
        if (f.dataset.daNota) await voltarParaNotaFis('operacao', original)
        else telaConfigFiscal('operacoes')
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

function htmlConfigServicos({ servicos }) {
    const ret = r => ['pis', 'cofins', 'csll', 'ir', 'inss'].filter(t => Number(r?.[t]?.aliquota))
        .map(t => `${t.toUpperCase()} ${r[t].aliquota}%${r[t].reter ? ' (retém)' : ''}`).join(' · ')
    return `
        <div class="fis-acoes-claras"><button type="button" class="fis-botao" onclick="formularioServicoFiscal()">+ Novo serviço</button></div>
        <div class="fis-tabela-rolagem fis-alta"><table class="fis-tabela">
            <thead><tr><th>Empresa</th><th>Serviço</th><th>LC 116</th><th>Cód. nacional</th><th>NBS</th><th>ISS</th><th>Retenções federais</th><th></th></tr></thead>
            <tbody>${servicos.map(s => `
                <tr class="${s.ativo ? '' : 'fis-estornado'}">
                    <td>${escFis(s.app)}</td><td><b>${escFis(s.descricao)}</b></td><td>${escFis(s.codigo_lc116)}</td>
                    <td>${escFis(s.codigo_tributacao_nacional)}${s.codigo_tributacao_municipal ? `<small>mun. ${escFis(s.codigo_tributacao_municipal)}</small>` : ''}</td>
                    <td>${escFis(s.codigo_nbs || '')}</td><td>${String(s.aliquota_iss).replace('.', ',')}%${s.iss_retido ? ' <small>retido</small>' : ''}</td>
                    <td><small>${escFis(ret(s.retencoes))}</small></td>
                    <td><button type="button" class="fis-mini" onclick="formularioServicoFiscal('${escFis(s.id)}')">Editar</button></td>
                </tr>`).join('')}</tbody>
        </table></div>`
}

function formularioServicoFiscal(id = null, daNota = false) {
    const { servicos, empresas } = estadoConfigFis.dados
    const s = servicos.find(x => x.id === id) || { app: 'AC', retencoes: {}, ativo: true }
    const r = s.retencoes || {}
    const ib = s.ibs_cbs || {}
    popup({
        titulo: id ? `Serviço ${s.descricao}` : 'Novo serviço',
        linhas: [{
            elemento: `
                <div class="fis-form" data-form-servico data-id="${escFis(s.id || '')}" data-da-nota="${daNota ? '1' : ''}">
                    ${daNota ? avisoPerfilDaNotaFis(s.descricao) : ''}
                    <div class="fis-grade">
                        ${campoFis('Empresa', `<select class="fis-input" name="app" ${id ? 'disabled' : ''}>${opcoesFis(empresas.map(e => [e.app, e.app]), s.app)}</select>`)}
                        ${campoFis('Descrição', inputFis('descricao', s.descricao), 'fis-largo')}
                        ${campoFis('Item LC 116', inputFis('codigo_lc116', s.codigo_lc116, 'placeholder="14.02"'))}
                        ${campoFis('Código nacional (6 dígitos)', inputFis('codigo_tributacao_nacional', s.codigo_tributacao_nacional, `maxlength="6" ${id ? 'disabled' : ''}`))}
                        ${campoFis('Código municipal', inputFis('codigo_tributacao_municipal', s.codigo_tributacao_municipal))}
                        ${campoFis('NBS', inputFis('codigo_nbs', s.codigo_nbs, 'maxlength="9"'))}
                        ${campoFis('CNAE', inputFis('cnae', s.cnae, 'maxlength="7"'))}
                        ${campoFis('ISS %', inputFis('aliquota_iss', s.aliquota_iss, 'type="number" step="0.01"'))}
                    </div>
                    <label class="fis-check"><input type="checkbox" name="iss_retido" ${s.iss_retido ? 'checked' : ''}> ISS retido pelo tomador (padrão)</label>
                    <fieldset class="fis-passo"><legend>Retenções federais (padrão)</legend><div class="fis-grade">
                        ${['pis', 'cofins', 'csll', 'ir', 'inss'].map(t => campoFis(`${t.toUpperCase()} %`, `
                            <div class="fis-com-check">${inputFis(`${t}_aliquota`, r[t]?.aliquota ?? '', 'type="number" step="0.01"')}
                            <label class="fis-check"><input type="checkbox" name="${t}_reter" ${r[t]?.reter ? 'checked' : ''}> reter</label></div>`)).join('')}
                    </div></fieldset>
                    <fieldset class="fis-passo"><legend>IBS / CBS (regime normal; em branco no Simples)</legend><div class="fis-grade">
                        ${campoFis('CST', inputFis('ibs_cst', ib.cst, 'maxlength="3" placeholder="000"'))}
                        ${campoFis('cClassTrib', inputFis('ibs_classificacao', ib.classificacao, 'maxlength="6" placeholder="000001"'))}
                        ${campoFis('Indicador da operação (cIndOp)', `<select class="fis-input" name="ibs_indicador_operacao">${opcoesFis([
                            ['', '—'],
                            ['050102', '050102 · serviço sobre bem móvel, fora do estabelecimento'],
                            ['050101', '050101 · serviço sobre bem móvel, no estabelecimento'],
                            ['100301', '100301 · demais serviços (domicílio do tomador)'],
                            ...(ib.indicador_operacao && !['050102', '050101', '100301'].includes(ib.indicador_operacao) ? [[ib.indicador_operacao, ib.indicador_operacao]] : [])
                        ], ib.indicador_operacao || '')}</select>`, 'fis-largo')}
                    </div><p class="fis-dica">Base, alíquotas e valores do IBS/CBS são calculados pelo Sistema Nacional da NFS-e.</p></fieldset>
                    ${campoFis('Discriminação padrão', `<textarea class="fis-input" name="discriminacao_padrao" rows="3">${escFis(s.discriminacao_padrao || '')}</textarea>`)}
                    <label class="fis-check"><input type="checkbox" name="ativo" ${s.ativo ? 'checked' : ''}> Ativo</label>
                </div>`
        }],
        botoes: [{ texto: 'Salvar', img: 'concluido', funcao: 'salvarServicoFiscal(this)' }]
    })
}

async function salvarServicoFiscal(botao) {
    const f = document.querySelector('[data-form-servico]')
    const v = n => f.querySelector(`[name="${n}"]`)?.value?.trim() ?? ''
    const marcado = n => f.querySelector(`[name="${n}"]`)?.checked
    const original = estadoConfigFis.dados.servicos.find(s => s.id === f.dataset.id) || {}
    const retencoes = {}
    for (const t of ['pis', 'cofins', 'csll', 'ir', 'inss'])
        retencoes[t] = { aliquota: Number(v(`${t}_aliquota`).replace(',', '.')) || 0, reter: marcado(`${t}_reter`) }
    const dados = {
        id: f.dataset.id || undefined, app: v('app'), descricao: v('descricao'), codigo_lc116: v('codigo_lc116'),
        codigo_tributacao_nacional: v('codigo_tributacao_nacional'), codigo_tributacao_municipal: v('codigo_tributacao_municipal'),
        codigo_nbs: v('codigo_nbs'), cnae: v('cnae'), aliquota_iss: Number(v('aliquota_iss').replace(',', '.')) || 0,
        iss_retido: marcado('iss_retido'), retencoes,
        ibs_cbs: Object.fromEntries(Object.entries({
            ...(original.ibs_cbs || {}),
            cst: v('ibs_cst'), classificacao: v('ibs_classificacao'), indicador_operacao: v('ibs_indicador_operacao')
        }).filter(([, x]) => x !== '' && x != null)),
        discriminacao_padrao: v('discriminacao_padrao'),
        ativo: marcado('ativo'), ordem: original.ordem
    }
    try {
        await apiFiscal('config/salvar', { tipo: 'servico', dados })
        opcoesEmissaoFiscal = null
        removerPopup(botao?.closest('.popup')?.id)
        if (f.dataset.daNota) await voltarParaNotaFis('servico', original)
        else telaConfigFiscal('servicos')
    } catch (err) {
        popup({ mensagem: mensagemErroEst(err) })
    }
}

// ================================================================ CRÉDITOS IBS/CBS (relatório)
// IBS/CBS destacado nas notas recebidas (vw_fiscal_credito_ibs_cbs, migrations/fiscal-credito-ibs-cbs.sql), para
// acompanhar o crédito potencial da reforma (CBS substitui PIS/COFINS em 2027). Visão geral: os cartões do topo
// seguem os filtros da tabela. Monofásico (ex.: combustível) só aparece como tipo de destaque; os litros continuam
// na view, fora da tela. Empresa no Simples (IAC) não aproveita no regime normal. Mesmo layout das listas (.fin-tela).

const POR_PAGINA_CRED_FIS = 50
const COLUNAS_TOTAL_CRED_FIS = ['valor_total', 'base_ibs_cbs', 'cbs', 'ibs', 'credito']
let somasCredFis = null, assinaturaCredFis = null
// Painel lateral dos indicadores (mesmo do Faturas a pagar/receber): aberto até a pessoa recolher.
let painelCredFisAberto = true

function alternarPainelCredFis(abrir = null) {
    const corpo = document.querySelector('[data-corpo-cred-fis]')
    if (!corpo) return
    const aberto = abrir ?? corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !aberto)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(aberto))
    if (botao) botao.title = `${aberto ? 'Recolher' : 'Mostrar'} os indicadores`
    painelCredFisAberto = aberto
}
const DESTAQUE_CRED_FIS = {
    DESTACADO: { texto: 'Destacado', cor: '#15803d' },
    PARCIAL: { texto: 'Parcial', cor: '#d97706' },
    MONOFASICO: { texto: 'Monofásico', cor: '#1e40af' },
    SEM_DESTAQUE: { texto: 'Sem destaque', cor: '#64748b' }
}

async function telaCreditosIbsCbs(filtroExtra = null) {
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fis-emitidas fis-creditos">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Créditos IBS/CBS <small class="fis-cred-sub">notas recebidas</small></h2>
                    <div class="fin-barra">
                        <button type="button" onclick="baixarExcelCreditosFis()" title="Todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>
                        <button type="button" onclick="explicarCreditosFis()">${iconeFin('ver')} Como ler</button>
                        ${filtroExtra ? `<button type="button" onclick="telaCreditosIbsCbs()">${iconeFin('fechar')} Limpar filtro</button>` : ''}
                    </div>
                </header>
                <div class="fin-corpo${painelCredFisAberto ? '' : ' recolhido'}" data-corpo-cred-fis>
                    <div class="fin-tabela-area" data-tabela-cred-fis></div>
                    <div class="fin-lateral fis-cred-lateral">
                        <button type="button" class="fin-recolher" onclick="alternarPainelCredFis()" aria-expanded="${painelCredFisAberto}"
                            title="${painelCredFisAberto ? 'Recolher' : 'Mostrar'} os indicadores">${iconeFin('seta')}</button>
                        <aside class="fin-painel fis-cred-painel">
                            <div class="fin-painel-cabeca" title="Indicadores: seguem os filtros da tabela">
                                <span class="fin-avatar">Σ</span>
                                <div class="fin-painel-texto"><b>Indicadores</b><small>Seguem os filtros da tabela. Clique para filtrar.</small></div>
                            </div>
                            <div class="fis-cred-inds" data-cartoes-creditos><small>Calculando…</small></div>
                        </aside>
                    </div>
                </div>
            </section>
        </div>`
    const area = document.querySelector('[data-tabela-cred-fis]')
    try {
        delete controles.creditosFis
        somasCredFis = null
        assinaturaCredFis = null
        area.innerHTML = await modTab({
            base: 'vw_fiscal_credito_ibs_cbs',
            pag: 'creditosFis',
            body: 'bodyCreditosFis',
            criarLinha: 'criarLinhaCreditoFis',
            caber: true,
            limite: POR_PAGINA_CRED_FIS,
            funcaoAdicional: ['aposCarregarCreditosFis'],
            filtrosFixos: { ...(filtroExtra || {}) },
            ordenar: [{ path: 'emissao', direcao: 'desc' }],
            colunas: {
                '': {},
                'Emissão': { chave: 'dia', tipoPesquisa: 'data' },
                'Competência': { chave: 'competencia', tipoPesquisa: 'select' },
                'Empresa': { chave: 'app', tipoPesquisa: 'select' },
                'Nº': { chave: 'numero', tipoPesquisa: 'nota' },
                'Fornecedor': { chave: 'participante_nome' },
                'CPF/CNPJ': { chave: 'participante_documento' },
                'Valor da nota': { chave: 'valor_total', tipoOrdenacao: 'numero' },
                'Base IBS/CBS': { chave: 'base_ibs_cbs', tipoOrdenacao: 'numero' },
                'CBS': { chave: 'cbs', tipoOrdenacao: 'numero' },
                'IBS': { chave: 'ibs', tipoOrdenacao: 'numero' },
                'Crédito': { chave: 'credito', tipoOrdenacao: 'numero' },
                'Destaque': { chave: 'destaque', tipoPesquisa: 'select' },
                'Aproveita': { chave: 'aproveitavel', tipoPesquisa: 'select', rotulos: { S: 'SIM', N: 'NÃO (SIMPLES)' } },
                'Entrada': { chave: 'entrada', tipoPesquisa: 'select' }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-cred-fis></div>')
        await paginacao('creditosFis')
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao abrir os créditos: ${escFis(err.message)}` })
    }
}

// Cartões do topo: mesmos filtros da tabela (recalculados quando os filtros mudam, em somarCreditosFis).
async function cartoesCreditosFis(filtros = {}) {
    const alvo = document.querySelector('[data-cartoes-creditos]')
    if (!alvo) return
    const base = 'vw_fiscal_credito_ibs_cbs'
    const com = extra => ({ ...(filtros || {}), ...extra })
    const soma = async (path, extra = {}) => {
        try { return await contarPorCampo({ base, path, modo: 'soma', filtros: com(extra) }) } catch { return null }
    }
    const contar = async path => {
        try { return await contarPorCampo({ base, path, filtros }) } catch { return null }
    }
    const S = { op: '=', value: 'S' }, N = { op: '=', value: 'N' }
    const [credito, cbs, ibs, notas, simples, destaques, entradas] = await Promise.all([
        soma('credito', { aproveitavel: S }),
        soma('cbs', { aproveitavel: S }),
        soma('ibs', { aproveitavel: S }),
        soma('valor_total'),
        soma('credito', { aproveitavel: N }),
        contar('destaque'),
        contar('entrada')
    ])
    if (!document.querySelector('[data-cartoes-creditos]')) return
    const din = r => r == null ? '—' : dinheiro(Number(r.total) || 0)
    const qtd = n => Number(n || 0).toLocaleString('pt-BR')
    const totalNotas = Number(notas?.todos) || 0
    const comDestaque = (Number(destaques?.DESTACADO) || 0) + (Number(destaques?.PARCIAL) || 0)
    const pct = totalNotas ? Math.round(comDestaque / totalNotas * 100) : 0
    const pendentes = Number(entradas?.PENDENTE) || 0
    // Com ação: botão que filtra; sem ação: só informa.
    const cartao = (valor, texto, cor, acao, titulo) => acao
        ? `<button type="button" class="fis-cred-ind" style="--cor: ${cor}" onclick="${acao}" title="${escFis(titulo)}">
            <span>${texto}</span><b>${valor}</b><small>${escFis(titulo)}</small></button>`
        : `<div class="fis-cred-ind" style="--cor: ${cor}" title="${escFis(titulo)}">
            <span>${texto}</span><b>${valor}</b><small>${escFis(titulo)}</small></div>`
    alvo.innerHTML = `
        ${cartao(din(credito), 'Crédito (AC/HNK/HNW)', '#15803d', `telaCreditosIbsCbs({ aproveitavel: { op: '=', value: 'S' } })`, 'IBS + CBS destacados nas notas das empresas do regime normal. Clique para ver só elas.')}
        ${cartao(din(cbs), 'CBS', '#0f766e', '', 'Parte federal: substitui o PIS/COFINS a partir de 2027.')}
        ${cartao(din(ibs), 'IBS', '#1e40af', '', 'Parte de estados e municípios: cresce aos poucos até 2033.')}
        ${cartao(din(notas), `Valor de ${qtd(totalNotas)} nota${totalNotas === 1 ? '' : 's'}`, '#334155', '', 'Soma de todas as notas recebidas no filtro.')}
        ${cartao(`${pct}% <small>(${qtd(comDestaque)} de ${qtd(totalNotas)})</small>`, 'Notas com destaque', '#d97706', `telaCreditosIbsCbs({ destaque: { op: '=', value: 'SEM_DESTAQUE' } })`, 'O fornecedor informou o IBS/CBS na nota. Clique para ver as que vieram sem.')}
        ${cartao(qtd(pendentes), 'Sem entrada no GCS', pendentes ? '#b91c1c' : '#64748b', pendentes ? `telaCreditosIbsCbs({ entrada: { op: '=', value: 'PENDENTE' } })` : '', 'Ainda não lançadas no GCS: vale lançar todas, são a base do crédito.')}
        ${cartao(din(simples), 'IAC (Simples, não aproveita)', '#64748b', `telaCreditosIbsCbs({ aproveitavel: { op: '=', value: 'N' } })`, 'No Simples não há crédito, a não ser optando por recolher o IBS/CBS por fora.')}`
}

async function aposCarregarCreditosFis() {
    const tabela = document.getElementById('bodyCreditosFis')?.closest('table')
    if (!tabela) return
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.creditosFis?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (COLUNAS_TOTAL_CRED_FIS.includes(chave)) { td.dataset.totalCred = chave; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('creditosFis', { prefKey: 'creditos_ibs_cbs' })
    desenharRodapeCredFis()
    await somarCreditosFis()
}

async function somarCreditosFis() {
    const ctrl = controles.creditosFis
    if (!ctrl) return
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos)
    const assinatura = JSON.stringify(filtros)
    if (assinatura !== assinaturaCredFis) {
        assinaturaCredFis = assinatura
        cartoesCreditosFis(filtros || {})
        const somas = await Promise.all(COLUNAS_TOTAL_CRED_FIS.map(async path => {
            try { return Number((await contarPorCampo({ base: 'vw_fiscal_credito_ibs_cbs', path, modo: 'soma', filtros }))?.total || 0) } catch { return null }
        }))
        if (assinatura !== assinaturaCredFis) return
        somasCredFis = somas
    }
    COLUNAS_TOTAL_CRED_FIS.forEach((path, i) => {
        const td = document.querySelector(`[data-total-cred="${path}"]`)
        if (!td) return
        const v = somasCredFis?.[i]
        td.title = 'Total de todas as notas do filtro'
        td.innerHTML = `<span class="fin-sigma">Σ</span> ${v == null ? '—' : dinheiro(v)}`
    })
}

function desenharRodapeCredFis() {
    const alvo = document.querySelector('[data-rodape-cred-fis]')
    const ctrl = controles.creditosFis
    if (!alvo || !ctrl) return
    const total = Number(document.getElementById('resultados_creditosFis')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_CRED_FIS + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_CRED_FIS)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaCredFis(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} nota${total === 1 ? '' : 's'}</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaCredFis(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaCredFis(n) {
    const ctrl = controles.creditosFis
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeCredFis()
    ctrl.pagina = pagina
    await paginacao('creditosFis')
}

function criarLinhaCreditoFis(d) {
    const id = escFis(d.id)
    const abrir = `abrirDocumentoFiscal('${id}')`
    const din = v => Number(v) ? dinheiro(v) : '<span class="fin-vazio">—</span>'
    const dest = DESTAQUE_CRED_FIS[d.destaque] || {}
    return `
        <tr class="fin-linha${d.aproveitavel === 'N' ? ' fis-cred-simples' : ''}" ondblclick="${abrir}" title="Duplo clique abre a nota">
            <td class="fin-col-marcar"></td>
            <td class="fin-centro">${dataFis(d.emissao)}</td>
            <td class="fin-centro">${escFis(d.competencia || '')}</td>
            <td class="fin-centro">${escFis(d.app)}</td>
            <td class="fin-centro fin-doc"><span class="fis-link" onclick="event.stopPropagation(); ${abrir}" title="Abrir a nota">${escFis(d.numero || 'abrir')}</span></td>
            <td class="fin-obs fin-nome" title="${escFis(d.participante_nome || '')}"><span class="fin-obs-txt">${escFis(d.participante_nome || '')}</span></td>
            <td class="fin-centro fin-doc">${docFormatadoFis(d.participante_documento)}</td>
            <td class="fis-num">${din(d.valor_total)}</td>
            <td class="fis-num">${din(d.base_ibs_cbs)}</td>
            <td class="fis-num">${din(d.cbs)}</td>
            <td class="fis-num">${din(d.ibs)}</td>
            <td class="fis-num"><b>${din(d.credito)}</b></td>
            <td>${etiquetaEst(dest.texto || d.destaque || '', dest.cor)}</td>
            <td class="fin-centro">${d.aproveitavel === 'S' ? 'Sim' : '<small>Não (Simples)</small>'}</td>
            <td>${d.entrada === 'FEITA' ? etiquetaEst('Feita', '#15803d') : etiquetaEst('Pendente', '#d97706')}</td>
        </tr>`
}

function explicarCreditosFis() {
    popup({
        titulo: 'Créditos IBS/CBS · como ler',
        mensagem: `
            <div class="fis-explica" style="max-width: 640px; text-align: left">
                <p><b>O que é:</b> o IBS e a CBS que os fornecedores destacaram nas notas que recebemos. A partir de 2027 a CBS
                substitui o PIS/COFINS com <b>crédito amplo</b> (o IBS cresce até 2033); em 2026 é só teste (CBS 0,9% e IBS 0,1%).</p>
                <p><b>Destacado:</b> a nota traz o valor; é o crédito de referência. <b>Parcial:</b> só parte dos itens tem destaque.
                <b>Sem destaque:</b> o fornecedor não informou (Simples ou nota antiga). <b>Monofásico</b> (ex.: combustível):
                o imposto foi recolhido antes e a nota não traz valor; o crédito segue regra própria, ainda não publicada.</p>
                <p><b>Cartões do topo:</b> seguem os filtros da tabela. Clique num cartão para filtrar por ele.</p>
                <p><b>Aproveita:</b> AC, HNK e HNW (regime normal) sim; IAC (Simples) não, a menos que opte por recolher IBS/CBS por fora.</p>
                <p><b>Entrada pendente:</b> nota que ainda não teve entrada no GCS. Vale lançar todas: são a base do crédito.</p>
                <p><small>Valores para acompanhamento: confirme o aproveitamento com a contabilidade.</small></p>
            </div>`
    })
}

async function baixarExcelCreditosFis() {
    const ctrl = controles.creditosFis
    if (!ctrl) return
    overlayAguarde()
    try {
        const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        const linhas = []
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: 'vw_fiscal_credito_ibs_cbs', filtros, ordenar: ctrl.ordenar || [{ path: 'emissao', direcao: 'desc' }], pagina, limite: 2000 })
            linhas.push(...(r?.resultados || []))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        const data = v => v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null
        await baixarExcelRelatorioGCS({
            titulo: 'Créditos IBS/CBS (notas recebidas)',
            resumo: `${linhas.length} nota(s)`,
            filtrosTexto: `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todas as notas)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Emissão', largura: 12, tipo: 'data', valor: d => data(d.emissao) },
                { titulo: 'Competência', largura: 11, centro: true, valor: d => d.competencia || '' },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Nº', largura: 10, centro: true, valor: d => d.numero || '' },
                { titulo: 'Fornecedor', largura: 40, valor: d => d.participante_nome || '' },
                { titulo: 'CPF/CNPJ', largura: 19, valor: d => d.participante_documento ? docFormatadoFis(d.participante_documento) : '' },
                { titulo: 'Valor da nota', largura: 15, tipo: 'moeda', soma: true, valor: d => Number(d.valor_total) || 0 },
                { titulo: 'Base IBS/CBS', largura: 15, tipo: 'moeda', soma: true, valor: d => Number(d.base_ibs_cbs) || 0 },
                { titulo: 'CBS', largura: 12, tipo: 'moeda', soma: true, valor: d => Number(d.cbs) || 0 },
                { titulo: 'IBS', largura: 12, tipo: 'moeda', soma: true, valor: d => Number(d.ibs) || 0 },
                { titulo: 'Crédito', largura: 13, tipo: 'moeda', soma: true, valor: d => Number(d.credito) || 0 },
                { titulo: 'Destaque', largura: 14, valor: d => DESTAQUE_CRED_FIS[d.destaque]?.texto || d.destaque || '' },
                { titulo: 'Aproveita', largura: 14, valor: d => d.aproveitavel === 'S' ? 'Sim' : 'Não (Simples)' },
                { titulo: 'Entrada', largura: 11, valor: d => d.entrada === 'FEITA' ? 'Feita' : 'Pendente' },
                { titulo: 'Chave', largura: 48, valor: d => d.chave || '' }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escFis(err.message)}` })
    } finally {
        removerOverlay()
    }
}
