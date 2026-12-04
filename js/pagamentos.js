// Apps de sócio do Financeiro (fin_apps tipo SOCIO, 24/11/2026): o pagamento em nome do Alex/Costa só muda a chave.
const APPS_SOCIOS_PAG = ['ALEX', 'COSTA']
function parametroPagamento(p) { return p?.param_estavel || p?.param?.[0] || {} }

async function atualizarPixPagamento() {
    const recebedor = document.querySelector('[name="recebedor"]');
    const campo = document.querySelector('[name="chave_pix"]');
    const confirmar = document.querySelector('[name="confirmar_pix"]');
    const id = recebedor.id;
    campo.value = ''; campo.dataset.cliente = ''; confirmar.checked = false;
    try {
        const cliente = await recuperarDado('clientes', id);
        if (recebedor.id !== id) return;
        campo.value = cliente?.chave_pix || ''; campo.dataset.cliente = id;
        await calculadoraPagamento();
    } catch (erro) { popup({ mensagem: 'Falha ao consultar PIX. Selecione o recebedor novamente.' }); }
}

let idP = null

const opcoesStatus = [
    '',
    'Aguardando aprovação da Diretoria',
    'Aguardando aprovação da Gerência',
    'Pagamento Excluído',
    'Processando...',
    'A VENCER',
    'PAGO'
]

function imagemEspecifica(justificativa) {

    const nomeStatus = String(justificativa.status).toLowerCase()

    let cor = '#222'
    let imagem = "imagens/cancel.png"
    if (nomeStatus.includes('aprovado')) {
        cor = '#4CAF50'
        imagem = "imagens/concluido.png"

    } else if (nomeStatus.includes('reprovado')) {
        cor = '#B12425'
        imagem = "imagens/cancel.png"

    } else if (nomeStatus.includes('aguardando')) {
        cor = '#D97302'
        imagem = "imagens/avencer.png"

    } else if (nomeStatus.includes('processando')) {
        cor = '#026aeb'
        imagem = "imagens/salvo.png"

    } else {
        cor = '#B12425'
    }

    return { imagem, cor }

}

// Títulos que vieram do Omie (criado = 'Integração', ~9x os lançados pelo GCS) ficam fora por padrão
// (op 'sem_integracao' em pesquisa-db.js); a caixa "Mostrar integração" no topo inclui o resto na lista e na contagem do painel lateral.
let mostrarIntegracaoPagamentos = false
const FILTRO_SEM_INTEGRACAO = { op: 'sem_integracao', value: 'Integração' }

async function alternarIntegracaoPagamentos(mostrar) {
    mostrarIntegracaoPagamentos = !!mostrar
    controles.pagamentos ??= {}
    controles.pagamentos.filtros ??= {}
    if (mostrarIntegracaoPagamentos) delete controles.pagamentos.filtros['snapshots.criado']
    else controles.pagamentos.filtros['snapshots.criado'] = { ...FILTRO_SEM_INTEGRACAO }
    controles.pagamentos.pagina = 1
    await paginacao('pagamentos')
}

async function telaPagamentos() {

    const pag = 'pagamentos'
    tagsPorContratoPagamentos.clear()
    const tabela = await modTab({
        pag,
        detalhes: true,
        btnExtras: `<div class="pagamentos-pesquisas-referencias">
            <label>Categorias
                <input type="search" placeholder="Pesquisar categoria" aria-label="Pesquisar categoria"
                    onkeydown="confirmarPesquisa({ event, chave: 'snapshots.categorias.*.categoria', op: 'includes', elemento: this, pag: 'pagamentos' })"
                    onchange="confirmarPesquisa({ chave: 'snapshots.categorias.*.categoria', op: 'includes', elemento: this, pag: 'pagamentos' })">
            </label>
            <label>Departamentos
                <input type="search" placeholder="Pesquisar departamento" aria-label="Pesquisar departamento"
                    onkeydown="confirmarPesquisa({ event, chave: 'snapshots.departamentos.*.departamento', op: 'includes', elemento: this, pag: 'pagamentos' })"
                    onchange="confirmarPesquisa({ chave: 'snapshots.departamentos.*.departamento', op: 'includes', elemento: this, pag: 'pagamentos' })">
            </label>
            <label>Tags
                <input type="search" placeholder="Pesquisar tag do orçamento" aria-label="Pesquisar tag do orçamento"
                    title="Pagamentos com departamento de orçamento/chamado que tem esta tag"
                    onkeydown="confirmarPesquisa({ event, chave: 'snapshots.departamentos', op: 'tag_orcamento', elemento: this, pag: 'pagamentos' })"
                    onchange="confirmarPesquisa({ chave: 'snapshots.departamentos', op: 'tag_orcamento', elemento: this, pag: 'pagamentos' })">
            </label>
            <label class="pagamentos-mostrar-integracao" title="Inclui os títulos que vieram do Omie (Solicitante: Integração)">
                <input type="checkbox" ${mostrarIntegracaoPagamentos ? 'checked' : ''} onchange="alternarIntegracaoPagamentos(this.checked)">
                Mostrar integração (Omie)
            </label>
        </div>`,
        colunas: {
            'Data de Vencimento': { chave: 'param_estavel.data_vencimento', tipoPesquisa: 'data' },
            // Opções fixas: contar por app na vw_reembolsos segurava a abertura da tela.
            'APP': { chave: 'app', op: '=', tipoPesquisa: 'select', opcoes: ['AC', 'IAC', 'HNK', 'HNW', ...APPS_SOCIOS_PAG] },
            'Valor': { chave: 'snapshots.valor', tipoPesquisa: 'valor' },
            'Status': { chave: 'status' },
            'Solicitante': { chave: 'criado' },
            'Recebedor': { chave: 'snapshots.cliente' },
            // Comprovante do banco preso pelo Financeiro no pagamento da fatura (vw_reembolsos.comprovante).
            'Comprovante': { chave: 'comprovante', op: '=', tipoPesquisa: 'select', opcoes: ['SIM', 'NÃO'] },
            'Detalhes': {}
        },
        filtros: mostrarIntegracaoPagamentos ? {} : { 'snapshots.criado': { ...FILTRO_SEM_INTEGRACAO } },
        funcaoAdicional: ['atualizarPainelEsquerdo', 'preencherTagsPagamentos'],
        body: 'bodyPagamentos',
        // vw_reembolsos: lista_pagamentos sem salários/13º (só leitura; gravar continua em lista_pagamentos).
        base: 'vw_reembolsos',
        criarLinha: 'criarLinhaPagamento'
    })

    const acumulado = `
        <div class="divPagamentos">

            <aside class="pagamentos-status-lateral" aria-label="Filtrar pagamentos por status">
                <div class="painelEsquerdo"></div>
            </aside>

            <div class="painelDireito">

                ${tabela}

            </div>

        </div>
        `

    tela.innerHTML = acumulado

    await paginacao(pag)

    removerOverlay()

}

async function filtrarPagamentos(st) {

    controles.pagamentos.pagina = 1
    const status = String(st || '').trim()

    controles.pagamentos.filtros = {
        ...controles?.pagamentos?.filtros,
        status: { op: '=', value: status }
    }

    if (st == 'TODOS')
        delete controles.pagamentos.filtros.status

    await paginacao('pagamentos')

}

// Mesmo formato da mvw_contagem_pagamentos ([{ status, quantidade }], TODOS primeiro), incluindo a integração.
async function contagemComIntegracaoPagamentos() {
    try {
        const dados = await contarPorCampo({ base: 'vw_reembolsos', path: 'status' }) || {}
        const lista = Object.entries(dados)
            .filter(([status]) => status !== 'todos' && status !== 'EM BRANCO')
            .map(([status, quantidade]) => ({ status, quantidade }))
            .sort((a, b) => String(a.status).localeCompare(String(b.status), 'pt-BR'))
        return [{ status: 'TODOS', quantidade: dados.todos ?? lista.reduce((s, i) => s + Number(i.quantidade || 0), 0) }, ...lista]
    } catch (erro) {
        console.error('[PAGAMENTOS] contagem com integração', erro)
        return []
    }
}

async function atualizarPainelEsquerdo() {

    // mvw_contagem_pagamentos não conta a integração; com ela à mostra, conta direto na base.
    const por_status = mostrarIntegracaoPagamentos
        ? await contagemComIntegracaoPagamentos()
        : (await recuperarDado('mvw_contagem_pagamentos', 1) || {}).por_status

    const titulos = (por_status || [])
        .map(item => {

            const { status, quantidade } = item || {}
            const filtro = controles.pagamentos?.filtros?.status
            const filtroStatus = filtro?.original || filtro?.value
            const selecionado = filtroStatus
                ? String(status) === String(filtroStatus)
                : status === 'TODOS'

            return `
                <div class="balao-pagamentos${selecionado ? ' selecionado' : ''}"
                role="button" tabindex="0" aria-label="${escaparAtributo(status)}: ${quantidade} pagamentos"
                title="${escaparAtributo(status)}"
                data-status="${escaparAtributo(status)}"
                onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); filtrarPagamentos(this.dataset.status) }"
                onclick="filtrarPagamentos(this.dataset.status)">
                    
                    <div class="dir">
                        <img src="${iconePagamento(status)}">
                        <label>${escaparAtributo(status)}</label>
                    </div>

                    <span class="esq">${quantidade}</span>
                    
                </div>
            `
        })
        .join('')

    const painelEsquerdo = document.querySelector('.painelEsquerdo')
    if (painelEsquerdo)
        painelEsquerdo.innerHTML = titulos

}

async function criarLinhaPagamento(pagamento) {

    const { id, criado, app, status, snapshots } = pagamento || {}
    const { data_vencimento, valor_documento } = parametroPagamento(pagamento)

    const deps = (snapshots?.departamentos || [])
        .map(({ departamento }) => {
            return `<span onclick="painelCustos(this.dataset.departamento)" data-departamento="${escaparAtributo(departamento || '')}" class="tag-pendencias pagamento-balao pagamento-balao-departamento">${escaparAtributo(departamento || '')}</span>`
        })
        .join('')
    const departamentosTags = [...new Set((snapshots?.departamentos || []).map(d => String(d?.departamento || '').trim()).filter(Boolean))]

    const categorias = Object.values(snapshots?.categorias || {})
        .map(({ categoria }) => categoria)

    const spanCategorias = [... new Set(categorias)]
        .map(categoria => `<span class="tag-pendencias pagamento-balao">${escaparAtributo(categoria || '')}</span>`)
        .join('')

    const tds = `
        <td>${data_vencimento}</td>
        <td>${app || 'AC'}</td>
        <td style="white-space: nowrap; text-align: left;">${dinheiro(valor_documento || 0)}</td>
        <td>
            <div style="${horizontal}; justify-content: start; gap: 5px; min-width: 200px;">
                <img src="${iconePagamento(status)}" style="width: 1.5rem;">
                <label style="text-align: left;">${status}</label>
            </div>
        </td>
        <td>${criado || ''}</td>
        <td>${snapshots?.cliente || ''}</td>
        <td style="text-align: center;">${colunaComprovantePagamento(pagamento)}</td>
        <td style="text-align: center;">
            <img src="imagens/pesquisar.svg" style="width: 1.5rem; cursor: pointer;" onclick="abrirDetalhesPagamentos('${id}')">
        </td>
        `
    return {
        linha: `<tr>${tds}</tr>`,
        detalhes: `<div class="pagamentos-referencias-detalhes">
            <section><strong>Categorias</strong>${spanCategorias ? `<div class="pagamento-lista-baloes">${spanCategorias}</div>` : '<small class="pagamento-detalhe-vazio">Sem categorias</small>'}</section>
            <section><strong>Departamentos</strong>${deps ? `<div class="listagem-departamentos">${deps}</div>` : '<small class="pagamento-detalhe-vazio">Sem departamentos</small>'}</section>
            ${departamentosTags.length ? `<section hidden><strong>Tags dos orçamentos</strong><div class="pagamento-tags-orcamento" data-departamentos="${escaparAtributo(JSON.stringify(departamentosTags))}"></div></section>` : ''}
            ${secaoLpuParceiroPagamento(pagamento, valor_documento)}
        </div>
        ${detalhesExtrasPagamento(pagamento)}`
    }
}

// funcaoAdicional da lista: tags dos orçamentos/chamados cujo contrato é departamento do pagamento,
// numa consulta só por página (mvw_dados_orcamentos, com as regras de segurança). O bloco "Tags"
// fica escondido quando nenhum departamento tem tag. Cache por contrato enquanto a tela está aberta.
const tagsPorContratoPagamentos = new Map()

