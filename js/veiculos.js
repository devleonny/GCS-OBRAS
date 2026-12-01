let totalDepartamentos = {}

// Combustíveis marcados para o pagamento da Ticket Log: id do custo → { deps: { departamento: R$ }, pronto }.
// Fica fora do DOM porque a tabela redesenha sozinha as linhas que mudam (websocket → paginacao()) e a
// linha nova perderia o "checked"; criarLinhaCusto devolve a marcação e atualiza os valores daqui.
const MARCADOS_COMBUSTIVEL = new Map()

const centavos = n => Math.round((Number(n) || 0) * 100) / 100

// Valor dividido na proporção dos pesos ({ departamento: peso }); a diferença de centavos fica no maior,
// para a soma bater com o valor.
function distribuirPorPesos(pesos, valor) {
    const total = Object.values(pesos || {}).reduce((s, p) => s + (Number(p) || 0), 0)
    const deps = {}
    if (!total || !valor) return deps
    for (const [departamento, peso] of Object.entries(pesos))
        if (Number(peso) > 0) deps[departamento] = centavos((deps[departamento] || 0) + valor * peso / total)
    const chaves = Object.keys(deps)
    if (chaves.length) {
        const soma = chaves.reduce((s, k) => s + deps[k], 0)
        const maior = chaves.reduce((a, b) => deps[a] >= deps[b] ? a : b)
        deps[maior] = centavos(deps[maior] + valor - soma)
    }
    return deps
}

// Lançamento antigo (com distribuição digitada): realizado dividido pelos km de cada departamento.
function valoresDepsCombustivel(distribuicao, realizado) {
    const pesos = {}
    for (const d of Object.values(distribuicao || {})) {
        const departamento = String(d?.departamento || d?.nomeDepartamento || '')
        pesos[departamento] = (pesos[departamento] || 0) + (Number(d?.km) || 0)
    }
    const valor = Number(realizado) || 0
    const deps = distribuirPorPesos(pesos, valor)
    const chaves = Object.keys(deps)
    const pronto = valor > 0 && chaves.length > 0 && !chaves.includes('')
    return { deps, pronto }
}

const temDistribuicaoCombustivel = distribuicao => Object.keys(distribuicao || {}).length > 0

// Divisão de cada combustível por departamento, nesta ordem (21/11/2026):
//   1. rateio_manual: dividido à mão pelo botão "Dividir" (mesmo editor das faturas, em % ou R$);
//   2. distribuição antiga, digitada no formulário de antes (km por departamento);
//   3. automática pelo uso depois do abastecimento (gcs SCRIPTS/combustivel_rotas.js → /veiculos/combustivel/rateio:
//      km do rastreio, senão chamados dos motoristas).
// Na tela aparecem só os departamentos conhecidos; o que a automática não soube para onde foi fica como
// "sem divisão" (no pagamento da Ticket Log essa parte vai para EMPRESA).
const SEM_DESTINO_COMBUSTIVEL = 'EMPRESA'
const RATEIOS_COMBUSTIVEL = new Map() // id do custo → { pesos, fonte, de, ate, motivo, sem_departamento }
const LINHAS_COMBUSTIVEL = new Map()  // id do custo → { distribuicao, rateio_manual, realizado, custo_total }
const DIVISOR_COMBUSTIVEL_POPUP = new Map()

const temManualCombustivel = r => Array.isArray(r) && r.some(l => l?.departamento && Number(l.percentual) > 0)

