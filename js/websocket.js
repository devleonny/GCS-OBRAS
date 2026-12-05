let socket
let reconnectTimeout = null
let reconectando = false
let priExeGCS = true

// Reconecta rápido nas primeiras tentativas: o servidor só marca offline depois de
// uma carência, então uma queda curta de rede não chega a aparecer para os outros.
const esperasReconexaoWS = [1000, 2000, 5000, 10000, 20000, 30000]
let tentativasReconexaoWS = 0

function agendarReconexaoWS() {
    clearTimeout(reconnectTimeout)
    const espera = esperasReconexaoWS[Math.min(tentativasReconexaoWS, esperasReconexaoWS.length - 1)]
    tentativasReconexaoWS++
    reconnectTimeout = setTimeout(connectWebSocket, espera)
}

function reconectarSeFechadoWS() {
    if (!socket || [WebSocket.CLOSED, WebSocket.CLOSING].includes(socket.readyState)) {
        tentativasReconexaoWS = 0
        clearTimeout(reconnectTimeout)
        connectWebSocket()
    }
}

// Rede voltou ou o PC acordou: não espera o próximo ciclo.
window.addEventListener('online', reconectarSeFechadoWS)

const tabelasPendentesWS = new Set()
const intervaloAtualizacaoWS = 400

let timerAtualizacaoWS = null
let atualizacaoEmExecucaoWS = false
let atualizarTodasWS = false
let toolbarPendenteWS = false

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
        clearTimeout(timerAtualizacaoWS)
        timerAtualizacaoWS = null

        if (tabelasPendentesWS.size)
            atualizarTodasWS = true

        return
    }

    sincronizarRelogioServidor(true).catch(err => console.error('Falha ao sincronizar horário:', err))
    agendarAtualizacaoWS()
    reconectarSeFechadoWS()
})

// Ausência automática: sem interação por TEMPO_AUSENCIA_MS em nenhuma aba, avisa o servidor
// (online -> Ausente); na primeira interação depois disso, volta (Ausente -> online). Quem decide
// é o servidor, que só troca entre esses dois status (gcs/websocket.js, tratarAusencia).
// O horário fica no localStorage para as abas abertas valerem como uma só.
const TEMPO_AUSENCIA_MS = 10 * 60 * 1000
const CHAVE_ATIVIDADE = 'ultimaAtividadeGCS'
let ultimaAtividadeGravada = 0
let ausenciaInformada = false

function ultimaAtividade() {
    let compartilhada = 0
    try { compartilhada = Number(localStorage.getItem(CHAVE_ATIVIDADE)) || 0 } catch {}
    return Math.max(ultimaAtividadeGravada, compartilhada)
}

function informarAusencia(ausente) {
    ausenciaInformada = ausente
    msg({ tipo: 'ausencia', ausente })
}

function registrarAtividade() {
    const agora = Date.now()

    // Gravar a cada movimento do mouse seria excessivo: no máximo a cada 5 s.
    if (agora - ultimaAtividadeGravada > 5000) {
        ultimaAtividadeGravada = agora
        try { localStorage.setItem(CHAVE_ATIVIDADE, String(agora)) } catch {}
    }

    if (ausenciaInformada)
        informarAusencia(false)
}