async function preencherTagsPagamentos() {
    const caixas = [...document.querySelectorAll('.pagamento-tags-orcamento[data-departamentos]')]
    if (!caixas.length) return

    const departamentosDe = caixa => { try { return JSON.parse(caixa.dataset.departamentos) } catch { return [] } }
    const faltam = [...new Set(caixas.flatMap(departamentosDe))].filter(d => !tagsPorContratoPagamentos.has(d))

    if (faltam.length) {
        try {
            const { resultados = [] } = await pesquisarDB({
                base: 'mvw_dados_orcamentos',
                filtros: { 'dados_orcam.contrato': { modo: 'OR', regras: faltam.map(value => ({ op: '=', value })) } },
                limite: Math.min(faltam.length * 3, 500)
            }) || {}
            for (const d of faltam) tagsPorContratoPagamentos.set(d, [])
            for (const orc of resultados) {
                const contrato = String(orc?.dados_orcam?.contrato || '').trim()
                if (!tagsPorContratoPagamentos.has(contrato)) continue
                tagsPorContratoPagamentos.get(contrato).push(...(Array.isArray(orc?.tags) ? orc.tags : []))
            }
        } catch (erro) {
            return console.error('[PAGAMENTOS] tags dos orçamentos', erro)
        }
    }

    const corTag = cor => /^#[0-9a-f]{3,8}$/i.test(String(cor || '')) ? cor : '#94a3b8'
    for (const caixa of caixas) {
        const vistas = new Map()
        for (const tag of departamentosDe(caixa).flatMap(d => tagsPorContratoPagamentos.get(d) || [])) {
            const nome = String(tag?.nome || '').trim()
            if (nome && !vistas.has(nome)) vistas.set(nome, tag)
        }
        caixa.innerHTML = [...vistas.values()]
            .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'))
            .map(tag => `<span class="pag-orc-tag" style="--cor: ${corTag(tag.cor)}">${escaparAtributo(String(tag.nome).trim())}</span>`)
            .join('')
        caixa.parentElement.hidden = !vistas.size
    }
}

// Pagamento de uma LPU Parceiro: % já pago do combinado (vw_reembolsos.lpu_parceiro,
// migrations/reembolsos-lpu-parceiro.sql — mesma conta do popup "Pagamentos da LPU Parceiro").
function secaoLpuParceiroPagamento(pagamento, valorPagamento) {
    const lpu = pagamento?.lpu_parceiro
    if (!lpu?.id) return ''
    const total = Number(lpu.total || 0)
    const pago = Number(lpu.pago || 0)
    const pct = Math.min(Number(lpu.pct || 0), 100)
    const pctEste = total > 0 ? (Number(valorPagamento || 0) / total) * 100 : 0
    const fmt = n => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })
    return `<section class="pagamento-lpu-parceiro">
        <strong>LPU Parceiro${lpu.departamento ? ` · ${escaparAtributo(lpu.departamento)}` : ''}</strong>
        <div class="pagamento-lpu-linha">
            <em class="pagamento-lpu-pct" title="Percentual já pago do combinado">${fmt(lpu.pct)}% pago</em>
            <span>${dinheiro(pago)} de ${dinheiro(total)}</span>
        </div>
        <div class="pagamento-lpu-barra"><i style="width: ${pct}%"></i></div>
        <small>Este pagamento: ${dinheiro(valorPagamento || 0)} (${fmt(pctEste)}% do combinado)</small>
        <button type="button" onclick="historicoPagamentosParceiro('${escaparAtributo(lpu.id)}')">Ver pagamentos da LPU</button>
    </section>`
}

// Linha de detalhes da lista: observação, aprovações (histórico) e anexos, só para leitura.
// Editar anexos e aprovar/reprovar continuam no detalhe completo (lupa).
function detalhesExtrasPagamento(pagamento) {
    const observacao = String(parametroPagamento(pagamento).observacao || '').trim()

    const aprovacoes = Object.values(pagamento?.historico || {})
        .filter(h => h && typeof h === 'object')
        .map(h => {
            const { cor } = imagemEspecifica(h)
            return `
                <div class="pagamento-detalhe-aprovacao" style="--cor: ${cor}">
                    <div><b>${escaparAtributo(h.status || '')}</b><small>${escaparAtributo([h.usuario, h.data].filter(Boolean).join(' · '))}</small></div>
                    ${String(h.justificativa || '').trim() ? `<p>${escaparAtributo(h.justificativa)}</p>` : ''}
                </div>`
        })
        .join('')

    const anexos = Object.values(pagamento?.anexos || {})
        .filter(a => a?.link)
        .map(a => criarAnexoVisual(escaparAtributo(a.nome || a.link), escaparAtributo(a.link)))
        .join('')

    const comprovantes = comprovantesDoPagamento(pagamento)
        .map(c => `<div class="pagamento-detalhe-comprovante">
            <small>Pago em ${escaparAtributo(String(c.data || '').split('-').reverse().join('/'))} · ${dinheiro(c.valor)}</small>
            ${criarAnexoVisual(escaparAtributo(c.nome || c.link), escaparAtributo(c.link))}</div>`)
        .join('')

    return `
        <div class="pagamento-detalhes-extras${comprovantes ? ' com-comprovante' : ''}">
            <section>
                <strong>Observação</strong>
                ${observacao ? `<p class="pagamento-detalhe-observacao">${escaparAtributo(observacao)}</p>` : '<small class="pagamento-detalhe-vazio">Sem observação</small>'}
            </section>
            <section>
                <strong>Aprovações</strong>
                ${aprovacoes ? `<div class="pagamento-detalhe-aprovacoes">${aprovacoes}</div>` : '<small class="pagamento-detalhe-vazio">Nenhuma aprovação registrada</small>'}
            </section>
            <section>
                <strong>Anexos</strong>
                ${anexos ? `<div class="pagamento-detalhe-anexos">${anexos}</div>` : '<small class="pagamento-detalhe-vazio">Sem anexos</small>'}
            </section>
            ${comprovantes ? `<section>
                <strong>Comprovante do pagamento</strong>
                <div class="pagamento-detalhe-anexos">${comprovantes}</div>
            </section>` : ''}
        </div>`
}

// Comprovantes do banco das faturas do reembolso (vw_reembolsos.comprovantes, migrations/reembolsos-comprovantes.sql).
function comprovantesDoPagamento(pagamento) {
    return (Array.isArray(pagamento?.comprovantes) ? pagamento.comprovantes : []).filter(c => c?.link)
}

function colunaComprovantePagamento(pagamento) {
    const lista = comprovantesDoPagamento(pagamento)
    if (!lista.length) return '<span class="pagamento-comprovante-falta" title="Sem comprovante do banco">✗</span>'
    return lista.map(c => `<span class="pagamento-comprovante-tem" role="button" tabindex="0"
        title="${escaparAtributo(`Comprovante · pago em ${String(c.data || '').split('-').reverse().join('/')} · ${dinheiroTexto(c.valor)}`)}"
        data-link="${escaparAtributo(c.link)}" data-nome="${escaparAtributo(c.nome || c.link)}"
        onclick="abrirArquivo(this.dataset.link, this.dataset.nome)"
        onkeydown="if (event.key === 'Enter') abrirArquivo(this.dataset.link, this.dataset.nome)">✓</span>`).join('')
}

function iconePagamento(status) {

    let icone = `interrogacao`
    switch (true) {

        case (status == 'PAGO' || status == 'RECEBIDO'):
            icone = 'concluido'
            break
        case status == 'A VENCER':
            icone = 'avencer'
            break
        case status == 'VENCE HOJE':
            icone = 'vencehoje'
            break
        case status.includes('Aprovado'):
            icone = 'joinha'
            break
        case status.includes('Reprovado'):
            icone = 'desjoinha'
            break
        case status.includes('Excluído'):
            icone = 'alerta'
            break
        case status.includes('ATRASADO'):
            icone = 'atrasado'
            break
        case status == 'Aguardando aprovação da Diretoria':
            icone = 'diretoria'
            break
        case status == 'Aguardando aprovação da Gerência':
            icone = 'gerente'
            break
        case status == 'Processando...':
            icone = 'salvo'
            break
        case status == 'TODOS':
            icone = 'todos'
            break
    }

    return `imagens/${icone}.png`
}