async function buscarRateiosCombustivel(ids) {
    const faltam = ids.filter(id => !RATEIOS_COMBUSTIVEL.has(id))
    if (!faltam.length) return
    const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
    const resposta = await fetch(`${api}/veiculos/combustivel/rateio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids: faltam })
    })
    const dados = await resposta.json().catch(() => ({}))
    if (!resposta.ok) throw new Error(dados.mensagem || 'Falha ao buscar a divisão do combustível.')
    for (const [id, r] of Object.entries(dados.rateios || {})) RATEIOS_COMBUSTIVEL.set(id, r)
}

// { deps (R$ por departamento, somando o valor; a parte sem destino em EMPRESA), pesos, pronto, origem, rateio }
function divisaoCombustivel(id, linha = LINHAS_COMBUSTIVEL.get(id) || {}) {
    const { distribuicao, rateio_manual, realizado } = linha
    const valor = Number(realizado) || 0
    if (temManualCombustivel(rateio_manual)) {
        const pesos = Object.fromEntries(rateio_manual.filter(l => l.departamento).map(l => [l.departamento, Number(l.percentual) || 0]))
        return { deps: distribuirPorPesos(pesos, valor), pesos, pronto: valor > 0, origem: 'manual' }
    }
    if (temDistribuicaoCombustivel(distribuicao)) {
        const { deps, pronto } = valoresDepsCombustivel(distribuicao, realizado)
        return { deps, pronto, origem: 'antiga' }
    }
    const r = RATEIOS_COMBUSTIVEL.get(id)
    if (!r) return { deps: {}, pesos: {}, pronto: false, origem: 'carregando' }
    const pesos = Object.keys(r.pesos || {}).length ? r.pesos : { [SEM_DESTINO_COMBUSTIVEL]: 1 }
    return { deps: distribuirPorPesos(pesos, valor), pesos, pronto: valor > 0, origem: r.fonte || 'sem', rateio: r }
}

// Texto da origem da divisão automática, para a dica.
function origemRateioCombustivel(r) {
    if (!r) return 'Calculando a divisão…'
    if (!r.fonte) return `${r.motivo} No pagamento, vai para ${SEM_DESTINO_COMBUSTIVEL}.`
    const periodo = r.de === r.ate ? conversorData(r.de) : `${conversorData(r.de)} a ${conversorData(r.ate)}`
    const semDep = r.sem_departamento?.length
        ? ` · ${r.sem_departamento.join(', ')} sem departamento no Financeiro (fica sem divisão)`
        : ''
    return `${r.fonte === 'rastreio' ? 'Km do rastreio' : 'Chamados dos motoristas'} em ${periodo}${r.ampliada ? ' (7 dias após o abastecimento)' : ''}${semDep}`
}

// Coluna Departamentos (formulário simples ou divisão manual): só os departamentos conhecidos, com R$
// (ou % sem Realizado); o resto como "sem divisão"; botão Dividir para quem edita combustível.
function htmlDepsSimplesCombustivel(id, editavel) {
    const d = divisaoCombustivel(id)
    const dica = d.origem === 'manual' ? 'Dividido à mão' : origemRateioCombustivel(d.rateio)
    const botao = editavel ? `<button type="button" class="comb-dividir" title="${escaparAtributo(dica)}" onclick="dividirCombustivel('${escaparAtributo(id)}')">Dividir</button>` : ''
    if (d.origem === 'carregando')
        return editavel ? '<small class="comb-uso">Calculando a divisão…</small>' : '<small class="comb-uso">Divisão pelo uso</small>'
    const pesos = d.pesos || {}
    const totalPeso = Object.values(pesos).reduce((s, p) => s + p, 0) || 1
    const conhecidos = Object.entries(pesos).filter(([dep]) => d.origem === 'manual' || dep !== SEM_DESTINO_COMBUSTIVEL)
    const resto = d.origem === 'manual' ? 0 : (pesos[SEM_DESTINO_COMBUSTIVEL] || 0)
    const valorOuPct = (dep, peso) => d.deps[dep] ? dinheiro(d.deps[dep]) : `${Math.round(100 * peso / totalPeso)}%`
    const tags = conhecidos.sort((a, b) => b[1] - a[1]).map(([dep, peso]) => `
        <div class="tag-pendencias pagamento-balao pagamento-balao-departamento" name="departamento" data-departamento="${escaparAtributo(dep)}">
            <span>${escaparAtributo(dep)}</span>
            <strong style="margin-left: 6px; white-space: nowrap;">${valorOuPct(dep, peso)}</strong>
        </div>`).join('')
    const semDivisao = resto ? `<small class="comb-uso">sem divisão ${valorOuPct(SEM_DESTINO_COMBUSTIVEL, resto)}</small>` : ''
    return `<div class="comb-deps-lista">${tags}${semDivisao}</div>${botao}`
}

const FILA_RATEIO_COMBUSTIVEL = new Set()
let timerRateioCombustivel = null

// As linhas pedem a divisão em lote (uma consulta para a página toda) e se atualizam quando ela chega.
function agendarRateioCombustivel(id) {
    FILA_RATEIO_COMBUSTIVEL.add(id)
    clearTimeout(timerRateioCombustivel)
    timerRateioCombustivel = setTimeout(async () => {
        const ids = [...FILA_RATEIO_COMBUSTIVEL]
        FILA_RATEIO_COMBUSTIVEL.clear()
        try {
            await buscarRateiosCombustivel(ids)
        } catch (erro) {
            console.error(erro)
            return
        }
        ids.forEach(aplicarRateioNaLinhaCombustivel)
        viabilidadeOmie()
    }, 80)
}

function aplicarRateioNaLinhaCombustivel(id) {
    const container = document.querySelector(`[data-deps-custo="${CSS.escape(id)}"]`)
    const { deps, pronto, origem } = divisaoCombustivel(id)
    // Distribuição antiga: a coluna mostra as tags dela (com a autorização); a tabela redesenha a linha.
    if (container && origem !== 'antiga') container.innerHTML = htmlDepsSimplesCombustivel(id, pode('veiculos.editar_combustivel'))
    const caixa = document.querySelector(`[name="marcador"][data-custo="${CSS.escape(id)}"]`)
    if (caixa) {
        caixa.dataset.deps = JSON.stringify(deps)
        caixa.dataset.pronto = pronto ? 'S' : ''
    }
    if (MARCADOS_COMBUSTIVEL.has(id)) MARCADOS_COMBUSTIVEL.set(id, dadosMarcadoCombustivel(id))
}

// Botão "Dividir": editor de rateio das faturas (js/financeiro.js editorRateioFin), em % ou R$, base = Realizado
// (ou o valor pedido, sem Realizado). Vem preenchido com a divisão de agora (sem a parte sem destino).
async function dividirCombustivel(id) {
    const linha = LINHAS_COMBUSTIVEL.get(id)
    if (!linha) return
    overlayAguarde()
    try {
        await carregarOpcoesFin()
    } catch (erro) {
        return popup({ mensagem: erro.message || 'Falha ao carregar os departamentos.' })
    }
    removerOverlay()
    const total = centavos(Number(linha.realizado) || Number(linha.custo_total) || 0)
    const manual = temManualCombustivel(linha.rateio_manual)
    let atual = linha.rateio_manual || []
    if (!manual) {
        const d = divisaoCombustivel(id)
        const pesos = d.origem === 'antiga'
            ? Object.fromEntries(Object.entries(d.deps).map(([dep, v]) => [dep, v || 1]))
            : (d.pesos || {})
        const soma = Object.values(pesos).reduce((s, p) => s + p, 0)
        atual = Object.entries(pesos)
            .filter(([dep]) => dep && dep !== SEM_DESTINO_COMBUSTIVEL)
            .map(([departamento, peso]) => ({ departamento, percentual: soma ? pctCampoFin(100 * peso / soma) : '' }))
    }
    const idPopup = popup({
        titulo: `Dividir combustível · ${dinheiro(total)}`,
        confirmarFechar: false,
        elemento: `
            <div class="comb-divisor" data-divisor-comb="${escaparAtributo(id)}">
                ${editorRateioFin(null, atual, { total })}
                <small class="comb-uso">A divisão feita aqui vale no lugar da automática.</small>
            </div>`,
        botoes: [
            ...(manual ? [{ texto: 'Voltar à automática', img: 'cancel', funcao: `salvarDivisaoCombustivel('${escaparAtributo(id)}', true)` }] : []),
            { texto: 'Salvar divisão', img: 'concluido', funcao: `salvarDivisaoCombustivel('${escaparAtributo(id)}')` }
        ]
    })
    const bloco = document.querySelector(`[data-divisor-comb="${CSS.escape(id)}"] [data-rateio]`)
    if (bloco) somarRateioFin(bloco)
    DIVISOR_COMBUSTIVEL_POPUP.set(id, idPopup)
}

async function salvarDivisaoCombustivel(id, voltarAutomatica = false) {
    let lista = null
    if (!voltarAutomatica) {
        const raiz = document.querySelector(`[data-divisor-comb="${CSS.escape(id)}"]`)
        if (!raiz) return
        if (lerRateioFin(raiz, true).some(l => !l.departamento && l.percentual))
            return popup({ mensagem: 'Escolha o departamento de todas as linhas (clique num item da lista).' })
        lista = lerRateioFin(raiz).filter(l => l.percentual > 0)
        const soma = lista.reduce((s, l) => s + l.percentual, 0)
        if (!lista.length) return popup({ mensagem: 'Escolha pelo menos um departamento.' })
        if (Math.abs(soma - 100) > 0.01)
            return popup({ mensagem: `A divisão precisa somar 100% (está em ${Number(soma.toFixed(2)).toLocaleString('pt-BR')}%).` })
    }
    overlayAguarde()
    const resultado = await enviar(`custo_veiculos/${id}/rateio_manual`, lista)
    if (resultado && resultado.success === false)
        return popup({ mensagem: resultado.mensagem || 'Falha ao salvar a divisão. Tente novamente.' })
    const linha = LINHAS_COMBUSTIVEL.get(id)
    if (linha) linha.rateio_manual = lista
    if (!lista && linha && !temDistribuicaoCombustivel(linha.distribuicao)) {
        RATEIOS_COMBUSTIVEL.delete(id)
        agendarRateioCombustivel(id)
    }
    aplicarRateioNaLinhaCombustivel(id)
    viabilidadeOmie()
    removerOverlay()
    const idPopup = DIVISOR_COMBUSTIVEL_POPUP.get(id)
    DIVISOR_COMBUSTIVEL_POPUP.delete(id)
    if (idPopup) removerPopup(idPopup)
}

const modeloLabel = (valor1, elemento) => `
<div style="text-align: left; width: 100%; display: flex; align-items: start; justify-content: start; flex-direction: column; gap: 5px;">
    <label>${valor1}</label>
    ${elemento}
</div>
`
const labelDupla = (valor1, valor2) => `
    <div style="display: flex; flex-direction: column; align-items: start;">
        <label style="font-size: 0.7vw;"><strong>${valor1}</strong></label>
        <label style="font-size: 0.9vw;">${valor2}</label>
    </div>
`
const botaoVeiculos = (valor1, funcao, cor) => `
    <div class="botoes" style="background-color: ${cor};" onclick="${funcao}">
        <label>${valor1}</label>
    </div>
`
// Ver Combustíveis no layout financeiro (30/11/2026), no molde do Controle de Faturamento: ações na barra do
// topo (à direita), uma linha por abastecimento com o funil em cada coluna, caixinhas com "marcar todos do
// filtro", Σ de Valor e Realizado no pé da tabela, paginação no rodapé e a bandeja da direita com as marcadas
// (departamentos do pagamento da Ticket Log) e os totais do filtro. Clique na linha = atalhos (duplicar, editar,
// excluir); o Realizado continua digitado na própria linha.
const estadoCombustivel = { painel: true, totais: null, somasRodape: null }
let assinaturaTotaisCombustivel = null
const POR_PAGINA_COMBUSTIVEL = 50

const filtrosTabelaCombustivel = (ctrl = controles.custoVeiculos) => combinarFiltros(ctrl?.filtros, ctrl?.filtrosFixos) || {}

async function telaVeiculos() {

    try {

        if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
        MARCADOS_COMBUSTIVEL.clear()
        RATEIOS_COMBUSTIVEL.clear() // a divisão é recalculada de hora em hora no servidor
        totalDepartamentos = {}
        assinaturaTotaisCombustivel = null
        estadoCombustivel.totais = null
        estadoCombustivel.somasRodape = null
        if (window.matchMedia?.('(max-width: 800px)').matches) estadoCombustivel.painel = false
        const aberto = estadoCombustivel.painel

        const botoes = [
            pode('veiculos.adicionar') ? `<button type="button" onclick="painelValores()" title="Novo pedido de combustível">${iconeFin('incluir')} Solicitar combustível</button>` : '',
            pode('veiculos.cadastro') ? `<button type="button" onclick="auxVeiculos()" title="Cadastro dos veículos, cartões e motoristas">${iconeFin('editar')} Veículos</button>` : '',
            pode('veiculos.divisao') ? `<button type="button" onclick="telaDivisaoCombustivel()" title="Km de trabalho, a classificar e particular pelo rastreio">${iconeFin('mapa')} Divisão do combustível</button>` : '',
            pode('veiculos.editar_combustivel') ? `<button type="button" data-criar-pag-comb disabled>${iconeFin('baixa')} Criar pagamento</button>` : '',
            `<button type="button" onclick="baixarExcelCombustivel()" title="Com combustíveis marcados, baixa só os marcados; sem marcação, todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>`
        ].join('')

        tela.innerHTML = `
            <div class="fis-pagina fin-tela fin-uma-linha comb-tela">
                <section class="fin-janela">
                    <header class="fin-janela-topo">
                        <h2>Combustíveis</h2>
                        <div class="fin-barra">${botoes}</div>
                    </header>
                    <div class="fin-corpo${aberto ? '' : ' recolhido'}" data-corpo-comb>
                        <div class="fin-tabela-area comb-area" data-tabela-comb></div>
                        <div class="fin-lateral">
                            <button type="button" class="fin-recolher" onclick="alternarPainelCombustivel()" aria-expanded="${aberto}"
                                title="${aberto ? 'Recolher' : 'Mostrar'} os totais">${iconeFin('seta')}</button>
                            <aside class="fin-painel cf-painel" data-painel-comb>${painelCombustivel()}</aside>
                        </div>
                    </div>
                </section>
            </div>`

        delete controles.custoVeiculos
        const area = tela.querySelector('[data-tabela-comb]')
        // vw_custo_veiculos = custo_veiculos + nomes_motoristas (nomes do cadastro, pesquisáveis).
        // As gravações continuam em custo_veiculos.
        area.innerHTML = await modTab({
            pag: 'custoVeiculos',
            body: 'bodyCustoVeiculos',
            base: 'vw_custo_veiculos',
            criarLinha: 'criarLinhaCusto',
            caber: true,
            limite: POR_PAGINA_COMBUSTIVEL,
            funcaoAdicional: ['aposCarregarCombustivel'],
            ordenar: [{ path: 'timestamp', direcao: 'desc' }],
            colunas: {
                '': {},
                'Data de registro': { chave: 'timestamp', tipoPesquisa: 'data' },
                'Usuário': { chave: 'usuario' },
                'Motorista': { chave: 'nomes_motoristas', principal: true },
                'Placa': { chave: 'veiculo.placa' },
                'Modelo': { chave: 'veiculo.modelo' },
                'Data pagamento': { chave: 'data_pagamento', tipoPesquisa: 'data' },
                'Valor': { chave: 'custo_total', tipoPesquisa: 'valor' },
                'Realizado': { chave: 'realizado', tipoPesquisa: 'valor' },
                'Cartão': { chave: 'veiculo.cartao' },
                'Departamentos': { chave: 'snapshots.departamentos' },
                'Comentário': { chave: 'comentario' }
            }
        })
        // Paginação no rodapé e a faixa "selecionar todos do filtro" no topo (como nas Faturas).
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-comb></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-comb hidden></div>')

        await paginacao('custoVeiculos')
        viabilidadeOmie()

        removerOverlay()

    } catch (err) {
        console.error(err)
        removerOverlay()
        popup({ mensagem: 'Falha ao abrir tabela de Combustíveis: Fale com o suporte.' })
    }

}

