// Atualização automática do GCS: versão nova entra sozinha quando não há nada a perder, e a pessoa volta ao lugar.
//
// 1. index.html (verificarVersao) descobre a versão e chama AtualizacaoGCS.avisar().
// 2. Só recarrega em momento seguro (motivoParaEsperar devolve null). Na dúvida, espera.
// 3. Guarda o lugar no sessionStorage (só desta aba) e, depois de recarregar, reabre a mesma tela com filtros, ordem,
//    página e rolagem. Nada digitado num formulário é reproduzido: com algo digitado, simplesmente não atualiza.
// 4. Criar Orçamento: reabre o mesmo rascunho (central_gcs.js), se tudo o que foi digitado já está nele.
// 5. Quem nunca para: atualiza ao trocar de tela pelo menu; sem chance por 8 h (ou versão urgente), aparece o aviso.
//
// Carregado por ÚLTIMO no index.html: embrulha funções globais das telas (as chamadas pelo nome passam por aqui).
// Tela nova com lista: incluir em TELAS para atualizar parada; fora dela, só atualiza na troca de tela.
const AtualizacaoGCS = (() => {
    const CHAVE = 'gcs_volta'
    const CHAVE_TENTATIVAS = 'gcs_versao_tentativas'
    const PARADO_MS = 2 * 60 * 1000          // aba visível: tempo sem uso
    const SEGUNDO_PLANO_MS = 60 * 1000       // aba escondida
    const REDE_QUIETA_MS = 15 * 1000         // depois da última resposta do servidor
    const AVISO_MS = 8 * 60 * 60 * 1000
    const NOVA_TENTATIVA_MS = 5 * 60 * 1000
    const VALIDADE_VOLTA_MS = 10 * 60 * 1000
    const RASCUNHO_GRAVOU_MS = 3000

    // estado: () => [objeto, chaves] guardadas e devolvidas antes de abrir. selecao: marcadas que se perderiam.
    // parada: condição extra para atualizar sem trocar de tela. depois: ajuste final, com o estado guardado.
    const TELAS = {
        telaInicialGCS: {},
        telaOrcamentos: { estado: () => [estadoTelaOrcamentos, ['painel']], selecao: () => selecaoOrcamentos },
        telaPedidosOrc: { estado: () => [estAcompOrc('pedidos'), ['ano', 'painel']], selecao: () => estAcompOrc('pedidos').selecao },
        telaRequisicoesOrc: { estado: () => [estAcompOrc('requisicoes'), ['ano', 'painel']], selecao: () => estAcompOrc('requisicoes').selecao },
        telaDashboardOrcamentos: { estado: () => [estadoDashOrc, ['empresa', 'usuario', 'preset', 'inicio', 'fim']] },
        telaOcorrencias: {},
        telaDashboardChamados: { estado: () => [estadoDashChamados, ['empresa', 'preset', 'inicio', 'fim']] },
        telaRelatorio: {}, telaRelatorioCorrecoes: {}, telaRelatorioPecas: {},
        telaClientes: { estado: () => [estadoTelaClientes, ['painel']], selecao: () => selecaoClientes },
        telaContratos: {},
        telaLogistica: { estado: () => [estadoLogistica, ['aba', 'painel']] },
        // vendas, serviços e compras passam todos por telaFluxo(quadro).
        telaFluxo: { estado: () => [estadoFluxo, ['periodo', 'busca', 'empresa', 'soRecorrentes', 'docCompras']] },
        telaNotasEmitidas: { selecao: () => selecaoEmitFis },
        telaRemessasRetorno: { estado: () => [estadoRemessas, ['situacao', 'tipo', 'prazo', 'painel']], selecao: () => estadoRemessas.selecao },
        telaNotasRecebidas: {
            estado: () => [{ get modo() { return modoRecFis }, set modo(v) { modoRecFis = v } }, ['modo']],
            selecao: () => ({ size: selecaoRecFis.size + selecaoItRecFis.size + selecaoCteFis.size })
        },
        telaCreditosIbsCbs: {},
        telaEstoque: { selecao: () => selecaoSaldosEst },
        telaMovimentosEstoque: { selecao: () => selecaoMovEst },
        telaVeiculos: { estado: () => [estadoCombustivel, ['painel']] },
        telaPagamentos: { estado: () => [{ get integracao() { return mostrarIntegracaoPagamentos }, set integracao(v) { mostrarIntegracaoPagamentos = v } }, ['integracao']] },
        telaFaturasFin: { selecao: () => selecaoFin },
        abrirControleFaturamento: { estado: () => [estadoControleFat, ['ano', 'painel']], selecao: () => selecaoControleFat },
        telaContasFin: { estado: () => [filtroContasFin, ['app', 'tipo', 'busca', 'ordem', 'desc']] },
        telaCategoriasFin: { estado: () => [estadoCategoriasFin, ['verExcluidas', 'filtro']] },
        telaCustosDepartamentos: {
            estado: () => [relatorioCustosDep, ['aba']],
            depois: e => e?.aba && e.aba !== 'departamentos' && ABAS_CUSTOS_DEP[e.aba] ? abrirAbaCustosDep(e.aba) : null
        },
        telaPIT: {},
        telaRH: { estado: () => [estadoRH, ['visao', 'busca', 'situacao', 'mostrarDesligados']], parada: () => estadoRH.visao !== 'ficha' },
        telaComposicoes: {},
        daily: { selecao: () => selecaoHU },
        telaUsoSistema: { selecao: () => selecaoUso },
        telaCriarOrcamento: { rascunho: true },
        telaCriarOrcamentoLocacao: { rascunho: true }
    }
    // Reconhecidas, mas com edição na própria tela: atualizam só na troca pelo menu.
    const SO_NA_TROCA = ['telaPlanosDiarios', 'telaCadastros', 'telaConfigFiscal', 'telaLocaisEstoque', 'telaInventarios', 'telaUsoConsumoEstoque',
        'telaAgenda', 'telaColaboradores', 'telaRastreioFrota', 'telaDivisaoCombustivel', 'telaConciliacaoFin', 'telaFluxoCaixa', 'telaLotesSalarios',
        'telaLotesAlimentacao', 'telaLotesTransporte', 'telaCentralAcessos']
    // Itens do menu que abrem uma das telas acima por outro nome.
    const APELIDOS = ['telaFluxoItensVendas', 'telaFluxoServicos', 'telaFluxoCompras', 'telaFluxoVendas', 'telaNotasNFe', 'telaNotasNFSe', 'telaFaturasPagar', 'telaFaturasReceber']
    const telasDoMenu = new Set([...Object.keys(TELAS).filter(n => !TELAS[n].rascunho), ...SO_NA_TROCA, ...APELIDOS])

    let pendente = null                 // { versao, desde }
    let ultimaInteracao = Date.now(), ultimaAcao = 0, escondidaDesde = document.visibilityState === 'hidden' ? Date.now() : 0
    let emRede = 0, ultimaRede = 0, abrindo = 0, recarregando = false, proximaTentativa = 0
    let telaAtual = null, raiz = null, sequencia = 0, profundidade = 0, esperandoRaiz = 0
    let tabelasDaVolta = null
    const editados = new Map()          // campo mexido pela pessoa -> quando

    const elTela = () => document.querySelector('.layout > .tela')
    const ler = fn => { try { return fn() } catch { return undefined } }
    const copia = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v))
    const visivel = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
    // Funções de topo dos outros arquivos: existem em window e as chamadas pelo nome usam a versão embrulhada.
    function embrulhar(nome, criar) {
        const original = window[nome]
        if (typeof original === 'function') window[nome] = criar(original)
    }

    // ---------------------------------------------------------------- o que a pessoa está fazendo

    for (const evento of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input', 'change', 'drop'])
        window.addEventListener(evento, e => {
            if (!e.isTrusted) return
            ultimaInteracao = Date.now()
            if (evento !== 'pointermove') ultimaAcao = ultimaInteracao   // mexer o mouse é usar, mas não é fazer algo
        }, { passive: true, capture: true })

    document.addEventListener('visibilitychange', () => {
        escondidaDesde = document.visibilityState === 'hidden' ? Date.now() : 0
    })

    // Pesquisa e filtro não são trabalho a perder: voltam com a tela.
    const CAMPOS_DE_FILTRO = 'thead *, thead, input[type="search"], .cab-balao *, .pesquisas-ocorrencias *, .fluxo-controles *, [onchange*="confirmarPesquisa("], [onkeydown*="confirmarPesquisa("]'
    for (const evento of ['input', 'change'])
        document.addEventListener(evento, e => {
            const el = e.target
            if (!e.isTrusted || !(el instanceof Element) || el.matches(CAMPOS_DE_FILTRO)) return
            editados.set(el, Date.now())
        }, true)

    // Campo mexido que ainda está na tela.
    function haEdicao() {
        for (const el of editados.keys()) {
            if (!el.isConnected) { editados.delete(el); continue }
            if (el.matches('[type="checkbox"], [type="radio"]') && el.checked === el.defaultChecked) continue
            return true
        }
        return false
    }

    // Requisições em andamento (todas as telas usam fetch; carregado depois do sessao.js, conta também as repetições dele).
    const fetchAnterior = window.fetch
    window.fetch = async function (...args) {
        const daVersao = String(args[0]?.url || args[0]).includes('versao.json')
        if (daVersao) return fetchAnterior.apply(this, args)
        emRede++
        try { return await fetchAnterior.apply(this, args) }
        finally { emRede--; ultimaRede = Date.now() }
    }

    // Elementos soltos no body que não seguram nada (o resto visível, ex.: câmera, tour, chat aberto, segura).
    const SOLTOS_INOFENSIVOS = '.toolbar-top, .layout, script, style, link, noscript, .popup-mensagens, .balao-pilha, .lembrete-combustivel, #botaoChatGCS, #barra-janelas, .topo-saojoao'

    // Vale para qualquer atualização automática, inclusive na troca de tela pelo menu.
    function motivoGeral() {
        if (recarregando) return 'recarregando'
        if (!navigator.onLine) return 'sem internet'
        if (tabelasDaVolta) return 'restaurando'
        if (document.querySelector('.popup')) return 'janela aberta ou minimizada'
        if (document.querySelector('.aguarde')) return 'carregando'
        if (emRede > 0) return 'requisição em andamento'
        for (const el of document.body.children)
            if (!el.matches(SOLTOS_INOFENSIVOS) && visivel(el)) return `algo aberto por cima da tela (${el.id || el.className || el.tagName})`
        if (ler(() => rota?.estado) === 'jogando') return 'jogo'
        if (ler(() => Object.keys(rascunhosEmMemoria).length)) return 'rascunho só na memória'
        if (ler(() => rascunhosAgendados.size)) return 'rascunho sendo enviado'
        return null
    }

    const config = () => telaAtual && TELAS[telaAtual.nome]
    const telaConhecida = () => Boolean(telaAtual && raiz && raiz.isConnected && elTela()?.firstElementChild === raiz)

    function motivoParaEsperar() {
        const geral = motivoGeral()
        if (geral) return geral
        const agora = Date.now()
        if (agora - ultimaRede < REDE_QUIETA_MS) return 'rede acabou de ser usada'
        const parado = agora - ultimaInteracao
        const longe = escondidaDesde && agora - escondidaDesde >= SEGUNDO_PLANO_MS && parado >= SEGUNDO_PLANO_MS
        if (!longe && parado < PARADO_MS) return 'em uso'

        // Tela de login: só segura se alguém digitou algo.
        if (!localStorage.getItem('acesso')) return haEdicao() ? 'campo preenchido' : null

        const c = config()
        if (abrindo || !c || !telaConhecida()) return 'tela sem volta garantida'
        if (c.rascunho) {
            // O rascunho precisa existir nesta aba e já conter o que foi digitado.
            const id = sessionStorage.getItem('idEdicao')
            if (!id || !ler(() => lerTemporarioLocal()[id])) return 'orçamento sem rascunho'
            if (haEdicao()) return 'campo fora do rascunho'
            return null
        }
        if (haEdicao()) return 'campo preenchido'
        if (c.selecao && ler(() => c.selecao()?.size)) return 'itens marcados'
        // Caixa que já veio marcada (interruptor, "buscar técnico") não é seleção; a de marcar linhas é.
        for (const caixa of elTela().querySelectorAll('tbody input[type="checkbox"]:checked'))
            if (caixa.matches('.fin-marcar, .log-sel-nf') || !caixa.defaultChecked) return 'itens marcados'
        if (c.parada && !ler(() => c.parada())) return 'edição na própria tela'
        return null
    }

    // ---------------------------------------------------------------- qual tela está aberta

    // A raiz é o conteúdo que a própria tela pôs. Se outra coisa trocar o conteúdo depois (formulário da fatura,
    // conciliação de uma conta...), a tela deixa de ser conhecida e a atualização espera.
    function acompanharTela() {
        const el = elTela()
        if (!el) return
        new MutationObserver(() => {
            if (!esperandoRaiz || !el.firstElementChild) return
            raiz = el.firstElementChild
            esperandoRaiz = 0
        }).observe(el, { childList: true })
    }

    function acompanharAbertura(nome) {
        embrulhar(nome, original => function (...args) {
            if (profundidade) return original.apply(this, args)
            const minha = ++sequencia
            telaAtual = { nome, args: ler(() => copia(args)) ?? [] }
            raiz = null
            esperandoRaiz = minha
            abrindo++
            profundidade++
            const terminar = () => {
                abrindo--
                // Tela que reaproveitou o conteúdo (não trocou nada): a raiz é a que está lá.
                if (esperandoRaiz === minha) { raiz = elTela()?.firstElementChild || null; esperandoRaiz = 0 }
            }
            let retorno
            try { retorno = original.apply(this, args) }
            catch (e) { terminar(); throw e }
            finally { profundidade-- }
            if (!retorno || typeof retorno.then !== 'function') { terminar(); return retorno }
            return retorno.then(v => { terminar(); return v }, e => { terminar(); throw e })
        })
    }

    // ---------------------------------------------------------------- guardar o lugar

    const acessoDaTela = nome => {
        const procurar = lista => { for (const i of lista || []) { if (i.funcao === nome) return i; const f = procurar(i.sub); if (f) return f } }
        return procurar(ler(() => esquemaBotoes.inicial))
    }

    // Caminho do elemento pela posição: só vale se a tela for remontada igual; se não for, a rolagem é ignorada.
    function caminho(el, base) {
        const partes = []
        for (let e = el; e && e !== base; e = e.parentElement) partes.unshift([...e.parentElement.children].indexOf(e))
        return partes
    }
    const peloCaminho = (partes, base) => partes.reduce((e, i) => e?.children[i], base)

    function rolagens() {
        const base = elTela()
        return [base, ...base.querySelectorAll('*')]
            .filter(e => e.scrollTop > 0 || e.scrollLeft > 0).slice(0, 20)
            .map(e => ({ caminho: caminho(e, base), tag: e.tagName, topo: e.scrollTop, lado: e.scrollLeft }))
    }

    function tabelasAbertas() {
        const r = {}
        for (const [pag, c] of Object.entries(ler(() => controles) || {})) {
            const corpo = c?.body && document.getElementById(c.body)
            if (!corpo || !elTela().contains(corpo)) continue
            r[pag] = copia({ base: typeof c.base === 'string' ? c.base : null, filtros: c.filtros, filtrosMeta: c.filtrosMeta, fixos: c.filtrosFixos ?? null, ordenar: c.ordenar, pagina: c.pagina || 1 })
        }
        return r
    }

    // Campos de pesquisa fora do cabeçalho da tabela (ex.: Reembolsos): o filtro volta pela tabela; aqui, o texto visível.
    const chaveCampo = el => `${el.getAttribute('onchange') || ''}|${el.getAttribute('onkeydown') || ''}`
    const camposSoltos = () => [...elTela().querySelectorAll('[onchange*="confirmarPesquisa("], [onkeydown*="confirmarPesquisa("]')].filter(e => !e.closest('thead'))

    function fotografar() {
        if (!telaConhecida() || !config()) return null
        const c = config()
        const par = c.estado && ler(() => c.estado())
        const menu = document.querySelector('.side-menu')
        return {
            tela: telaAtual,
            estado: par ? copia(Object.fromEntries(par[1].map(k => [k, par[0][k]]))) : null,
            tabelas: tabelasAbertas(),
            campos: camposSoltos().map(e => [chaveCampo(e), e.value ?? e.textContent]).filter(([, v]) => v),
            rolagem: rolagens(),
            menu: menu ? menu.classList.contains('active') : null
        }
    }

    function guardar(foto) {
        const usuario = ler(() => JSON.parse(localStorage.getItem('acesso')).usuario)
        try {
            if (foto && usuario) sessionStorage.setItem(CHAVE, JSON.stringify({ usuario, em: Date.now(), ...foto }))
            else sessionStorage.removeItem(CHAVE)
            return true
        } catch { return false }
    }

    // ---------------------------------------------------------------- recarregar

    // Baixa o index.html novo e só segue se ele já for o da versão anunciada: o site pode entregar o antigo por
    // alguns minutos depois de publicar, e recarregar nele viraria um ciclo.
    async function versaoChegou(versao) {
        const controle = new AbortController()
        const limite = setTimeout(() => controle.abort(), 2500)
        try {
            const r = await fetchAnterior(location.href.split('#')[0], { cache: 'reload', signal: controle.signal })
            return r.ok && (await r.text()).includes(`const versaoAtual = '${versao}'`)
        } catch { return false } finally { clearTimeout(limite) }
    }

    function tentativas(versao) {
        const t = ler(() => JSON.parse(sessionStorage.getItem(CHAVE_TENTATIVAS))) || {}
        return t.versao === versao ? t.n : 0
    }

    // conferir: devolve o motivo para desistir, olhado de novo depois da espera da rede. Retorna false se não recarregou.
    async function recarregar(foto, conferir) {
        const alvo = pendente
        if (!alvo || Date.now() < proximaTentativa || tentativas(alvo.versao) >= 2) return false
        if (!await versaoChegou(alvo.versao)) { proximaTentativa = Date.now() + NOVA_TENTATIVA_MS; return false }
        if (conferir()) return false
        const dados = foto()
        if (!guardar(dados)) { proximaTentativa = Date.now() + NOVA_TENTATIVA_MS; return false }
        try { sessionStorage.setItem(CHAVE_TENTATIVAS, JSON.stringify({ versao: alvo.versao, n: tentativas(alvo.versao) + 1 })) } catch { return false }
        recarregando = true
        location.reload()
        return true
    }

    let conferindo = false
    async function conferir() {
        if (!pendente || conferindo || recarregando) return
        conferindo = true
        try {
            if (!motivoParaEsperar()) await recarregar(fotografar, motivoParaEsperar)
            else if (Date.now() - pendente.desde >= AVISO_MS) mostrarAvisoVersao()
            // Versão que não entrou sozinha em duas tentativas: deixa com a pessoa.
            if (!recarregando && tentativas(pendente.versao) >= 2) mostrarAvisoVersao()
        } finally { conferindo = false }
    }

    function avisar(versao, urgente = false) {
        if (pendente?.versao !== versao) pendente = { versao, desde: pendente?.desde || Date.now() }
        if (urgente) mostrarAvisoVersao()
        conferir()
    }

    // "Atualizar agora" do aviso: decisão da pessoa, volta ao lugar se a tela for conhecida.
    function guardarLugar() { guardar(ler(fotografar) || null) }

    // ---------------------------------------------------------------- voltar ao lugar

    function lerVolta() {
        const v = ler(() => JSON.parse(sessionStorage.getItem(CHAVE)))
        // Uma tentativa só: se abrir a tela der erro, a próxima carga começa na inicial.
        sessionStorage.removeItem(CHAVE)
        const usuario = ler(() => JSON.parse(localStorage.getItem('acesso')).usuario)
        if (!v || v.usuario !== usuario || Date.now() - v.em > VALIDADE_VOLTA_MS || !v.tela?.nome) return null
        const nome = v.tela.nome
        if ((!TELAS[nome] && !telasDoMenu.has(nome)) || typeof window[nome] !== 'function') return null
        const item = acessoDaTela(nome)
        if (item?.acesso && !pode(item.acesso)) return null
        if (item?.soAdm && acesso?.permissao !== 'adm') return null
        return nome === 'telaInicialGCS' ? null : v
    }

    // Na primeira carga da tabela, antes de consultar: assim não aparece a lista sem filtro por um instante.
    function devolverTabela(pag) {
        const t = tabelasDaVolta?.[pag]
        const c = ler(() => controles)?.[pag]
        if (!t || !c || !document.getElementById(c.body)) return
        delete tabelasDaVolta[pag]
        if (typeof c.base === 'string' && t.base !== c.base) return
        if (t.filtros) c.filtros = t.filtros; else delete c.filtros
        if (t.filtrosMeta) c.filtrosMeta = t.filtrosMeta; else delete c.filtrosMeta
        if (t.ordenar) c.ordenar = t.ordenar
        // Recorte da tela diferente (ex.: indicador da bandeja): a página guardada não faria sentido.
        c.pagina = JSON.stringify(c.filtrosFixos ?? null) === JSON.stringify(t.fixos) ? t.pagina : 1
        // Campos já desenhados vazios: o funil redesenha com o filtro.
        if (c.filtros && typeof desenharFiltroCab === 'function')
            for (const chave of Object.keys(c.filtros)) {
                const th = document.getElementById(c.body).closest('table')?.querySelector(`thead th[data-cab-chave="${CSS.escape(chave)}"]`)
                if (th) delete th.dataset.cabOp   // sem isto, a mesma opção só muda o destaque e o texto fica vazio
                ler(() => desenharFiltroCab(pag, chave))
            }
        return true
    }

    const esperar = ms => new Promise(r => setTimeout(r, ms))

    async function devolverRolagem(lista, inicio) {
        // A tela ainda está enchendo: insiste por uns segundos e para assim que a pessoa mexer.
        for (let i = 0; i < 25 && lista.length && ultimaAcao <= inicio; i++) {
            lista = lista.filter(r => {
                const el = peloCaminho(r.caminho, elTela())
                if (!el || el.tagName !== r.tag) return i < 24
                el.scrollTop = r.topo
                el.scrollLeft = r.lado
                return Math.abs(el.scrollTop - r.topo) > 2 || Math.abs(el.scrollLeft - r.lado) > 2
            })
            if (lista.length) await esperar(200)
        }
    }

    async function voltar(v) {
        const c = TELAS[v.tela.nome] || {}
        const inicio = Date.now()
        const mexeu = () => ultimaAcao > inicio
        tabelasDaVolta = v.tabelas || {}
        const perguntaPrecos = window.manterPrecos
        try {
            const par = c.estado && v.estado && ler(() => c.estado())
            if (par) for (const k of par[1]) if (k in v.estado) par[0][k] = v.estado[k]
            if (c.rascunho) {
                const id = sessionStorage.getItem('idEdicao')
                if (!id || !ler(() => lerTemporarioLocal()[id])) return
                // Já respondida antes de atualizar: o rascunho traz os preços como estavam.
                window.manterPrecos = () => manterPrecosAntigos('S')
            }
            const abertura = window[v.tela.nome](...(v.tela.args || []))
            // Quem já clicou em outra coisa manda: não insiste nos detalhes.
            await Promise.race([abertura, esperar(30000)])
            if (mexeu()) return
            if (c.depois) await c.depois(v.estado)
            for (const [chave, valor] of v.campos || []) {
                const el = camposSoltos().find(e => chaveCampo(e) === chave)
                if (el) 'value' in el ? el.value = valor : el.textContent = valor
            }
            const menu = document.querySelector('.side-menu')
            if (menu && v.menu !== null && v.menu !== undefined) {
                menu.classList.toggle('active', v.menu)
                elTela()?.classList.toggle('active', v.menu)
            }
            await devolverRolagem(v.rolagem || [], inicio)
        } catch (e) {
            console.error('[ATUALIZAÇÃO] voltar ao lugar', e)
        } finally {
            window.manterPrecos = perguntaPrecos
            tabelasDaVolta = null
        }
    }

    // ---------------------------------------------------------------- ligações

    for (const nome of [...Object.keys(TELAS), ...SO_NA_TROCA]) acompanharAbertura(nome)
    acompanharTela()

    // Primeira tela depois de entrar: volta ao lugar guardado.
    let primeiraAbertura = true
    embrulhar('telaInicialGCS', original => async function (...args) {
        const r = await original.apply(this, args)
        if (primeiraAbertura) {
            primeiraAbertura = false
            const v = ler(lerVolta)
            if (v) setTimeout(() => voltar(v))
        }
        return r
    })

    embrulhar('paginacao', original => async function (pag) {
        if (pag === undefined && tabelasDaVolta) for (const p of Object.keys(tabelasDaVolta)) devolverTabela(p)
        const devolvida = pag !== undefined && devolverTabela(pag)
        const r = await original.call(this, pag)
        // A lista encolheu enquanto atualizava: página que não existe mais volta para a primeira.
        const c = devolvida && controles[pag]
        if (c && c.pagina > 1 && c.pagina > (Number(c.total) || 1)) {
            c.pagina = 1
            return original.call(this, pag)
        }
        return r
    })

    embrulhar('baseOrcamento', original => function (orcamento, ...resto) {
        const r = original.call(this, orcamento, ...resto)
        // Só o campo que provocou esta gravação conta como guardado; um mexido antes, que não gravou, continua segurando.
        if (orcamento) for (const [el, quando] of editados) if (Date.now() - quando <= RASCUNHO_GRAVOU_MS) editados.delete(el)
        return r
    })

    // Troca de tela pelo menu: a tela atual vai sair de qualquer jeito, então só importa o que sobreviveria a ela.
    embrulhar('acaoMenu', original => async function (id, funcao, temFilhos) {
        if (pendente && funcao && telasDoMenu.has(funcao) && typeof window[funcao] === 'function' && !abrindo && !motivoGeral()) {
            const clique = ultimaAcao
            const destino = () => ({ tela: { nome: funcao, args: [] } })
            const foi = await recarregar(destino, () => motivoGeral() || (ultimaAcao > clique + 400 ? 'em uso' : null))
            if (foi) return
        }
        return original.call(this, id, funcao, temFilhos)
    })

    setInterval(conferir, 20 * 1000)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') setTimeout(conferir, SEGUNDO_PLANO_MS + 1000) })

    return {
        avisar, guardarLugar,
        // Diagnóstico (console): por que ainda não atualizou.
        situacao: () => ({ pendente, espera: motivoParaEsperar(), tela: telaAtual?.nome || null, conhecida: telaConhecida() }),
        // Teste local: guarda o lugar e recarrega como numa atualização. No site publicado não faz nada.
        simular: () => {
            if (!/^(localhost|127\.0\.0\.1|)$/.test(location.hostname)) return 'só no local'
            const foto = fotografar()
            if (!foto) return 'tela sem volta garantida'
            guardar(foto)
            location.reload()
        }
    }
})()
