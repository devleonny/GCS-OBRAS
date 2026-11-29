// Remessas a retornar (gcs: migrations/fiscal-remessas-retorno.sql, rotas /fiscal/remessas*).
// Demonstração (60 dias, Ajuste SINIEF 02/2018), conserto (180 dias) e comodato/locação (prazo do contrato).
// Remessa não é faturamento: não entra no saldo do orçamento, mas o bem tem que voltar; estourado o
// prazo, o ICMS suspenso fica devido. O retorno se liga sozinho quando a nota do destinatário (Recebidas)
// ou a nossa NF-e de entrada referencia a chave da remessa; sem nota, baixa com motivo.
// Lembretes: gcs SCRIPTS/notificacoes.js (fonte remessas) para adm e fin.

const TIPOS_REMESSA = {
    DEMONSTRACAO: { texto: 'Demonstração', prazo: '60 dias', cor: '#2563eb' },
    CONSERTO: { texto: 'Conserto', prazo: '180 dias', cor: '#0d9488' },
    COMODATO: { texto: 'Comodato / locação', prazo: 'prazo do contrato', cor: '#7c3aed' }
}
const PRAZOS_REMESSA = {
    VENCIDA: { texto: 'Vencida', cor: '#b91c1c' },
    A_VENCER: { texto: 'Vence em até 15 dias', cor: '#d97706' },
    SEM_PRAZO: { texto: 'Sem prazo', cor: '#7c3aed' },
    NO_PRAZO: { texto: 'No prazo', cor: '#15803d' },
    ENCERRADA: { texto: 'Encerrada', cor: '#64748b' }
}
const SITUACOES_REMESSA = {
    PENDENTE: { texto: 'Pendente', cor: '#d97706' },
    PARCIAL: { texto: 'Retorno parcial', cor: '#2563eb' },
    RETORNADA: { texto: 'Retornou', cor: '#15803d' },
    BAIXADA: { texto: 'Baixada', cor: '#64748b' },
    CANCELADA: { texto: 'Nota cancelada', cor: '#64748b' }
}
const BAIXAS_REMESSA = {
    RETORNOU_SEM_NOTA: 'O bem voltou sem nota de retorno',
    VENDIDA: 'Virou venda (nota de venda emitida)',
    PERDA: 'Perda, roubo ou avaria',
    OUTRO: 'Outro motivo'
}