async function aposCarregarCombustivel() {
    prepararTotaisCombustivel()
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('custoVeiculos', { prefKey: 'combustiveis' })
    prepararSelecaoCombustivel()
    desenharRodapeCombustivel()
    totaisCombustivel()
}

function alternarPainelCombustivel() {
    const corpo = document.querySelector('[data-corpo-comb]')
    if (!corpo) return
    estadoCombustivel.painel = corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !estadoCombustivel.painel)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(estadoCombustivel.painel))
    if (botao) botao.title = `${estadoCombustivel.painel ? 'Recolher' : 'Mostrar'} os totais`
}

// Bandeja da direita: as marcadas (com os departamentos do pagamento da Ticket Log) e os totais do filtro.
function painelCombustivel(t = estadoCombustivel.totais) {
    const v = n => t == null ? '…' : n == null ? '—' : dinheiro(n)
    const n = MARCADOS_COMBUSTIVEL.size
    const editor = pode('veiculos.editar_combustivel')
    const soma = chave => centavos([...MARCADOS_COMBUSTIVEL.values()].reduce((s, d) => s + (Number(d[chave]) || 0), 0))
    const pag = estadoPagamentoCombustivel()
    const deps = Object.entries(totalDepartamentos).sort((a, b) => b[1] - a[1]).map(([dep, valor]) => `
        <div class="comb-painel-dep" title="${escFin(dep)}"><span>${escFin(dep || 'Desatualizado...')}</span><b>${dinheiro(valor)}</b></div>`).join('')
    const marcadas = n ? `
        <div class="fin-painel-cabeca" title="Combustíveis marcados na tabela">
            <span class="fin-avatar">${n}</span>
            <div class="fin-painel-texto"><b>${n.toLocaleString('pt-BR')} combustíve${n === 1 ? 'l marcado' : 'is marcados'}</b><small>O Excel baixa só os marcados.</small></div>
        </div>
        <div class="cf-infos">
            <div class="cf-info"><small>Valor pedido</small><b>${dinheiro(soma('custo_total'))}</b></div>
            <div class="cf-info cf-ok"><small>Realizado</small><b>${dinheiro(soma('realizado'))}</b></div>
            ${editor && deps ? `<div class="cf-info"><small>Departamentos do pagamento</small><div class="comb-painel-deps">${deps}</div></div>` : ''}
            ${editor && pag.semValor ? `<div class="cf-info cf-falta"><small>${pag.semValor} sem Realizado ou sem departamento</small></div>` : ''}
        </div>
        ${editor ? `<button type="button" class="fin-acao" ${pag.possivel ? 'onclick="criarPagamentoVeiculo()"' : 'disabled'} title="${escFin(pag.dica)}">${iconeFin('baixa')}<span>Criar pagamento (${dinheiro(pag.total)})</span></button>` : ''}
        <button type="button" class="fin-acao" title="Desmarcar todos" onclick="limparMarcadosCombustivel()">${iconeFin('fechar')}<span>Desmarcar todos</span></button>
        <hr>` : ''
    return `${marcadas}
        <div class="fin-painel-cabeca" title="Totais com os filtros da tabela">
            <span class="fin-avatar">R$</span>
            <div class="fin-painel-texto"><b>Totais do filtro</b>
                <small>${t ? `${t.qtd} lançamento(s)` : 'Calculando…'}</small></div>
        </div>
        <div class="cf-infos">
            <div class="cf-info"><small>Valor pedido</small><b>${v(t?.valor)}</b></div>
            <div class="cf-info cf-ok"><small>Realizado</small><b>${v(t?.realizado)}</b></div>
            <div class="cf-info ${t?.diferenca > 0 ? 'cf-falta' : ''}"><small>Realizado − pedido</small><b>${v(t?.diferenca)}</b></div>
        </div>
        <hr>
        ${!n && editor ? `<p class="comb-painel-dica">Marque os combustíveis na tabela para criar o pagamento da Ticket Log.</p>` : ''}
        <button type="button" class="fin-acao" title="${n ? 'Baixar em Excel só os marcados' : 'Baixar em Excel todos os combustíveis dos filtros'}" onclick="baixarExcelCombustivel()">${iconeFin('excel')}<span>Baixar Excel${n ? ' (marcados)' : ''}</span></button>`
}

// Totais do filtro (contar-por-campo em modo soma devolve { todos: linhas, total: soma }).
async function totaisCombustivel() {
    const ctrl = controles.custoVeiculos
    if (!ctrl || !document.querySelector('[data-painel-comb]')) return
    const filtros = filtrosTabelaCombustivel(ctrl)
    const assinatura = JSON.stringify(filtros)
    if (assinatura === assinaturaTotaisCombustivel) return
    assinaturaTotaisCombustivel = assinatura
    estadoCombustivel.totais = null
    estadoCombustivel.somasRodape = null
    viabilidadeOmie()
    const somar = async path => {
        try { return await contarPorCampo({ base: 'vw_custo_veiculos', path, modo: 'soma', filtros }) } catch { return null }
    }
    const [valor, realizado] = await Promise.all([somar('custo_total'), somar('realizado')])
    if (assinatura !== assinaturaTotaisCombustivel) return
    const n = r => r == null ? null : centavos(r.total || 0)
    estadoCombustivel.totais = {
        valor: n(valor), realizado: n(realizado),
        diferenca: valor && realizado ? centavos(n(realizado) - n(valor)) : null,
        qtd: valor?.todos != null ? Number(valor.todos).toLocaleString('pt-BR') : '—'
    }
    estadoCombustivel.somasRodape = { custo_total: n(valor), realizado: n(realizado) }
    viabilidadeOmie()
}

// Linha de totais (tfoot) e a linha de enchimento que segura totais e paginação no pé da janela.
const COLUNAS_TOTAL_COMB = ['custo_total', 'realizado']

function prepararTotaisCombustivel() {
    const tabela = document.getElementById('bodyCustoVeiculos')?.closest('table')
    if (!tabela || tabela.tFoot) return
    const chaves = Object.values(controles.custoVeiculos?.colunas || {}).map(c => c.chave || '')
    const linha = tabela.createTFoot().insertRow()
    linha.className = 'fin-totais'
    chaves.forEach(chave => {
        const td = linha.insertCell()
        if (COLUNAS_TOTAL_COMB.includes(chave)) {
            td.dataset.totalComb = chave
            td.className = 'fis-num'
        }
    })
    const enchimento = document.createElement('tbody')
    enchimento.className = 'fin-enchimento'
    enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
    tabela.insertBefore(enchimento, tabela.tFoot)
}

