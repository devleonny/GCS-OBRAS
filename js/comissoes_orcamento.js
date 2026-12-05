// Orçamentos comissionados, 05/12/2026. Banco e regras: gcs migrations/orcamentos-comissoes.sql e
// SCRIPTS/orcamentos_comissoes.js. Oculto para quem não tem nenhuma das duas chaves da Central de Acessos:
//   orcamentos.comissao_marcar     → marca nos Dados do Cliente que o orçamento é comissionado para si; vê só os seus
//   orcamentos.comissao_ver_todos  → vê os de todos (adm, fin e diretoria)
// Colunas "Comissionado" (quem e %) e "Comissão (R$)" (Total × %) na tabela de Orçamentos, pintadas em lote depois de desenhar.
// O funil da coluna vai como filtro "comissionado"; o servidor troca pela regra presa a quem pesquisa.

const estadoComissoes = { porOrcamento: new Map(), timer: null }

const podeMarcarComissao = () => typeof pode === 'function' && pode('orcamentos.comissao_marcar')
const veTodasComissoes = () => typeof pode === 'function' && pode('orcamentos.comissao_ver_todos')
const veComissao = () => podeMarcarComissao() || veTodasComissoes()

async function chamarComissoes(rota, corpo = {}) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
    const resposta = await fetch(`${api}/orcamentos-comissoes/${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    const dados = await resposta.json().catch(() => ({}))
    if (!resposta.ok) throw new Error(dados.mensagem || `Falha (${resposta.status})`)
    return dados
}

// Busca em lotes e guarda por orçamento (lista vazia = sem marcação visível).
async function consultarComissoes(ids) {
    const unicos = [...new Set((ids || []).map(String).filter(Boolean))]
    if (!unicos.length || !veComissao()) return estadoComissoes.porOrcamento
    for (let i = 0; i < unicos.length; i += 1000) {
        const lote = unicos.slice(i, i + 1000)
        const { itens = [] } = await chamarComissoes('consultar', { ids: lote })
        lote.forEach(id => estadoComissoes.porOrcamento.set(id, []))
        for (const item of itens) estadoComissoes.porOrcamento.get(String(item.orcamento))?.push(item)
    }
    return estadoComissoes.porOrcamento
}

const ehMinhaComissao = item => String(item?.usuario) === String(acesso?.usuario)
const pctComissao = v => v == null || v === '' ? '' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}%`

// Texto de uma marcação: quem só vê as suas lê só o percentual; quem vê todos, nome e percentual.
function rotuloComissao(item) {
    const pct = item?.percentual == null ? 'sem %' : pctComissao(item.percentual)
    return ehMinhaComissao(item) && !veTodasComissoes() ? pct : `${item.nome || item.usuario} · ${pct}`
}

function nomesComissao(itens = []) {
    return itens.map(rotuloComissao).join(', ')
}

// Valor da comissão = Total do orçamento × percentual (soma das marcações que a pessoa vê).
function valorComissao(itens = [], total = 0) {
    const pct = itens.reduce((s, i) => s + (Number(i.percentual) || 0), 0)
    return pct ? Math.round((Number(total) || 0) * pct) / 100 : 0
}

// Células da tabela de Orçamentos: Comissionado e Comissão (R$), preenchidas depois por pintarComissoesOrcamentos.
function celulaComissaoOrc(id, total) {
    const ref = escaparAtributo(id ?? '')
    return `<td class="fin-obs orc-col-comissao" data-comissao-orc="${ref}"></td>
        <td class="fin-valor orc-col-comissao-valor" data-comissao-valor-orc="${ref}" data-total="${Number(total) || 0}"></td>`
}

function pintarCelulaComissao(td) {
    const itens = estadoComissoes.porOrcamento.get(String(td.dataset.comissaoOrc)) || []
    td.title = nomesComissao(itens) || 'Sem comissão'
    td.innerHTML = itens.length
        ? `<div class="fin-tags-celula">${itens.map(i => `<span class="orc-comissao-chip">${escaparAtributo(rotuloComissao(i))}</span>`).join('')}</div>`
        : ''
}

function pintarCelulaValorComissao(td) {
    const itens = estadoComissoes.porOrcamento.get(String(td.dataset.comissaoValorOrc)) || []
    const valor = valorComissao(itens, td.dataset.total)
    td.textContent = valor ? dinheiroTexto(valor) : ''
    td.title = valor ? `${nomesComissao(itens)} do Total ${dinheiroTexto(Number(td.dataset.total) || 0)}` : ''
}

function agendarComissoesOrcamentos(espera = 60) {
    if (!veComissao()) return
    clearTimeout(estadoComissoes.timer)
    estadoComissoes.timer = setTimeout(() => pintarComissoesOrcamentos().catch(err => console.error('[COMISSOES]', err)), espera)
}

async function pintarComissoesOrcamentos() {
    const celulas = () => [...document.querySelectorAll('[data-comissao-orc]')]
    const pintar = () => {
        celulas().forEach(pintarCelulaComissao)
        document.querySelectorAll('[data-comissao-valor-orc]').forEach(pintarCelulaValorComissao)
    }
    pintar()
    await consultarComissoes(celulas().map(td => td.dataset.comissaoOrc))
    pintar()
}

// Colunas sem ordenar pelo título (os campos não existem na base). O funil fica só no Comissionado.
function prepararColunaComissaoOrc(tabela) {
    const titulos = [...tabela.querySelectorAll(':scope > thead > tr:first-child > th')]
    for (const [nome, dica, semFunil] of [
        ['Comissionado', 'Orçamentos comissionados (só aparece para quem tem acesso)', false],
        ['Comissão (R$)', 'Total do orçamento × percentual da comissão', true]
    ]) {
        const indice = titulos.findIndex(t => t.querySelector('span')?.textContent.trim() === nome)
        if (indice < 0) continue
        const th = titulos[indice]
        th.removeAttribute('onclick')
        th.style.cursor = 'default'
        th.title = dica
        if (!semFunil) continue
        const filtro = tabela.querySelector(`:scope > thead > tr:nth-child(2) > th:nth-child(${indice + 1})`)
        if (filtro?.querySelector('img')) filtro.innerHTML = ''
    }
}

// ---------------------------------------------------------------- Dados do Cliente do orçamento

// Linha do formulário: toggle "Sim, para mim" + percentual (obrigatório no Sim) e, para quem vê todos,
// quem mais marcou. Sem idOrcamento o formulário é do orçamento em edição (rascunho): a escolha fica nele em
// comissao_pendente { marcado, percentual } (tirado antes do envio) e é gravada depois do salvamento.
async function linhaComissaoDadosCliente(idOrcamento) {
    if (!veComissao()) return null
    const rascunho = idOrcamento ? null : (typeof baseOrcamento === 'function' ? baseOrcamento() : null)
    const idReal = idOrcamento || rascunho?.id || null
    let itens = []
    if (idReal) {
        try { itens = (await consultarComissoes([idReal])).get(String(idReal)) || [] } catch (err) { console.error('[COMISSOES]', err) }
    }
    const salva = itens.find(ehMinhaComissao)
    const pendente = rascunho?.comissao_pendente && typeof rascunho.comissao_pendente === 'object' ? rascunho.comissao_pendente : null
    const minha = pendente ? pendente.marcado === true : !!salva
    const pct = pendente ? (pendente.percentual ?? '') : (salva?.percentual ?? '')
    const outros = veTodasComissoes() ? itens.filter(i => !ehMinhaComissao(i)) : []
    const campos = podeMarcarComissao()
        ? `${toggleOpcoesHtml({ name: 'comissaoPropria', opcoes: [{ valor: 'N', texto: 'Não' }, { valor: 'S', texto: 'Sim, para mim' }], valor: minha ? 'S' : 'N', desmarcavel: false, compacto: true })}
           <label data-comissao-pct style="display: ${minha ? 'flex' : 'none'}; align-items: center; gap: 6px;">
               Percentual <b style="color: #d9534f;">*</b>
               <input name="comissaoPct" type="number" min="0.01" max="100" step="0.01" inputmode="decimal" value="${escaparAtributo(pct)}"
                   placeholder="0,00" style="width: 90px;" oninput="this.classList.remove('ce-invalido')"> %
           </label>`
        : ''
    const lista = outros.length
        ? `<small style="color: #6b7a71;">Marcado por: <b>${outros.map(i => escaparAtributo(rotuloComissao(i))).join(', ')}</b></small>`
        : (!podeMarcarComissao() ? '<small style="color: #6b7a71;">Ninguém marcou este orçamento.</small>' : '')
    return {
        texto: 'Comissionado',
        elemento: `<div class="ce-bloco" data-comissao-form data-inicial="${minha ? 'S' : 'N'}" data-pct-inicial="${escaparAtributo(salva?.percentual ?? '')}"
            onchange="mostrarPctComissao(this, event)">${campos}${lista}</div>`
    }
}

function mostrarPctComissao(caixa, event) {
    const sim = lerToggle(caixa, 'comissaoPropria') === 'S'
    const rotulo = caixa.querySelector('[data-comissao-pct]')
    if (!rotulo) return
    rotulo.style.display = sim ? 'flex' : 'none'
    // Foco só ao escolher "Sim" (não ao sair do próprio campo vazio).
    if (sim && event?.target?.name === 'comissaoPropria' && !rotulo.querySelector('input').value) rotulo.querySelector('input').focus()
}

function lerComissaoForm(painel) {
    const caixa = painel?.querySelector('[data-comissao-form]')
    if (!caixa || !podeMarcarComissao() || !caixa.querySelector('[name="comissaoPropria"]')) return null
    const marcado = lerToggle(caixa, 'comissaoPropria') === 'S'
    const input = caixa.querySelector('[name="comissaoPct"]')
    const percentual = marcado ? Math.round(Number(String(input?.value || '').replace(',', '.')) * 1000) / 1000 : null
    return { caixa, input, marcado, percentual }
}

// Antes de salvar os Dados do Cliente: "Sim" exige o percentual. Devolve a mensagem de erro ou ''.
function validarComissaoDadosCliente(painel) {
    const lido = lerComissaoForm(painel)
    if (!lido?.marcado || (lido.percentual > 0 && lido.percentual <= 100)) return ''
    lido.input?.classList.add('ce-invalido')
    lido.input?.focus()
    return 'Comissionado: informe o <b>percentual</b> da comissão (maior que 0 e até 100%).'
}

// Chamado pelo salvarDadosCliente. Orçamento salvo: grava na hora se mudou. Rascunho: guarda a escolha nele.
async function salvarComissaoDadosCliente(painel, idOrcamento, orcamentoBase) {
    const lido = lerComissaoForm(painel)
    if (!lido) return
    const { caixa, marcado, percentual } = lido
    if (!idOrcamento) {
        if (orcamentoBase) orcamentoBase.comissao_pendente = { marcado, percentual }
        return
    }
    const igual = (caixa.dataset.inicial === 'S') === marcado && (!marcado || Number(caixa.dataset.pctInicial) === percentual)
    if (igual) return
    try {
        const { itens = [] } = await chamarComissoes('marcar', { orcamento: idOrcamento, marcado, percentual })
        estadoComissoes.porOrcamento.set(String(idOrcamento), itens)
        caixa.dataset.inicial = marcado ? 'S' : 'N'
        caixa.dataset.pctInicial = percentual ?? ''
    } catch (err) {
        popup({ mensagem: `Os dados foram salvos, mas a marcação de comissionado falhou: ${err.message}` })
    }
}

// Depois do salvamento do orçamento em edição (criar_orcamento.js e criar_locacao.js).
async function aplicarComissaoPendente(idOrcamento, pendente) {
    if (!pendente || typeof pendente !== 'object' || !idOrcamento || !podeMarcarComissao()) return
    try {
        const { itens = [] } = await chamarComissoes('marcar', { orcamento: idOrcamento, marcado: pendente.marcado === true, percentual: pendente.percentual })
        estadoComissoes.porOrcamento.set(String(idOrcamento), itens)
    } catch (err) {
        popup({ mensagem: `O orçamento foi salvo, mas a marcação de comissionado falhou: ${err.message}. Abra os Dados do Cliente e marque de novo.` })
    }
}