// Pagamento + orçamentos dos departamentos (com tags) + LPU do parceiro numa ida ao servidor
// (server-read /detalhes-pagamento). Se a rota falhar, faz as consultas antigas pelo front.
async function carregarDetalhesPagamento(id) {
    try {
        const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
        const resposta = await fetch(`${read}/detalhes-pagamento`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ id })
        })
        if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`)
        const dados = await resposta.json()
        if (dados && 'pagamento' in dados) return { ...dados, pagamento: dados.pagamento || {} }
        throw new Error('Resposta inválida')
    } catch (erro) {
        console.warn('[Pagamentos] /detalhes-pagamento indisponível, usando consultas antigas', erro)
    }

    const pagamento = await recuperarDado('lista_pagamentos', id) || {}
    const departamentos = (pagamento.snapshots?.departamentos || []).map(d => d.departamento)
    const resultados = await Promise.all(departamentos.map(async departamento => {
        const pesquisa = await pesquisarDB({
            base: 'mvw_dados_orcamentos',
            filtros: { 'dados_orcam.contrato': { op: '=', value: departamento } }
        })
        return pesquisa?.resultados || []
    }))
    const idLpu = pagamento.lpu_parceiro_id || id
    const lpu = await recuperarDado('parceiros', idLpu)
    return { pagamento, orcamentos: resultados.flat(), lpu_parceiro: lpu ? idLpu : null }
}

async function abrirDetalhesPagamentos(id) {

    try {
        overlayAguarde()

        const modelo = (texto1, elemento) => `
            <div style="${vertical}; gap: 2px;">
                ${texto1 ? `<span><b>${texto1}</b></span>` : ''}
                ${elemento ? `<div style="${vertical}; text-align: left;">${elemento}</div>` : ''}
            </div>
            `
        const iconePasta = `<svg class="btn-detalhes-icone" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M2 5a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v1H2V5z"/><path d="M2 9h20v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9z"/></svg>`
        const modListagem = (listagem) => `
            <div style="${vertical}; width: 100%; border-radius: 8px; overflow: hidden;">
                <div class="bloco-arredondado">${listagem}</div>
            </div>
        `
        const { permissao, usuario } = acesso
        const { pagamento, orcamentos: vinculados, lpu_parceiro: idLpuParceiro, lpu_resumo: lpuResumo, comprovantes = [] } = await carregarDetalhesPagamento(id)
        // Mesmo bloco de progresso da LPU do "+" da lista.
        const secaoLpu = secaoLpuParceiroPagamento({ lpu_parceiro: lpuResumo }, parametroPagamento(pagamento).valor_documento)

        const valoresPorCategoria = (pagamento?.snapshots?.categorias || [])
            .map(({ categoria, valor }) =>
                `<label style="margin-left: 1rem; text-align: left;"><b>${dinheiro(valor)}</b> - ${categoria}</label>`
            )
            .join('')

        const anexos = Object.entries(pagamento?.anexos || {})
            .map(([idAnexo, anexo]) => criarAnexoVisual(anexo.nome, anexo.link, `removerAnexoPagamento('${id}', '${idAnexo}')`))
            .join('')

        // Comprovante do banco que o Financeiro prendeu no pagamento da fatura (só para ver e baixar).
        const blocoComprovantes = comprovantes.length ? `
            <div style="display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0;">
                ${comprovantes.map(c => `
                    <small>Pago em ${escaparAtributo(String(c.data || '').split('-').reverse().join('/'))} · ${dinheiro(c.valor)}</small>
                    <div class="detalhes-anexos">${criarAnexoVisual(c.nome || c.link, c.link)}</div>`).join('')}
            </div>` : ''

        const historico = Object.entries(pagamento?.historico || {})
            .map(([, justificativa]) => `
                <div class="vitrificado" style="border: 1px solid ${imagemEspecifica(justificativa).cor}">
                    <div style="display: flex; flex-direction: column; align-items: start; justify-content: start; gap: 3px;">
                        <label><strong>Status </strong>${justificativa.status}</label>
                        <label><strong>Usuário </strong>${justificativa.usuario}</label>
                        <label><strong>Data </strong>${justificativa.data}</label>
                        <label><strong>Justificativa</strong> ${justificativa.justificativa.replace(/\n/g, "<br>")}</label>
                    </div>
                    <img src="${imagemEspecifica(justificativa).imagem}">
                </div>
            `
            )
            .join('')

        // Edição de Status;
        const divStatus = pode('reembolsos.alterar_status')
            ? `
                <select onchange="alterarStatusPagamento('${id}', this)">
                    ${opcoesStatus.map(op => `<option ${pagamento.status == op ? 'selected' : ''}>${op}</option>`).join('')}
                </select>
            `
            : `<label>${pagamento.status}</label>`;

        // Orçamentos & chamados vinculados, com as tags de cada um (só leitura);
        // Cartão: contrato e valor no topo, cliente abaixo e as tags como chips na cor de cada uma.
        const corTag = cor => /^#[0-9a-f]{3,8}$/i.test(String(cor || '')) ? cor : '#94a3b8'
        const btnsOrcamentos = vinculados
            .map(({ cliente, total_geral, id, tags, contrato, dados_orcam }) => {
                const listaTags = (Array.isArray(tags) ? tags : [])
                    .map(tag => `<span class="pag-orc-tag" style="--cor: ${corTag(tag?.cor)}">${escaparAtributo(String(tag?.nome || '--').trim())}</span>`)
                    .join('')
                return `
                    <div class="pag-orc" role="button" tabindex="0" title="Abrir orçamento"
                        onclick="abrirAtalhos('${escaparAtributo(id)}')" onkeydown="if (event.key === 'Enter') this.click()">
                        <div class="pag-orc-topo">
                            <span class="pag-orc-contrato">${iconePasta}${escaparAtributo(contrato || dados_orcam?.contrato || 'Orçamento')}</span>
                            <span class="pag-orc-valor">${dinheiro(total_geral)}</span>
                        </div>
                        <span class="pag-orc-cliente">${escaparAtributo(cliente || '...')}</span>
                        ${listaTags ? `<div class="pag-orc-tags">${listaTags}</div>` : ''}
                        ${botaoChamadoPagamento(contrato || dados_orcam?.contrato)}
                    </div>`
            })
            .join('')

        // Ações do pagamento vão para o rodapé padrão do popup.
        const liberados = ['adm', 'diretoria']
        const acoesRodape = [
            { texto: 'Duplicar Pagamento', img: 'reembolso', funcao: `duplicarPagamento('${id}')` }
        ]

        // Pagamento migrado LPU
        if (idLpuParceiro)
            acoesRodape.push({ texto: 'Ver LPU Parceiro', img: 'tecnico', funcao: `gerarPdfParceiro('${idLpuParceiro}', true)` })

        if (liberados.includes(permissao) || pagamento.criado == usuario)
            acoesRodape.push({ texto: 'Editar Pagamento', img: 'editar', funcao: `editarPagamento('${id}')` })

        if (liberados.includes(permissao))
            acoesRodape.push(
                { texto: 'Excluir pagamento', img: 'cancel', funcao: `confirmarExclusaoPagamento('${id}')` }
            )

        // Rastreio da autorização de setor (gravado pelo servidor no item do rateio).
        const autorizacoesDep = new Map((pagamento?.param_estavel?.distribuicao || [])
            .filter(d => d?.autorizacao).map(d => [String(d.cCodDep), d.autorizacao]))
        const deps = (pagamento?.snapshots?.departamentos || [])
            .map(({ departamento, valor }) => {
                return `
                    <div style="${horizontal}; justify-content: start; gap: 2px;">
                        <button onclick="painelCustos('${departamento}')">Ver Custos</button>
                        ${botaoChamadoPagamento(departamento)}
                        <span><b>${departamento}</b> → ${dinheiro(valor)}</span>
                    </div>
                    ${rastreioAutorizacaoDepartamento(autorizacoesDep.get(String(departamento)))}
            `
            }).join('')

        // Pago no cartão de crédito: não passa por aprovação, então o balão de Aprovar/Reprovar não aparece.
        const pagoNoCartao = parametroPagamento(pagamento).forma === 'CARTAO'
        // Impacto no caixa do grupo (03/12/2026): só adm, diretoria e fin, e só enquanto há o que decidir.
        const verImpacto = !pagoNoCartao && ['adm', 'diretoria', 'fin'].includes(permissao) && !/pago|reprov|exclu/i.test(String(pagamento.status || ''))
        const acumulado = `

            ${pagoNoCartao ? `
            <div class="balao pag-cartao-aviso">
                <span>💳 <b>Pago no cartão ${escaparAtributo(parametroPagamento(pagamento).cartao_nome || '')}</b><br>
                <small>Sem aprovação: já entrou como pago na conta do cartão. O Financeiro paga a fatura do cartão no vencimento.</small></span>
            </div>` : `
            <div class="balao">

                <div style="${vertical}; gap: 2px;">
                    <button onclick="autorizarPagamentos('S', '${id}')">Aprovar</button>
                    <button style="background-color: #b12425 ;" onclick="autorizarPagamentos('N', '${id}')">Reprovar</button>
                </div>

                <textarea id="justificativa" placeholder="Descreva o motivo da aprovação ou reprovação"></textarea>

                ${verImpacto ? `<div class="pag-impacto" data-impacto-caixa="${escaparAtributo(id)}"><span class="pag-impacto-carregando">Calculando o impacto no caixa…</span></div>` : ''}

            </div>`}

            <div class="detalhes-pagamento">

                ${modListagem(btnsOrcamentos)}

                ${modListagem(
            modelo('Valor Total do Pagamento', `<span class="valor-total-pagamento">${dinheiro(parametroPagamento(pagamento).valor_documento)}</span>`)
        )}

                ${secaoLpu ? `<div class="pagamentos-referencias-detalhes pag-lpu-detalhe">${secaoLpu}</div>` : ''}

                ${modListagem(
            modelo('Por Departamento', deps)
        )}

                ${modListagem(
            modelo('Por Categoria', valoresPorCategoria)
        )}

                ${modListagem(`
                    ${modelo('Status Atual', divStatus)}
                    ${modelo('Quem recebe', pagamento?.snapshots?.cliente || '')}
                    ${modelo('Data de Solicitação', pagamento?.data_registro || '')}
                    ${pagoNoCartao
            ? `${modelo('Data da compra', parametroPagamento(pagamento).data_vencimento)}
                    ${modelo('Pago no cartão', escaparAtributo(parametroPagamento(pagamento).cartao_nome || ''))}`
            : `${modelo('Data de Pagamento', parametroPagamento(pagamento).data_vencimento)}
                    ${modelo('Chave PIX', escaparAtributo(parametroPagamento(pagamento).chave_pix || ''))}`}
                    ${modelo('Observação', parametroPagamento(pagamento).observacao)}
                    ${modelo('Anexos', `
                        <div style="display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0;">
                            <label for="anexoPagamento" style="text-decoration: underline; cursor: pointer;">
                                Incluir Anexo
                                <input type="file" id="anexoPagamento" style="display: none;" onchange="salvarAnexosPagamentos(this, '${id}')" multiple>
                            </label>
                            <div class="detalhes-anexos">
                                ${anexos}
                            </div>
                        </div>
                        `)}
                    ${blocoComprovantes ? modelo('Comprovante do pagamento', blocoComprovantes) : ''}
                    `)}

                <label><b>Histórico</b></label>

                ${historico}

            </div>
        `

        const telaDetalhes = document.querySelector('.tela-detalhes')
        if (telaDetalhes) {
            removerOverlay()
            telaDetalhes.innerHTML = acumulado
            if (verImpacto) carregarImpactoCaixaPag(id)
            return mostrarBotoesChamadoPagamento(telaDetalhes)
        }

        popup({ elemento: `<div class="tela-detalhes">${acumulado}</div>`, titulo: 'Detalhes do Pagamento', botoes: acoesRodape })
        mostrarBotoesChamadoPagamento(document.querySelector('.tela-detalhes'))
        if (verImpacto) carregarImpactoCaixaPag(id)

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao abrir detalhes do pagamento: Fale com o suporte.' })
    }

}

// ---------- Impacto no caixa (03/12/2026) ----------
// No cabeçalho da aprovação, para adm, diretoria e fin: pagando na data pedida, o caixa do grupo continua acima da
// reserva mínima nos próximos dias? Mesma projeção do Fluxo de Caixa (servidor: financeiro/fluxo/impacto). Não
// cabendo, sugere a primeira data em que caberia ou em quantas parcelas; para mudar a data ou negociar, quem aprova
// reprova com a justificativa e quem pediu ajusta.
async function carregarImpactoCaixaPag(id) {
    const alvo = () => document.querySelector(`[data-impacto-caixa="${CSS.escape(id)}"]`)
    let r
    try {
        r = await apiFin('fluxo/impacto', { id })
    } catch (err) {
        const el = alvo()
        if (el) el.innerHTML = `<span class="pag-impacto-carregando">Não deu para calcular o impacto no caixa${err?.message ? `: ${escaparAtributo(err.message)}` : ''}.</span>`
        return
    }
    const el = alvo()
    if (!el) return
    const dia = iso => String(iso || '').slice(0, 10).split('-').reverse().slice(0, 2).join('/')
    const fluxo = pode('financeiro.fluxo_caixa') ? ` <button type="button" class="pag-impacto-link" onclick="removerPopup(); telaFluxoCaixa()">Ver Fluxo de Caixa</button>` : ''
    if (r.sem_saldo) {
        el.innerHTML = `<span class="pag-impacto-carregando">Impacto no caixa: falta o saldo das contas conferido com o extrato para calcular.${fluxo}</span>`
        return
    }
    const reserva = r.reserva > 0 ? ` (reserva mínima ${dinheiro(r.reserva)})` : ''
    const quando = r.pedido === r.hoje ? 'hoje' : `em ${dia(r.pedido)}`
    let titulo, texto, classe
    if (r.com.cabe) {
        classe = 'ok'
        titulo = 'Cabe no caixa'
        texto = `Pagando ${quando}, o menor saldo previsto do grupo até ${dia(r.janela_ate)} fica em <b>${dinheiro(r.com.valor)}</b> (${dia(r.com.dia)})${reserva}.`
    } else {
        classe = 'perigo'
        titulo = `Não cabe ${quando}`
        texto = `O caixa do grupo fica em <b>${dinheiro(r.com.valor)}</b> em ${dia(r.com.dia)}${reserva}.`
        if (!r.sem.cabe) texto += ` Mesmo sem este pagamento ele já fica em ${dinheiro(r.sem.valor)} (${dia(r.sem.dia)}).`
        if (r.sugestao) texto += ` <b>Caberia a partir de ${dia(r.sugestao.dia)}</b> (menor saldo ${dinheiro(r.sugestao.menor.valor)}).`
        else if (r.parcelas) texto += ` <b>Caberia em ${r.parcelas.n} parcelas mensais de ${dinheiro(r.parcelas.valor)}</b>.`
        else if (r.sem.cabe) texto += ' Nem adiando cabe nos próximos dias: precisa de nova entrada ou negociar.'
        texto += ' Para mudar a data ou negociar, reprove com a justificativa.'
    }
    el.className = `pag-impacto pag-impacto-${classe}`
    el.innerHTML = `<b class="pag-impacto-titulo">${classe === 'ok' ? '✓' : '⚠'} ${titulo}</b><span>${texto}${fluxo}</span>
        <small class="pag-impacto-quem">Só os acessos adm, diretoria e financeiro veem este quadro</small>`
}

// ---------- Chamado do departamento (ORC_xxx / Gxxx) direto no pagamento ----------
// O diretor vê dados, anexos, fotos e correções do chamado num popup só de leitura,
// sem sair dos Detalhes do Pagamento. O botão nasce escondido e só aparece quando o
// chamado existe (id do chamado = código do departamento).
const chamadosPagamentoCache = new Map()

function botaoChamadoPagamento(departamento) {
    const dep = String(departamento || '').trim()
    if (!dep) return ''
    return `<button type="button" class="pag-chamado-btn" hidden data-chamado-pag="${escaparAtributo(dep)}"
        title="Ver o chamado ${escaparAtributo(dep)} sem sair do pagamento"
        onclick="event.stopPropagation(); abrirChamadoPagamento(this.dataset.chamadoPag)"
        onkeydown="event.stopPropagation()">Ver chamado</button>`
}