// Com combustíveis marcados: a soma deles; sem marcação: o total do filtro.
function escreverTotaisRodapeCombustivel() {
    const marcados = MARCADOS_COMBUSTIVEL.size
    COLUNAS_TOTAL_COMB.forEach((chave, i) => {
        const td = document.querySelector(`[data-total-comb="${chave}"]`)
        if (!td) return
        if (marcados) {
            const soma = [...MARCADOS_COMBUSTIVEL.values()].reduce((s, d) => s + (Number(d?.[chave]) || 0), 0)
            td.title = `Soma dos ${marcados} combustível(is) marcado(s). Desmarque todos para ver o total do filtro.`
            td.innerHTML = `${i === 0 ? `<small class="fin-total-rotulo">${marcados} marcado${marcados === 1 ? '' : 's'}</small> ` : ''}<span class="fin-sigma">Σ</span> ${dinheiro(centavos(soma))}`
            td.classList.add('fin-total-selecao')
        } else {
            const v = estadoCombustivel.somasRodape?.[chave]
            td.title = 'Total de todos os combustíveis do filtro'
            td.innerHTML = `<span class="fin-sigma">Σ</span> ${v == null ? '…' : dinheiro(v)}`
            td.classList.remove('fin-total-selecao')
        }
    })
}

function desenharRodapeCombustivel() {
    const alvo = document.querySelector('[data-rodape-comb]')
    const ctrl = controles.custoVeiculos
    if (!alvo || !ctrl) return
    const porPagina = Number(ctrl.limite) || POR_PAGINA_COMBUSTIVEL
    const total = Number(document.getElementById('resultados_custoVeiculos')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * porPagina + 1 : 0
    const fim = Math.min(total, pagina * porPagina)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaCombustivel(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} combustíve${total === 1 ? 'l' : 'is'}</span>${typeof filtrosAtivosRodapeCab === 'function' ? filtrosAtivosRodapeCab(ctrl.pag) : ''}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaCombustivel(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaCombustivel(n) {
    const ctrl = controles.custoVeiculos
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeCombustivel()
    ctrl.pagina = pagina
    await paginacao('custoVeiculos')
}

// ------------------------------------------------------------ seleção (caixinhas), como nas Faturas
function prepararSelecaoCombustivel() {
    const tabela = document.getElementById('bodyCustoVeiculos')?.closest('table')
    const th = tabela?.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todos-comb]')) {
        th.classList.add('comb-col-marcar')
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todos-comb title="Marcar todos desta página" aria-label="Marcar todos desta página" onclick="event.stopPropagation(); marcarTodosCombustivel(this)">'
    }
    const filtro = tabela?.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    document.querySelectorAll('#bodyCustoVeiculos [name="marcador"]').forEach(c => { c.checked = MARCADOS_COMBUSTIVEL.has(c.dataset.custo) })
    desenharSelecaoCombustivel()
}

// Valores guardados de um combustível marcado: divisão (para o pagamento) e Valor/Realizado (para as somas).
function dadosMarcadoCombustivel(id) {
    const linha = LINHAS_COMBUSTIVEL.get(id) || {}
    const { deps, pronto } = divisaoCombustivel(id)
    return { deps, pronto, custo_total: Number(linha.custo_total) || 0, realizado: Number(linha.realizado) || 0, linha: linha.dados }
}

function marcarTodosCombustivel(caixa) {
    document.querySelectorAll('#bodyCustoVeiculos [name="marcador"]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) MARCADOS_COMBUSTIVEL.set(c.dataset.custo, dadosMarcadoCombustivel(c.dataset.custo))
        else MARCADOS_COMBUSTIVEL.delete(c.dataset.custo)
    })
    desenharSelecaoCombustivel()
}

// Busca paginada (2000 por vez) com os filtros dados; guarda cada linha para a divisão.
async function buscarTodosCombustivelFiltro(filtros, ordenar = null) {
    const linhas = []
    let pagina = 1, paginas = 1
    do {
        const r = await pesquisarDB({ base: 'vw_custo_veiculos', filtros, ...(ordenar ? { ordenar } : {}), pagina, limite: 2000 })
        linhas.push(...(r?.resultados || []))
        paginas = Number(r?.paginas) || 1
        pagina++
    } while (pagina <= paginas && pagina <= 50)
    for (const c of linhas)
        if (!LINHAS_COMBUSTIVEL.has(c.id))
            LINHAS_COMBUSTIVEL.set(c.id, { distribuicao: c.distribuicao || {}, rateio_manual: c.rateio_manual, realizado: c.realizado, custo_total: c.custo_total, dados: c })
    return linhas
}

// Divisão automática dos que ainda não têm (só quem edita combustível pode pedir; 500 por consulta).
async function carregarRateiosCombustivel(ids) {
    if (!pode('veiculos.editar_combustivel')) return
    const faltam = ids.filter(id => divisaoCombustivel(id).origem === 'carregando')
    for (let i = 0; i < faltam.length; i += 500) await buscarRateiosCombustivel(faltam.slice(i, i + 500))
}

async function selecionarTodosFiltroCombustivel() {
    const ctrl = controles.custoVeiculos
    if (!ctrl) return
    overlayAguarde()
    try {
        const linhas = await buscarTodosCombustivelFiltro(filtrosTabelaCombustivel(ctrl), ctrl.ordenar)
        await carregarRateiosCombustivel(linhas.map(c => c.id))
        linhas.forEach(c => MARCADOS_COMBUSTIVEL.set(c.id, dadosMarcadoCombustivel(c.id)))
        prepararSelecaoCombustivel()
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao marcar os combustíveis do filtro: ${escFin(err.message || '')}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoCombustivel() {
    const pagina = [...document.querySelectorAll('#bodyCustoVeiculos [name="marcador"]')]
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todas = document.querySelector('[data-marcar-todos-comb]')
    if (todas) {
        todas.checked = paginaToda
        todas.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-comb]')
    if (aviso) {
        const n = MARCADOS_COMBUSTIVEL.size
        const total = Number(document.getElementById('resultados_custoVeiculos')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? 'combustível' : 'combustíveis'}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparMarcadosCombustivel()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você marcou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodosFiltroCombustivel()">marcar todos os ${plural(total)} deste filtro</a>`
            : `Você marcou ${n === total ? 'todos os ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    if (MARCADOS_COMBUSTIVEL.size && !estadoCombustivel.painel) alternarPainelCombustivel()
    viabilidadeOmie()
}

// Linha inteira abre os atalhos (fora a caixinha, o Realizado, o Dividir e o rastreio).
function abrirLinhaCombustivel(event, id) {
    if (event?.target?.closest('button, a, input, select, img, [data-rastreio-placa]')) return
    painelAtalhos(id)
}

// ------------------------------------------------------------ Excel
// Com combustíveis marcados: só eles (de qualquer página). Sem marcação: todos os dos filtros aplicados.
async function baixarExcelCombustivel() {
    const ctrl = controles.custoVeiculos
    if (!ctrl) return
    overlayAguarde()
    try {
        const marcados = [...MARCADOS_COMBUSTIVEL.keys()]
        let linhas = []
        if (marcados.length) {
            const faltam = marcados.filter(id => !LINHAS_COMBUSTIVEL.get(id)?.dados)
            for (let i = 0; i < faltam.length; i += 500)
                await buscarTodosCombustivelFiltro({ id: { modo: 'OR', regras: faltam.slice(i, i + 500).map(id => ({ op: '=', value: id })) } })
            linhas = marcados.map(id => LINHAS_COMBUSTIVEL.get(id)?.dados).filter(Boolean)
                .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
        } else {
            linhas = await buscarTodosCombustivelFiltro(filtrosTabelaCombustivel(ctrl), ctrl.ordenar)
        }
        await carregarRateiosCombustivel(linhas.map(c => c.id))

        const dataIso = v => /^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null
        const divisao = c => {
            const d = divisaoCombustivel(c.id)
            if (d.origem === 'carregando') return 'Pelo uso (não calculada)'
            return Object.entries(d.deps || {}).filter(([, v]) => v).map(([dep, v]) => `${dep}: ${dinheiroTexto(v)}`).join(' · ')
                || (d.origem === 'antiga' ? Object.values(c.distribuicao || {}).map(x => x?.departamento || x?.nomeDepartamento).filter(Boolean).join(' · ') : '')
        }
        const origem = c => ({ manual: 'Dividido à mão', antiga: 'Digitado no pedido', rastreio: 'Km do rastreio', chamados: 'Chamados dos motoristas', carregando: '' })[divisaoCombustivel(c.id).origem] ?? 'Sem destino (EMPRESA)'
        const moeda = (titulo, k) => ({ titulo, largura: 14, tipo: 'moeda', soma: true, valor: c => Number(c[k]) || 0 })

        await baixarExcelRelatorioGCS({
            titulo: 'Combustíveis',
            tela: 'Combustiveis',
            resumo: `${linhas.length} combustível(is)`,
            filtrosTexto: marcados.length
                ? `Combustíveis marcados na tela: ${marcados.length}`
                : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todos os combustíveis)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Data de registro', largura: 20, valor: c => c.data || '' },
                { titulo: 'Usuário', largura: 16, valor: c => c.usuario || '' },
                { titulo: 'Motorista', largura: 30, valor: c => (c.nomes_motoristas || []).join(', ') },
                { titulo: 'Placa', largura: 11, centro: true, valor: c => c.veiculo?.placa || '' },
                { titulo: 'Modelo', largura: 18, valor: c => c.veiculo?.modelo || '' },
                { titulo: 'Cartão', largura: 14, valor: c => c.veiculo?.cartao || '' },
                { titulo: 'Data pagamento', largura: 12, tipo: 'data', valor: c => dataIso(c.data_pagamento) },
                moeda('Valor', 'custo_total'),
                moeda('Realizado', 'realizado'),
                { titulo: 'KM', largura: 9, centro: true, valor: c => Number(c.km) || '' },
                { titulo: 'KM/L', largura: 8, centro: true, valor: c => Number(c.kml) || '' },
                { titulo: 'Litros', largura: 9, centro: true, valor: c => Number(c.litros) || '' },
                { titulo: 'Departamentos', largura: 40, quebra: true, valor: divisao },
                { titulo: 'Origem da divisão', largura: 20, valor: origem },
                { titulo: 'Comentário', largura: 40, quebra: true, valor: c => textoComentarioCombustivel(c.comentario) }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escFin(err.message || '')}` })
    } finally {
        removerOverlay()
    }
}