for (const evento of ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'])
    window.addEventListener(evento, registrarAtividade, { passive: true, capture: true })

setInterval(() => {
    const parado = Date.now() - ultimaAtividade() >= TEMPO_AUSENCIA_MS

    if (parado && !ausenciaInformada)
        informarAusencia(true)
    else if (!parado && ausenciaInformada)
        informarAusencia(false) // houve interação em outra aba
}, 30000)

registrarAtividade()

connectWebSocket()

function connectWebSocket() {
    if (reconectando)
        return

    reconectando = true

    if (socket) {
        try {
            socket.onopen = null
            socket.onmessage = null
            socket.onerror = null
            socket.onclose = null
            socket.close()
        } catch {}
    }

    socket = new WebSocket(`${api}:8443`)

    socket.onopen = async () => {
        reconectando = false
        clearTimeout(reconnectTimeout)

        try {
            // Ao reconectar o servidor volta o status para online; se continuar parado, avisa de novo.
            ausenciaInformada = false
            await sincronizarRelogioServidor()
            msgStatus('Online', 1)
            await comunicacao()
            await validarAcesso()
        } catch (err) {
            console.error('Erro ao iniciar websocket:', err)
            socket.close()
        }
    }

    socket.onerror = () => {
        socket.close()
    }

    socket.onclose = () => {
        reconectando = false
        msgStatus('Servidor offline', 3)

        agendarReconexaoWS()
    }
}

function sessaoExpirada() {
    localStorage.removeItem('acesso')
    location.reload()
    popup({ mensagem: 'Sessão expirada, faça login novamente' })
}

async function validarAcesso(tentouRenovar = false) {
    msgStatus('Validando acesso...')

    // Token de acesso perto de vencer (ou vencido com o PC dormindo): renova antes de validar.
    if (await renovarSessao() === 'expirada')
        return sessaoExpirada()

    const acessoAtual = JSON.parse(localStorage.getItem('acesso'))
    const token = acessoAtual?.token

    if (!token || !acessoAtual) {
        localStorage.removeItem('acesso')
        return await telaLogin()
    }

    let resp
    try {
        resp = await fetch(`${api}/validar-token`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`
            }
        })
    } catch {
        // Falha de rede não é sessão expirada: mantém o login e tenta de novo na reconexão.
        msgStatus('Sem rede para validar o acesso', 3)
        socket?.close()
        return
    }

    if (resp.status === 401 || resp.status === 403) {
        // Última chance antes de deslogar: o token de renovação ainda pode estar válido.
        if (!tentouRenovar) {
            const renovacao = await renovarSessao({ forcar: true, tokenRecusado: token })
            if (renovacao === 'renovado')
                return validarAcesso(true)
            if (['sem-rede', 'erro'].includes(renovacao)) {
                socket?.close()
                return
            }
        }
        return sessaoExpirada()
    }

    try {
        if (!resp.ok)
            throw new Error(`HTTP ${resp.status}`)

        const dados = await resp.json()

        // Mantém o que a validação não devolve (token de renovação, foto, empresa).
        // A página aberta também passa a usar os dados novos (ex.: permissão alterada),
        // senão ações como aprovar pagamento seguiriam com a permissão antiga até recarregar.
        const anterior = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
        acesso = { ...anterior, ...dados, token }
        localStorage.setItem('acesso', JSON.stringify(acesso))
        // Chaves da Central de Acessos mudaram desde o último carregamento: refaz o menu.
        if (JSON.stringify([...(anterior.acessos || [])].sort()) !== JSON.stringify([...(dados.acessos || [])].sort())
            && document.querySelector('.botoesMenu'))
            criarMenus('inicial')

        // O servidor confere o token: o nome sozinho não abre o tempo real (28/11/2026).
        msg({
            tipo: 'validar',
            usuario: dados.usuario,
            token
        })
    } catch (err) {
        // Servidor instável (5xx, resposta inválida): também não desloga.
        msgStatus(`Falha ao validar o acesso: ${err.message}`, 3)
        socket?.close()
    }
}

function msg(dados) {
    if (socket && socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify(dados))
}

function msgStatus(texto, s = 2) {
    const simbolos = {
        1: '🟢🟢🟢',
        2: '🟠🟠🟠',
        3: '🔴🔴🔴'
    }

    console.log(
        `${simbolos[s]} ${texto} ${new Date().toLocaleString()}`
    )
}

function agendarAtualizacaoWS() {
    if (document.visibilityState !== 'visible')
        return

    if (atualizacaoEmExecucaoWS || timerAtualizacaoWS !== null)
        return

    if (
        !tabelasPendentesWS.size &&
        !atualizarTodasWS &&
        !toolbarPendenteWS
    )
        return

    timerAtualizacaoWS = setTimeout(() => {
        timerAtualizacaoWS = null

        executarAtualizacaoWS().catch(err => {
            console.error('Erro na atualização do websocket:', err)
        })
    }, intervaloAtualizacaoWS)
}

function registrarAtualizacaoWS(tabela) {
    if (!tabela)
        return

    tabelasPendentesWS.add(tabela)

    if (document.visibilityState !== 'visible') {
        atualizarTodasWS = true
        return
    }

    agendarAtualizacaoWS()
}

function limparAtualizacoesWS() {
    clearTimeout(timerAtualizacaoWS)
    timerAtualizacaoWS = null

    tabelasPendentesWS.clear()
    atualizarTodasWS = false
    toolbarPendenteWS = false
}

async function executarAtualizacaoWS() {
    if (
        atualizacaoEmExecucaoWS ||
        document.visibilityState !== 'visible'
    )
        return

    const tabelas = new Set(tabelasPendentesWS)
    const atualizarTodas = atualizarTodasWS
    const atualizarToolbar = toolbarPendenteWS

    tabelasPendentesWS.clear()
    atualizarTodasWS = false
    toolbarPendenteWS = false
    atualizacaoEmExecucaoWS = true

    try {
        const tarefas = []

        if (atualizarTodas) {
            tarefas.push(() => paginacao())
        } else {
            const paginas = new Set()

            for (const { pag, base } of Object.values(controles)) {
                if (
                    tabelas.has(base) ||
                    (
                        tabelas.size > 0 &&
                        typeof base === 'string' &&
                        base.includes('vw')
                    )
                )
                    paginas.add(pag)
            }

            for (const pag of paginas)
                tarefas.push(() => paginacao(pag))
        }

        if (tabelas.has('dados_orcamentos'))
            tarefas.push(() => verificarPendencias())

        if (tabelas.has('dados_ocorrencias') || tabelas.has('colaboradores'))
            tarefas.push(() => auxPendencias())

        // Documento do RH salvo (por qualquer pessoa): a tela de documentos aberta recarrega (js/rh.js).
        // rh_*: acesso das pastas e a Ficha (rh_ficha_itens, rh_exames, rh_epis, rh_funcionarios, rh_salarios).
        if ((tabelas.has('documentos') || tabelas.has('clientes') || [...tabelas].some(t => String(t).startsWith('rh_'))) && document.querySelector('.tela-rh2') && typeof carregarRH === 'function')
            tarefas.push(() => carregarRH())

        // Kanban dos fluxos aberto (js/fluxo_kanban.js): recarrega quando muda algo que move os cartões.
        if (document.querySelector('.fluxo-pagina') && typeof carregarFluxo === 'function'
            && (atualizarTodas || ['fluxo_itens', 'pedidos', 'requisicoes', 'notas', 'controle_logistico', 'lista_recebimentos', 'dados_orcamentos', 'dados_ocorrencias', 'fiscal_documentos', 'fiscal_ctes']
                .some(t => tabelas.has(t))
                // Quadro de CT-e: a fatura do frete paga/lançada no Financeiro também move o cartão.
                || (estadoFluxo?.quadro === 'compras_cte' && ['fin_titulos', 'fin_baixas'].some(t => tabelas.has(t)))))
            tarefas.push(() => carregarFluxo())


        // Conciliação bancária aberta (js/conciliacao.js): fatura, pagamento, conta corrente ou empresa mudou em
        // qualquer tela → lista, painel e linha aberta se atualizam sem perder o que está marcado.
        if (document.querySelector('.cc-tela-conciliar') && typeof atualizarAoVivoConc === 'function'
            && (atualizarTodas || ['vw_fin_titulos', 'vw_fin_contas', 'fin_titulos', 'fin_baixas', 'lista_pagamentos'].some(t => tabelas.has(t))))
            tarefas.push(() => atualizarAoVivoConc())

        // Preço salvo/confirmado: o painel "Preços a confirmar" aberto se atualiza (js/precos_vencidos.js).
        if ((tabelas.has('dados_composicoes') || atualizarTodas) && typeof recarregarPrecosVencidos === 'function')
            tarefas.push(() => recarregarPrecosVencidos())

        // Foto da empresa trocada: avatares dos clientes sem foto própria se atualizam (js/clientes.js).
        if ((atualizarTodas || tabelas.has('empresas')) && typeof atualizarFotosEmpresasCliente === 'function')
            tarefas.push(() => atualizarFotosEmpresasCliente())

        if (tabelas.has('colaboradores') || tabelas.has('requisicoes'))
            tarefas.push(() => atualizarColaboradoresWS())

        // Correção salva pode ocupar/liberar técnico: o letreiro de livres acompanha na hora.
        if ((atualizarTodas || tabelas.has('dados_ocorrencias')) && typeof atualizarTecnicosLivres === 'function')
            tarefas.push(() => atualizarTecnicosLivres())
        // Indisponibilidade marcada/removida (fica em clientes): a segunda linha do letreiro acompanha.
        else if (tabelas.has('clientes') && typeof atualizarTecnicosIndisponiveis === 'function')
            tarefas.push(() => atualizarTecnicosIndisponiveis())

        if (tabelas.has('lista_pagamentos'))
            tarefas.push(() => atualizarPainelEsquerdo(), () => verificarPagamentosReprovados())

        if (atualizarToolbar)
            tarefas.push(() => usuariosToolbar())

        for (const tarefa of tarefas) {
            if (!localStorage.getItem('acesso'))
                break

            if (document.visibilityState !== 'visible') {
                for (const tabela of tabelas)
                    tabelasPendentesWS.add(tabela)

                atualizarTodasWS = atualizarTodasWS ||
                    atualizarTodas ||
                    tabelas.size > 0

                toolbarPendenteWS = toolbarPendenteWS ||
                    atualizarToolbar

                break
            }

            try {
                await tarefa()
            } catch (err) {
                console.error('Erro ao atualizar pelo websocket:', err)
            }
        }
    } finally {
        atualizacaoEmExecucaoWS = false
        agendarAtualizacaoWS()
    }
}

async function comunicacao() {
    socket.onmessage = async event => {
        try {
            const data = JSON.parse(event.data)

            if (data.tipo === 'foto_usuario') {
                atualizarFotoUsuario(data)
                return
            }

            const {
                tabela,
                desconectar,
                validado,
                tipo,
                usuario,
                status,
                automatico
            } = data

            if (desconectar) {
                limparAtualizacoesWS()
                localStorage.removeItem('acesso')

                await telaLogin()
                popup({ mensagem: 'Usuário desconectado' })
                return
            }

            if (validado) {
                tentativasReconexaoWS = 0

                try {
                    if (validado === 'Sim') {
                        msgStatus('Acesso sem alterações')

                        if (priExeGCS)
                            await telaInicialGCS()
                    } else {
                        overlayAguarde()
                        msgStatus('Offline', 3)
                        msgStatus('Alteração no acesso recebida...')

                        await telaInicialGCS()

                        const acessoAtual = JSON.parse(
                            localStorage.getItem('acesso')
                        )

                        msg({
                            tipo: 'confirmado',
                            usuario: acessoAtual?.usuario
                        })

                        msgStatus('Tudo certo', 1)
                    }

                    await usuariosToolbar()
                } finally {
                    removerOverlay()
                }
            }

            if (tipo === 'atualizacao') {
                registrarAtualizacaoWS(tabela)
                // Histórico do Orçamento aberto: Liberação e Saldo do topo (js/status.js).
                if (['pedidos', 'requisicoes', 'notas', 'fluxo_itens', 'fiscal_documentos'].includes(tabela) && typeof agendarTopoHistorico === 'function')
                    agendarTopoHistorico()
                return
            }

            // Árvore de Natal (js/natal_arvore.js): presente novo, brinde aberto, sorteio feito/cancelado.
            if (tipo === 'natal') {
                if (typeof avisoArvoreNatal === 'function') avisoArvoreNatal()
                return
            }

            // Prioridade de um fluxo mudou (js/prioridades.js): selos e ordem das listas.
            if (tipo === 'prioridade') {
                if (typeof receberPrioridade === 'function') receberPrioridade()
                return
            }

            // O adm mudou o que este usuário vê/faz (Central de Acessos, js/acessos.js).
            if (tipo === 'acessos_alterados') {
                if (typeof recarregarMeusAcessos === 'function') recarregarMeusAcessos()
                return
            }

            // Pedido/resposta de autorização de departamento de setor (js/autorizacao_departamento.js).
            if (typeof tipo === 'string' && tipo.startsWith('autorizacao_departamento')) {
                if (typeof receberAutorizacaoDepartamento === 'function')
                    receberAutorizacaoDepartamento(data)
                return
            }

            // Notificação nova para este usuário (SCRIPTS/notificacoes.js): atualiza o contador do sino.
            if (tipo === 'notificacao') {
                if (typeof atualizarContadorNotificacoes === 'function' && estadoNotificacoes?.ativo)
                    atualizarContadorNotificacoes()
                return
            }

            if (tipo === 'status') {
                toolbarPendenteWS = true
                agendarAtualizacaoWS()

                // Ausente/online automático atualiza a lista, sem balão para todos a cada ida e volta.
                if (document.visibilityState === 'visible' && !automatico) {
                    balaoNotificacao({
                        imagem: `imagens/${status}.png`,
                        usuario,
                        status,
                        texto: `${usuario} ${status}`
                    })
                }
            }
        } catch (err) {
            console.error('Erro ao processar mensagem do websocket:', err)
        }
    }
}

async function carregarControles() {
    const { permissao } = JSON.parse(
        localStorage.getItem('acesso')
    ) || {}

    cUsuario.style.display = ''

    const modelo = (imagem, funcao, idElemento, extensao = 'png') => {
        return `
            <div class="atalho-cabecalho-gcs" onclick="${funcao}">
                <img src="imagens/${imagem}.${extensao}">
                <div
                    id="${idElemento}"
                    style="display: none;"
                    class="labelQuantidade contador-toolbar-gcs"
                ></div>
            </div>
        `
    }

    const barraStatus = ['<div id="divUsuarios"></div>']

    // Pagamentos reprovados de quem está logado: só aparece se houver algum (verificarPagamentosReprovados).
    if (permissao !== 'cliente')
        barraStatus.push(`
            <div id="atalhoReprovados" style="display: none;">
                ${modelo('pagamento', 'abrirPagamentosReprovados()', 'contadorReprovados')}
            </div>`,
            // Pedidos pendentes de quem está logado (js/promessas_pedido.js): só aparece se houver algum.
            `<div id="atalhoPromessas" style="display: none;" title="Pedidos pendentes sem o pedido do cliente">
                ${modelo('alerta', 'abrirPromessasPedido()', 'contadorPromessas')}
            </div>`)

    if (!['cliente', 'técnico'].includes(permissao)) {
        barraStatus.push(
            modelo('kanban', 'telaPIT()', 'contadorPostIt'),
            modelo('projeto', 'verAprovacoes()', 'contadorPendencias')
        )
    }

    if (pode('sistema.ferramentas_adm'))
        barraStatus.push(modelo('construcao', 'f2()', ''))

    // Painel de pendências de todos os usuários (só adm; js/painel_pendencias.js): só leitura.
    if (pode('sistema.painel_pendencias'))
        barraStatus.push(`<div title="Pendências dos usuários (só ver)">${modelo('pessoas', 'abrirPainelPendencias()', '')}</div>`)

    // Sino das notificações do PWA: último, na ponta direita (js/notificacoes.js).
    barraStatus.push('<div id="sinoNotificacoes"></div>')

    const cabecalhoUsuario = document.querySelector(
        '.cabecalho-usuario'
    )

    if (cabecalhoUsuario) {
        cabecalhoUsuario.innerHTML = barraStatus.join('')

        if (typeof mostrarLembreteComunicadosGCS === 'function')
            mostrarLembreteComunicadosGCS()

        if (typeof iniciarBotaoChatGCS === 'function')
            iniciarBotaoChatGCS()

        if (typeof iniciarSinoNotificacoes === 'function')
            iniciarSinoNotificacoes()
    }

    await Promise.allSettled([
        usuariosToolbar(),
        verificarPendencias(),
        verificarPostIts(),
        verificarPagamentosReprovados(),
        typeof iniciarCobrancaPromessas === 'function' ? iniciarCobrancaPromessas() : null
    ])
}