// Orçamento vinculado (ex.: ORC_6205 aberto dentro do chamado ORC_5921) não tem chamado
// próprio: mostra o chamado master, de contratos_vinculados.
async function buscarChamadoPagamento(id, recarregar = false) {
    if (!recarregar && chamadosPagamentoCache.has(id)) return chamadosPagamentoCache.get(id)
    const lerChamado = cod => recuperarDado('vw_dados_ocorrencias', cod)
        .then(chamado => chamado?.id ? chamado : null)
        .catch(() => null)
    const busca = (async () => {
        const proprio = await lerChamado(id)
        if (proprio) return proprio
        const vinculo = await recuperarDado('contratos_vinculados', id).catch(() => null)
        const master = String(vinculo?.excluido ? '' : vinculo?.master || '').trim()
        if (!master || master === id) return null
        const chamadoMaster = await lerChamado(master)
        return chamadoMaster ? { ...chamadoMaster, vinculadoDe: id } : null
    })()
    chamadosPagamentoCache.set(id, busca)
    const chamado = await busca
    if (!chamado) chamadosPagamentoCache.delete(id) // pode ser criado depois
    return chamado
}

async function mostrarBotoesChamadoPagamento(container) {
    if (!container) return
    const botoes = [...container.querySelectorAll('[data-chamado-pag]')]
    const ids = [...new Set(botoes.map(b => b.dataset.chamadoPag))]
    await Promise.all(ids.map(async id => {
        const chamado = await buscarChamadoPagamento(id, true)
        if (!chamado) return
        botoes.filter(b => b.dataset.chamadoPag === id).forEach(b => {
            if (chamado.vinculadoDe) {
                b.textContent = `Ver chamado ${chamado.id}`
                b.title = `${id} é vinculado ao chamado ${chamado.id}: ver o chamado master sem sair do pagamento`
            }
            b.hidden = false
        })
    }))
}

async function abrirChamadoPagamento(id) {
    overlayAguarde()
    const chamado = await buscarChamadoPagamento(id)
    if (!chamado) {
        removerOverlay()
        return popup({ mensagem: `Não há chamado para ${escaparAtributo(id)} (ou você não tem acesso a ele).` })
    }

    const texto = v => escaparAtributo(v ?? '')
    const campo = (rotulo, valor) => valor
        ? `<div class="pag-chamado-campo"><b>${rotulo}</b><div>${valor}</div></div>`
        : ''
    const anexosDe = anexos => Object.values(anexos || {})
        .filter(a => a?.link)
        .map(a => criarAnexoVisual(a.nome || 'arquivo', a.link, false))
        .join('')
    const fotosDe = fotos => Object.keys(fotos || {})
        .map(link => `<img class="foto" src="${api}/uploads/${texto(link)}" onclick="ampliarImagem(this)">`)
        .join('')
    const data = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? dtFormatada(d) : texto(d)

    const { cliente, correcoes, snapshots, equipamentos, contratos_vinculados } = chamado
    const anexos = anexosDe(chamado.anexos)
    const fotos = fotosDe(chamado.fotos)
    const vinculados = (contratos_vinculados || []).map(c => c?.contrato).filter(c => c && c !== chamado.id)

    const dados = `
        <div class="pag-chamado-dados">
            ${campo('Unidade', texto(cliente?.nome || chamado.unidade))}
            ${campo('Endereço', texto([enderecoComNumero(cliente), cliente?.bairro, [cliente?.cidade, cliente?.estado].filter(Boolean).join('/')].filter(Boolean).join(' · ')))}
            ${campo('Descrição', `<div class="pag-chamado-texto">${chamado.descricao || 'Em branco'}</div>`)}
            ${campo('Criado por', texto(chamado.usuario))}
            ${campo('Gestor responsável', texto(chamado.gestor_responsavel))}
            ${campo('Data solicitação', chamado.data_solicitacao ? texto(conversorDt(chamado.data_solicitacao)) : '')}
            ${campo('Data registro', texto(chamado.data_registro))}
            ${campo('Empresa', texto(chamado.empresa))}
            ${campo('Serviço', texto(chamado.servico))}
            ${campo('Sistemas', texto(chamado.sistemas))}
            ${campo('Prioridade', texto(chamado.prioridade_nivel ? String(chamado.prioridade_nivel) : ''))}
            ${campo('Vinculados', texto(vinculados.join(', ')))}
            ${campo('Anexos', anexos ? `<div class="local-anexos">${anexos}</div>` : '<small>Sem anexos</small>')}
            ${fotos ? campo('Fotos', `<div class="fotos">${fotos}</div>`) : ''}
        </div>
        ${Object.keys(equipamentos || {}).length ? tabEquipamentos(equipamentos) : ''}
    `

    // Descrições vêm do editor (HTML) e são exibidas como na tela de chamados.
    // Correções por aba (fluxo), a mais recente primeiro; aba inicial = a do último registro.
    const ordenadas = Object.entries(correcoes || {})
        .sort(([, a], [, b]) => toTimestamp(b?.data) - toTimestamp(a?.data))
    const porAba = new Map()
    for (const [idCorrecao, c] of ordenadas) {
        const aba = c?.aba || 'geral'
        if (!porAba.has(aba)) porAba.set(aba, [])
        porAba.get(aba).push([idCorrecao, c])
    }
    const chave = String(chamado.id).replace(/[^\w-]/g, '_')

    const cartaoCorrecao = (c) => {
        const executores = [].concat(c.executor || []).filter(Boolean)
        const tecnicos = [].concat(c.tecnico || []).filter(Boolean)
        const inicio = c.dtCorrecao ? data(c.dtCorrecao) : ''
        const fim = c.dtCorrecaoFinal && c.dtCorrecaoFinal !== c.dtCorrecao ? ` até ${data(c.dtCorrecaoFinal)}` : ''
        const anexosC = anexosDe(c.anexos)
        const fotosC = fotosDe(c.fotos)
        return `
            <div class="pag-chamado-correcao">
                <div class="pag-chamado-correcao-topo">
                    ${formatacaoTipoCorrecao(texto(c.tipoCorrecaoNome || 'Correção'))}
                    <small>${texto(c.data)}</small>
                </div>
                ${campo('Descrição', c.descricao ? `<div class="pag-chamado-texto">${c.descricao}</div>` : '')}
                ${campo('Solicitante', texto(c.usuario))}
                ${campo('Executores', texto(executores.join(', ')))}
                ${campo('Técnicos', texto(tecnicos.join(', ')))}
                ${campo('Execução', inicio ? `${inicio}${fim}${c.turno ? ` · ${texto(c.turno)}` : ''}` : '')}
                ${campo('Autorização', texto(c.autorizacao))}
                ${anexosC ? campo('Anexos', `<div class="local-anexos">${anexosC}</div>`) : ''}
                ${fotosC ? campo('Fotos', `<div class="fotos">${fotosC}</div>`) : ''}
                ${Object.keys(c.equipamentos || {}).length ? tabEquipamentos(c.equipamentos) : ''}
            </div>`
    }

    const abas = [...porAba.keys()]
    const abaInicial = abas[0]
    const botoesAbas = abas.map(aba => `
        <button type="button" class="pag-chamado-aba ${aba === abaInicial ? 'ativa' : ''}" data-aba="${texto(aba)}"
            onclick="trocarAbaChamadoPagamento(this)">
            ${texto(snapshots?.abas?.[aba]?.nome || (aba === 'geral' ? 'GERAL' : 'FLUXO'))}
            <small>${porAba.get(aba).length}</small>
        </button>`).join('')
    const conteudoAbas = abas.map(aba => `
        <div class="pag-chamado-aba-conteudo" data-aba="${texto(aba)}" ${aba === abaInicial ? '' : 'hidden'}>
            ${porAba.get(aba).map(([, c]) => cartaoCorrecao(c || {})).join('')}
        </div>`).join('')

    const elemento = `
        <div class="pag-chamado" id="pag-chamado-${chave}">
            ${chamado.vinculadoDe ? `<div class="balao"><span><b>${texto(chamado.vinculadoDe)}</b> é um orçamento vinculado: estes são os dados do chamado master <b>${texto(chamado.id)}</b>.</span></div>` : ''}
            ${dados}
            <div class="pag-chamado-correcoes">
                <b>Correções</b>
                ${abas.length
            ? `<div class="pag-chamado-abas">${botoesAbas}</div>${conteudoAbas}`
            : '<small>Nenhuma correção registrada.</small>'}
            </div>
        </div>`

    removerOverlay()
    popup({
        elemento,
        titulo: chamado.vinculadoDe
            ? `Chamado ${texto(chamado.id)} (master de ${texto(chamado.vinculadoDe)})`
            : `Chamado ${texto(chamado.id)}`,
        botoes: [{ texto: 'OS em PDF', img: 'pdf', funcao: `baixarPdfOS('${texto(chamado.id)}')` }]
    })
}

function trocarAbaChamadoPagamento(botao) {
    const raiz = botao.closest('.pag-chamado')
    if (!raiz) return
    const aba = botao.dataset.aba
    raiz.querySelectorAll('.pag-chamado-aba').forEach(b => b.classList.toggle('ativa', b === botao))
    raiz.querySelectorAll('.pag-chamado-aba-conteudo').forEach(d => d.hidden = d.dataset.aba !== aba)
}

async function alterarStatusPagamento(idPagamento, select) {

    const pagamento = await recuperarDado('lista_pagamentos', idPagamento)
    if (!/reprovad|cancelad|excluíd|excluid/i.test(select.value)) {
        try { await validarSaldoPagamentoParceiro(pagamento, idPagamento) }
        catch (erro) { select.value = pagamento.status; return popup({ mensagem: erro.message }) }
    }
    await enviar(`lista_pagamentos/${idPagamento}/status`, select.value)

}

async function confirmarExclusaoPagamento(id) {

    const botoes = [
        { texto: 'Confirmar', img: 'concluido', funcao: `excluirPagamento('${id}')` }
    ]

    popup({ mensagem: 'Você tem certeza que deseja excluir?', botoes })

}

async function excluirPagamento(id) {

    removerTodosPopups()

    overlayAguarde()

    try {
        const pagamento = await recuperarDado('lista_pagamentos', id)

        if (!pagamento)
            throw new Error('Pagamento não localizado.')

        // Cancela a fatura no Financeiro antes (com a fatura já paga, o servidor recusa com o motivo).
        await cancelarFaturaDoPagamento(id)

        if (pagamento.lpu_parceiro_id && pagamento.solicitacao_parceiro_id !== pagamento.lpu_parceiro_id) {
            const parceiro = await recuperarDado('parceiros', pagamento.lpu_parceiro_id)
            const solicitacao = parceiro?.solicitacoes?.[pagamento.solicitacao_parceiro_id]
            if (solicitacao?.ocorrencia_id)
                await salvarEtapaParceiro(`dados_ocorrencias/${solicitacao.ocorrencia_id}/correcoes/${id}_cancelamento`, {
                    aba: id, tipoCorrecao: 'WRuo2', data: dataServidor().toLocaleString(), usuario: acesso.usuario,
                    descricao: 'Pagamento parcial cancelado pelo financeiro; saldo liberado.'
                })
            await salvarEtapaParceiro(`parceiros/${pagamento.lpu_parceiro_id}/solicitacoes/${pagamento.solicitacao_parceiro_id}`, {
                ...solicitacao, status: 'Cancelada pelo financeiro', pagamento_cancelado: pagamento,
                cancelado_por: acesso.usuario, cancelado_em: dataServidor().toLocaleString()
            })
        }
        await deletar(`lista_pagamentos/${id}`)

        removerPopup()

    } catch (erro) {
        popup({ mensagem: erro.message || 'Falha ao excluir pagamento.' })
    } finally {
        removerOverlay()
    }

}

async function removerAnexoPagamento(id, anx) {

    const pagamento = await recuperarDado('lista_pagamentos', id)

    if (pagamento.anexos && pagamento.anexos[anx]) {

        delete pagamento.anexos[anx]

        await deletar(`lista_pagamentos/${id}/anexos/${anx}`)
        await abrirDetalhesPagamentos(id)
    }

}

async function removerAnexoParceiro(id, campo, anx) {

    await deletar(`lista_pagamentos/${id}/anexos_parceiros/${campo}/${anx}`)
    await abrirDetalhesPagamentos(id)

}

// Parcela de LPU de parceiro (solicitação parcial): a reprovação pode devolver para correção (js/parceiros.js).
const ehParcelaParceiro = p => Boolean(p?.lpu_parceiro_id && p.solicitacao_parceiro_id && p.solicitacao_parceiro_id !== p.lpu_parceiro_id)

