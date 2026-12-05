// Contratos no layout financeiro (04/12/2026): janela branca com o título e as ações na barra do topo (à
// direita), caixinhas com "marcar todos do filtro", uma linha por contrato (o que não cabe termina em "...",
// texto inteiro na dica), funil em cada coluna, paginação no rodapé e a bandeja da direita com as marcadas e
// os totais do filtro. Clique na linha abre o contrato. Excel: marcados, ou todos os do filtro.
const POR_PAGINA_CONTRATOS = 50
const MARCADOS_CONTRATOS = new Map()
const estadoContratos = { painel: true, totais: null }
let assinaturaTotaisContratos = null

const filtrosTabelaContratos = (ctrl = controles.contratos) => combinarFiltros(ctrl?.filtros, ctrl?.filtrosFixos) || {}
const escCtr = v => escFin(v ?? '')
const textoObsContrato = obs => String(obs || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

async function telaContratos() {

    try {

        if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
        MARCADOS_CONTRATOS.clear()
        assinaturaTotaisContratos = null
        estadoContratos.totais = null
        if (window.matchMedia?.('(max-width: 800px)').matches) estadoContratos.painel = false
        const aberto = estadoContratos.painel

        const botoes = [
            pode('contratos.adicionar') ? `<button type="button" onclick="gerenciarContrato()" title="Cadastrar um contrato novo">${iconeFin('incluir')} Novo contrato</button>` : '',
            `<button type="button" onclick="baixarExcelContratos()" title="Com contratos marcados, baixa só os marcados; sem marcação, todos os resultados dos filtros aplicados">${iconeFin('excel')} Excel</button>`
        ].join('')

        tela.innerHTML = `
            <div class="fis-pagina fin-tela fin-uma-linha ctr-tela">
                <section class="fin-janela">
                    <header class="fin-janela-topo">
                        <h2>Contratos</h2>
                        <div class="fin-barra">${botoes}</div>
                    </header>
                    <div class="fin-corpo${aberto ? '' : ' recolhido'}" data-corpo-ctr>
                        <div class="fin-tabela-area" data-tabela-contratos></div>
                        <div class="fin-lateral">
                            <button type="button" class="fin-recolher" onclick="alternarPainelContratos()" aria-expanded="${aberto}"
                                title="${aberto ? 'Recolher' : 'Mostrar'} os totais">${iconeFin('seta')}</button>
                            <aside class="fin-painel cf-painel" data-painel-ctr>${painelContratos()}</aside>
                        </div>
                    </div>
                </section>
            </div>`

        delete controles.contratos
        const area = tela.querySelector('[data-tabela-contratos]')
        area.innerHTML = await modTab({
            base: 'contratos',
            criarLinha: 'criarLinhaContrato',
            body: 'contratos',
            pag: 'contratos',
            caber: true,
            limite: POR_PAGINA_CONTRATOS,
            funcaoAdicional: ['aposCarregarContratos'],
            colunas: {
                '': {},
                'Contrato': { chave: 'contrato' },
                'Cliente': { chave: 'snapshots.nomeCliente', principal: true },
                'Estado': { chave: 'snapshots.estado' },
                'Cidade': { chave: 'snapshots.cidade' },
                'CNPJ': { chave: 'snapshots.cnpj' },
                'Endereço': { chave: 'snapshots.endereco' },
                'Valor': { chave: 'valor_total', tipoPesquisa: 'valor' },
                'Data vencimento': { chave: 'data_vencimento', tipoPesquisa: 'data' },
                'Anexos': {},
                'Usuário': { chave: 'usuario' },
                'Observação': { chave: 'observacao' }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-contratos></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-ctr hidden></div>')

        await paginacao('contratos')

        removerOverlay()

    } catch (err) {
        console.error(err)
        removerOverlay()
        popup({ mensagem: 'Falha ao abrir a tabela de Contratos: Fale com o suporte.' })
    }

}

async function aposCarregarContratos() {
    // Linha de enchimento: a tabela ocupa a altura da janela e a sobra fica nela, não nas linhas de dados
    // (sem ela, com poucos contratos, cada linha esticava até o fim da tela).
    const tabela = document.getElementById('contratos')?.closest('table')
    if (tabela && !tabela.querySelector(':scope > tbody.fin-enchimento')) {
        const n = tabela.querySelector(':scope > thead > tr')?.children.length || 1
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${n}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('contratos', { prefKey: 'contratos' })
    prepararSelecaoContratos()
    desenharRodapeContratos()
    totaisContratos()
}

function alternarPainelContratos() {
    const corpo = document.querySelector('[data-corpo-ctr]')
    if (!corpo) return
    estadoContratos.painel = corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !estadoContratos.painel)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(estadoContratos.painel))
    if (botao) botao.title = `${estadoContratos.painel ? 'Recolher' : 'Mostrar'} os totais`
}

// ------------------------------------------------------------ bandeja da direita
function painelContratos(t = estadoContratos.totais) {
    const n = MARCADOS_CONTRATOS.size
    const somaMarcados = centavos([...MARCADOS_CONTRATOS.values()].reduce((s, c) => s + (Number(c.valor_total) || 0), 0))
    const marcadas = n ? `
        <div class="fin-painel-cabeca" title="Contratos marcados na tabela">
            <span class="fin-avatar">${n}</span>
            <div class="fin-painel-texto"><b>${n.toLocaleString('pt-BR')} contrato${n === 1 ? ' marcado' : 's marcados'}</b><small>O Excel baixa só os marcados.</small></div>
        </div>
        <div class="cf-infos">
            <div class="cf-info"><small>Valor dos marcados</small><b>${dinheiro(somaMarcados)}</b></div>
        </div>
        <button type="button" class="fin-acao" title="Desmarcar todos" onclick="limparMarcadosContratos()">${iconeFin('fechar')}<span>Desmarcar todos</span></button>
        <hr>` : ''
    const v = x => t == null ? '…' : x == null ? '—' : dinheiro(x)
    const q = x => t == null ? '…' : x == null ? '—' : x.toLocaleString('pt-BR')
    return `${marcadas}
        <div class="fin-painel-cabeca" title="Totais com os filtros da tabela">
            <span class="fin-avatar">R$</span>
            <div class="fin-painel-texto"><b>Totais do filtro</b>
                <small>${t ? `${q(t.qtd)} contrato(s)` : 'Calculando…'}</small></div>
        </div>
        <div class="cf-infos">
            <div class="cf-info"><small>Valor dos contratos</small><b>${v(t?.valor)}</b></div>
            <div class="cf-info"><small>Sem anexo nesta página</small><b>${q(t?.semAnexo)}</b></div>
        </div>
        <hr>
        <button type="button" class="fin-acao" title="${n ? 'Baixar em Excel só os marcados' : 'Baixar em Excel todos os contratos dos filtros'}" onclick="baixarExcelContratos()">${iconeFin('excel')}<span>Baixar Excel${n ? ' (marcados)' : ''}</span></button>`
}

function redesenharPainelContratos() {
    const painel = document.querySelector('[data-painel-ctr]')
    if (painel) painel.innerHTML = painelContratos()
}

async function totaisContratos() {
    const ctrl = controles.contratos
    if (!ctrl || !document.querySelector('[data-painel-ctr]')) return
    const filtros = filtrosTabelaContratos(ctrl)
    const assinatura = JSON.stringify(filtros)
    const semAnexo = [...document.querySelectorAll('#contratos .ctr-sem-anexo')].length
    if (assinatura === assinaturaTotaisContratos) {
        if (estadoContratos.totais) estadoContratos.totais.semAnexo = semAnexo
        return redesenharPainelContratos()
    }
    assinaturaTotaisContratos = assinatura
    estadoContratos.totais = null
    redesenharPainelContratos()
    let r = null
    try { r = await contarPorCampo({ base: 'contratos', path: 'valor_total', modo: 'soma', filtros }) } catch { }
    if (assinatura !== assinaturaTotaisContratos) return
    estadoContratos.totais = {
        qtd: Number(document.getElementById('resultados_contratos')?.textContent) || 0,
        valor: r ? centavos(r.total || 0) : null,
        semAnexo
    }
    redesenharPainelContratos()
}

// ------------------------------------------------------------ rodapé (paginação)
function desenharRodapeContratos() {
    const alvo = document.querySelector('[data-rodape-contratos]')
    const ctrl = controles.contratos
    if (!alvo || !ctrl) return
    const porPagina = Number(ctrl.limite) || POR_PAGINA_CONTRATOS
    const total = Number(document.getElementById('resultados_contratos')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * porPagina + 1 : 0
    const fim = Math.min(total, pagina * porPagina)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaContratos(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} contrato${total === 1 ? '' : 's'}</span>${typeof filtrosAtivosRodapeCab === 'function' ? filtrosAtivosRodapeCab(ctrl.pag) : ''}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaContratos(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaContratos(n) {
    const ctrl = controles.contratos
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeContratos()
    ctrl.pagina = pagina
    await paginacao('contratos')
}

// ------------------------------------------------------------ seleção (caixinhas), como nas Faturas
function prepararSelecaoContratos() {
    const tabela = document.getElementById('contratos')?.closest('table')
    const th = tabela?.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todos-ctr]')) {
        th.classList.add('fin-col-marcar')
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todos-ctr title="Marcar todos desta página" aria-label="Marcar todos desta página" onclick="event.stopPropagation(); marcarTodosContratos(this)">'
    }
    const filtro = tabela?.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    document.querySelectorAll('#contratos [name="marcador"]').forEach(c => { c.checked = MARCADOS_CONTRATOS.has(c.dataset.contrato) })
    desenharSelecaoContratos()
}

const LINHAS_CONTRATOS = new Map()

function marcarContrato(caixa) {
    const id = caixa.dataset.contrato
    if (caixa.checked) MARCADOS_CONTRATOS.set(id, LINHAS_CONTRATOS.get(id) || { id })
    else MARCADOS_CONTRATOS.delete(id)
    desenharSelecaoContratos()
}

function marcarTodosContratos(caixa) {
    document.querySelectorAll('#contratos [name="marcador"]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) MARCADOS_CONTRATOS.set(c.dataset.contrato, LINHAS_CONTRATOS.get(c.dataset.contrato) || { id: c.dataset.contrato })
        else MARCADOS_CONTRATOS.delete(c.dataset.contrato)
    })
    desenharSelecaoContratos()
}

function limparMarcadosContratos() {
    MARCADOS_CONTRATOS.clear()
    document.querySelectorAll('#contratos [name="marcador"]').forEach(c => c.checked = false)
    desenharSelecaoContratos()
}

async function buscarTodosContratosFiltro(filtros, ordenar = null) {
    const linhas = []
    let pagina = 1, paginas = 1
    do {
        const r = await pesquisarDB({ base: 'contratos', filtros, ...(ordenar ? { ordenar } : {}), pagina, limite: 2000 })
        linhas.push(...(r?.resultados || []))
        paginas = Number(r?.paginas) || 1
        pagina++
    } while (pagina <= paginas && pagina <= 50)
    linhas.forEach(c => LINHAS_CONTRATOS.set(c.id, c))
    return linhas
}

async function selecionarTodosFiltroContratos() {
    const ctrl = controles.contratos
    if (!ctrl) return
    overlayAguarde()
    try {
        const linhas = await buscarTodosContratosFiltro(filtrosTabelaContratos(ctrl), ctrl.ordenar)
        linhas.forEach(c => MARCADOS_CONTRATOS.set(c.id, c))
        prepararSelecaoContratos()
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao marcar os contratos do filtro: ${escCtr(err.message || '')}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoContratos() {
    const pagina = [...document.querySelectorAll('#contratos [name="marcador"]')]
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todas = document.querySelector('[data-marcar-todos-ctr]')
    if (todas) {
        todas.checked = paginaToda
        todas.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-ctr]')
    if (aviso) {
        const n = MARCADOS_CONTRATOS.size
        const total = Number(document.getElementById('resultados_contratos')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} contrato${q === 1 ? '' : 's'}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparMarcadosContratos()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você marcou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodosFiltroContratos()">marcar todos os ${plural(total)} deste filtro</a>`
            : `Você marcou ${n === total ? 'todos os ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    if (MARCADOS_CONTRATOS.size && !estadoContratos.painel) alternarPainelContratos()
    redesenharPainelContratos()
}

// Linha inteira abre o contrato (fora a caixinha e os anexos).
function abrirLinhaContrato(event, id) {
    if (event?.target?.closest('button, a, input, select, img')) return
    gerenciarContrato(id)
}

// ------------------------------------------------------------ Excel
async function baixarExcelContratos() {
    const ctrl = controles.contratos
    if (!ctrl) return
    overlayAguarde()
    try {
        const marcados = [...MARCADOS_CONTRATOS.keys()]
        let linhas = []
        if (marcados.length) {
            const faltam = marcados.filter(id => !LINHAS_CONTRATOS.get(id)?.snapshots && !LINHAS_CONTRATOS.get(id)?.contrato)
            for (let i = 0; i < faltam.length; i += 500)
                await buscarTodosContratosFiltro({ id: { modo: 'OR', regras: faltam.slice(i, i + 500).map(id => ({ op: '=', value: id })) } })
            linhas = marcados.map(id => LINHAS_CONTRATOS.get(id)).filter(Boolean)
        } else {
            linhas = await buscarTodosContratosFiltro(filtrosTabelaContratos(ctrl), ctrl.ordenar)
        }
        const s = c => c.snapshots || {}
        const dataIso = v => /^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null

        await baixarExcelRelatorioGCS({
            titulo: 'Contratos',
            tela: 'Contratos',
            resumo: `${linhas.length} contrato(s)`,
            filtrosTexto: marcados.length
                ? `Contratos marcados na tela: ${marcados.length}`
                : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum (todos os contratos)') : ''}`,
            linhas,
            colunas: [
                { titulo: 'Contrato', largura: 14, centro: true, valor: c => c.contrato || '' },
                { titulo: 'Cliente', largura: 36, valor: c => s(c).nomeCliente || '' },
                { titulo: 'Estado', largura: 8, centro: true, valor: c => s(c).estado || '' },
                { titulo: 'Cidade', largura: 20, valor: c => s(c).cidade || '' },
                { titulo: 'CNPJ', largura: 20, valor: c => s(c).cnpj || '' },
                { titulo: 'Endereço', largura: 40, valor: c => s(c).endereco || '' },
                { titulo: 'Valor', largura: 14, tipo: 'moeda', soma: true, valor: c => Number(c.valor_total) || 0 },
                { titulo: 'Data vencimento', largura: 14, tipo: 'data', centro: true, valor: c => dataIso(c.data_vencimento) },
                { titulo: 'Anexos', largura: 30, valor: c => Object.values(c.anexos || {}).map(a => a?.nome).filter(Boolean).join(', ') },
                { titulo: 'Usuário', largura: 16, valor: c => c.usuario || '' },
                { titulo: 'Observação', largura: 40, valor: c => textoObsContrato(c.observacao) }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao baixar o Excel dos contratos: Fale com o suporte.' })
    } finally {
        removerOverlay()
    }
}

// ------------------------------------------------------------ linha
function criarLinhaContrato(dados) {

    const {
        id,
        usuario,
        contrato,
        anexos,
        observacao,
        valor_total,
        data_vencimento,
        snapshots
    } = dados || {}

    LINHAS_CONTRATOS.set(id, dados)
    if (MARCADOS_CONTRATOS.has(id)) MARCADOS_CONTRATOS.set(id, dados)

    const { cidade, estado, cnpj, endereco, nomeCliente } = snapshots || {}
    // Uma linha de texto por contrato: o que não cabe termina em "..." (texto inteiro na dica).
    const corta = (texto, classe = '') => `<td class="ctr-corta ${classe}" title="${escCtr(texto)}"><span>${escCtr(texto)}</span></td>`

    const listaAnexos = Object.values(anexos || {}).filter(a => a?.link)
    const celulaAnexos = listaAnexos.length
        ? `<td class="ctr-corta ctr-col-anexos" title="${escCtr(listaAnexos.map(a => a.nome).join(', '))}"><span class="ctr-anexos">${listaAnexos.map(a => `
            <a href="#" title="${escCtr(a.nome)}" onclick="event.preventDefault(); abrirArquivo('${escCtr(a.link)}')">${iconeFin('anexo')}<span>${escCtr(a.nome)}</span></a>`).join('')}</span></td>`
        : '<td><span class="ctr-sem-anexo" title="Contrato sem anexo">Sem anexo</span></td>'

    return `
        <tr class="fin-linha ctr-linha" title="Clique para abrir o contrato" onclick="abrirLinhaContrato(event, '${escCtr(id)}')">
            <td class="fin-col-marcar">
                <input type="checkbox" class="fin-marcar" name="marcador" ${MARCADOS_CONTRATOS.has(id) ? 'checked' : ''} data-contrato="${escCtr(id)}"
                    aria-label="Marcar contrato" onclick="event.stopPropagation(); marcarContrato(this)">
            </td>
            <td class="fin-doc">${escCtr(contrato)}</td>
            ${corta(nomeCliente, 'ctr-largo')}
            <td class="fin-centro">${escCtr(estado)}</td>
            ${corta(cidade)}
            <td class="fin-doc">${escCtr(cnpj)}</td>
            ${corta(endereco, 'ctr-largo')}
            <td class="fis-num">${dinheiro(valor_total)}</td>
            <td class="fin-centro">${conversorDt(data_vencimento)}</td>
            ${celulaAnexos}
            ${corta(usuario)}
            ${corta(textoObsContrato(observacao), 'ctr-largo')}
        </tr>
    `

}

async function gerenciarContrato(id) {

    try {

        overlayAguarde()

        const {
            anexos,
            cliente,
            observacao,
            valor_total,
            data_vencimento
        } = id ? await recuperarDado('contratos', id) || {} : {}

        const { nome } = id ? await recuperarDado('clientes', cliente) || {} : {}

        const divAnexos = Object
            .entries(anexos || {})
            .map(([idAnexo, anexo]) => criarAnexoVisual(anexo.nome, anexo.link))
            .join('')

        controlesCxOpcoes.cliente = {
            base: 'clientes',
            retornar: ['nome'],
            colunas: {
                'Nome': { chave: 'nome' },
                'CNPJ / CPF': { chave: 'cnpj' },
                'Endereço': { chave: 'endereco' },
                'Estado': { chave: 'estado' },
                'Cidade': { chave: 'cidade' }
            }
        }

        const linhas = [
            {
                texto: 'Cliente',
                elemento: `
                <span ${cliente ? `id="${cliente}"` : ''}
                    class="opcoes"
                    name="cliente"
                    onclick="cxOpcoes('cliente')">
                        ${nome || 'Selecionar'}
                </span>
            `
            },
            {
                texto: 'Data de Vencimento',
                elemento: `<input type="date" name="data_vencimento" value="${data_vencimento || ''}">`
            },
            {
                texto: 'Valor',
                elemento: `<div style="${horizontal}; gap: 3px;">R$ <input name="valor_total" type="Number" value="${valor_total || ''}"></div>`
            },
            {
                texto: 'Anexos',
                elemento: `
                <div style="${vertical}; gap: 1rem;">
                    <input id="anexos" type="file">
                    <div class="local-anexos">${divAnexos || ''}</div>
                </div>
                `
            },
            {
                texto: 'Observação',
                editor: observacao || ''
            }

        ]

        const botoes = [
            {
                texto: 'Salvar',
                img: 'concluido',
                funcao: id ? `salvarContrato('${id}')` : `salvarContrato()`
            }
        ]

        popup({
            titulo: 'Gerenciar Contrato',
            linhas,
            botoes
        })

    } catch (err) {

        console.error(err)
        popup({ mensagem: 'Falha ao abrir o contrato: Fale com o suporte.' })

    }

}

async function salvarContrato(id = null) {

    try {

        overlayAguarde()

        const cliente = document.querySelector('[name="cliente"]')?.id

        if (!cliente)
            return popup({ mensagem: 'Não deixe o campo cliente em branco' })

        const { anexos, usuario } = id
            ? await recuperarDado('contratos', id) || {}
            : {}

        id = id || crypto.randomUUID()

        const input = document.getElementById('anexos')
        const novosAnexos = await anexosOcorrencias(input)

        const contrato = {
            anexos: {
                ...anexos,
                ...novosAnexos
            },
            usuario: usuario || acesso.usuario,
            cliente: obVal('cliente'),
            data_vencimento: obVal('data_vencimento'),
            valor_total: Number(obVal('valor_total')),
            observacao: document.querySelector('.editor-conteudo')?.innerHTML || null
        }

        // Padrão de resposta do GCS;
        const { mensagem } = await enviar(`contratos/${id}`, contrato)
        if (mensagem)
            return popup({ mensagem })

        removerTodosPopups()
        if (document.querySelector('.ctr-tela')) await telaContratos()

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao salvar o contrato: Fale com o suporte.' })
    }


}