// Recortes da bandeja/topo (viram filtros fixos da tabela) e marcadas (valem entre páginas): id -> linha.
const estadoRemessas = { situacao: 'ABERTAS', tipo: '', prazo: '', painel: true, dados: new Map(), selecao: new Map(), assinatura: null, somas: null }
const BASE_REMESSAS = 'vw_fiscal_remessas'
const POR_PAGINA_REMESSAS = 50
const TOTAIS_REMESSAS = ['valor', 'valor_retornado', 'valor_pendente']
const podeEditarRemessas = () => pode('vendas.remessas.editar')
const escRem = v => escaparAtributo(v ?? '')
const dataRem = v => v ? new Date(String(v).slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR') : ''
// O departamento de algumas notas do Omie vem como o texto 'null'.
const orcRem = r => { const o = String(r?.orcamento ?? '').trim(); return o && o.toLowerCase() !== 'null' ? o : '' }

// Filtros fixos da tabela; sem: deixa um recorte de fora (os indicadores mostram todas as opções dele).
function filtrosFixosRemessas(sem = '') {
    const { situacao, tipo, prazo } = estadoRemessas
    const abertas = situacao === 'ABERTAS' || situacao === 'ANTIGAS'
    const doPrazo = [
        ...(abertas ? [{ op: '!=', value: 'ENCERRADA' }] : situacao === 'ENCERRADAS' ? [{ op: '=', value: 'ENCERRADA' }] : []),
        ...(prazo && sem !== 'prazo' ? [{ op: '=', value: prazo }] : [])
    ]
    return {
        ...(doPrazo.length ? { prazo_situacao: doPrazo } : {}),
        ...(abertas ? { antiga: { op: '=', value: situacao === 'ANTIGAS' ? 'S' : 'N' } } : {}),
        ...(tipo && sem !== 'tipo' ? { tipo: { op: '=', value: tipo } } : {})
    }
}

// Layout financeiro (.fin-tela): tabela padrão (busca, ordem e funil por coluna) e os indicadores na bandeja da direita.
async function telaRemessasRetorno(abrirId = null) {
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    // Antigas: comodatos de 2023 trazidos na saída do Omie (antiga = 'S'), fora das abertas e dos lembretes.
    const situacoes = [['ABERTAS', 'Abertas'], ['ANTIGAS', 'Antigas (2023)'], ['ENCERRADAS', 'Encerradas'], ['TODAS', 'Todas']]
    const aberto = estadoRemessas.painel
    estadoRemessas.dados.clear()
    estadoRemessas.selecao.clear()
    estadoRemessas.assinatura = null
    estadoRemessas.somas = null
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fin-uma-linha rem-tela">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Remessas a retornar</h2>
                    <div class="fluxo-chave-empresa" data-situacoes-remessas>
                        ${situacoes.map(([k, t]) => `<button type="button" data-situacao="${k}" onclick="filtrarSituacaoRemessas('${k}')">${t}</button>`).join('')}
                    </div>
                    <div class="fin-barra">
                        <button type="button" onclick="baixarExcelRemessas()" title="Com linhas marcadas, baixa só as marcadas; sem marcação, todas as dos filtros aplicados">${iconeFin('excel')} Excel</button>
                    </div>
                </header>
                <div class="fin-corpo${aberto ? '' : ' recolhido'}" data-corpo-remessas>
                    <div class="fin-tabela-area" data-tabela-remessas></div>
                    <div class="fin-lateral fis-cred-lateral">
                        <button type="button" class="fin-recolher" onclick="alternarPainelRemessas()" aria-expanded="${aberto}"
                            title="${aberto ? 'Recolher' : 'Mostrar'} os indicadores">${iconeFin('seta')}</button>
                        <aside class="fin-painel fis-cred-painel">
                            <div class="fin-painel-cabeca" title="Indicadores: seguem os filtros da tabela">
                                <span class="fin-avatar">Σ</span>
                                <div class="fin-painel-texto"><b>Indicadores</b><small>Seguem os filtros da tabela. Clique para filtrar.</small></div>
                            </div>
                            <div class="fis-cred-inds" data-indicadores-remessas><small>Calculando…</small></div>
                        </aside>
                    </div>
                </div>
            </section>
        </div>`
    marcarSituacaoRemessas()
    const area = document.querySelector('[data-tabela-remessas]')
    overlayAguarde()
    try {
        // A rota sincroniza as remessas novas e os retornos (tipo inexistente: não traz a lista, quem lista é a tabela).
        await apiFiscal('remessas', { tipo: '-' }).catch(err => console.error(err))
        if (!area.isConnected) return removerOverlay()
        delete controles.remessas
        const selecao = textos => ({
            tipoPesquisa: 'select',
            opcoes: Object.keys(textos),
            rotulos: Object.fromEntries(Object.entries(textos).map(([k, t]) => [k, t.texto]))
        })
        area.innerHTML = await modTab({
            base: BASE_REMESSAS,
            pag: 'remessas',
            body: 'bodyRemessas',
            criarLinha: 'criarLinhaRemessa',
            caber: true,
            limite: POR_PAGINA_REMESSAS,
            funcaoAdicional: ['aposCarregarRemessas'],
            filtrosFixos: filtrosFixosRemessas(),
            ordenar: [{ path: 'prazo', direcao: 'asc' }, { path: 'emissao', direcao: 'desc' }],
            colunas: {
                '': {},
                'Prazo': { chave: 'prazo', tipoPesquisa: 'data' },
                'Dias': { chave: 'dias_restantes', tipoPesquisa: 'valor' },
                'Situação do prazo': { chave: 'prazo_situacao', ...selecao(PRAZOS_REMESSA) },
                'Retorno': { chave: 'situacao', ...selecao(SITUACOES_REMESSA) },
                'Destinatário': { chave: 'destinatario_nome', principal: true },
                'Empresa': { chave: 'app', tipoPesquisa: 'select', opcoes: ['AC', 'HNK', 'HNW', 'IAC'] },
                'Nota': { chave: 'numero' },
                'Tipo': { chave: 'tipo', ...selecao(TIPOS_REMESSA) },
                'Orçamento': { chave: 'orcamento' },
                'Valor': { chave: 'valor', tipoPesquisa: 'valor' },
                'Retornado': { chave: 'valor_retornado', tipoPesquisa: 'valor' },
                'Pendente': { chave: 'valor_pendente', tipoPesquisa: 'valor' },
                'Itens': { chave: 'itens.*.descricao' },
                'CNPJ/CPF': { chave: 'destinatario_documento' },
                'UF': { chave: 'destinatario_uf' },
                'Emissão': { chave: 'emissao', tipoPesquisa: 'data' },
                'CFOP': { chave: 'cfop' },
                'Origem': { chave: 'origem', tipoPesquisa: 'select', opcoes: ['GCS', 'OMIE'], rotulos: { GCS: 'GCS', OMIE: 'Omie' } }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-remessas></div>')
        area.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-remessas hidden></div>')
        await paginacao('remessas')
        removerOverlay()
    } catch (err) {
        removerOverlay()
        console.error(err)
        popup({ mensagem: `Falha ao abrir as remessas: ${escRem(mensagemErroEst(err))}` })
    }
    if (abrirId) abrirRemessaRetorno(abrirId)
}

// Recarrega a tabela (depois de salvar/baixar ou trocar o recorte).
async function carregarRemessas() {
    estadoRemessas.dados.clear()
    estadoRemessas.assinatura = null
    if (!controles.remessas || !document.getElementById('bodyRemessas')) return
    controles.remessas.filtrosFixos = filtrosFixosRemessas()
    await paginacao('remessas')
}

async function recortarRemessas() {
    estadoRemessas.selecao.clear()
    marcarSituacaoRemessas()
    if (controles.remessas) controles.remessas.pagina = 1
    overlayAguarde()
    try { await carregarRemessas() } finally { removerOverlay() }
}

function marcarSituacaoRemessas() {
    document.querySelectorAll('[data-situacoes-remessas] button').forEach(b => b.classList.toggle('ativo', b.dataset.situacao === estadoRemessas.situacao))
}

function filtrarSituacaoRemessas(situacao) {
    estadoRemessas.situacao = situacao
    if (situacao === 'ENCERRADAS') estadoRemessas.prazo = ''
    return recortarRemessas()
}

// Prazo só existe nas abertas: clicado em Encerradas, volta para Abertas.
function filtrarPrazoRemessas(chave) {
    estadoRemessas.prazo = estadoRemessas.prazo === chave ? '' : chave
    if (estadoRemessas.prazo && estadoRemessas.situacao === 'ENCERRADAS') estadoRemessas.situacao = 'ABERTAS'
    return recortarRemessas()
}

function filtrarTipoRemessas(chave) {
    estadoRemessas.tipo = estadoRemessas.tipo === chave ? '' : chave
    return recortarRemessas()
}

function limparRecortesRemessas() {
    estadoRemessas.prazo = ''
    estadoRemessas.tipo = ''
    return recortarRemessas()
}

function alternarPainelRemessas() {
    const corpo = document.querySelector('[data-corpo-remessas]')
    if (!corpo) return
    estadoRemessas.painel = corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !estadoRemessas.painel)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(estadoRemessas.painel))
    if (botao) botao.title = `${estadoRemessas.painel ? 'Recolher' : 'Mostrar'} os indicadores`
}

function criarLinhaRemessa(r) {
    estadoRemessas.dados.set(String(r.id), r)
    const id = escRem(r.id)
    const prazo = PRAZOS_REMESSA[r.prazo_situacao] || {}
    const tipo = TIPOS_REMESSA[r.tipo] || {}
    const situacao = SITUACOES_REMESSA[r.situacao] || {}
    const vazio = '<span class="fin-vazio">—</span>'
    const itens = (Array.isArray(r.itens) ? r.itens : []).map(i => i.descricao).filter(Boolean).join(' · ')
    const corta = t => `<td class="fin-obs" title="${escRem(t)}"><span class="fin-obs-txt">${t ? escRem(t) : vazio}</span></td>`
    const dias = r.prazo_situacao !== 'ENCERRADA' && r.dias_restantes != null ? Number(r.dias_restantes) : null
    return `
        <tr class="fin-linha" onclick="if (!event.target.closest('input')) abrirRemessaRetorno('${id}')" title="Abrir a remessa">
            <td class="fin-col-marcar">
                <input type="checkbox" class="fin-marcar" data-marcar-remessa value="${id}" ${estadoRemessas.selecao.has(String(r.id)) ? 'checked' : ''}
                    onclick="event.stopPropagation(); marcarRemessa(this)" aria-label="Marcar remessa">
            </td>
            <td class="fin-centro">${dataRem(r.prazo) || vazio}</td>
            <td class="fin-centro ${dias != null && dias < 0 ? 'fis-negativo' : ''}" title="${dias == null ? '' : escRem(quandoRemessa(r))}">${dias == null ? vazio : dias}</td>
            <td>${etiquetaEst(prazo.texto || r.prazo_situacao, prazo.cor)}</td>
            <td>${etiquetaEst(situacao.texto || r.situacao, situacao.cor)}</td>
            ${corta(r.destinatario_nome || '')}
            <td class="fin-centro">${escRem(r.app)}</td>
            <td class="fin-centro fin-doc"><b>${escRem(r.numero)}</b></td>
            <td><span class="rem-tipo" style="--cor: ${tipo.cor || '#64748b'}">${escRem(tipo.texto || r.tipo)}</span></td>
            <td class="fin-centro">${escRem(orcRem(r)) || vazio}</td>
            <td class="fis-num">${dinheiro(r.valor)}</td>
            <td class="fis-num">${Number(r.valor_retornado) ? dinheiro(r.valor_retornado) : vazio}</td>
            <td class="fis-num"><b>${Number(r.valor_pendente) ? dinheiro(r.valor_pendente) : vazio}</b></td>
            ${corta(itens)}
            <td>${docFormatadoFis(r.destinatario_documento)}</td>
            <td class="fin-centro">${escRem(r.destinatario_uf)}</td>
            <td class="fin-centro">${dataRem(r.emissao)}</td>
            <td class="fin-centro">${escRem(r.cfop)}</td>
            <td class="fin-centro">${r.origem === 'GCS' ? 'GCS' : 'Omie'}</td>
        </tr>`
}

async function aposCarregarRemessas() {
    const tabela = document.getElementById('bodyRemessas')?.closest('table')
    if (!tabela) return
    const th = tabela.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todas-remessas]'))
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todas-remessas title="Marcar todas desta página" onclick="event.stopPropagation(); marcarTodasRemessas(this)">'
    const filtro = tabela.querySelector('thead tr:nth-child(2) th:first-child')
    if (filtro?.querySelector('img')) filtro.innerHTML = ''
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.remessas?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (TOTAIS_REMESSAS.includes(chave)) { td.dataset.totalRemessas = chave; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    await cabecalhoAvancadoTabela('remessas', { prefKey: 'remessas_retorno' })
    document.querySelectorAll('#bodyRemessas [data-marcar-remessa]').forEach(c => { c.checked = estadoRemessas.selecao.has(c.value) })
    desenharRodapeRemessas()
    desenharSelecaoRemessas()
    await indicadoresRemessas()
}

// Bandeja e pé da tabela: somas no servidor, com os filtros das colunas (só recalcula quando o filtro muda).
async function indicadoresRemessas() {
    const ctrl = controles.remessas
    if (!ctrl) return
    const filtros = fixos => combinarFiltros(ctrl.filtros, fixos) || {}
    const assinatura = JSON.stringify(filtros(ctrl.filtrosFixos))
    if (assinatura === estadoRemessas.assinatura) return
    estadoRemessas.assinatura = assinatura
    const somar = (path, f) => contarPorCampo({ base: BASE_REMESSAS, path, modo: 'soma', filtros: f }).catch(() => null)
    const porOpcao = (recorte, campo, chaves) => Promise.all(chaves.map(k =>
        somar('valor_pendente', combinarFiltros(filtros(filtrosFixosRemessas(recorte)), { [campo]: { op: '=', value: k } }))))
    const prazos = ['VENCIDA', 'A_VENCER', 'SEM_PRAZO', 'NO_PRAZO']
    const tipos = Object.keys(TIPOS_REMESSA)
    const [somas, porPrazo, porTipo] = await Promise.all([
        Promise.all(TOTAIS_REMESSAS.map(c => somar(c, filtros(ctrl.filtrosFixos)))),
        porOpcao('prazo', 'prazo_situacao', prazos),
        porOpcao('tipo', 'tipo', tipos)
    ])
    const alvo = document.querySelector('[data-indicadores-remessas]')
    if (assinatura !== estadoRemessas.assinatura || !alvo) return
    estadoRemessas.somas = Object.fromEntries(TOTAIS_REMESSAS.map((c, i) => [c, somas[i] == null ? null : Number(somas[i].total || 0)]))
    const qtd = r => r == null ? '—' : Number(r.todos || 0).toLocaleString('pt-BR')
    const total = r => r == null ? '—' : dinheiro(Number(r.total) || 0)
    const ind = (texto, r, cor, acao, ativo) => `
        <button type="button" class="fis-cred-ind${ativo ? ' rem-ind-ativo' : ''}" style="--cor: ${cor}" onclick="${acao}" aria-pressed="${!!ativo}"
            title="${ativo ? 'Clique para tirar o filtro' : 'Clique para filtrar a tabela'}">
            <span>${texto}</span><b>${qtd(r)}</b><small>${total(r)} pendente</small></button>`
    const { prazo, tipo } = estadoRemessas
    alvo.innerHTML = `
        <div class="fis-cred-ind" style="--cor: #334155"><span>Remessas no filtro</span><b>${qtd(somas[0])}</b>
            <small>${total(somas[2])} pendente</small></div>
        ${prazo || tipo ? `<button type="button" class="fin-acao" onclick="limparRecortesRemessas()" title="Voltar a todos os prazos e tipos">${iconeFin('fechar')}<span>Limpar indicadores</span></button>` : ''}
        <div class="rem-ind-titulo">Prazo</div>
        ${prazos.map((k, i) => ind(PRAZOS_REMESSA[k].texto, porPrazo[i], PRAZOS_REMESSA[k].cor, `filtrarPrazoRemessas('${k}')`, prazo === k)).join('')}
        <div class="rem-ind-titulo">Tipo</div>
        ${tipos.map((k, i) => ind(TIPOS_REMESSA[k].texto, porTipo[i], TIPOS_REMESSA[k].cor, `filtrarTipoRemessas('${k}')`, tipo === k)).join('')}
        <small class="rem-explica">Demonstração volta em <b>60 dias</b>, conserto em <b>180 dias</b> e comodato/locação no fim do contrato.
            Sem retorno no prazo, o ICMS suspenso fica devido com multa e juros. Remessa não conta como faturamento.</small>`
    escreverTotaisRemessas()
}

// Pé das colunas de valor: com marcadas, soma só elas; sem marcação, o filtro inteiro.
function escreverTotaisRemessas() {
    const n = estadoRemessas.selecao.size
    document.querySelectorAll('[data-total-remessas]').forEach(td => {
        const chave = td.dataset.totalRemessas
        const v = n
            ? [...estadoRemessas.selecao.values()].reduce((s, r) => s + (Number(r?.[chave]) || 0), 0)
            : estadoRemessas.somas?.[chave]
        td.title = n ? `Soma das ${n} remessa(s) marcada(s). Desmarque todas para ver o total do filtro.` : 'Total de todas as remessas do filtro'
        td.classList.toggle('fin-total-selecao', n > 0)
        td.innerHTML = `<span class="fin-sigma">Σ</span> ${v == null ? '…' : dinheiro(Math.round(v * 100) / 100)}`
    })
}

// ------------------------------------------------------------ seleção (caixinhas)
function marcarRemessa(caixa) {
    if (caixa.checked) estadoRemessas.selecao.set(caixa.value, estadoRemessas.dados.get(caixa.value) || {})
    else estadoRemessas.selecao.delete(caixa.value)
    desenharSelecaoRemessas()
}

function marcarTodasRemessas(caixa) {
    document.querySelectorAll('#bodyRemessas [data-marcar-remessa]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) estadoRemessas.selecao.set(c.value, estadoRemessas.dados.get(c.value) || {})
        else estadoRemessas.selecao.delete(c.value)
    })
    desenharSelecaoRemessas()
}

function limparSelecaoRemessas() {
    estadoRemessas.selecao.clear()
    document.querySelectorAll('#bodyRemessas [data-marcar-remessa]').forEach(c => { c.checked = false })
    desenharSelecaoRemessas()
}

// Todas as linhas do filtro aplicado (todas as páginas).
async function linhasFiltroRemessas() {
    const ctrl = controles.remessas
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
    const linhas = []
    let pagina = 1, paginas = 1
    do {
        const r = await pesquisarDB({ base: BASE_REMESSAS, filtros, ordenar: ctrl.ordenar, pagina, limite: 2000 })
        linhas.push(...(r?.resultados || []))
        paginas = Number(r?.paginas) || 1
        pagina++
    } while (pagina <= paginas && pagina <= 50)
    return linhas
}

async function selecionarFiltroRemessas() {
    if (!controles.remessas) return
    overlayAguarde()
    try {
        ;(await linhasFiltroRemessas()).forEach(r => estadoRemessas.selecao.set(String(r.id), r))
        document.querySelectorAll('#bodyRemessas [data-marcar-remessa]').forEach(c => { c.checked = estadoRemessas.selecao.has(c.value) })
        desenharSelecaoRemessas()
        removerOverlay()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: `Falha ao marcar as remessas do filtro: ${escRem(mensagemErroEst(err))}` })
    }
}

function desenharSelecaoRemessas() {
    const pagina = [...document.querySelectorAll('#bodyRemessas [data-marcar-remessa]')]
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todas = document.querySelector('[data-marcar-todas-remessas]')
    if (todas) {
        todas.checked = paginaToda
        todas.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-remessas]')
    if (aviso) {
        const n = estadoRemessas.selecao.size
        const total = Number(document.getElementById('resultados_remessas')?.textContent) || 0
        const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? 'remessa' : 'remessas'}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparSelecaoRemessas()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarFiltroRemessas()">selecionar todas as ${plural(total)} deste filtro</a>`
            : `Você selecionou ${n === total ? 'todas as ' : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    escreverTotaisRemessas()
}

// ------------------------------------------------------------ rodapé e Excel
function desenharRodapeRemessas() {
    const alvo = document.querySelector('[data-rodape-remessas]')
    const ctrl = controles.remessas
    if (!alvo || !ctrl) return
    const total = Number(document.getElementById('resultados_remessas')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_REMESSAS + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_REMESSAS)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaRemessas(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} ${total === 1 ? 'remessa' : 'remessas'}</span>${filtrosAtivosRodapeCab(ctrl.pag)}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaRemessas(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaRemessas(n) {
    const ctrl = controles.remessas
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeRemessas()
    ctrl.pagina = pagina
    await paginacao('remessas')
}

async function baixarExcelRemessas() {
    const ctrl = controles.remessas
    if (!ctrl) return
    overlayAguarde()
    try {
        const marcadas = [...estadoRemessas.selecao.values()].filter(r => r?.id)
        const linhas = marcadas.length ? marcadas : await linhasFiltroRemessas()
        const { situacao, tipo, prazo } = estadoRemessas
        const recorte = [{ ABERTAS: 'Abertas', ENCERRADAS: 'Encerradas', TODAS: 'Todas' }[situacao], PRAZOS_REMESSA[prazo]?.texto, TIPOS_REMESSA[tipo]?.texto].filter(Boolean).join(' · ')
        const data = v => v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null
        const moeda = (titulo, chave) => ({ titulo, largura: 15, tipo: 'moeda', soma: true, valor: r => Number(r[chave]) || 0 })
        await baixarExcelRelatorioGCS({
            titulo: 'Remessas a retornar',
            resumo: `${linhas.length} ${linhas.length === 1 ? 'remessa' : 'remessas'}`,
            filtrosTexto: marcadas.length ? `Remessas marcadas na tela: ${marcadas.length}` : `${recorte} · Filtros: ${descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum')}`,
            linhas,
            colunas: [
                { titulo: 'Prazo', largura: 12, tipo: 'data', valor: r => data(r.prazo) },
                { titulo: 'Dias', largura: 8, centro: true, valor: r => r.prazo_situacao === 'ENCERRADA' ? '' : r.dias_restantes ?? '' },
                { titulo: 'Situação do prazo', largura: 20, valor: r => PRAZOS_REMESSA[r.prazo_situacao]?.texto || '' },
                { titulo: 'Retorno', largura: 16, valor: r => SITUACOES_REMESSA[r.situacao]?.texto || '' },
                { titulo: 'Destinatário', largura: 38, quebra: true, valor: r => r.destinatario_nome || '' },
                { titulo: 'CNPJ/CPF', largura: 20, valor: r => docFormatadoFis(r.destinatario_documento) },
                { titulo: 'UF', largura: 6, centro: true, valor: r => r.destinatario_uf || '' },
                { titulo: 'Empresa', largura: 9, centro: true, valor: r => r.app || '' },
                { titulo: 'Nota', largura: 10, centro: true, valor: r => r.numero || '' },
                { titulo: 'Emissão', largura: 12, tipo: 'data', valor: r => data(r.emissao) },
                { titulo: 'Tipo', largura: 18, valor: r => TIPOS_REMESSA[r.tipo]?.texto || '' },
                { titulo: 'Orçamento', largura: 12, valor: r => orcRem(r) },
                { titulo: 'Itens', largura: 46, quebra: true, valor: r => (Array.isArray(r.itens) ? r.itens : []).map(i => `${i.quantidade ?? ''} × ${i.descricao || ''}`).join('; ') },
                moeda('Valor', 'valor'), moeda('Retornado', 'valor_retornado'), moeda('Pendente', 'valor_pendente'),
                { titulo: 'CFOP', largura: 8, centro: true, valor: r => r.cfop || '' },
                { titulo: 'Origem', largura: 9, centro: true, valor: r => r.origem === 'GCS' ? 'GCS' : 'Omie' },
                { titulo: 'Observação', largura: 34, quebra: true, valor: r => r.observacao || '' }
            ]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escRem(mensagemErroEst(err))}` })
    } finally {
        removerOverlay()
    }
}

function quandoRemessa(r) {
    const d = Number(r.dias_restantes)
    if (!r.prazo || !Number.isFinite(d)) return ''
    return d < 0 ? `venceu há ${-d} dia${d === -1 ? '' : 's'}` : d === 0 ? 'vence hoje' : `faltam ${d} dia${d === 1 ? '' : 's'}`
}

// Cor da lateral do cabeçalho do painel (mesmas classes da nota: .fis-nota-topo.ok/.andando/...).
const TOM_PRAZO_REMESSA = { VENCIDA: 'erro', A_VENCER: 'andando', SEM_PRAZO: 'rascunho', NO_PRAZO: 'ok', ENCERRADA: 'neutro' }

async function buscarRemessa(id) {
    const r = estadoRemessas.dados.get(String(id))
    if (r) return r
    const { remessas = [] } = await apiFiscal('remessas', { situacao: 'TODAS' })
    return remessas.find(x => x.id === id) || null
}

async function abrirRemessaRetorno(id) {
    let r
    try { r = await buscarRemessa(id) } catch (err) { return popup({ mensagem: escRem(mensagemErroEst(err)) }) }
    if (!r) return popup({ mensagem: 'Remessa não encontrada.' })
    const editavel = podeEditarRemessas()
    const aberta = r.prazo_situacao !== 'ENCERRADA'
    const tipo = TIPOS_REMESSA[r.tipo] || {}
    const itens = Array.isArray(r.itens) ? r.itens : []
    const retornos = Array.isArray(r.retornos) ? r.retornos : []
    const origemPrazo = { LEI: `legal (${tipo.prazo})`, CONTRATO: 'do contrato', PRORROGADO: 'prorrogado' }[r.prazo_origem] || ''
    const prazo = PRAZOS_REMESSA[r.prazo_situacao] || {}
    const pctRetornado = Number(r.valor) > 0 ? Math.min(100, Math.round(Number(r.valor_retornado || 0) / Number(r.valor) * 100)) : 0
    const docDest = `${docFormatadoFis(r.destinatario_documento)}${r.destinatario_uf ? ` <small>${escRem(r.destinatario_uf)}</small>` : ''}`
    // Mesmo visual da nota (.fis-nota): cabeçalho com lateral pela situação do prazo, resumo, cartões de seção.
    const elemento = `
        <div class="fis-painel fis-doc fis-nota rem-detalhe" data-remessa="${escRem(r.id)}">
            <div class="fis-nota-topo ${TOM_PRAZO_REMESSA[r.prazo_situacao] || 'neutro'}">
                <div class="fis-nota-titulo">
                    <b>${escRem(r.destinatario_nome || 'Destinatário')}</b>
                    <div class="fis-nota-etiquetas">
                        ${etiquetaEst(tipo.texto || r.tipo, tipo.cor)}
                        ${etiquetaEst(prazo.texto, prazo.cor)}
                        ${r.prazo_situacao === 'ENCERRADA' || r.situacao === 'PARCIAL' ? etiquetaEst(SITUACOES_REMESSA[r.situacao]?.texto, SITUACOES_REMESSA[r.situacao]?.cor) : ''}
                    </div>
                    <small>NF-e ${escRem(r.numero)} · ${escRem(r.app)} · ${r.origem === 'GCS' ? 'emitida pelo GCS' : 'emitida pelo Omie'} · CFOP ${escRem(r.cfop)}</small>
                </div>
                <div class="fis-nota-valor">
                    <span>${aberta ? 'Falta retornar' : 'Valor da remessa'}</span>
                    <b>${dinheiro(aberta ? r.valor_pendente : r.valor)}</b>
                </div>
            </div>

            ${resumoDocumentoFis(r, [
                ['Emissão', dataRem(r.emissao)],
                ['Prazo de retorno', r.prazo ? `${dataRem(r.prazo)}${aberta && quandoRemessa(r) ? ` <small>${quandoRemessa(r)}</small>` : ''}` : 'sem prazo'],
                ['Origem do prazo', `${escRem(origemPrazo)}${r.prazo_alterado_por ? ` <small>por ${escRem(r.prazo_alterado_por)}</small>` : ''}`],
                [r.destinatario_documento?.length > 11 ? 'CNPJ' : 'CPF/CNPJ', docDest],
                ['Orçamento', escRem(orcRem(r) || '—')]
            ])}

            <div class="fis-secao rem-progresso">
                <div class="fis-secao-topo"><b>Retornado</b>
                    <small>${dinheiro(r.valor_retornado)} de ${dinheiro(r.valor)} (${pctRetornado}%)</small></div>
                <div class="rem-barra"><span style="width: ${pctRetornado}%"></span></div>
            </div>

            ${r.chave ? `<div class="fis-chave">Chave <code>${escRem(r.chave)}</code></div>` : ''}

            ${r.baixa_em ? `
                <div class="fis-alerta rem-baixa">
                    <b>Baixada</b> em ${dataHoraFis(r.baixa_em)} por ${escRem(r.baixa_por)}: ${escRem(BAIXAS_REMESSA[r.baixa_tipo] || r.baixa_tipo)}
                    ${r.baixa_documento ? ` · nota ${escRem(r.baixa_documento)}` : ''}${r.baixa_motivo ? `<br><small>${escRem(r.baixa_motivo)}</small>` : ''}
                </div>` : ''}

            <div class="fis-secao">
                <div class="fis-secao-topo"><b>Itens</b> <span class="fis-contador">${itens.length}</span></div>
                <div class="fis-tabela-rolagem">
                    <table class="fis-tabela">
                        <thead><tr><th>#</th><th>Descrição</th><th class="fis-num">Qtd</th><th class="fis-num">Valor</th></tr></thead>
                        <tbody>${itens.map(i => `<tr><td class="fis-num">${escRem(i.n_item)}</td>
                            <td class="fis-descricao">${escRem(i.descricao)}${i.codigo ? `<small>Cód. ${escRem(i.codigo)}</small>` : ''}</td>
                            <td class="fis-num">${qtdEst(i.quantidade)} ${escRem(i.unidade || '')}</td><td class="fis-num">${i.valor != null ? dinheiro(i.valor) : ''}</td></tr>`).join('')}</tbody>
                    </table>
                </div>
            </div>

            <div class="fis-secao">
                <div class="fis-secao-topo"><b>Notas de retorno</b> <span class="fis-contador">${retornos.length}</span>
                    <small>ligadas sozinhas quando a nota referencia a chave desta remessa</small></div>
                ${retornos.length ? `
                <div class="fis-tabela-rolagem">
                    <table class="fis-tabela">
                        <thead><tr><th>Data</th><th>Nota</th><th>Emitente</th><th class="fis-num">Valor</th><th></th></tr></thead>
                        <tbody>${retornos.map(x => `
                        <tr><td>${dataRem(x.data)}</td><td><b>${escRem(x.numero)}</b></td><td>${escRem(x.emitente)}</td>
                            <td class="fis-num">${dinheiro(x.valor)}</td>
                            <td class="fis-num">${x.documento_id ? `<button type="button" class="fis-mini" onclick="abrirDocumentoFiscal('${escRem(x.documento_id)}')">Abrir</button>` : ''}</td></tr>`).join('')}</tbody>
                    </table>
                </div>`
                : '<div class="rem-vazio">Nenhuma nota de retorno ainda.</div>'}
            </div>

            <div class="fis-secao">
                <div class="fis-secao-topo"><b>Controle</b>${editavel ? '' : ' <small>só adm, diretoria e financeiro alteram</small>'}</div>
                <div class="fis-grade">
                    ${campoFis(`Prazo de retorno${r.tipo === 'COMODATO' ? ' <small>(fim do contrato)</small>' : ' <small>(prorrogação)</small>'}`,
                        `<input class="fis-input" type="date" name="prazo" value="${escRem(r.prazo ? String(r.prazo).slice(0, 10) : '')}" ${editavel ? '' : 'disabled'}>`)}
                    ${campoFis('Orçamento / departamento', `<input class="fis-input" name="orcamento" value="${escRem(orcRem(r))}" maxlength="60" placeholder="ORC_..." ${editavel ? '' : 'disabled'}>`)}
                </div>
                ${campoFis('Observação', `<textarea class="fis-input" name="observacao" rows="2" maxlength="1000" ${editavel ? '' : 'disabled'}>${escRem(r.observacao || '')}</textarea>`)}
            </div>
        </div>`
    const botoes = []
    if (r.origem === 'GCS' && r.documento_id) botoes.push({ texto: 'Abrir a nota', img: 'pesquisar', funcao: `abrirDocumentoFiscal('${escRem(r.documento_id)}')` })
    if (editavel) {
        botoes.push({ texto: 'Salvar', img: 'salvo', funcao: `salvarRemessaRetorno('${escRem(r.id)}', this)` })
        if (aberta && r.chave) botoes.push({ texto: 'NF-e de entrada do retorno', img: 'baixar', funcao: `emitirEntradaRetornoRemessa('${escRem(r.id)}')` })
        if (!r.baixa_em && !r.cancelada && r.situacao !== 'RETORNADA') botoes.push({ texto: 'Dar baixa', img: 'concluido', funcao: `baixarRemessaRetorno('${escRem(r.id)}')` })
        if (r.baixa_em) botoes.push({ texto: 'Desfazer baixa', img: 'cancel', funcao: `desfazerBaixaRemessaRetorno('${escRem(r.id)}')` })
    }
    popup({
        titulo: `Remessa ${r.app} ${r.numero}`,
        elemento,
        botoes,
        conteudoRodape: typeof rodapeOrcamento === 'function' ? rodapeOrcamento(orcRem(r) || null, r.destinatario_nome) : ''
    })
}

async function salvarRemessaRetorno(id, botao) {
    const painel = document.querySelector(`[data-remessa="${CSS.escape(id)}"]`)
    if (!painel) return
    const v = n => painel.querySelector(`[name="${n}"]`)?.value?.trim() || ''
    try {
        overlayAguarde()
        await apiFiscal('remessas/salvar', { id, prazo: v('prazo') || null, orcamento: v('orcamento'), observacao: v('observacao') })
        removerOverlay()
        removerPopup(botao?.closest?.('.popup')?.id || null)
        await carregarRemessas()
        popup({ mensagem: 'Remessa salva.', tempo: 3 })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: escRem(mensagemErroEst(err)) })
    }
}

function baixarRemessaRetorno(id) {
    const chave = crypto.randomUUID()
    const idPopup = popup({
        titulo: 'Dar baixa na remessa', modal: true,
        elemento: `
            <div class="fis-painel rem-form-baixa" data-baixa="${chave}">
                <p>Use a baixa só quando <b>não houver nota de retorno</b>: a nota do destinatário que referencia a remessa se liga sozinha.</p>
                ${campoFis('Como foi resolvida', `<select class="fis-input" name="tipo">${opcoesFis(Object.entries(BAIXAS_REMESSA), 'RETORNOU_SEM_NOTA')}</select>`)}
                ${campoFis('Nº da nota <small>(de venda, se virou venda)</small>', '<input class="fis-input" name="documento" maxlength="60">')}
                ${campoFis('Motivo / detalhes', '<textarea class="fis-input" name="motivo" rows="3" maxlength="1000"></textarea>')}
            </div>`,
        botoes: [
            { texto: 'Cancelar', img: 'cancel', fechar: true },
            { texto: 'Dar baixa', img: 'concluido', funcao: `confirmarBaixaRemessa('${escRem(id)}', '${chave}', this)` }
        ]
    })
    return idPopup
}

async function confirmarBaixaRemessa(id, chave, botao) {
    const form = document.querySelector(`[data-baixa="${chave}"]`)
    const v = n => form?.querySelector(`[name="${n}"]`)?.value?.trim() || ''
    try {
        overlayAguarde()
        await apiFiscal('remessas/baixar', { id, tipo: v('tipo'), documento: v('documento'), motivo: v('motivo') })
        removerOverlay()
        document.querySelectorAll('.popup').forEach(p => { if (p.querySelector(`[data-baixa="${chave}"], [data-remessa="${CSS.escape(id)}"]`)) removerPopup(p.id) })
        await carregarRemessas()
        popup({ mensagem: 'Remessa baixada.', tempo: 3 })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: escRem(mensagemErroEst(err)) })
    }
}

async function desfazerBaixaRemessaRetorno(id) {
    if (!await confirmarPopup({ titulo: 'Desfazer baixa', mensagem: 'A remessa volta a ficar pendente e a gerar lembretes. Continuar?', textoConfirmar: 'Desfazer' })) return
    try {
        overlayAguarde()
        await apiFiscal('remessas/desfazer-baixa', { id })
        removerOverlay()
        document.querySelectorAll('.popup').forEach(p => { if (p.querySelector(`[data-remessa="${CSS.escape(id)}"]`)) removerPopup(p.id) })
        await carregarRemessas()
    } catch (err) {
        removerOverlay()
        popup({ mensagem: escRem(mensagemErroEst(err)) })
    }
}

// NF-e de entrada própria do retorno (destinatário sem IE, que não emite nota): operação ENTRADA_RETORNO_*,
// a remessa referenciada e os itens dela. O retorno se liga à remessa sozinho quando a nota é autorizada.
async function emitirEntradaRetornoRemessa(id) {
    const r = await buscarRemessa(id)
    if (!r) return
    const itens = (Array.isArray(r.itens) ? r.itens : []).map(i => {
        const q = Number(i.quantidade) || 1
        return { codigo: i.codigo, descricao: i.descricao, ncm: i.ncm, unidade: i.unidade || 'UN', quantidade: q, valor_unitario: Math.round((Number(i.valor) || 0) / q * 10000) / 10000 }
    })
    document.querySelectorAll('.popup').forEach(p => { if (p.querySelector(`[data-remessa="${CSS.escape(id)}"]`)) removerPopup(p.id) })
    await formularioEmissaoNFe({
        app: r.app,
        operacao_id: `${r.app}_ENTRADA_RETORNO_${r.tipo}`,
        destinatario: { documento: r.destinatario_documento, nome: r.destinatario_nome, uf: r.destinatario_uf },
        itens,
        opcoes: {
            referenciadas: [r.chave],
            informacoes_complementares: `Retorno da NF-e ${r.numero} de ${dataRem(r.emissao)} (${(TIPOS_REMESSA[r.tipo]?.texto || '').toLowerCase()}).`
        }
    })
    // Completa o destinatário pelo cadastro e pelas notas anteriores (mesmo caminho de digitar o CPF/CNPJ).
    const doc = document.querySelector('[data-form-nfe] [name="d_documento"]')
    if (doc && typeof buscarParticipanteFis === 'function') buscarParticipanteFis(doc)
}