function escolherReprovacaoParceiro(id, lancado = false) {
    const acao = modo => lancado
        ? `reprovarPagamentoLancado('${escaparAtributo(id)}', '${modo}')`
        : `autorizarPagamentos('N', '${escaparAtributo(id)}', '${modo}')`
    popup({
        titulo: 'Reprovar pagamento de parceiro',
        mensagem: `<div style="max-width: 440px; text-align: left;">
            ${lancado ? 'A <b>fatura a pagar será cancelada</b> no Financeiro (se já tiver pagamento, a reprovação é recusada).<br><br>' : ''}
            <b>Devolver para correção</b>: volta para quem pediu corrigir (anexo, comentário, data...) e reenviar à diretoria. O valor continua reservado na LPU.<br><br>
            <b>Reprovar de vez</b>: encerra a parcela e libera o saldo da LPU, sem reenvio.<br><br>
            O motivo é o texto da justificativa.
        </div>`,
        botoes: [
            { texto: 'Devolver para correção', img: 'editar', funcao: acao('devolver') },
            { texto: 'Reprovar de vez', img: 'cancel', funcao: acao('definitiva') }
        ]
    })
}

async function autorizarPagamentos(resposta, id, modoParceiro = null) {

    try {

        overlayAguarde()

        const justificativa = document.getElementById('justificativa').value

        const { usuario, permissao } = acesso || {}

        const status = resposta == 'S'
            ? `Aprovado por ${permissao}`
            : `Reprovado por ${permissao}`

        const pagamento = await recuperarDado('lista_pagamentos', id) || {}
        const { historico } = pagamento

        // Já pago, excluído ou lançado no Financeiro: aviso (e, para reprovar o lançado, cancela a fatura).
        const situacao = situacaoPagamentoProcessado(pagamento)
        if (situacao) {
            removerOverlay()
            return avisoPagamentoProcessado(resposta, id, pagamento, situacao)
        }

        if (resposta == 'S') await validarSaldoPagamentoParceiro(pagamento, id)

        if (resposta != 'S' && ehParcelaParceiro(pagamento)) {
            if (!modoParceiro) {
                removerOverlay()
                return escolherReprovacaoParceiro(id)
            }
            if (modoParceiro === 'devolver' && !String(justificativa || '').trim()) {
                removerOverlay()
                return popup({ mensagem: 'Escreva na justificativa o que precisa ser corrigido.' })
            }
        }

        const retorno = await enviar(`lista_pagamentos/${id}`, {
            status,
            historico: {
                ...historico,
                [crypto.randomUUID()]: {
                    status,
                    usuario,
                    justificativa,
                    data: dataServidor().toLocaleString('pt-BR')
                }
            }
        })

        // O servidor também recusa decisão em pagamento já processado (status mudou nesse meio-tempo).
        if (retorno?.mensagem && !retorno?.success) {
            removerOverlay()
            return popup({ mensagem: escaparAtributo(retorno.mensagem), imagem: 'imagens/alerta.png' })
        }

        if (modoParceiro) removerPopup() // escolha devolver / reprovar de vez
        await abrirDetalhesPagamentos(id)
        await avisarChamadoDoParceiro(id, pagamento, resposta == 'S', justificativa, modoParceiro || 'definitiva')


    } catch (err) {
        popup({ mensagem: err.message || 'Ocorreu um erro ao processar a solicitação. Tente novamente.' })
    }

}

// Pagamento de parceiro: a decisão já foi salva; o registro no chamado não desfaz nada se falhar, só avisa.
async function avisarChamadoDoParceiro(id, pagamento, aprovado, justificativa, modo = 'definitiva') {
    if (!pagamento?.lpu_parceiro_id) return
    try {
        await registrarDecisaoDiretoriaParceiro(id, pagamento, aprovado, justificativa, modo)
    } catch (erro) {
        console.error(erro)
        popup({ mensagem: 'A decisão foi salva, mas não foi possível registrá-la no chamado do parceiro: fale com o suporte.', imagem: 'imagens/alerta.png' })
    }
}

// ---- Aprovar/reprovar pagamento já processado ----
// PAGO/RECEBIDO ou excluído: nada a decidir. Lançado (A VENCER, VENCE HOJE, ATRASADO; fatura no Financeiro): aprovar
// não se aplica; reprovar cancela a fatura do Financeiro (/pagamentos/reprovar-lancado, só adm, diretoria e fin).
// O servidor aplica as mesmas regras (pagamento_aprovacao.js e pagamentos.js).
const STATUS_LANCADO_PAGAMENTO = ['A VENCER', 'VENCE HOJE', 'ATRASADO']
// Reprovar pagamento já lançado: reembolsos.reprovar_lancado (Central de Acessos).

function situacaoPagamentoProcessado(pagamento = {}) {
    const status = String(pagamento.status || '')
    if (['PAGO', 'RECEBIDO'].includes(status)) return 'pago'
    if (pagamento.excluido || /exclu[ií]d/i.test(status)) return 'excluido'
    if (STATUS_LANCADO_PAGAMENTO.includes(status)) return 'lancado'
    return null
}

function avisoPagamentoProcessado(resposta, id, pagamento, situacao) {
    const status = `<b>${escaparAtributo(pagamento.status || '')}</b>`
    const aviso = mensagem => popup({ titulo: 'Pagamento já processado', mensagem, imagem: 'imagens/alerta.png' })

    if (situacao === 'pago')
        return aviso(`Este pagamento já foi pago (${status}).<br>Não há o que aprovar ou reprovar.`)
    if (situacao === 'excluido')
        return aviso(`Este pagamento foi excluído (${status}).<br>Não há o que aprovar ou reprovar.`)
    if (resposta == 'S')
        return aviso(`Este pagamento já foi processado e está lançado no Financeiro (${status}).<br>Não precisa de aprovação.`)
    if (!pode('reembolsos.reprovar_lancado'))
        return aviso(`Este pagamento já está lançado no Financeiro (${status}).<br>Para reprová-lo, a fatura precisa ser cancelada: peça ao financeiro (adm, diretoria ou fin).`)

    if (ehParcelaParceiro(pagamento))
        return escolherReprovacaoParceiro(id, true)

    popup({
        titulo: 'Reprovar pagamento lançado',
        imagem: 'imagens/alerta.png',
        mensagem: `Este pagamento já está lançado no Financeiro (${status}).<br><br>
            Reprovar vai <b>cancelar a fatura a pagar</b> e marcar o pagamento como reprovado.<br>
            Se a fatura já tiver pagamento, a reprovação é recusada.<br><br>Confirma?`,
        botoes: [{ texto: 'Cancelar a fatura e reprovar', img: 'cancel', funcao: `reprovarPagamentoLancado('${escaparAtributo(id)}')` }]
    })
}

async function reprovarPagamentoLancado(id, modoParceiro = null) {
    overlayAguarde()
    try {
        const justificativa = document.getElementById('justificativa')?.value || ''
        if (modoParceiro === 'devolver' && !justificativa.trim()) {
            removerOverlay()
            return popup({ mensagem: 'Escreva na justificativa o que precisa ser corrigido.' })
        }
        const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
        const resposta = await fetch(`${api}/pagamentos/reprovar-lancado`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ id, justificativa })
        })
        const dados = await resposta.json().catch(() => ({}))
        if (!resposta.ok || !dados.success)
            throw new Error(dados.mensagem || 'Falha ao reprovar o pagamento.')

        removerPopup()
        await abrirDetalhesPagamentos(id)
        popup({ mensagem: 'Fatura cancelada e pagamento reprovado.', imagem: 'imagens/concluido.png' })
        await avisarChamadoDoParceiro(id, await recuperarDado('lista_pagamentos', id), false, justificativa, modoParceiro || 'definitiva')
    } catch (erro) {
        removerOverlay()
        popup({ mensagem: escaparAtributo(erro.message), imagem: 'imagens/alerta.png' })
    }
}

// Trava do financeiro (Financeiro → Fluxo de Caixa → Planejamento): avisa no topo do pedido NOVO antes de
// preencher. Quem é liberado (financeiro.lancar_com_trava) só vê o aviso; o servidor recusa os demais (423).
async function avisarTravaPagamento(novo) {
    if (!novo) return
    try {
        const t = await apiModuloFiscal('financeiro/trava')
        const total = document.getElementById('totalPagamento')
        const popupForm = total?.closest('.popup')
        if (!popupForm || !t.travado || popupForm.querySelector('.cx-trava-aviso')) return
        const aviso = document.createElement('div')
        aviso.className = 'cx-trava-aviso'
        aviso.setAttribute('role', 'alert')
        aviso.innerHTML = `<b>${t.liberado ? 'Trava do financeiro ligada (você está liberado).' : 'Novos pedidos de pagamento estão suspensos.'}</b>
            <span>${escaparAtributo(t.mensagem || '')}${t.liberado ? '' : ' Fale com o financeiro se for urgente.'}</span>`
        const painel = popupForm.querySelector('.painel-padrao')
        if (painel) painel.prepend(aviso)
    } catch (erro) {
        console.warn('[PAGAMENTO] trava', erro.message)
    }
}

let idPagamentoNovo = null

async function salvarPagamento() {

    try {
    overlayAguarde()

    const resposta = await calculadoraPagamento()

    if (resposta?.mensagem)
        return popup({ mensagem: resposta.mensagem })

    const ultimoPagamento = JSON.parse(localStorage.getItem('ultimoPagamento')) || {}
    // Pago no cartão não tem Pix (ninguém recebe reembolso).
    if (formaAtualPagamento() !== 'CARTAO') {
        const pix = document.querySelector('[name="chave_pix"]')
        if (!pix.value.trim() || !document.querySelector('[name="confirmar_pix"]').checked)
            return popup({ mensagem: 'Informe e confirme a chave PIX do recebedor.' })
        if (pix.dataset.cliente !== document.querySelector('[name="recebedor"]').id)
            return popup({ mensagem: 'Aguarde a consulta PIX ou selecione o recebedor novamente.' })
    }
    const anexoPagamento = document.getElementById('aPagamentos')
    const anexos = await importarAnexos({ input: anexoPagamento })

    if (anexos.mensagem)
        return popup({ mensagem: anexos.mensagem })

    ultimoPagamento.anexos = {
        ...ultimoPagamento.anexos,
        ...Object.fromEntries(
            anexos.map(a => [a.link, a])
        )
    }

    // Sem o "Solicitante: fulano" na observação (era para o Omie): quem solicitou fica no próprio pagamento
    // (criado) e na fatura do Financeiro (criado_por); a chave Pix tem campo próprio.

    const statusAnterior = ultimoPagamento.status || ''
    ultimoPagamento.status = 'Processando...'

    try {

        // Mesmo id entre tentativas: a autorização de setor fica presa a este pagamento.
        const id = ultimoPagamento.id || (idPagamentoNovo ||= crypto.randomUUID())
        // Setor (não ORC_/G...) no rateio: espera alguém da diretoria/adm/fin online autorizar.
        // Pago no cartão não passa por aprovação (nem a de setor): o servidor dispensa.
        if (ultimoPagamento.param_estavel?.forma !== 'CARTAO')
            await autorizarSetoresPagamento(ultimoPagamento, id, statusAnterior)
        overlayAguarde()
        await validarSaldoPagamentoParceiro(ultimoPagamento, id)
        const resultado = await enviar(`lista_pagamentos/${id}`, ultimoPagamento)
        if (!resultado?.success) throw new Error(resultado?.mensagem || "Falha ao salvar pagamento.")

        localStorage.removeItem('ultimoPagamento')
        idPagamentoNovo = null

        removerPopup(null, false) // Remove tudo;
        await abrirDetalhesPagamentos(id)

        popup({ imagem: 'imagens/concluido.png', tempo: 5, mensagem: 'Pagamento Salvo' })

    } catch (e) {
        console.log(e)
        popup({ mensagem: e.message || 'Falha ao salvar ou ao abrir o pagamento, verifique com o suporte.' })
    }

    } catch (erro) {
        popup({ mensagem: erro.message || 'Falha ao salvar pagamento.' })
    } finally {
        removerOverlay()
    }
}

