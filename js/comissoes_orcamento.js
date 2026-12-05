// Orçamentos comissionados, 05/12/2026. Banco e regras: gcs migrations/orcamentos-comissoes.sql e
// SCRIPTS/orcamentos_comissoes.js. Oculto para quem não tem nenhuma das duas chaves da Central de Acessos:
//   orcamentos.comissao_marcar     → marca nos Dados do Cliente que o orçamento é comissionado para si; vê só os seus
//   orcamentos.comissao_ver_todos  → vê os de todos (adm, fin e diretoria)
// Coluna "Comissionado" na tabela de Orçamentos: celulas com data-comissao-orc, pintadas em lote depois de desenhar.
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

function nomesComissao(itens = []) {
    return itens.map(i => ehMinhaComissao(i) && !veTodasComissoes() ? 'Comissionado para mim' : (i.nome || i.usuario)).join(', ')
}

// Célula da tabela de Orçamentos (preenchida depois por pintarComissoesOrcamentos).
function celulaComissaoOrc(id) {
    return `<td class="fin-obs orc-col-comissao" data-comissao-orc="${escaparAtributo(id ?? '')}"></td>`
}

function pintarCelulaComissao(td) {
    const itens = estadoComissoes.porOrcamento.get(String(td.dataset.comissaoOrc)) || []
    const texto = nomesComissao(itens)
    td.title = texto || 'Sem comissão'
    td.innerHTML = itens.length
        ? `<div class="fin-tags-celula">${itens.map(i => `<span class="orc-comissao-chip">${escaparAtributo(ehMinhaComissao(i) && !veTodasComissoes() ? 'Comissionado' : (i.nome || i.usuario))}</span>`).join('')}</div>`
        : ''
}

function agendarComissoesOrcamentos(espera = 60) {
    if (!veComissao()) return
    clearTimeout(estadoComissoes.timer)
    estadoComissoes.timer = setTimeout(() => pintarComissoesOrcamentos().catch(err => console.error('[COMISSOES]', err)), espera)
}

async function pintarComissoesOrcamentos() {
    const celulas = () => [...document.querySelectorAll('[data-comissao-orc]')]
    celulas().forEach(pintarCelulaComissao)
    await consultarComissoes(celulas().map(td => td.dataset.comissaoOrc))
    celulas().forEach(pintarCelulaComissao)
}

// Coluna Comissionado: sem ordenar pelo título (o campo não existe na base); o funil fica.
function prepararColunaComissaoOrc(tabela) {
    const th = [...tabela.querySelectorAll(':scope > thead > tr:first-child > th')]
        .find(t => t.querySelector('span')?.textContent.trim() === 'Comissionado')
    if (!th) return
    th.removeAttribute('onclick')
    th.style.cursor = 'default'
    th.title = 'Orçamentos comissionados (só aparece para quem tem acesso)'
}

// ---------------------------------------------------------------- Dados do Cliente do orçamento

// Linha do formulário: toggle "Sim, para mim" (quem marca) e, para quem vê todos, quem mais marcou.
// Sem idOrcamento o formulário é do orçamento em edição (rascunho): a escolha fica nele em comissao_pendente
// (tirado antes do envio) e é gravada depois do salvamento (aplicarComissaoPendente).
async function linhaComissaoDadosCliente(idOrcamento) {
    if (!veComissao()) return null
    const rascunho = idOrcamento ? null : (typeof baseOrcamento === 'function' ? baseOrcamento() : null)
    const idReal = idOrcamento || rascunho?.id || null
    let itens = []
    if (idReal) {
        try { itens = (await consultarComissoes([idReal])).get(String(idReal)) || [] } catch (err) { console.error('[COMISSOES]', err) }
    }
    const minha = typeof rascunho?.comissao_pendente === 'boolean' ? rascunho.comissao_pendente : itens.some(ehMinhaComissao)
    const outros = veTodasComissoes() ? itens.filter(i => !ehMinhaComissao(i)) : []
    const toggle = podeMarcarComissao()
        ? toggleOpcoesHtml({ name: 'comissaoPropria', opcoes: [{ valor: 'N', texto: 'Não' }, { valor: 'S', texto: 'Sim, para mim' }], valor: minha ? 'S' : 'N', desmarcavel: false, compacto: true })
        : ''
    const lista = outros.length
        ? `<small style="color: #6b7a71;">Marcado por: <b>${outros.map(i => escaparAtributo(i.nome || i.usuario)).join(', ')}</b></small>`
        : (!podeMarcarComissao() ? '<small style="color: #6b7a71;">Ninguém marcou este orçamento.</small>' : '')
    return {
        texto: 'Comissionado',
        elemento: `<div class="ce-bloco" data-comissao-form data-inicial="${minha ? 'S' : 'N'}">${toggle}${lista}</div>`
    }
}

// Chamado pelo salvarDadosCliente. Orçamento salvo: grava na hora se mudou. Rascunho: guarda a escolha nele.
async function salvarComissaoDadosCliente(painel, idOrcamento, orcamentoBase) {
    const caixa = painel?.querySelector('[data-comissao-form]')
    if (!caixa || !podeMarcarComissao() || !caixa.querySelector('[name="comissaoPropria"]')) return
    const escolha = lerToggle(caixa, 'comissaoPropria') === 'S'
    if (!idOrcamento) {
        if (orcamentoBase) orcamentoBase.comissao_pendente = escolha
        return
    }
    if ((caixa.dataset.inicial === 'S') === escolha) return
    try {
        const { itens = [] } = await chamarComissoes('marcar', { orcamento: idOrcamento, marcado: escolha })
        estadoComissoes.porOrcamento.set(String(idOrcamento), itens)
        caixa.dataset.inicial = escolha ? 'S' : 'N'
    } catch (err) {
        popup({ mensagem: `Os dados foram salvos, mas a marcação de comissionado falhou: ${err.message}` })
    }
}

// Depois do salvamento do orçamento em edição (criar_orcamento.js e criar_locacao.js).
async function aplicarComissaoPendente(idOrcamento, pendente) {
    if (typeof pendente !== 'boolean' || !idOrcamento || !podeMarcarComissao()) return
    try {
        const { itens = [] } = await chamarComissoes('marcar', { orcamento: idOrcamento, marcado: pendente })
        estadoComissoes.porOrcamento.set(String(idOrcamento), itens)
    } catch (err) {
        popup({ mensagem: `O orçamento foi salvo, mas a marcação de comissionado falhou: ${err.message}. Abra os Dados do Cliente e marque de novo.` })
    }
}