async function auxVeiculos() {

    // vw_veiculos traz os nomes dos motoristas resolvidos (nomes_motoristas), pesquisáveis.
    const colunas = {
        'Cartão': { chave: 'cartao' },
        'Motoristas': { chave: 'nomes_motoristas' },
        'Modelo': { chave: 'modelo' },
        'Placa': { chave: 'placa' },
        'Editar': {}
    }

    const btnExtras = `<img src="imagens/baixar.png" onclick="novoVeiculo()">`

    const tabela = await modTab({
        btnExtras,
        pag: 'veiculos',
        body: 'bodyVeiculos',
        colunas,
        base: 'vw_veiculos',
        criarLinha: 'criarLinhaVeiculo'
    })

    const elemento = `
        <div style="${vertical}; padding: 1rem;">
            ${tabela}
        </div>`

    popup({ elemento, titulo: 'Veículos' })
    await paginacao()
}

async function criarLinhaVeiculo(veiculo) {

    const nomes = veiculo?.nomes_motoristas || []

    return `
    <tr>
        <td>${veiculo?.cartao || 'Sem cartão'}</td>
        <td>
            ${nomes.join('<br>')}
        </td>
        <td>
            <label name="veículo">${veiculo?.modelo || ''}</label>
        </td>
        <td>
            <label name="veículo" data-rastreio-placa="${escaparAtributo(veiculo?.placa || '')}">${veiculo?.placa || ''}</label>
        </td>
        <td>
            <img src="imagens/pesquisar.svg" onclick="novoVeiculo('${veiculo.id}')">
        </td>
    </tr>
    `

}

async function criarLinhaCusto(custo) {

    const { veiculo, id, usuario, data_pagamento, comentario, data, realizado, custo_total, distribuicao = {} } = custo
    const { cartao, placa, modelo } = veiculo || {}
    const editavel = pode('veiculos.editar_combustivel')
    const motoristas = (custo.nomes_motoristas || []).join(', ')

    const deps = []
    // Divisão da linha (manual > distribuição antiga > automática pelo uso; ver divisaoCombustivel).
    LINHAS_COMBUSTIVEL.set(id, { distribuicao, rateio_manual: custo.rateio_manual, realizado, custo_total, dados: custo })
    const { deps: valoresDeps, pronto, origem } = divisaoCombustivel(id)
    const antiga = origem === "antiga"
    if (origem === "carregando" && editavel) agendarRateioCombustivel(id)

    // Linha redesenhada (websocket) de um custo marcado: mantém a marcação com os valores novos.
    const marcado = MARCADOS_COMBUSTIVEL.has(id)
    if (marcado) {
        MARCADOS_COMBUSTIVEL.set(id, dadosMarcadoCombustivel(id))
        setTimeout(viabilidadeOmie)
    }

    if (!antiga) deps.push(htmlDepsSimplesCombustivel(id, editavel))

    for (const dados of Object.values(antiga ? distribuicao : {})) {

        const { nomeDepartamento, departamento, autorizacao } = dados || {}
        const departamentoEstavel = String(departamento || nomeDepartamento || '')
        // Setor autorizado (js/autorizacao_departamento.js): quem, quando e o comentário na dica.
        const dicaAutorizacao = autorizacao?.aprovado_por
            ? `title="${escaparAtributo(`✔ Autorizado por ${autorizacao.aprovado_por} às ${new Date(Number(autorizacao.aprovado_em)).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}${autorizacao.comentario ? ` — ${autorizacao.comentario}` : ''}`)}"`
            : ''

        const valor = valoresDeps[departamentoEstavel] || 0

        deps.push(`
            <div class="tag-pendencias pagamento-balao pagamento-balao-departamento"
            name="departamento"
            data-departamento="${escaparAtributo(departamentoEstavel)}"
            data-codigo="${escaparAtributo(departamentoEstavel)}" ${dicaAutorizacao}>
                <span>${escaparAtributo(departamentoEstavel || '...')}${autorizacao?.aprovado_por ? ' ✔' : ''}</span>
                ${valor ? `<strong style="margin-left: 6px; white-space: nowrap;">${dinheiro(valor)}</strong>` : ''}
            </div>`)
    }
    // Distribuição antiga digitada: também pode ser refeita pelo divisor.
    const botaoAntiga = antiga && editavel
        ? `<button type="button" class="comb-dividir" title="Digitado no pedido" onclick="dividirCombustivel('${escaparAtributo(id)}')">Dividir</button>`
        : ''

    // Uma linha de texto por combustível: o que não cabe termina em "..." (texto inteiro na dica).
    const corta = (texto, classe = '') => `<td class="comb-corta ${classe}" title="${escFin(texto || '')}"><span>${escFin(texto || '')}</span></td>`
    const textoComentario = comentario ? textoComentarioCombustivel(comentario) : ''

    return `
        <tr class="fin-linha comb-linha" title="Clique para duplicar, editar ou excluir" onclick="abrirLinhaCombustivel(event, '${escaparAtributo(id)}')">
            <td class="fin-col-marcar comb-col-marcar">
                <input type="checkbox" class="fin-marcar" name="marcador" ${marcado ? 'checked' : ''} data-custo="${escaparAtributo(id)}"
                    data-deps="${escaparAtributo(JSON.stringify(valoresDeps))}" data-pronto="${pronto ? 'S' : ''}"
                    onclick="event.stopPropagation()" onchange="marcarCustoVeiculo(this, '${escaparAtributo(id)}')" aria-label="Marcar combustível">
            </td>
            <td class="fin-centro">${escFin(data || '')}</td>
            ${corta(usuario)}
            ${corta(motoristas, 'comb-largo')}
            <td class="comb-col-placa"><span class="comb-placa"><span data-rastreio-placa="${escaparAtributo(placa || '')}" data-rastreio-sem="cinza" data-rastreio-de="${/^\d{4}-\d{2}-\d{2}$/.test(data || '') ? data : ''}"></span>${escFin(placa || '')}</span></td>
            ${corta(modelo)}
            <td class="fin-centro">${conversorData(data_pagamento)}</td>
            <td class="fis-num">${dinheiro(custo_total)}</td>
            <td class="comb-col-realizado">
                <div class="comb-realizado">
                    <span>R$</span>
                    <input oninput="mostrarBtn(this)" class="realizado" type="number" min="0" step="0.01" value="${realizado ?? ''}" ${editavel ? '' : 'readOnly'}>
                    <img onclick="atualizarRealizado(this, '${escaparAtributo(id)}')" style="display: none; width: 1.2rem; cursor: pointer;" src="imagens/concluido.png" title="Salvar realizado">
                </div>
            </td>
            ${corta(cartao)}
            <td class="comb-col-deps">
                <div class="comb-deps" data-deps-custo="${escaparAtributo(id)}" data-realizado="${Number(realizado) || 0}">${antiga ? `<div class="comb-deps-lista">${deps.join('')}</div>${botaoAntiga}` : deps.join('')}</div>
            </td>
            ${corta(textoComentario, 'comb-largo')}
        </tr>`
}

function marcarCustoVeiculo(caixa, id) {
    if (caixa.checked) MARCADOS_COMBUSTIVEL.set(id, dadosMarcadoCombustivel(id))
    else MARCADOS_COMBUSTIVEL.delete(id)
    desenharSelecaoCombustivel()
}