async function formularioPagamento() {

    try {

        overlayAguarde()

        const totalPagamento = document.getElementById('totalPagamento')

        if (totalPagamento)
            return

        const ultimoPagamento = JSON.parse(localStorage.getItem('ultimoPagamento')) || {}
        if (ultimoPagamento.param && !ultimoPagamento.param_estavel) {
            return popup({ mensagem: 'Rascunho antigo: recomece para selecionar as referencias estaveis.', botoes: [{ texto: 'Recomeçar', funcao: 'apagarPagamento()' }] })
        }
        const {
            app,
            id,
            status,
            anexos
        } = ultimoPagamento

        // Já pago (no Financeiro): não se altera.
        if (status && status.includes('PAGO')) {
            apagarPagamento()
            return popup({ mensagem: 'Este pagamento já foi pago, não pode ser alterado!' })
        }

        const {
            observacao = '',
            categorias = [],
            distribuicao = [],
            valor_documento = 0,
            data_vencimento,
            codigo_cliente_fornecedor,
            forma = 'REEMBOLSO',
            cartao_conta_id = ''
        } = ultimoPagamento.param_estavel || {}

        // Cartões ativos (Financeiro → Contas correntes, tipo Cartão) para a forma "Cartão de crédito".
        cartoesPagamento = await apiFin('cartoes').then(r => r.cartoes || []).catch(() => [])

        const { nome, chave_pix: pixCadastro = '' } = codigo_cliente_fornecedor
            ? await recuperarDado('clientes', codigo_cliente_fornecedor) || {}
            : {}

        const [dia, mes, ano] = data_vencimento
            ? data_vencimento.split('/')
            : dataRegras(null, 0).split('/')

        const dtVencimento = `${ano}-${mes}-${dia}`

        controlesCxOpcoes.recebedor = {
            base: 'clientes',
            // Sem ordem forçada (o cxOpcoes ordenaria por nome): fica a ordem nativa do servidor.
            ordenar: null,
            retornar: ['nome'],
            funcaoAdicional: ['atualizarPixPagamento'],
            btnExtras: `<button type="button" class="botao-cabecalho-tabela" onclick="cadastrarClienteRecebedor()">Cadastrar cliente</button>`,
            colunas: {
                'Nome': { chave: 'nome', alinhar: 'esquerda' },
                'CNPJ/CPF': { chave: 'cnpj' },
                'Cidade': { chave: 'cidade' },
                'Estado': { chave: 'estado' }
            }
        }

        const linhas = [
            {
                texto: 'Forma',
                elemento: `
                <div class="fluxo-chave-empresa" role="group" aria-label="Forma" data-forma-pagamento="${forma === 'CARTAO' ? 'CARTAO' : 'REEMBOLSO'}">
                    <button type="button" data-forma="REEMBOLSO" onclick="formaPagamento('REEMBOLSO')">Reembolso</button>
                    <button type="button" data-forma="CARTAO" onclick="formaPagamento('CARTAO')">Cartão de crédito</button>
                </div>`
            },
            {
                texto: 'Cartão',
                elemento: `
                <div data-so-cartao class="fin-escolha pag-cartao-escolha" data-cartao-escolha data-valor="${escaparAtributo(cartoesPagamento.some(c => String(c.id) === String(cartao_conta_id)) ? cartao_conta_id : '')}">
                    <input name="cartao_busca" value="${escaparAtributo(cartoesPagamento.find(c => String(c.id) === String(cartao_conta_id))?.nome || '')}"
                        placeholder="Buscar cartão (emissor, final ou titular)…" autocomplete="off"
                        onfocus="this.select(); buscarCartaoPag(this)" oninput="buscarCartaoPag(this)" onblur="setTimeout(() => fecharBuscaCartaoPag(this), 150)">
                    <div class="fin-escolha-lista" hidden></div>
                </div>`
            },
            {
                texto: '<span style="padding-right: 2rem;"><b>IAC</b> Apenas reembolso para funcionário</span>',
                elemento: `
                <select name="app" data-so-reembolso onchange="calculadoraPagamento()">
                    ${empresas.map(op => `<option ${app == op ? 'selected' : ''}>${op}</option>`).join('')}
                    <optgroup label="Sócios">${APPS_SOCIOS_PAG.map(op => `<option ${app == op ? 'selected' : ''}>${op}</option>`).join('')}</optgroup>
                </select>
            `
            },
            {
                texto: 'Recebedor',
                elemento: `
            <div style="${vertical}; gap: 3px;">
                <span
                    class="opcoes"
                    name="recebedor"
                    ${codigo_cliente_fornecedor ? `id="${escaparAtributo(codigo_cliente_fornecedor)}"` : ''}
                    onclick="cxOpcoes('recebedor')">
                        ${escaparAtributo(nome || 'Selecione')}
                </span>
                <small class="pag-dica-recebedor" data-dica-cartao hidden>Quem recebeu o pagamento? Hotel, elétrica, restaurante, posto…</small>
            </div>
            `
            },
            {
                // Um cadastro só do recebedor (ex.: EMBASA) e a tag diz de onde é a conta (GALPÃO 6, ALEX...).
                texto: 'Tags',
                elemento: `<div data-tags-pagamento>${htmlTagsPag(ultimoPagamento.param_estavel?.tags)}</div>`
            },
            {
                texto: 'Chave PIX',
                elemento: `<div data-so-reembolso style="${vertical}; gap: 5px;">
                    <textarea name="chave_pix" rows="3" style="resize: vertical; width: 100%; box-sizing: border-box;" data-cliente="${escaparAtributo(codigo_cliente_fornecedor || '')}"
                        placeholder="Informe a chave PIX" oninput="document.querySelector('[name=confirmar_pix]').checked = false; calculadoraPagamento()">${escaparAtributo(ultimoPagamento.param_estavel?.chave_pix ?? pixCadastro)}</textarea>
                    <label><input type="checkbox" name="confirmar_pix" onchange="calculadoraPagamento()"> Conferi com o recebedor e confirmo esta chave PIX.</label>
                </div>`
            },
            {
                texto: 'Observação',
                elemento: `
            <textarea rows="3" style="resize: vertical; width: 70%;" name="observacao" oninput="calculadoraPagamento()">${escaparAtributo(observacao || '')}</textarea>`
            },
            {
                texto: 'Centro de Custo',
                elemento: `
                <div style="${horizontal}; gap: 1rem;">
                    <img src="imagens/baixar.png" style="width: 1.5rem; cursor: pointer;" onclick="maisCampo({ base: 'departamentos' })">
                    <div class="central-departamentos"></div>
                </div>
            `
            },
            {
                texto: 'Categorias',
                elemento: `
                <div style="${horizontal}; gap: 1rem;">
                    <img src="imagens/baixar.png" style="width: 1.5rem; cursor: pointer;" onclick="maisCampo({ base: 'categorias'})">
                    <div class="central-categorias"></div>
                </div>
            `
            },
            {
                texto: 'Total do Pagamento',
                elemento: `<div id="totalPagamento">${dinheiro(valor_documento)}</div>`
            },
            {
                texto: '<span data-rotulo-data-pagamento>Data de Pagamento</span>',
                elemento: `
            <div style="${horizontal}; gap: 5px;">
                <input type="date" name="dataPagamento" data-editada="${!!ultimoPagamento.data_modificada || !!id}" value="${dtVencimento || ''}" oninput="this.dataset.editada = 'true'; calculadoraPagamento()">
            </div>
            `
            },
            {
                texto: 'Anexos Diversos',
                elemento: `
                <div style="${vertical}; align-items: stretch; gap: 5px; width: 100%;">

                    <label class="pag-anexo-area"
                        ondragenter="event.preventDefault(); this.classList.add('arrastando')"
                        ondragover="event.preventDefault()"
                        ondragleave="if (!this.contains(event.relatedTarget)) this.classList.remove('arrastando')"
                        ondrop="soltarAnexosPagamento(event, this)">
                        <input type="file" id="aPagamentos" multiple aria-label="Selecionar anexos" onchange="mostrarAnexosPagamento(this)">
                        <span class="pag-anexo-icone" aria-hidden="true">⇪</span>
                        <span class="pag-anexo-texto">Arraste os arquivos aqui ou <u>clique para escolher</u></span>
                    </label>

                    <div id="anexosDiversos" style="${vertical}; gap: 2px;">
                        ${Object.values(anexos || {}).map(anexo => criarAnexoVisual(anexo.nome, anexo.link, `removerAnexoTemporario('${anexo.link}')`)).join('')}
                    </div>
                </div>
            `
            }
        ]

        const botoes = [
            { texto: 'Recomeçar', img: 'cancel', funcao: 'confirmarRecomecarPagamento()' },
            { texto: 'Regras', img: 'alerta', funcao: 'duvidas()' },
            { texto: 'Salvar Pagamento', img: 'concluido', funcao: 'salvarPagamento()' }
        ]

        popup({
            linhas,
            botoes,
            conteudoRodape: '<div id="statusPagamento" role="status"></div>',
            titulo: 'Solicitação de Pagamento'
        })

        // Categorias;
        await Promise.all(
            categorias.map(categoria =>
                maisCampo({
                    atualizar: false,
                    id: categoria.codigo_categoria,
                    base: 'categorias',
                    valor: categoria.valor
                })
            )
        )

        // Departamentos;
        await Promise.all(
            distribuicao.map(departamento =>
                maisCampo({
                    atualizar: false,
                    id: departamento.cCodDep,
                    base: 'departamentos',
                    valor: departamento.nValDep
                })
            )
        )

        if (!categorias.length) await maisCampo({ base: 'categorias', atualizar: false })
        if (!distribuicao.length) await maisCampo({ base: 'departamentos', atualizar: false })

        // Verificação inicial;
        aplicarFormaPagamento()
        await desenharCamposTagsPag(document.querySelector('[data-tags-pagamento]') || document)
        await calculadoraPagamento()
        avisarTravaPagamento(!id)

    } catch (err) {
        console.log(err)
        popup({ mensagem: 'Falha ao abrir o formulário de pagamento' })
    } finally {
        removerOverlay()
    }

}

function dataRegras(data, atraso) {
    const agora = dataServidor()
    let dataMinima = new Date(agora)

    if (agora.getDay() === 5 && agora.getHours() >= 11) {
        dataMinima.setDate(dataMinima.getDate() + 3)
    } else if (agora.getDay() === 6) {
        dataMinima.setDate(dataMinima.getDate() + 2)
    } else if (agora.getDay() === 0) {
        dataMinima.setDate(dataMinima.getDate() + 1)
    } else if (agora.getHours() >= 11) {
        dataMinima.setDate(dataMinima.getDate() + 1)
    }

    let dataFinal = new Date(dataMinima)

    if (atraso === 1) {
        dataFinal = new Date(agora)
        dataFinal.setDate(dataFinal.getDate() + 7)
    }

    // Pagamento de Parceiro: aprovado até o dia 5 → dia 10 do mesmo mês; depois do dia 5 → dia 10 do mês seguinte.
    if (atraso === 2) {
        const mes = agora.getDate() <= 5 ? agora.getMonth() : agora.getMonth() + 1
        dataFinal = new Date(agora.getFullYear(), mes, 10)
    }

    if (data) {
        const tInformada = toTimestamp(data)

        if (tInformada != null && tInformada > dataFinal.getTime()) {
            dataFinal = new Date(tInformada)
        }
    }

    if (dataFinal < dataMinima) {
        dataFinal = new Date(dataMinima)
    }

    while (dataFinal.getDay() === 0 || dataFinal.getDay() === 6) {
        dataFinal.setDate(dataFinal.getDate() + 1)
    }

    return dataFinal.toLocaleDateString('pt-BR')
}

// Forma do pedido: Reembolso (Pix para quem pagou, passa pelas aprovações) ou Cartão de crédito (a compra já
// foi paga no cartão: sem Pix, sem aprovação, entra PAGO na conta do cartão no Financeiro — SCRIPTS/pagamentos.js).
let cartoesPagamento = []

// Cartão com busca de lista FECHADA (mesmo componente .fin-escolha do Financeiro): o texto só busca; o cartão
// só entra clicando num item. Saiu sem escolher, volta para o que estava.
const normalPag = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const cartaoPagPorId = id => cartoesPagamento.find(c => String(c.id) === String(id ?? ''))

function buscarCartaoPag(input) {
    const caixa = input.closest('[data-cartao-escolha]')
    const lista = caixa.querySelector('.fin-escolha-lista')
    const termo = normalPag(input.value)
    const filtro = termo && termo !== normalPag(cartaoPagPorId(caixa.dataset.valor)?.nome) ? termo : ''
    const achados = cartoesPagamento.filter(c => !filtro || normalPag(`${c.nome} ${c.titular || ''} ${c.cartao_final || ''}`).includes(filtro))
    lista.innerHTML = achados.map(c => `
        <button type="button" class="fin-escolha-item" onmousedown="event.preventDefault(); escolherCartaoPag(this, '${escaparAtributo(c.id)}')">
            <span>${escaparAtributo(c.nome)}</span>
        </button>`).join('') || '<div class="fin-escolha-vazio">Nada encontrado: só cartões cadastrados no Financeiro.</div>'
    lista.hidden = false
}