// Pagamento da Ticket Log: soma o que está marcado (mesmo em outra página da tabela).
function estadoPagamentoCombustivel() {
    totalDepartamentos = {}
    let total = 0
    let semValor = 0
    for (const { deps, pronto } of MARCADOS_COMBUSTIVEL.values()) {
        if (!pronto) semValor++
        for (const [departamento, valor] of Object.entries(deps || {})) {
            if (!valor) continue
            totalDepartamentos[departamento] = centavos((totalDepartamentos[departamento] || 0) + valor)
            total = centavos(total + valor)
        }
    }
    const marcados = MARCADOS_COMBUSTIVEL.size
    const possivel = marcados > 0 && semValor === 0 && total > 0
    const dica = !marcados
        ? 'Marque os combustíveis que entram no pagamento'
        : semValor
            ? `${semValor} marcado(s) sem Realizado ou sem departamento: preencha e salve o Realizado (✔)`
            : `${marcados} combustível(is) marcado(s)`
    return { total, semValor, marcados, possivel, dica }
}

// Redesenha o botão "Criar pagamento" da barra, a bandeja e o Σ do pé da tabela.
function viabilidadeOmie() {
    const pag = estadoPagamentoCombustivel()
    const botao = document.querySelector('[data-criar-pag-comb]')
    if (botao) {
        botao.disabled = !pag.possivel
        botao.title = pag.dica
        botao.onclick = pag.possivel ? () => criarPagamentoVeiculo() : null
        botao.innerHTML = `${iconeFin('baixa')} Criar pagamento${pag.marcados ? ` (${pag.marcados} · ${dinheiroTexto(pag.total)})` : ''}`
    }
    const painel = document.querySelector('[data-painel-comb]')
    if (painel) painel.innerHTML = painelCombustivel()
    escreverTotaisRodapeCombustivel()
}

function limparMarcadosCombustivel() {
    MARCADOS_COMBUSTIVEL.clear()
    document.querySelectorAll('#bodyCustoVeiculos [name="marcador"]').forEach(c => c.checked = false)
    desenharSelecaoCombustivel()
}


async function criarPagamentoVeiculo() {

    let totalDeps = 0

    const deps = []

    for (const [descricao, valor] of Object.entries(totalDepartamentos)) {

        totalDeps += valor
        deps.push(`
            <div class="tag-pendencias pagamento-balao pagamento-veiculo-resumo">
                <span>${escaparAtributo(descricao || 'Desatualizado...')}</span>
                <strong>${dinheiro(valor)}</strong>
            </div>`)
    }

    const linhas = [
        { texto: 'App', elemento: `<select id="app">${['AC', 'IAC'].map(op => `<option>${op}</option>`).join('')}</select>` },
        {
            texto: 'Taxa', elemento: `
                <div class="campo-moeda-combustivel">
                    <span>R$</span>
                    <input id="taxa" oninput="somarTaxa(this)" type="number">
                </div>`
        },
        { texto: 'Valor', elemento: `<span id="total" data-total="${totalDeps}">${dinheiro(totalDeps)}</span>` },
        // Vem com o dia de hoje; vira o vencimento da fatura no Financeiro como está (sem ajuste de dia útil).
        { texto: 'Data', elemento: `<input id="data" type="date" value="${dataServidor().toLocaleDateString('en-CA')}">` },
        { texto: 'Observação', elemento: `<textarea id="observacao"></textarea>` },
        { texto: 'Departamentos', elemento: `<div style="${vertical}; gap: 1px;">${deps.join('')}</div>` }
    ]

    const botoes = [
        { img: 'salvo', funcao: 'salvarPagamentoVeiculo()', texto: 'Lançar no Financeiro' }
    ]

    popup({ linhas, botoes, titulo: 'Pagamento Ticket Log' })

}

// Ticket Log: sem aprovação, direto ao Financeiro (fatura a pagar) com a data informada. O servidor confere de novo
// a permissão e o fornecedor (gcs/SCRIPTS/pagamento_aprovacao.js).
const perfisTicketLog = ['fin', 'diretoria', 'adm']

async function salvarPagamentoVeiculo() {
    if (!perfisTicketLog.includes(acesso?.permissao))
        return popup({ mensagem: 'Pagamento da Ticket Log: apenas fin, diretoria e adm.' })

    const el = (id) => {
        const elem = document.getElementById(id)
        return elem.value
    }

    const app = el('app')
    const observacao = el('observacao')
    const taxa = centavos(el('taxa'))
    const inpData = el('data')

    if (!Number.isFinite(taxa) || taxa < 0 || !inpData)
        return popup({ mensagem: 'Preencha a data e/ou o valor da taxa' })

    if (!Object.keys(totalDepartamentos).length)
        return popup({ mensagem: 'Nenhum combustível marcado. Feche e marque de novo.' })

    overlayAguarde()

    try {
        const dt = (data) => {
            const [ano, mes, dia] = data.split('-')
            return `${dia}/${mes}/${ano}`
        }

        const data = dt(inpData)
        const idPagamento = crypto.randomUUID()

        const valoresPorDepartamento = { ...totalDepartamentos }
        valoresPorDepartamento.EMPRESA = Number(valoresPorDepartamento.EMPRESA || 0) + taxa

        const itensDistribuicao = Object.entries(valoresPorDepartamento).map(([departamento, valor]) => ({
            cCodDep: String(departamento),
            nValDep: Number(valor || 0)
        }))

        const distribuicaoAgrupada = {}
        let totalGeral = 0

        for (const item of itensDistribuicao) {
            const { cCodDep, nValDep } = item

            if (!distribuicaoAgrupada[cCodDep]) {
                distribuicaoAgrupada[cCodDep] = { cCodDep, nValDep: 0 }
            }

            distribuicaoAgrupada[cCodDep].nValDep = centavos(distribuicaoAgrupada[cCodDep].nValDep + nValDep)
            totalGeral = centavos(totalGeral + nValDep)
        }

        const distribuicao = Object.values(distribuicaoAgrupada)

        const codigoCategoria = 'Combustível'

        const codigoCliente = 6066446384

        const pagamento = {
            app,
            // O servidor troca "fin" pela permissão real de quem lança.
            status: 'Aprovado por fin',
            criado: acesso.usuario,
            data_registro: dataServidor().toLocaleString(),
            param_estavel: {
                origem: 'TICKET LOG',
                codigo_cliente_fornecedor: codigoCliente,
                chave_pix: '',
                data_vencimento: data,
                data_previsao: data,
                distribuicao,
                observacao,
                valor_documento: totalGeral,
                categorias: [{ codigo_categoria: codigoCategoria, valor: totalGeral }]
            },
            snapshots: {
                cliente: 'TICKET LOG',
                valor: totalGeral,
                categorias: [{ categoria: codigoCategoria, valor: totalGeral }],
                departamentos: distribuicao.map(({ cCodDep, nValDep }) => ({
                    departamento: cCodDep,
                    valor: nValDep
                }))
            }
        }

        const resultado = await enviar(`lista_pagamentos/${idPagamento}`, pagamento)
        if (!resultado?.success)
            throw new Error(resultado?.mensagem || 'Falha ao criar pagamento')

        // Já salvo aprovado, vira fatura a pagar no Financeiro na hora; a rota garante o lançamento e devolve a fatura.
        // Se falhar, o pagamento fica salvo no GCS com o erro e a varredura do servidor tenta de novo.
        const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
        const resposta = await fetch(`${api}/pagamentos/ticket-log`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ id: idPagamento })
        })
        const lancamento = await resposta.json().catch(() => ({}))
        if (!resposta.ok)
            throw new Error(`Salvo no GCS, mas não foi lançado: ${lancamento.mensagem || `falha ${resposta.status}`}`)

        removerPopup()
        limparMarcadosCombustivel()
        // Atalho para a fatura no Financeiro (só fin, diretoria e adm lançam Ticket Log, e eles abrem o Financeiro).
        const faturaId = lancamento.fatura_id ?? resultado?.pagamento?.fatura_id
        popup({
            mensagem: `Lançado no Financeiro para ${data}${faturaId ? ` (fatura nº ${faturaId})` : ''}`,
            imagem: 'imagens/concluido.png',
            botoes: faturaId && typeof abrirFaturaFin === 'function'
                ? [{ texto: 'Abrir no Financeiro', img: 'financeiro', funcao: `abrirFaturaFin('${escaparAtributo(String(faturaId))}')`, fechar: true }]
                : []
        })

    } catch (err) {
        removerPopup()
        popup({ mensagem: err.message || 'Erro ao criar pagamento' })
    } finally {
        removerOverlay()
    }
}

function somarTaxa(input) {
    const elemTotal = document.getElementById('total')
    const total = Number(elemTotal.dataset.total)
    elemTotal.innerHTML = dinheiro(centavos(total + (Number(input.value) || 0)))
}