function escolherCartaoPag(botao, id) {
    const caixa = botao.closest('[data-cartao-escolha]')
    caixa.dataset.valor = id
    caixa.querySelector('input').value = cartaoPagPorId(id)?.nome || ''
    caixa.querySelector('.fin-escolha-lista').hidden = true
    calculadoraPagamento()
}

function fecharBuscaCartaoPag(input) {
    const caixa = input.closest('[data-cartao-escolha]')
    if (!caixa) return
    caixa.querySelector('.fin-escolha-lista').hidden = true
    input.value = cartaoPagPorId(caixa.dataset.valor)?.nome || ''
}

// No cartão o recebedor é onde a compra foi feita (hotel, loja, posto), não o cartão: os cadastros antigos
// "CARTÃO ..." (de quando a fatura era paga ao cartão) ficam bloqueados.
const recebedorEhCartaoPag = nome => /(^|\s)cart[aã]o(\s|$)/i.test(String(nome || ''))

function formaAtualPagamento() {
    return document.querySelector('[data-forma-pagamento]')?.dataset.formaPagamento === 'CARTAO' ? 'CARTAO' : 'REEMBOLSO'
}

function formaPagamento(forma) {
    const grupo = document.querySelector('[data-forma-pagamento]')
    if (!grupo) return
    grupo.dataset.formaPagamento = forma
    aplicarFormaPagamento()
    const data = document.querySelector('[name="dataPagamento"]')
    if (data && data.dataset.editada !== 'true') data.value = ''
    calculadoraPagamento()
}

function aplicarFormaPagamento() {
    const cartao = formaAtualPagamento() === 'CARTAO'
    document.querySelectorAll('[data-forma-pagamento] button').forEach(b => b.classList.toggle('ativo', b.dataset.forma === (cartao ? 'CARTAO' : 'REEMBOLSO')))
    document.querySelectorAll('[data-so-cartao]').forEach(e => { const l = e.closest('.linha-padrao'); if (l) l.style.display = cartao ? '' : 'none' })
    document.querySelectorAll('[data-so-reembolso]').forEach(e => { const l = e.closest('.linha-padrao'); if (l) l.style.display = cartao ? 'none' : '' })
    document.querySelectorAll('[data-dica-cartao]').forEach(e => { e.hidden = !cartao })
    const rotulo = document.querySelector('[data-rotulo-data-pagamento]')
    if (rotulo) rotulo.textContent = cartao ? 'Data da compra' : 'Data de Pagamento'
}