async function atualizarRealizado(img, idCusto) {

    const input = img.previousElementSibling
    const realizado = centavos(input.value)

    if (!Number.isFinite(realizado) || realizado < 0)
        return popup({ mensagem: 'Realizado inválido.' })

    img.style.display = 'none'

    const resultado = await enviar(`custo_veiculos/${idCusto}/realizado`, realizado)
    if (resultado && resultado.success === false) {
        img.style.display = ''
        return popup({ mensagem: resultado.mensagem || 'Falha ao salvar o realizado. Tente novamente.' })
    }

    // Atualiza já a marcação e os valores da linha (sem esperar a tabela redesenhar).
    const linha = LINHAS_COMBUSTIVEL.get(idCusto)
    if (linha) {
        linha.realizado = realizado
        if (linha.dados) linha.dados.realizado = realizado
    }
    aplicarRateioNaLinhaCombustivel(idCusto)
    viabilidadeOmie()
}

async function painelAtalhos(idCusto) {

    const { usuario } = await recuperarDado('custo_veiculos', idCusto)

    const botoes = [
        { texto: 'Duplicar Pagamento', img: 'duplicar', funcao: `painelValores('${idCusto}', true)` },
        { texto: 'Editar Pagamento', img: 'editar', funcao: `painelValores('${idCusto}')` },
    ]

    if ((pode('veiculos.excluir') || acesso.usuario == usuario))
        botoes.push({ texto: 'Excluir Pagamento', img: 'cancel', funcao: `painelExcluir('${idCusto}')` })

    popup({ botoes, mensagem: 'Escolha uma opção', titulo: 'Atalhos' })
}

function painelExcluir(idCusto) {

    const botoes = [
        { texto: 'Confirmar', img: 'concluido', fechar: true, funcao: `excluirCusto('${idCusto}')` }
    ]

    popup({ botoes, mensagem: 'Deseja excluir este lançamento?', removerAnteriores: true })
}

async function excluirCusto(idCusto) {

    await deletar(`custo_veiculos/${idCusto}`)

}

async function prepararVeiculoCombustivel(veiculo) {
    if (!veiculo) return {}
    if (!Array.isArray(veiculo.motoristas)) return veiculo

    const clientes = await Promise.all(veiculo.motoristas.map(m =>
        recuperarDado('clientes', typeof m === 'object' ? m.id : m)))
    const motoristas = [...new Set(clientes.filter(c => c && !c.excluido && c.nome).map(c => c.nome))]
    return { ...veiculo, snapshots: { ...veiculo.snapshots, motoristas } }
}

// Prazo de solicitação de combustível (horário de Brasília, pelo relógio do servidor):
// dias anteriores sempre bloqueados; o próprio dia só até 15:30. O servidor confere de novo
// (gcs/SCRIPTS/combustivel_prazo.js). O lembrete das 15:00 fica em js/lembrete_combustivel.js.
const HORA_LIMITE_COMBUSTIVEL = '15:30'

function agoraBrasiliaCombustivel() {
    let agora
    try { agora = dataServidor() } catch { agora = new Date() }
    const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(agora).map(p => [p.type, p.value]))
    return { dia: `${partes.year}-${partes.month}-${partes.day}`, hora: `${partes.hour}:${partes.minute}` }
}

function somarDiaCombustivel(dia, n) {
    const [a, m, d] = dia.split('-').map(Number)
    return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10)
}

// Primeiro dia que ainda aceita solicitação: hoje antes das 15:30, senão amanhã.
function primeiroDiaCombustivel() {
    const { dia, hora } = agoraBrasiliaCombustivel()
    return hora < HORA_LIMITE_COMBUSTIVEL ? dia : somarDiaCombustivel(dia, 1)
}

function erroPrazoCombustivel(dataPagamento) {
    const { dia: hoje, hora } = agoraBrasiliaCombustivel()
    if (dataPagamento < hoje) return 'Não é possível solicitar combustível para dias anteriores.'
    if (dataPagamento === hoje && hora >= HORA_LIMITE_COMBUSTIVEL)
        return `Solicitações de combustível para hoje vão até ${HORA_LIMITE_COMBUSTIVEL}. Escolha a partir de amanhã.`
    return null
}

// Formulário simples (21/11/2026): só carro, valor, data e comentário. A divisão por departamento é feita
// depois, pelo uso do carro (rastreio e chamados; gcs SCRIPTS/combustivel_rotas.js → rateio). Lançamento
// antigo editado mantém a distribuição digitada que já tinha (não aparece mais no formulário).
async function painelValores(idCusto, duplicar) {

    await sincronizarRelogioServidor().catch(() => { })

    const custo = await recuperarDado('custo_veiculos', idCusto) || {}
    // Lançamento novo/duplicado: o calendário começa no primeiro dia ainda liberado. Na edição,
    // a data já gravada fica como está (só trocar a data passa pelo prazo).
    const minimoData = primeiroDiaCombustivel()
    const novoLancamento = !idCusto || duplicar
    const veiculo = await prepararVeiculoCombustivel(custo.veiculo)
    const motoristas = Array.isArray(veiculo?.snapshots?.motoristas)
        ? veiculo.snapshots.motoristas
        : []

    const termos = [
        veiculo?.cartao,
        ...motoristas,
        veiculo?.placa,
        veiculo?.modelo
    ].filter(Boolean)

    const linhas = [
        {
            texto: 'Motorista & Veículo',
            elemento: `
                <span ${veiculo?.id ? `id="${veiculo?.id}"` : ''}
                    class="opcoes"
                    name="veiculo"
                    onclick="cxOpcoes('veiculo')">
                        ${veiculo?.id ? termos.join('<br>') : 'Selecionar'}
                </span>`
        },
        {
            // Calculadora (a mesma do formulário antigo, sem a divisão por departamento): km ÷ KM/L = litros;
            // litros × preço do litro = valor, arredondado para cima de R$ 10 em R$ 10. Só ajuda a chegar
            // no Valor, que continua podendo ser digitado direto.
            texto: 'Calculadora',
            elemento: `
                <div class="calc-combustivel">
                    <label>KM <input oninput="calcularValorCombustivel()" value="${custo?.km || ''}" type="number" min="0" step="1" id="km" placeholder="0"></label>
                    <label>KM/L <input oninput="calcularValorCombustivel()" value="${custo?.kml || ''}" type="number" min="0" step="0.1" id="kml" placeholder="0"></label>
                    <label>Preço do litro
                        <span class="campo-moeda-combustivel"><span>R$</span>
                        <input oninput="calcularValorCombustivel()" value="${custo?.combustivel || ''}" type="number" min="0" step="0.01" id="combustivel" placeholder="0,00"></span>
                    </label>
                    <label>Litros <input value="${custo?.litros || ''}" id="litros" readonly tabindex="-1"></label>
                </div>`
        },
        {
            texto: 'Valor',
            elemento: `
                <div class="campo-moeda-combustivel">
                    <span>R$</span>
                    <input value="${custo?.custo_total || ''}" id="custo_total" type="number" min="0" step="0.01" placeholder="0,00">
                </div>`
        },
        {
            texto: 'Data Pagamento', elemento: `
            <div style="${vertical}; align-items: start; gap: 2px;">
                <input id="data_pagamento" type="date" min="${minimoData}"
                    value="${novoLancamento && (custo?.data_pagamento || '') < minimoData ? '' : custo?.data_pagamento || ''}">
                <small style="opacity: 0.75;">Para o mesmo dia, solicite até ${HORA_LIMITE_COMBUSTIVEL}.</small>
            </div>` },
        { texto: 'Comentário', editor: htmlComentarioCombustivel(custo?.comentario) },
        {
            elemento: `<small style="opacity: .75; text-align: left;">A divisão por departamento é feita depois, pelo uso do carro (rastreio e chamados).</small>`
        }
    ]

    const botoes = [
        { texto: 'Salvar', img: 'concluido', funcao: (!idCusto || duplicar) ? `salvarValores()` : `salvarValores('${idCusto}')` }
    ]

    popup({ linhas, botoes, titulo: 'Solicitar combustível' })

    // Controles;
    controlesCxOpcoes.veiculo = {
        base: 'vw_veiculos',
        retornar: ['cartao', 'nomes_motoristas', 'placa', 'modelo'],
        colunas: {
            'Final do Cartão': { chave: 'cartao' },
            'Placa': { chave: 'placa' },
            'Modelo': { chave: 'modelo' },
            'Motoristas': { chave: 'nomes_motoristas' }
        }
    }
}

// Comentário do combustível (23/11/2026): editor de texto do popup (negrito, cor, listas…), gravado em HTML.
// Os antigos são texto puro: mostrados escapados, com as quebras de linha. Todo HTML passa pela limpeza
// dos comunicados (sem script, iframe, on*=, javascript:) antes de ir para a tela.
const ehHtmlComentarioCombustivel = c => /<\/?[a-z][^>]*>/i.test(String(c || ''))

function htmlComentarioCombustivel(comentario) {
    const c = String(comentario || '')
    if (!c) return ''
    return ehHtmlComentarioCombustivel(c)
        ? htmlSeguroComunicadoGCS(c)
        : escaparAtributo(c).replace(/\r?\n/g, '<br>')
}

// Texto puro (para quem não mostra HTML: autorização de departamento, conferir se está vazio).
function textoComentarioCombustivel(comentario) {
    const c = String(comentario || '')
    if (!ehHtmlComentarioCombustivel(c)) return c.trim()
    const doc = new DOMParser().parseFromString(c.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '$&\n'), 'text/html')
    return (doc.body.textContent || '').replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim()
}

// Calculadora do formulário: preenche Litros e Valor (arredondado para cima de 10 em 10, como antes).
function calcularValorCombustivel() {
    const km = Number(document.getElementById('km')?.value) || 0
    const kml = Number(document.getElementById('kml')?.value) || 0
    const preco = Number(document.getElementById('combustivel')?.value) || 0
    const litros = kml > 0 ? km / kml : 0
    const valor = litros * preco
    document.getElementById('litros').value = litros ? Math.ceil(litros) : ''
    if (valor > 0) document.getElementById('custo_total').value = Math.ceil(valor / 10) * 10
}

// Editor sem texto (só <br> ou espaços) grava vazio, para "Sem comentário" continuar valendo.
function comentarioDoEditorCombustivel(painel) {
    const html = painel?.querySelector('.editor-conteudo')?.innerHTML.trim() || ''
    return textoComentarioCombustivel(html) ? htmlSeguroComunicadoGCS(html) : ''
}

async function salvarValores(idCusto = crypto.randomUUID()) {

    overlayAguarde()

    const painel = document.querySelector('.painel-padrao')
    const idVeiculo = painel.querySelector('[name="veiculo"]').id

    if (!idVeiculo)
        return popup({ mensagem: `Preencha o Veículo` })

    const veiculo = await recuperarDado('veiculos', idVeiculo)
    // Edição mantém o que já estava gravado (quem registrou, quando e a distribuição antiga, se tiver);
    // novo (ou duplicado, que ganha outro id) nasce sem distribuição.
    const anterior = await recuperarDado('custo_veiculos', idCusto) || {}

    const custo_total = centavos(obterValores('custo_total'))
    const data_pagamento = obterValores('data_pagamento')

    if (!veiculo)
        return popup({ mensagem: `Veículo não encontrado no cadastro. Selecione de novo.` })

    if (!(custo_total > 0))
        return popup({ mensagem: `Preencha o valor` })

    if (data_pagamento == '')
        return popup({ mensagem: `Preencha a data de pagamento` })

    if (data_pagamento !== anterior.data_pagamento) {
        await sincronizarRelogioServidor().catch(() => { })
        const erroPrazo = erroPrazoCombustivel(data_pagamento)
        if (erroPrazo) return popup({ mensagem: erroPrazo })
    }

    const dados = {
        ...anterior,
        id: idCusto,
        distribuicao: anterior.distribuicao || {},
        veiculo,
        categoria: 'Combustível',
        custo_total,
        // Dados da calculadora (opcionais): guardam a base usada para chegar no valor.
        km: Number(obterValores('km')) || 0,
        kml: Number(obterValores('kml')) || 0,
        combustivel: Number(obterValores('combustivel')) || 0,
        litros: Number(obterValores('litros')) || 0,
        comentario: comentarioDoEditorCombustivel(painel),
        data_pagamento,
        data: anterior.data || dataServidor().toLocaleString(),
        usuario: anterior.usuario || acesso.usuario
    }
    // Campos que vêm da view (vw_custo_veiculos) e não são da tabela.
    delete dados.nomes_motoristas

    // Lançamento antigo com setor no rateio: a autorização já gravada é mantida pelo servidor.
    if (temDistribuicaoCombustivel(dados.distribuicao)) {
        try {
            await autorizarSetoresCombustivel(dados)
        } catch (erro) {
            return popup({ mensagem: erro.message || 'Falha na autorização do departamento.' })
        }
        overlayAguarde()
    }

    const resultado = await enviar(`custo_veiculos/${idCusto}`, dados)
    if (!resultado?.success)
        return popup({ mensagem: resultado?.mensagem || 'Falha ao salvar o combustível. Tente novamente.' })

    RATEIOS_COMBUSTIVEL.delete(idCusto)
    removerPopup()
}

async function novoVeiculo(idVeiculo) {

    overlayAguarde()

    const veiculo = await recuperarDado('veiculos', idVeiculo) || {}

    const motoristas = []

    for (const m of (veiculo.motoristas || [])) {
        const id = typeof m === 'object' ? m?.id : m
        if (!id) continue
        // Motorista apagado do cadastro: mostra o código em vez de travar a tela.
        const motorista = await recuperarDado('clientes', id).catch(() => null)
        motoristas.push(adicionarMotorista({ id, nome: motorista?.nome || `Cadastro ${id} não encontrado` }))
    }

    const linhas = [
        { texto: 'Placa', elemento: `<input value="${veiculo?.placa || ''}" id="placa" placeholder="Placa">` },
        { texto: 'Modelo', elemento: `<input value="${veiculo?.modelo || ''}" id="modelo" placeholder="Modelo">` },
        { texto: 'Final do Cartão', elemento: `<input value="${veiculo?.cartao || ''}" id="cartao" placeholder="Final do Cartão">` },
        {
            texto: `<div style="${horizontal}; gap: 1rem;"><span>Motoristas</span> <img src="imagens/baixar.png" onclick="adicionarMotorista()"></div>`,
            elemento: `
            <div class="motoristas">
                ${motoristas.join('')}
            </div>`
        }
    ]

    const botoes = [
        {
            texto: 'Salvar',
            img: 'concluido',
            funcao: idVeiculo
                ? `salvarVeiculo('${idVeiculo}')`
                : 'salvarVeiculo()'
        }
    ]

    if (pode('veiculos.excluir') && idVeiculo)
        botoes.push({ texto: 'Excluir', img: 'cancel', funcao: `confirmarExcluirVeiculo('${idVeiculo}')` })

    popup({ linhas, botoes, titulo: 'Gerenciar Veículo' })

}

function confirmarExcluirVeiculo(idVeiculo) {

    // Fecha só a confirmação e o "Gerenciar Veículo" (a janela de onde veio o clique),
    // sem derrubar as outras janelas abertas.
    const popups = [...document.querySelectorAll('.popup')]
    const idFormulario = popups[popups.length - 1]?.id || ''

    const botoes = [
        {
            fechar: true,
            texto: 'Confirmar',
            img: 'concluido',
            funcao: `excluirVeiculo('${idVeiculo}', '${idFormulario}')`
        }
    ]

    popup({ mensagem: 'Excluir Veículo', botoes })
}

async function excluirVeiculo(idVeiculo, idFormulario) {

    await deletar(`veiculos/${idVeiculo}`)

    if (idFormulario) removerPopup(idFormulario)

}

function adicionarMotorista({ id, nome } = {}) {

    const div = document.querySelector('.motoristas')
    const aleatorio = id || crypto.randomUUID()
    const label = `
        <div style="${horizontal}; gap: 1rem;">
            <span 
            class="opcoes"
            ${id ? `id="${aleatorio}"` : ''}
            name="${aleatorio}"
            onclick="cxOpcoes('${aleatorio}')">
                ${nome || 'Selecione'}
            </span>
            <img src="imagens/cancel.png" onclick="this.parentElement.remove()">
        </div>
    `

    // Controles;
    controlesCxOpcoes[aleatorio] = {
        base: 'clientes',
        retornar: ['nome'],
        filtros: {
            usuario: { op: 'NOT_EMPTY' }
        },
        colunas: {
            'Usuário': { chave: 'usuario' },
            'Matrícula': { chave: 'matricula' },
            'Nome': { chave: 'nome' },
            'Estado': { chave: 'estado' },
            'Cidade': { chave: 'cidade' }
        }
    }

    if (id)
        return label

    div.insertAdjacentHTML('beforeend', label)
}

function obterValores(id) {
    const elemento = document.getElementById(id);
    const tipo = elemento.type;

    if (tipo === "number")
        return Number(elemento.value);

    return elemento.value;
}

async function salvarVeiculo(idVeiculo = crypto.randomUUID()) {

    overlayAguarde()

    const motoristas = [...document.querySelectorAll('.motoristas span')]
        .filter(m => m.id)
        .map(m => ({ id: Number(m.id) }))

    const veiculo = {
        id: idVeiculo,
        modelo: obterValores('modelo'),
        placa: obterValores('placa'),
        cartao: obterValores('cartao'),
        motoristas
    }

    const resultado = await enviar(`veiculos/${idVeiculo}`, veiculo)
    if (resultado && resultado.success === false)
        return popup({ mensagem: resultado.mensagem || 'Falha ao salvar o veículo. Tente novamente.' })

    removerPopup()
}