function atualizarDataSugeridaPagamento() {
    const campo = document.querySelector('[name="dataPagamento"]')
    if (!campo || campo.dataset.editada === 'true') return
    // Cartão: a data é a da compra (hoje, se a pessoa não mudar).
    if (formaAtualPagamento() === 'CARTAO') {
        const hoje = dataServidor()
        campo.value = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`
        return
    }
    let modalidade = 0
    for (const input of document.querySelectorAll('[name="categorias"]')) {
        const nome = (input.parentElement.nextElementSibling?.textContent || '')
            .toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim()
        if (/pagamento de parceiros?/.test(nome)) modalidade = 2
        else if (modalidade !== 2 && /adiantamento.*parceiros?/.test(nome)) modalidade = 1
    }
    const [dia, mes, ano] = dataRegras(null, modalidade).split('/')
    campo.value = `${ano}-${mes}-${dia}`
}

// Botão "Cadastrar cliente" do seletor de recebedor: o cadastro abre por cima da busca, que continua
// aberta e recebe o cliente novo pelo websocket (ordem nativa: o mais recente em cima).
function cadastrarClienteRecebedor() {
    formularioCliente()
}

async function calculadoraPagamento() {

    atualizarDataSugeridaPagamento()

    const obVal = (name) => {
        const elemento = document.querySelector(`[name="${name}"]`)
        return elemento
    }

    const codigo_cliente_fornecedor = obVal('recebedor').id
    if (!codigo_cliente_fornecedor)
        return { mensagem: 'Recebedor em branco' }

    const observacao = obVal('observacao').value
    // Cartão: a empresa é a do cartão (a dívida é dela); o Financeiro pode trocar depois na fatura.
    const forma = formaAtualPagamento()
    const cartaoId = forma === 'CARTAO' ? document.querySelector('[data-cartao-escolha]')?.dataset.valor || '' : ''
    const cartaoEscolhido = cartaoPagPorId(cartaoId)
    if (forma === 'CARTAO' && !cartaoEscolhido)
        return { mensagem: 'Escolha o cartão em que foi pago.' }
    if (forma === 'CARTAO' && recebedorEhCartaoPag(obVal('recebedor').textContent))
        return { mensagem: 'No cartão, o recebedor é onde a compra foi feita (hotel, loja, posto…), não o cartão. O cartão você escolhe no campo Cartão.' }
    const app = cartaoEscolhido?.app || obVal('app').value
    const categorias = Object.create(null)
    const distribuicao = Object.create(null)
    let valor_documento = 0
    const totais = {
        cat: 0,
        dep: 0
    }

    // Categorias
    const inputsCat = document.querySelectorAll('[name="categorias"]')
    for (const input of inputsCat) {
        const span = input.parentElement.nextElementSibling
        if (!span.id)
            return { mensagem: 'Não deixe Categorias em branco' }

        const codigo_categoria = span.id
        const valor = Number(input.value)
        if (!Number.isFinite(valor) || valor <= 0 || Math.abs(valor * 100 - Math.round(valor * 100)) > 0.000001)
            return { mensagem: 'Informe valores positivos com até duas casas decimais.' }

        // Totais
        totais.cat += valor
        if (!categorias[codigo_categoria]) {
            categorias[codigo_categoria] = { codigo_categoria, valor }
        } else {
            categorias[codigo_categoria].valor += valor
        }

    }

    // Departamentos
    const inputsDep = document.querySelectorAll('[name="departamentos"]')
    for (const input of inputsDep) {

        const span = input.parentElement.nextElementSibling
        const cCodDep = span.id

        if (!span.id)
            return { mensagem: 'Não deixe Centro de Custo em branco' }

        const nValDep = Number(input.value)
        if (!Number.isFinite(nValDep) || nValDep <= 0 || Math.abs(nValDep * 100 - Math.round(nValDep * 100)) > 0.000001)
            return { mensagem: 'Informe valores positivos com até duas casas decimais.' }

        // Totais
        totais.dep += nValDep
        valor_documento += nValDep

        if (!distribuicao[cCodDep]) {
            distribuicao[cCodDep] = { cCodDep, nValDep }
        } else {
            distribuicao[cCodDep].nValDep += nValDep
        }

    }

    // Verificar categorias [Parceiros] e postergar pagamentos;
    const dataPagamento = obVal('dataPagamento')
    if (!dataPagamento.value) return { mensagem: 'Informe a data de pagamento.' }
    const [anoPagamento, mesPagamento, diaPagamento] = dataPagamento.value.split('-')
    const dataFinal = `${diaPagamento}/${mesPagamento}/${anoPagamento}`

    const ulPSalvo = JSON.parse(localStorage.getItem('ultimoPagamento')) || {}

    // Se existir status, então o usuário deve saber o que acontece ao salvar;
    const divStatus = document.querySelector('#statusPagamento')

    divStatus.innerHTML = ['A VENCER', 'VENCE HOJE', 'ATRASADO'].includes(ulPSalvo.status)
        ? `
            <div class="alerta-piscando">
                <img src="gifs/alerta.gif">
                <span>Este pagamento já foi lançado no Financeiro: <br>
                ao salvar a edição, a fatura é cancelada e ele volta para aprovação.</span>
            </div>
        `
        : ''

    const ulP = {
        ...ulPSalvo,
        app,
        data_permitida: true,
        data_modificada: dataPagamento.dataset.editada === 'true',
        data_registro: dataServidor().toLocaleString(),
        param_estavel: {
                codigo_cliente_fornecedor,
                chave_pix: forma === 'CARTAO' ? '' : obVal('chave_pix').value.trim(),
                forma,
                ...(forma === 'CARTAO' ? { cartao_conta_id: Number(cartaoId), cartao_nome: cartaoEscolhido.nome } : {}),
                observacao,
                tags: lerTagsPag(document.querySelector('[data-tags-pagamento] .tags-pag')),
                data_previsao: dataFinal,
                data_vencimento: dataFinal,
                valor_documento: Math.round(valor_documento * 100) / 100,
                categorias: Object.values(categorias),
                distribuicao: Object.values(distribuicao)
        }
    }

    delete ulP.param
    ulP.snapshots = {
        ...ulPSalvo.snapshots,
        cliente: obVal('recebedor').textContent.trim(), valor: ulP.param_estavel.valor_documento,
        categorias: Object.values(categorias).map(c => ({ categoria: c.codigo_categoria, valor: c.valor })),
        departamentos: Object.values(distribuicao).map(d => ({ departamento: d.cCodDep, valor: d.nValDep }))
    }
    if (!ulP.criado)
        ulP.criado = acesso.usuario

    localStorage.setItem('ultimoPagamento', JSON.stringify(ulP))

    const dif = Math.round(totais.cat * 100) !== Math.round(totais.dep * 100)
    const labelTotal = document.getElementById('totalPagamento')

    let divPag = `<span style="font-size: 1.5rem;">${dinheiro(valor_documento)}</span>`

    if (dif) {

        const mod = (t1, t2) => `
            <div style="${vertical}; gap: 2px;">
                <span>${t1}</span>
                <span style="font-size: 1.5rem;">${dinheiro(t2)}</span>
            </div>
        `

        divPag = `
        <div style="${horizontal}; gap: 1rem;">

            ${mod('Centro de Custo', totais.dep)}

            <img src="imagens/diferente.png">

            ${mod('Categorias', totais.cat)}

            <img src="imagens/diferente.png">

            ${mod('Diferença', Math.abs(totais.dep - totais.cat))}

        </div>
        `
        labelTotal.innerHTML = divPag
        return { mensagem: 'Existe uma diferença entre Centro de custo x Categorias' }

    }

    labelTotal.innerHTML = divPag

    if (valor_documento == 0)
        return { mensagem: 'Pagamento sem valor' }


}

async function maisCampo({ valor = '', base, id, atualizar = true }) {

    if (!base) return

    const aleatorio = crypto.randomUUID()
    const span = `<span class="opcoes" name="${aleatorio}" ${id ? `id="${escaparAtributo(id)}"` : ''} onclick="cxOpcoes('${aleatorio}')">${escaparAtributo(id || 'Selecionar')}</span>`
    controlesCxOpcoes[aleatorio] = {
        base: base === 'categorias' ? 'mesc_categorias' : 'mesc_departamentos',
        retornar: ['id'], colunas: { 'Descrição': { chave: 'id' } },
        funcaoAdicional: ['calculadoraPagamento']
    }

    const campoAdicional = `
        <div data-id="${aleatorio}" style="${horizontal}; justify-content: start; margin-right: 1rem;">

            <div style="${horizontal}; gap: 5px;">
                <span>R$</span> 
                <input name="${base}" value="${valor || ''}" type="number" min="0.01" step="0.01" oninput="calculadoraPagamento()" placeholder="0,00">
            </div>

            ${span}

            <label src="imagens/cancel.png" 
            style="cursor: pointer; width: 1.5rem; font-size: 2.0rem;" 
            onclick="removerCampo(this)">
                &times;
            </label>

        </div>
    `

    document.querySelector(`.central-${base}`).insertAdjacentHTML('beforeend', campoAdicional)

    if (atualizar)
        await calculadoraPagamento()

}

async function removerCampo(xis) {
    xis.parentElement.remove()

    const idAleatorio = xis.parentElement.dataset.id
    delete controlesCxOpcoes[idAleatorio]

    await calculadoraPagamento()
}

// Área de arrastar dos anexos: os arquivos soltos somam aos já escolhidos no próprio
// <input id="aPagamentos">, que é o que o salvamento lê (importarAnexos).
function soltarAnexosPagamento(event, area) {
    event.preventDefault()
    area.classList.remove('arrastando')

    const novos = [...(event.dataTransfer?.files || [])]
    if (!novos.length) return

    const input = area.querySelector('input[type="file"]')
    const transferencia = new DataTransfer()
    for (const arquivo of [...input.files, ...novos])
        transferencia.items.add(arquivo)
    input.files = transferencia.files
    mostrarAnexosPagamento(input)
}

function mostrarAnexosPagamento(input) {
    const area = input.closest('.pag-anexo-area')
    const texto = area?.querySelector('.pag-anexo-texto')
    if (!texto) return

    const arquivos = [...input.files]
    area.classList.toggle('com-arquivo', arquivos.length > 0)

    if (!arquivos.length) {
        texto.innerHTML = 'Arraste os arquivos aqui ou <u>clique para escolher</u>'
        return
    }

    // Nome do arquivo vem do usuário: textContent, nunca innerHTML.
    texto.textContent = arquivos.length === 1
        ? arquivos[0].name
        : `${arquivos.length} arquivos: ${arquivos.map(a => a.name).join(', ')}`
}

// Recomeçar apaga o rascunho inteiro (campos e anexos): pede confirmação antes.
async function confirmarRecomecarPagamento() {
    const confirmado = await confirmarPopup({
        titulo: 'Recomeçar',
        mensagem: 'Apagar tudo o que foi preenchido nesta solicitação e começar de novo?',
        textoConfirmar: 'Recomeçar'
    })
    if (confirmado) await apagarPagamento()
}

async function apagarPagamento() {
    localStorage.removeItem('ultimoPagamento')
    idPagamentoNovo = null
    removerPopup()
    await formularioPagamento()
}

function duvidas() {
    const elemento = `
        <div style="${vertical}; text-align: left; padding: 1rem;">
            <label>
                • A data é sugerida automaticamente e pode ser alterada livremente no formulário;<br>
                • Pagamentos de <strong>qualquer valor</strong> passam por aprovação;<br>
                • Para pagamento de parceiro, a sugestão é o dia <strong>10 do mês seguinte</strong>;<br>
                • Para adiantamento de parceiro, a sugestão é uma semana à frente;<br>
                • No lançamento, datas em dias não úteis avançam para o próximo dia útil. Para hoje, a aprovação final deve ocorrer até as <strong>11h</strong>.
            </label>
        </div>
    `

    popup({ elemento, titulo: 'Informações Importantes' })
}

async function salvarAnexosPagamentos(input, id) {

    const anexos = await importarAnexos({ input })

    for (const anexo of anexos) {
        await enviar(`lista_pagamentos/${id}/anexos/${anexo.link}`, anexo)
    }

    await abrirDetalhesPagamentos(id)
    removerOverlay()

}

async function removerAnexoTemporario(link) {

    let ultimoPagamento = JSON.parse(localStorage.getItem('ultimoPagamento')) || {};
    delete ultimoPagamento.anexos[link]
    localStorage.setItem('ultimoPagamento', JSON.stringify(ultimoPagamento))
    document.querySelector(`[name="${link}"]`).remove()
    await calculadoraPagamento()

}

function compararDatas(data1, data2) {
    const d1 = new Date(data1);
    const d2 = new Date(data2);

    const maior = data1 == '' ? data2 : d1.getTime() > d2.getTime() ? data1 : data2;

    return maior;
}


async function duplicarPagamento(id) {

    overlayAguarde()
    const pagamento = await recuperarDado('lista_pagamentos', id)
    if (pagamento?.lpu_parceiro_id)
        return popup({ mensagem: 'Para manter o saldo e as aprovações, solicite outro pagamento parcial na LPU.' })
    if (!pagamento.param_estavel) {
        removerOverlay()
        return popup({ mensagem: 'Migre este pagamento antigo para param_estavel no servidor antes de duplicar.' })
    }
    const param_estavel = { ...pagamento.param_estavel }
    localStorage.setItem('ultimoPagamento', JSON.stringify({ app: pagamento.app, param_estavel }))

    await formularioPagamento()

    removerOverlay()

}

async function editarPagamento(id) {

    overlayAguarde()
    let pagamento = await recuperarDado('lista_pagamentos', id)

    if (!pagamento.param_estavel) {
        removerOverlay()
        return popup({ mensagem: 'Migre este pagamento antigo para param_estavel no servidor antes de editar.' })
    }
    localStorage.setItem('ultimoPagamento', JSON.stringify(pagamento))

    await formularioPagamento()

    removerOverlay()

}


async function baixarExcelRelatorioPagamentos() {

    overlayAguarde()

    const dados = {
        base: "vw_relatorio_pagamentos",
        titulo: `Pagamentos_${agoraServidor()}`,
        formatacao: {
            moedas: ["Valor Documento"]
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

async function cancelarFaturaDoPagamento(id) {

    const { token } = JSON.parse(localStorage.getItem('acesso')) || {}

    const resposta = await fetch(`${api}/excluir-pagamento`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ id })
    })

    if (!resposta.ok) {
        const texto = await resposta.text()
        let mensagem = texto
        try {
            mensagem = JSON.parse(texto)?.mensagem || texto
        } catch (_) { }
        throw new Error(mensagem || 'Falha ao excluir pagamento no servidor.')
    }

    return await resposta.json()
}

// ---------------------------------------------------------------------------
// Pagamentos reprovados de quem está logado (ícone no topo, websocket.js carregarControles).
// - Ícone com contador só aparece se houver algum.
// - Alerta uma vez por pagamento: os já avisados ficam no navegador (localStorage, por usuário).
// - O popup lista cada um com o histórico de justificativas, para decidir entre editar e excluir.
// Excluir aqui usa /pagamentos/excluir-reprovado: só o solicitante e só se estiver reprovado.
// ---------------------------------------------------------------------------

let ultimosPagamentosReprovados = []

async function buscarPagamentosReprovados() {
    const { usuario } = acesso || {}
    if (!usuario) return []
    const { resultados } = await pesquisarDB({
        base: 'vw_reembolsos',
        filtros: {
            criado: { op: '=', value: usuario },
            status: { op: 'includes', value: 'reprovad' }
        },
        limite: 200
    }) || {}
    // O filtro "=" ignora maiúsculas/acentos: confirma o solicitante exato.
    const lista = (resultados || []).filter(p => p.criado === usuario && /^reprovad/i.test(p.status || ''))
    // Parcela de parceiro só entra enquanto estiver devolvida para correção (reprovada de vez já encerrou).
    const comParceiro = await Promise.all(lista.map(async p => {
        if (!ehParcelaParceiro(p)) return p
        const parceiro = await recuperarDado('parceiros', p.lpu_parceiro_id)
        return parceiro?.solicitacoes?.[p.solicitacao_parceiro_id]?.status === STATUS_PARCEIRO_DEVOLVIDA ? p : null
    }))
    return comParceiro.filter(Boolean)
}

async function verificarPagamentosReprovados() {
    const atalho = document.getElementById('atalhoReprovados')
    const contador = document.getElementById('contadorReprovados')
    if (!navigator.onLine || !atalho || !contador) return

    try {
        const reprovados = await buscarPagamentosReprovados()
        ultimosPagamentosReprovados = reprovados

        atalho.style.display = reprovados.length ? '' : 'none'
        contador.style.display = reprovados.length ? 'flex' : 'none'
        contador.textContent = reprovados.length || ''

        // Alerta só pelos que ainda não foram avisados neste navegador.
        const chave = `pagamentosReprovadosAvisados_${acesso.usuario}`
        let avisados = []
        try { avisados = JSON.parse(localStorage.getItem(chave) || '[]') } catch { }
        const novos = reprovados.filter(p => !avisados.includes(String(p.id)))
        // Guarda só os que ainda estão reprovados, para a lista não crescer para sempre.
        try { localStorage.setItem(chave, JSON.stringify(reprovados.map(p => String(p.id)))) } catch { }

        if (novos.length)
            popup({
                titulo: 'Pagamento reprovado',
                mensagem: `
                    ${novos.length === 1 ? 'Um pagamento seu foi reprovado' : `${novos.length} pagamentos seus foram reprovados`}.<br>
                    <small>Veja as justificativas e decida se edita e reenvia, ou se exclui.</small>`,
                botoes: [{ texto: 'Ver pagamentos', img: 'pagamento', funcao: 'abrirPagamentosReprovados()' }]
            })
    } catch {
        atalho.style.display = 'none'
    }
}

function historicoJustificativasReprovado(pagamento) {
    const entradas = Object.values(pagamento?.historico || {})
        .filter(h => h && typeof h === 'object')
        .sort((a, b) => toTimestamp(a.data) - toTimestamp(b.data))
    if (!entradas.length)
        return '<p class="reprovado-sem-historico">Sem justificativas registradas.</p>'

    return entradas.map(h => {
        const { cor } = imagemEspecifica(h)
        return `
            <div class="reprovado-justificativa" style="--cor-justificativa: ${cor}">
                <div class="reprovado-justificativa-topo">
                    <b>${escaparAtributo(h.status || '')}</b>
                    <small>${escaparAtributo(h.usuario || '')} · ${escaparAtributo(h.data || '')}</small>
                </div>
                <div class="reprovado-justificativa-texto">${escaparAtributo(h.justificativa || '—').replace(/\n/g, '<br>')}</div>
            </div>`
    }).join('')
}

async function abrirPagamentosReprovados() {
    overlayAguarde()
    let reprovados
    try {
        reprovados = await buscarPagamentosReprovados()
        ultimosPagamentosReprovados = reprovados
    } catch {
        return popup({ mensagem: 'Não foi possível consultar seus pagamentos reprovados.' })
    }

    if (!reprovados.length) {
        verificarPagamentosReprovados()
        return popup({ mensagem: 'Você não tem pagamentos reprovados.', imagem: 'imagens/concluido.png' })
    }

    const cartoes = reprovados.map(p => {
        const id = escaparAtributo(String(p.id))
        const param = p.param_estavel || (Array.isArray(p.param) ? p.param[0] : p.param) || {}
        const valor = Number(p.snapshots?.valor?.[0] ?? param.valor_documento ?? 0)
        const departamentos = (p.snapshots?.departamentos || []).map(d => d.departamento).filter(Boolean)
        const categorias = (p.snapshots?.categorias || []).map(c => c.categoria).filter(Boolean)
        return `
            <div class="reprovado-cartao" data-pagamento="${id}">
                <div class="reprovado-cabecalho">
                    <div>
                        <b>${escaparAtributo(p.snapshots?.cliente || 'Recebedor não informado')}</b>
                        <small>${dinheiro(valor)}${param.data_previsao ? ` · previsto para ${escaparAtributo(param.data_previsao)}` : ''}</small>
                        ${departamentos.length ? `<small>${departamentos.map(escaparAtributo).join(', ')}</small>` : ''}
                        ${categorias.length ? `<small>${categorias.map(escaparAtributo).join(', ')}</small>` : ''}
                    </div>
                    <span class="reprovado-status">${escaparAtributo(p.status)}</span>
                </div>
                <div class="reprovado-historico">${historicoJustificativasReprovado(p)}</div>
                <div class="reprovado-acoes">
                    <button type="button" class="secundario" onclick="abrirDetalhesPagamentos('${id}')">Ver detalhes</button>
                    ${ehParcelaParceiro(p)
                        ? `<button type="button" class="secundario" onclick="removerTodosPopups(); formularioCorrecaoParceiro('${escaparAtributo(p.lpu_parceiro_id)}', '${id}')">Corrigir e reenviar</button>`
                        : `<button type="button" class="secundario" onclick="editarPagamento('${id}')">Editar e reenviar</button>
                    <button type="button" class="reprovado-excluir" onclick="confirmarExcluirReprovado('${id}')">Excluir</button>`}
                </div>
            </div>`
    }).join('')

    popup({
        titulo: `Pagamentos reprovados (${reprovados.length})`,
        elemento: `<div class="reprovados-lista">${cartoes}</div>`
    })
}

function confirmarExcluirReprovado(id) {
    popup({
        mensagem: 'Excluir este pagamento reprovado? Ele sai da sua lista e não pode ser reenviado depois.',
        botoes: [{ texto: 'Excluir', img: 'cancel', funcao: `excluirPagamentoReprovado('${id}')` }]
    })
}

async function excluirPagamentoReprovado(id) {
    overlayAguarde()
    try {
        const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
        const resposta = await fetch(`${api}/pagamentos/excluir-reprovado`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ id })
        })
        const dados = await resposta.json().catch(() => ({}))
        if (!resposta.ok || !dados.success)
            throw new Error(dados.mensagem || 'Falha ao excluir o pagamento.')

        removerTodosPopups()
        await verificarPagamentosReprovados()
        // Ainda há outros: reabre a lista atualizada.
        if (ultimosPagamentosReprovados.length) await abrirPagamentosReprovados()
        else popup({ mensagem: 'Pagamento excluído. Não há mais pagamentos reprovados.', imagem: 'imagens/concluido.png' })
    } catch (erro) {
        removerOverlay()
        popup({ mensagem: erro.message })
    }
}
