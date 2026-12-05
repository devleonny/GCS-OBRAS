const autE = ['adm', 'gerente', 'diretoria']

// Correções que encerram o atendimento: verdes na tela e fora de agenda/atrasados.
// A FATURAR (24/11/2026): lançado sozinho depois da SOLUCIONADA quando o pedido tem saldo; conta como solucionado.
const statusSolucionados = ['SOLUCIONADA', 'SOLUCIONADA - ASSISTÊNCIA TÉCNICA', 'SOLUCIONADA - INFRA', 'FATURADO', 'A FATURAR', 'EM GARANTIA']
// SEM RETORNO DO CLIENTE (01/12/2026): finalizadora, em vermelho, como o CANCELADO.
const statusEncerradosVermelhos = ['CANCELADO', 'SEM RETORNO DO CLIENTE', 'PAGAMENTO DE PARCEIRO REPROVADO']
const statusTerminados = [...statusSolucionados, 'CANCELADO', 'SEM RETORNO DO CLIENTE']
const regrasNaoTerminado = (origem) => statusTerminados.map(value => ({ op: '!=', value, ...(origem ? { origem } : {}) }))

// ultimaCorrecao traz o último status de cada fluxo (array ou texto JSON).
// O chamado segue aberto enquanto algum fluxo não estiver encerrado; sem fluxos conta como aberto.
const temFluxoAberto = (ultimaCorrecao) => {
    let lista = ultimaCorrecao
    if (!Array.isArray(lista)) {
        try { lista = JSON.parse(lista) } catch { lista = [] }
        if (!Array.isArray(lista)) lista = []
    }
    return !lista.length || lista.some(c => !statusTerminados.includes(c?.nome))
}

const formatacaoTipoCorrecao = (tipoCorrecaoNome) => {

    // Status do fluxo de pagamento de parceiro (inclusive o REPROVADO) nunca aparecem para o cliente.
    if (acesso?.permissao == 'cliente' && String(tipoCorrecaoNome || '').includes('PAGAMENTO DE PARCEIRO'))
        return ''

    const estilo = statusSolucionados.includes(tipoCorrecaoNome)
        ? 'fin'
        : statusEncerradosVermelhos.includes(tipoCorrecaoNome)
            ? 'na'
            : 'and'

    const label = `<span class="${estilo}">${tipoCorrecaoNome}</span>`

    return label
}

const padraoCor = (st) => {
    if (statusSolucionados.includes(st))
        return '#3c9f15'
    switch (st) {
        case 'CANCELADO':
        case 'SEM RETORNO DO CLIENTE':
            return '#b12425'
        case 'todos':
            return '#004cff'
        default:
            return '#bd8315'
    }
}

const tabEquipamentos = (equipamentos, idOcorrencia, idCorrecao) => {

    const linhasEquipamentos = Object.values(equipamentos || {})
        .map(e => {
            const { codigo, unidade, serie, descricao, origem, quantidade } = e || {}

            const series = Array.isArray(serie)
                ? serie
                : [serie]

            const tr = `
                <tr>
                    <td>${codigo}</td>
                    <td>
                        <div style="white-space: pre-wrap;">${series.join('\n') || ''}</div>
                    </td>
                    <td>${origem || ''}</td>
                    <td>${quantidade || 0}</td>
                    <td>${unidade || 'UN'}</td>
                    <td>${descricao || ''}</td>
                </tr>`
            return tr
        })
        .join('')

    const btn = idCorrecao
        ? `<button onclick="criarOrcamentoVinculado('${idOcorrencia}', '${idCorrecao}')">Criar um orçamento com esses itens</button>`
        : ''

    const tabela = `
        <div style="${vertical}">
            <div class="topo-tabela">
                <span style="font-size: 1rem; color: white;">Listagem de Peças e/ou Equipamentos</span>
            </div>
            <!-- Altura livre: dentro de cartões e da OS a altura automática das telas espremia a lista. -->
            <div class="div-tabela" data-altura-adaptavel="false" style="max-height: none;">
                <table class="tabela">
                    <thead>
                        ${['Código', 'Nº série', 'Origem', 'Quantidade', 'Unidade', 'Descrição'].map(th => `<th>${th}</th>`).join('')}
                    </thead>
                    <tbody>${linhasEquipamentos}</tbody>
                </table>
            </div>
            <div class="rodape-tabela">
                ${btn}
            </div>
        </div>`

    return linhasEquipamentos
        ? tabela
        : ''
}

async function excluirFoto(idFoto, idOcorrencia, idCorrecao) {

    const ok = await confirmarPopup({ titulo: 'Excluir foto', mensagem: 'Excluir esta foto? Ela sai do registro na hora.', textoConfirmar: 'Excluir' })
    if (!ok) return

    overlayAguarde()

    if (idCorrecao) {
        await deletar(`dados_ocorrencias/${idOcorrencia}/correcoes/${idCorrecao}/fotos/${idFoto}`)

    } else if (idOcorrencia) {
        await deletar(`dados_ocorrencias/${idOcorrencia}/fotos/${idFoto}`)

    }

    const blocoFt = document.getElementById(`bloco-foto-${idFoto}`)
    if (blocoFt)
        blocoFt.remove()

    removerOverlay()

}

// Grade de fotos + câmera nova (js/campos_gcs.js). As fotos novas ficam com data-salvo="não" e sobem ao salvar.
async function blocoAuxiliarFotos(fotos, idOcorrencia, idCorrecao) {
    return blocoFotosHtml({
        fotos,
        funcaoExcluir: idOcorrencia
            ? link => `excluirFoto('${link}', '${idOcorrencia}'${idCorrecao ? `, '${idCorrecao}'` : ''})`
            : null
    })
}

// A grade vazia some pelo CSS (.ce-fotos-grade:empty); ficou para quem ainda chama.
function visibilidadeFotos() { }

function ampliarImagem(img) {

    const elemento = `
        <div style="position: relative; background-color: #d2d2d2;">
            <img style="width: 95%;" src="${img.src}">
        </div>
    `

    popup({ elemento })

}

function confirmarExclusao(idOcorrencia, idCorrecao) {

    const botoes = [
        {
            texto: 'Confirmar',
            img: 'concluido',
            funcao: idCorrecao
                ? `excluirOcorrenciaCorrecao('${idOcorrencia}', '${idCorrecao}')`
                : `excluirOcorrenciaCorrecao('${idOcorrencia}')`
        }
    ]

    popup({ botoes, mensagem: 'Você tem certeza que deseja excluir?' })
}

async function excluirOcorrenciaCorrecao(idOcorrencia, idCorrecao) {

    removerPopup()
    overlayAguarde()

    if (idCorrecao) {
        await deletar(`dados_ocorrencias/${idOcorrencia}/correcoes/${idCorrecao}`)
    } else {
        await deletar(`dados_ocorrencias/${idOcorrencia}`)
    }

    atualizarTecnicosLivresJa()
    removerOverlay()

}

function textoClienteDiferente({ nome } = {}) {
    return escaparAtributo(nome || '')
}

// Cliente trocado no chamado/orçamento principal: os vinculados têm cliente próprio e só mudam se a pessoa
// marcar (gcs /vinculados/trocar-cliente). troca = vinculadosCliente da resposta do /salvar.
function perguntarVinculadosCliente(troca) {
    if (!troca?.lista?.length) return
    const { master, de, para, nomeDe, nomePara, lista } = troca
    const chave = crypto.randomUUID()
    const n = lista.length
    const idPopup = popup({
        titulo: 'Cliente dos vinculados',
        modal: true,
        elemento: `
            <div class="troca-vinculados">
                <p>O cliente do <b>${escaparAtributo(master)}</b> mudou de <b>${escaparAtributo(nomeDe)}</b> para <b>${escaparAtributo(nomePara)}</b>.</p>
                <p>${n === 1 ? 'Há um orçamento vinculado' : `Há ${n} orçamentos vinculados`} com o cliente antigo. Trocar ${n === 1 ? 'nele' : 'neles'} também?</p>
                ${lista.map(v => `
                    <label>
                        <input type="checkbox" value="${escaparAtributo(v.contrato)}" ${v.temNota ? '' : 'checked'}>
                        <b>${escaparAtributo(v.contrato)}</b>
                        ${v.temNota ? '<small>já tem nota emitida para o cliente antigo</small>' : ''}
                    </label>`).join('')}
            </div>`,
        botoes: [
            { id: `nao-${chave}`, texto: 'Não trocar', img: 'cancel', fechar: true },
            { id: `sim-${chave}`, texto: 'Trocar nos marcados' }
        ]
    })
    const botao = document.getElementById(`sim-${chave}`)
    botao?.addEventListener('click', async () => {
        const contratos = [...document.querySelectorAll(`[id="${idPopup}"] .troca-vinculados input:checked`)].map(i => i.value)
        if (!contratos.length) return popup({ mensagem: 'Marque ao menos um orçamento ou escolha <b>Não trocar</b>.' })
        if (botao.dataset.enviando) return
        botao.dataset.enviando = 'S'
        overlayAguarde()
        try {
            const { token } = JSON.parse(localStorage.getItem('acesso')) || {}
            const resposta = await fetch(`${api}/vinculados/trocar-cliente`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ master, de, para, contratos })
            })
            const r = await resposta.json().catch(() => ({}))
            if (!resposta.ok) throw new Error(r.mensagem || 'Não foi possível trocar o cliente dos vinculados.')
            removerPopup(idPopup)
            popup({ mensagem: `Cliente trocado em ${escaparAtributo((r.trocados || []).join(', ') || 'nenhum orçamento')}.`, imagem: 'imagens/concluido.png' })
        } catch (erro) {
            popup({ mensagem: escaparAtributo(erro.message) })
        } finally {
            delete botao.dataset.enviando
            removerOverlay()
        }
    })
}

function carregarCorrecoes(ocorrencia) {

    const modelo = (valor1, valor2) => {

        if (!valor2)
            return ''

        return `
        <div class="correcao-campo">
            <label>${valor1}</label>
            <div>${valor2}</div>
        </div>`
    }

    const { permissao } = acesso || {}
    const { id: idOcorrencia, correcoes, snapshots } = ocorrencia || {}
    const { abas } = snapshots || {}
    // Chamado com vinculados: a pílula do orçamento principal fica laranja na aba.
    const contratoPrincipal = (snapshots?.orcamentos || []).find(o => o.master)?.contrato || null
    // Vinculado com cliente diferente do principal: avisado na aba (vw_dados_ocorrencias).
    const clientesDiferentes = acesso?.permissao === 'cliente' ? {} : Object.fromEntries((ocorrencia?.contratos_vinculados || [])
        .filter(v => v?.cliente_diferente?.nome).map(v => [v.contrato, textoClienteDiferente(v.cliente_diferente)]))
    const divsCorrecoesPorAba = {}

    // Organizado com a última correção primeiro;
    const correcoesOrganizadas = Object.entries(correcoes || {})
        .sort(([, a], [, b]) => toTimestamp(b.data) - toTimestamp(a.data))

    // Abas do fluxo de pagamento de parceiro: registros de aprovação, cancelamento e ajuste
    // usam outro tipo de correção, mas também não podem ser editados ou excluídos.
    const abasParceiro = new Set(correcoesOrganizadas
        .filter(([, c]) => String(c.tipoCorrecaoNome || '').includes('PAGAMENTO DE PARCEIRO'))
        .map(([, c]) => c.aba || 'geral'))

    for (const [idCorrecao, correcao] of correcoesOrganizadas) {

        const {
            aba = 'geral',
            equipamentos,
            data,
            permissao: permissaoCorrecao,
            tecnico,
            descricao = '',
            datas_agendadas,
            datas_agendadas_final,
            turno,
            tipoCorrecao,
            tipoCorrecaoNome,
            usuario,
            autorizacao,
            dtCorrecao,
            dtCorrecaoFinal,
            executor = []
        } = correcao

        const ehPagParceiro = String(tipoCorrecaoNome || '').includes('PAGAMENTO DE PARCEIRO')

        // Cliente não vê nada da aba do pagamento de parceiro (aprovação, reprovação, cancelamento).
        if ((ehPagParceiro || abasParceiro.has(aba)) && permissao == 'cliente')
            continue

        const listaExecutores = Array.isArray(executor)
            ? executor
            : [executor]

        const fluxoParceiro = ehPagParceiro || abasParceiro.has(aba)
        // Cancelado (financeiro ou quem pediu): não há mais o que aprovar nesta aba.
        const parceiroCancelado = Boolean(correcoes?.[`${aba}_cancelamento`])

        const edicao = !fluxoParceiro && (usuario == acesso.usuario || autE.includes(acesso.permissao))
            ? `
                <button onclick="formularioCorrecao('${idOcorrencia}', '${idCorrecao}')">Editar</button>
                <button class="correcao-btn-excluir" onclick="confirmarExclusao('${idOcorrencia}', '${idCorrecao}')">Excluir</button>
            `
            : ''

        const agendamentos = (datas_agendadas || []).reverse()
            .map(data => {
                const [ano, mes, dia] = data ? data.split('-') : ['-', '-', '-']
                return `<span class="riscado">${dia}/${mes}/${ano}</span>`
            })
            .join('')

        const agendamentosFinais = (datas_agendadas_final || []).reverse()
            .map(data => {
                const [ano, mes, dia] = data ? data.split('-') : ['-', '-', '-']
                return `<span class="riscado">${dia}/${mes}/${ano}</span>`
            })
            .join('')

        const imgR = (usuario == acesso.usuario || autE.includes(acesso.permissao))
            ? `<button class="correcao-btn-reagendar" onclick="reagendarCorrecao('${idOcorrencia}', '${idCorrecao}')">Reagendar</button>`
            : ''

        const anexos = Object
            .entries(correcao?.anexos || {})
            .map(([idAnexo, anexo]) => criarAnexoVisual(anexo.nome, anexo.link, `removerAnexo(this, '${idAnexo}', '${idOcorrencia}', '${idCorrecao}')`))
            .join('')

        const imagens = Object.entries(correcao?.fotos || {})
            .map(([link,]) => `<img name="foto" data-salvo="sim" id="${link}" src="${api}/uploads/${link}" class="foto" onclick="ampliarImagem(this, '${link}')">`)
            .join('')

        const imagensExistentes = imagens !== ''
            ? `<div class="fotos" style="display: flex;">${imagens}</div>`
            : '<img src="imagens/img.png" class="correcao-sem-foto" alt="Sem fotos">'

        const labelTipoCorrecao = formatacaoTipoCorrecao(tipoCorrecaoNome)
        // Cor da faixa do cartão: mesma regra da etiqueta do status (formatacaoTipoCorrecao).
        const estiloCorrecao = statusSolucionados.includes(tipoCorrecaoNome)
            ? 'fin'
            : statusEncerradosVermelhos.includes(tipoCorrecaoNome) ? 'na' : 'and'

        // Pagamento de parceiro
        const aprovacaoParceiro = descricao && descricao.includes('🟢 Pagamento aprovado')
        const pagamentoParceiro = tipoCorrecaoNome === 'PAGAMENTO DE PARCEIRO'

        // Os botões do fluxo só aparecem no registro mais recente da aba (snapshot do servidor).
        const idUltimaDaAba = abas?.[aba]?.idCorrecao
        const ultimaDaAba = idUltimaDaAba ? idUltimaDaAba === idCorrecao : true
        const idSolicitacaoParceiro = correcao.solicitacao_id || idCorrecao
        const pill = (texto, acao) => `
                <span
                    class="alerta-piscando"
                    onclick="${acao}"
                    style="padding: 0 1rem;">
                    ${texto}
                </span>
                <br>
                `

        // Reenvio que já tem pagamento: a aprovação é no próprio pagamento (Reembolsos).
        let btnAprovar = ''
        if (pagamentoParceiro && ultimaDaAba && !parceiroCancelado) {
            if (correcao.aguardando === 'diretoria') {
                if (['diretoria', 'adm'].includes(permissao))
                    btnAprovar = pill('Abrir pagamento para aprovar', `abrirDetalhesPagamentos('${idSolicitacaoParceiro}')`)
            } else if (correcao.aguardando === 'gerente_pagamento') {
                if (pode('ocorrencias.aprovar_pag_parceiro'))
                    btnAprovar = pill('Abrir pagamento para aprovar', `abrirDetalhesPagamentos('${idSolicitacaoParceiro}')`)
            } else if (pode('ocorrencias.aprovar_pag_parceiro')) {
                btnAprovar = pill('Aprovar Pagamento', `confirmarAprovarPagamentoPaceiro('${idOcorrencia}', '${idSolicitacaoParceiro}')`)
            }
        }

        // Devolvido para correção: quem pediu (executor) ou adm/gerente/diretoria corrige e reenvia.
        const btnCorrigir = (tipoCorrecaoNome === 'PAGAMENTO DE PARCEIRO REPROVADO' && correcao.devolvida && ultimaDaAba && correcao.lpu_id
            && (listaExecutores.includes(acesso.usuario) || autE.includes(permissao)))
            ? pill('Corrigir e reenviar', `formularioCorrecaoParceiro('${correcao.lpu_id}', '${idSolicitacaoParceiro}')`)
            : ''

        // Registros automáticos do fluxo do parceiro (js/parceiros.js): ajuste de valor, cancelamento,
        // devolução, reprovação, reenvio e aprovações. Só informam; não recebem anexo nem foto.
        const registroAutomaticoParceiro = /_(ajuste_\d+|cancelamento|(?:re)?aprovacao_\d+|reprovacao_\d+|devolucao_\d+|reenvio_\d+)$/.test(idCorrecao)

        // Rodapé só funciona se for != de pagamento de parceiro, aprovação ou registro automático;
        const blocoRodape = (pagamentoParceiro || aprovacaoParceiro || registroAutomaticoParceiro)
            ? ''
            : `
            <div class="correcao-rodape">

                <div class="correcao-acoes">
                    ${edicao}
                    <img
                        src="imagens/anexo.png"
                        class="correcao-anexar"
                        title="Anexar arquivos"
                        onclick="document.getElementById('inputArquivos_${idCorrecao}').click()">
                    <input
                        type="file"
                        id="inputArquivos_${idCorrecao}"
                        multiple
                        style="display:none;"
                        onchange="salvarAnexosCorrecoes(this, '${idOcorrencia}', '${idCorrecao}')">
                </div>

                <div class="correcao-midias">
                    ${imagensExistentes}
                    <div id="anexos" class="local-anexos">
                        ${anexos}
                    </div>
                </div>
            </div>
        `

        // Organização por aba;
        divsCorrecoesPorAba[aba] ??= []

        divsCorrecoesPorAba[aba].push(`
            <div class="detalhes-correcoes-1 correcao-${estiloCorrecao}" data-correcao="${tipoCorrecao}">

                <div class="correcao-topo">
                    ${labelTipoCorrecao}
                    <div class="correcao-autor">
                        <b>${usuario || ''}</b>
                        <span>${data || ''}</span>
                    </div>
                </div>

                <div class="correcao-corpo">

                    ${btnAprovar}
                    ${btnCorrigir}

                    ${pagamentoParceiro ? modelo('Ver LPU Parceiro', `<img src="imagens/cotacao.png" onclick="gerarPdfParceiro('${correcao.lpu_id || idCorrecao}', true)">`) : ''}

                    ${modelo('Código de Autorização', autorizacao)}

                    ${dtCorrecao ? modelo('Data Inicial de Execução', `
                        <div style="${horizontal}; align-items: start; justify-content: start; gap: 1rem;">
                            <div class="agendamentos">
                                <span style="font-weight: bold;">${dtFormatada(dtCorrecao)}</span>
                                ${agendamentos}
                            </div>
                            ${imgR}
                        </div>
                        `) : ''}

                    ${(dtCorrecaoFinal || dtCorrecao) ? modelo('Data Final de Execução', `
                        <div style="${horizontal}; justify-content: start; gap: 1rem;">
                            <span style="font-weight: bold;">${dtFormatada(dtCorrecaoFinal || dtCorrecao)}</span>
                        </div>
                        <div class="agendamentos">${agendamentosFinais}</div>
                        `) : ''}

                    ${modelo('Turno', turno)}

                    ${modelo('Permissão', [].concat(permissaoCorrecao || []).filter(Boolean).join(', '))}

                    ${listaExecutores.length ? modelo('Executores', `<span>${listaExecutores.join(', ')}</span>`) : ''}
                    ${(tecnico && tecnico.length) ? modelo('Técnicos', tecnico.map(t => `<span data-rastreio-usuario="${escaparAtributo(t)}"${/^d{4}-d{2}-d{2}$/.test(dtCorrecao || '') ? ` data-rastreio-de="${dtCorrecao}" data-rastreio-ate="${/^d{4}-d{2}-d{2}$/.test(dtCorrecaoFinal || '') ? dtCorrecaoFinal : dtCorrecao}"` : ''}>${t}</span>`).join(', ')) : ''}
                    ${modelo('Descrição', `<div style="white-space: pre-wrap;">${descricao || ''}</div>`)}
                    ${tipoCorrecao === '4Zmd3' && !permCham.includes(permissao)
                        // Envio do Controle Logístico ligado a esta requisição (js/logistica.js → carregarEnviosRequisicoesLog).
                        ? `<div class="log-envio-req" data-envio-req="${idCorrecao}" data-chamado="${idOcorrencia}"></div>`
                        : ''}
                    ${tabEquipamentos(equipamentos, idOcorrencia, idCorrecao)}
                    
                </div>

                ${blocoRodape}
                
            </div>`
        )
    }

    // Caso vazio, é criado o default Geral;
    if (!Object.keys(divsCorrecoesPorAba).length)
        divsCorrecoesPorAba.geral = []

    const abasExistentes = Object.keys(divsCorrecoesPorAba)
    const abaFiltrada = obterAbaCorrecaoFiltrada(correcoesOrganizadas, abasExistentes)
    const abaInicial = abaFiltrada || (abasExistentes.includes('geral')
        ? 'geral'
        : abasExistentes[0])

    const abasHTML = [...new Set(Object.values(correcoes || {})
        .map(c => {

            const aba = c?.aba || 'geral'
            const st = String(abas?.[aba]?.nome || '')
            if ((st.includes('PAGAMENTO DE PARCEIRO') || abasParceiro.has(aba)) && permissao == 'cliente')
                return ''

            // Fluxos unidos (fim do arquivo): rótulo do orçamento da aba + "+7285" discreto dos que seguem nela.
            const unida = abas?.[aba]?.unida
            const orcsUnidos = (unida?.orcamentos || []).filter(Boolean)
            const tituloUnida = unida
                ? `Fluxo compartilhado${orcsUnidos.length ? `: ${orcsUnidos.join(' + ')}` : ''} (${(unida.unioes || []).map(u => `${u.unido_por} em ${u.unido_em}`).join('; ')}). Clique direito ou toque longo para separar.`
                : ''
            const extras = orcsUnidos.filter(o => o !== abas?.[aba]?.orcamento)
            const rotulo = (abas?.[aba]?.orcamento ? rotuloOrcamentoAba(abas[aba].orcamento, abas[aba].orcamento === contratoPrincipal) : '')
                + (extras.length ? `<span class="aba-unida-extra">+${extras.map(o => escaparAtributo(String(o).replace(/^ORC_/, ''))).join(' +')}</span>` : '')

            return `<div
                id="aba_${idOcorrencia}_${aba}"
                onclick="exibirAba('${idOcorrencia}', '${aba}')"
                data-orcamento="${abas?.[aba]?.orcamento || ''}"
                data-chamado="${idOcorrencia}" data-aba="${aba}" data-orcamentos="${escaparAtributo([abas?.[aba]?.orcamento, ...orcsUnidos].filter(Boolean).join(' '))}" ${unida ? `data-unida="S" title="${escaparAtributo(tituloUnida)}"` : ''}
                class="aba-correcao${aba == abaInicial ? ' ativa' : ''}"><span class="aba-linha-orcamento">${rotulo}${clientesDiferentes[abas?.[aba]?.orcamento] ? `<span class="aba-cliente-diferente" title="Cliente diferente do principal: ${clientesDiferentes[abas[aba].orcamento]}">${clientesDiferentes[abas[aba].orcamento]}</span>` : ''}</span><span class="aba-status-prioridade">${formatacaoTipoCorrecao(st)}${seloPrioridade({ chamado: idOcorrencia, aba })}</span></div>`
        })
    )]

    for (const [aba, lista] of Object.entries(divsCorrecoesPorAba)) {
        const cliente = clientesDiferentes[abas?.[aba]?.orcamento]
        if (cliente) lista.unshift(`<div class="aviso-cliente-diferente">Atenção: o ${escaparAtributo(abas[aba].orcamento)} é de outro cliente: <b>${cliente}</b></div>`)
    }

    const detalhamentos = Object.entries(divsCorrecoesPorAba)
        .map(([aba, corrHTML]) => abaCorrecao({ idOcorrencia, aba, corrHTML, abaInicial }))

    const acumulado = `
        
        <div class="toolbar-correcao">
            <span class="botao-trilho" onclick="scrollAbas(-120, '${idOcorrencia}')"><</span>

            <div class="toolbar-janela" id="janela_${idOcorrencia}">
                <div class="toolbar-trilho" id="toolbarAbas">
                    ${abasHTML.join('')}
                    ${correcoes ? `<button class="aba-novo-fluxo" onclick="formularioCorrecao('${idOcorrencia}', null, 'S')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg><span>Novo fluxo</span></button>` : ''}
                </div>
            </div>

            <span class="botao-trilho" onclick="scrollAbas(120, '${idOcorrencia}')">></span>
        </div>

        <div style="width: 100%;" id="detalhamento_${idOcorrencia}">
            ${detalhamentos.join('')}
        </div>

    `

    return { correcoes: acumulado }

}

function obterAbaCorrecaoFiltrada(correcoesOrganizadas, abasExistentes) {
    const filtros = controles.ocorrencias?.filtros || {}
    const regrasStatus = Object.entries(filtros)
        .filter(([path]) => /correc|abas/i.test(path) && /\.(nome|tipoCorrecaoNome)$/.test(path))
        .flatMap(([, filtro]) => {
            const regras = Array.isArray(filtro) ? filtro : [filtro]
            return regras.flatMap(regra => regra?.modo === 'OR' ? regra.regras || [] : [regra])
        })
        .filter(regra => ['=', 'includes'].includes(regra?.op) && regra.value)

    const correcao = correcoesOrganizadas.find(([, item]) => {
        if (!abasExistentes.includes(item.aba || 'geral')) return false
        if (acesso.permissao === 'cliente' && String(item.tipoCorrecaoNome).includes('PAGAMENTO DE PARCEIRO')) return false
        const nome = String(item.tipoCorrecaoNome || '').trim().toLowerCase()
        return regrasStatus.some(regra => {
            const termo = String(regra.value).trim().toLowerCase()
            return regra.op === 'includes' ? nome.includes(termo) : nome === termo
        })
    })

    return correcao ? correcao[1].aba || 'geral' : null
}

async function confirmarAprovarPagamentoPaceiro(idOcorrencia, idCorrecaoLpuParceiro) {

    try {

        overlayAguarde()

        const [pagamento, ocorrencia] = await Promise.all([
            recuperarDado('lista_pagamentos', idCorrecaoLpuParceiro) || {},
            recuperarDado('dados_ocorrencias', idOcorrencia) || {}
        ])

        if (pagamento) {
            if (pagamento.lpu_parceiro_id && pagamento.aprovado_gerente_por)
                await concluirAprovacaoParceiro(idCorrecaoLpuParceiro, pagamento.lpu_parceiro_id, idOcorrencia, pagamento)
            return popup({ mensagem: 'Esse pagamento já foi lançado ao financeiro; registros de aprovação conferidos.' })
        }

        const { correcoes } = ocorrencia
        const { data_pagamento, tecnico, lpu_id, valor_parcial } = correcoes?.[idCorrecaoLpuParceiro] || {}
        if (lpu_id) {
            const controle = await obterControlePagamentosParceiro(lpu_id)
            const solicitacao = controle.linhas.find(item => item.id === idCorrecaoLpuParceiro)
            if (!solicitacao || solicitacao.encerrada)
                return popup({ mensagem: 'Esta solicitação foi encerrada. Consulte o histórico da LPU.' })
        }
        const usuarioTecnico = tecnico?.[0]

        if (!usuarioTecnico)
            return popup({ mensagem: 'Por alguma razão o técnico não existe na LPU: Fale com o suporte.' })

        // O que quem montou a LPU escreveu e anexou, e o comentário desta parcela, para o gerente decidir.
        const lpu = await recuperarDado('parceiros', lpu_id || idCorrecaoLpuParceiro) || {}
        const comentarioLpu = String(lpu.comentario || '').trim()
        const comentarioParcela = String(lpu.solicitacoes?.[idCorrecaoLpuParceiro]?.comentario || '').trim()
        const anexosLpu = Object.values(lpu.anexos || {})
            .filter(a => a?.link)
            .map(a => criarAnexoVisual(escaparAtributo(a.nome || a.link), escaparAtributo(a.link)))
            .join('')
        const blocoTexto = (titulo, texto) => texto
            ? `<div style="text-align: left; width: 100%;"><b>${titulo}</b><div style="white-space: pre-wrap; margin-top: 2px;">${escaparAtributo(texto)}</div></div>`
            : ''

        const linhas = [
            {
                elemento: `
                    <span>Será criada uma fatura a pagar para <b>${usuarioTecnico}</b>, <br>escolha uma modalidade abaixo:</span>
                    ${lpu_id ? `<strong>Valor desta parcela: ${dinheiro(valor_parcial)}</strong>` : ''}
                    <button onclick="gerarPdfParceiro('${lpu_id || idCorrecaoLpuParceiro}', true)">Ver LPU</button>
                    `
            },
            ...(comentarioLpu || comentarioParcela || anexosLpu ? [{
                elemento: `
                    <div style="display: flex; flex-direction: column; gap: 8px; width: 100%; max-width: 480px;">
                        ${blocoTexto('Comentário da LPU', comentarioLpu)}
                        ${blocoTexto('Comentário desta parcela', comentarioParcela)}
                        ${anexosLpu ? `<div style="text-align: left; width: 100%;"><b>Anexos da LPU</b><div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px;">${anexosLpu}</div></div>` : ''}
                    </div>`
            }] : []),
            {
                texto: '(7 dias) Adiantamento de Parceiro',
                elemento: `<input data-modalidade="1" name="modalidade" type="radio">`
            },
            {
                texto: '(dia 10; aprovado após o dia 5 vai p/ o mês seguinte) Pagamento de Parceiro',
                elemento: `<input data-modalidade="2" name="modalidade" type="radio">`
            },
            {
                texto: `<input name="data_pagamento" type="date" value="${data_pagamento || ''}">`,
                elemento: `<input data-modalidade="3" name="modalidade" type="radio">`
            },
            {
                // Vai para o histórico do pagamento como justificativa da aprovação do gerente.
                elemento: `
                    <div style="display: flex; flex-direction: column; gap: 4px; width: 100%; text-align: left;">
                        <b>Observação do gerente</b>
                        <textarea name="observacao_gerente" rows="3" style="width: 100%; box-sizing: border-box; resize: vertical;" placeholder="Opcional: fica registrada como justificativa da sua aprovação"></textarea>
                    </div>`
            }
        ]

        const botoes = [
            {
                texto: 'Aprovar',
                img: 'concluido',
                funcao: `aprovarPagamentoParceiro('${idCorrecaoLpuParceiro}', '${idOcorrencia}')`
            },
            // Parcela nova (com LPU): pode voltar para quem pediu corrigir; legado só reprova de vez.
            ...(lpu_id ? [{
                texto: 'Devolver para correção',
                img: 'editar',
                funcao: `reprovarPagamentoParceiro('${idOcorrencia}', '${idCorrecaoLpuParceiro}', 'devolver')`
            }] : []),
            {
                texto: 'Reprovar de vez',
                img: 'cancel',
                funcao: `reprovarPagamentoParceiro('${idOcorrencia}', '${idCorrecaoLpuParceiro}', 'definitiva')`
            }
        ]

        popup({
            linhas,
            titulo: 'Pagamento de Parceiro',
            botoes
        })

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao abrir o formulário de aprovação: Fale com o suporte.' })
    }

}

// Gerente reprova no chamado. modo 'devolver': volta para quem pediu corrigir (valor segue reservado);
// 'definitiva': encerra a parcela e libera o saldo. Registro em js/parceiros.js (registrarReprovacaoParceiro).
async function reprovarPagamentoParceiro(idOcorrencia, idCorrecaoLpuParceiro, modo = 'definitiva') {

    try {

        removerTodosPopups()

        overlayAguarde()

        const { correcoes } = await recuperarDado('dados_ocorrencias', idOcorrencia) || {}
        const { usuario } = correcoes?.[idCorrecaoLpuParceiro] || {} // Recebe a pendência para corrigir;
        const devolver = modo === 'devolver'

        const linhas = [
            {
                elemento: `<span style="max-width: 420px; text-align: left;">${devolver
                    ? `A solicitação volta para <b>${escaparAtributo(usuario || 'quem pediu')}</b> corrigir e reenviar. O valor continua reservado na LPU.`
                    : 'A solicitação é <b>encerrada</b> e o valor volta a ficar disponível na LPU. Não há reenvio.'}</span>`
            },
            {
                editor: ''
            }
        ]

        const botoes = [
            {
                texto: devolver ? 'Devolver para correção' : 'Reprovar de vez',
                img: devolver ? 'editar' : 'cancel',
                funcao: `confirmarReprovacaoParceiro('${idOcorrencia}', '${idCorrecaoLpuParceiro}', '${devolver ? 'devolver' : 'definitiva'}')`
            }
        ]

        popup({ titulo: devolver ? 'O que precisa ser corrigido?' : 'Motivo da reprovação', linhas, botoes })

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao tentar Reprovar: Fale com o suporte.' })
    }

}

async function confirmarReprovacaoParceiro(idOcorrencia, idCorrecaoLpuParceiro, modo = 'definitiva') {

    try {

        const editor = document.querySelector('.editor-conteudo')
        const motivo = String(editor?.innerText || '').trim()
        if (modo === 'devolver' && !motivo)
            return popup({ mensagem: 'Descreva o que precisa ser corrigido.' })

        overlayAguarde()

        const ocorrencia = await recuperarDado('dados_ocorrencias', idOcorrencia)
        const origem = ocorrencia?.correcoes?.[idCorrecaoLpuParceiro]
        let solicitacao = null
        if (origem?.lpu_id) {
            const controle = await obterControlePagamentosParceiro(origem.lpu_id)
            const linha = controle.linhas.find(item => item.id === idCorrecaoLpuParceiro)
            if (!linha || linha.pagamento || linha.encerrada || linha.status === STATUS_PARCEIRO_DEVOLVIDA)
                return popup({ mensagem: 'Esta solicitação já foi processada.' })
            solicitacao = controle.parceiro.solicitacoes?.[idCorrecaoLpuParceiro] || null
        }

        await registrarReprovacaoParceiro({
            idOcorrencia,
            id: idCorrecaoLpuParceiro,
            idLpu: origem?.lpu_id || idCorrecaoLpuParceiro,
            solicitacao,
            modo,
            etapa: 'gerente',
            motivo,
            executor: origem?.usuario
        })

        removerTodosPopups()

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao tentar Reprovar: Fale com o suporte.' })
    }

}

async function aprovarPagamentoParceiro(idCorrecaoLpuParceiro, idOcorrencia) {

    try {

        overlayAguarde()

        const selecionado = [...document.querySelectorAll('[name="modalidade"]:checked')]

        if (!selecionado.length)
            return popup({ mensagem: 'Selecione 1 opção de data' })

        const modalidade = Number(selecionado[0].dataset.modalidade)
        const { usuario } = acesso || {}
        const app = 'AC' // Parceiros é só na AC
        const codigo_categoria = modalidade == 2
            ? 'Pagamento de Parceiros'
            : 'Adiantamento de Parceiros'

        const dataPagamento = document.querySelector('[name="data_pagamento"]').value
        const observacaoGerente = String(document.querySelector('[name="observacao_gerente"]')?.value || '').trim()

        if (modalidade == 3 && !dataPagamento)
            return popup({ mensagem: 'Não deixe a data em branco' })

        const ocorrenciaOrigem = idOcorrencia ? await recuperarDado('dados_ocorrencias', idOcorrencia) : null
        const origem = ocorrenciaOrigem?.correcoes?.[idCorrecaoLpuParceiro]
        const idLpu = origem?.lpu_id || idCorrecaoLpuParceiro
        const pagamentoExistente = await recuperarDado('lista_pagamentos', idCorrecaoLpuParceiro)
        if (pagamentoExistente) {
            if (pagamentoExistente.aprovado_gerente_por && idOcorrencia)
                await concluirAprovacaoParceiro(idCorrecaoLpuParceiro, idLpu, idOcorrencia, pagamentoExistente)
            return popup({ mensagem: 'Este pagamento já foi lançado ao financeiro; registros de aprovação conferidos.' })
        }
        const controle = await obterControlePagamentosParceiro(idLpu, idCorrecaoLpuParceiro)
        const solicitacao = controle.linhas.find(item => item.id === idCorrecaoLpuParceiro)
        if (origem?.lpu_id && (!solicitacao || solicitacao.encerrada))
            return popup({ mensagem: 'Esta solicitação foi encerrada.' })
        const valorPagamento = origem?.lpu_id ? Number(solicitacao.valor) : controle.total
        if (!(valorPagamento > 0) || valorPagamento > controle.disponivel)
            return popup({ mensagem: 'O valor desta solicitação supera o saldo disponível da LPU.' })

        const {
            tecnicos,
            departamento,
            anexos,
            executor: criado
        } = controle.parceiro
        const total = valorPagamento

        // Apenas o departamento master recebe atualizações nos chamados;
        // Porém o centro de custo continua o do orçamento;
        const { master } = await recuperarDado('contratos_vinculados', departamento) || {}
        const departamentoMaster = master || departamento

        const pesquisaTecnico = await pesquisarDB({
            base: 'clientes',
            filtros: {
                usuario: { op: '=', value: tecnicos?.[0] }
            }
        })

        if (!pesquisaTecnico.resultados.length)
            return popup({ mensagem: 'Técnico não localizado: fale com o suporte' })

        const cliente = pesquisaTecnico.resultados?.[0] || {}
        const codigo_cliente_fornecedor = String(cliente.id || '')
        const chave_pix = cliente.chave_pix || ''

        if (!codigo_cliente_fornecedor)
            return popup({ mensagem: 'O cadastro estável do técnico não foi localizado: fale com o suporte' })
        const dataEstipulada = modalidade == 3
            ? dtFormatada(dataPagamento)
            : dataRegras(dataServidor().toLocaleDateString(), modalidade)

        // Quem solicitou fica no próprio pagamento (criado) e na fatura (criado_por); a chave Pix tem campo próprio.
        const observacao = 'Pagamento de parceiro, LPU disponível'

        const pagamento = {
            lpu_parceiro_id: idLpu,
            solicitacao_parceiro_id: idCorrecaoLpuParceiro,
            aprovado_gerente_por: usuario,
            excluido: null, // Caso tenha sido excluído o pagamento, isso vai ressuscitar o coitado;
            status: 'Aguardando aprovação da Diretoria',
            app,
            criado,
            anexos, // Anexos da LPU
            data_registro: dataServidor().toLocaleString(),
            // Já nasce com a aprovação do gerente no histórico (a observação dele é a justificativa).
            historico: {
                [crypto.randomUUID()]: {
                    status: 'Aprovado pela Gerência',
                    usuario,
                    justificativa: observacaoGerente || 'Aprovado pela gerência no chamado.',
                    data: dataServidor().toLocaleString('pt-BR')
                }
            },
            param_estavel: {
                codigo_cliente_fornecedor,
                chave_pix,
                valor_documento: total,
                data_previsao: dataEstipulada,
                data_vencimento: dataEstipulada,
                observacao,
                categorias: [{ valor: total, codigo_categoria }],
                distribuicao: [{ cCodDep: String(departamento), nValDep: total }]
            },
            snapshots: {
                cliente: cliente.nome || cliente.usuario || criado || '',
                valor: total,
                categorias: [{ categoria: codigo_categoria, valor: total }],
                departamentos: [{ departamento: String(departamento), valor: total }]
            }
        }

        await salvarEtapaParceiro(`lista_pagamentos/${idCorrecaoLpuParceiro}`, pagamento)
        await concluirAprovacaoParceiro(idCorrecaoLpuParceiro, idLpu, departamentoMaster, pagamento)

        removerTodosPopups()

        popup({ mensagem: 'Pagamento registrado com sucesso: Aguardando aprovação da Diretoria' })

    } catch (err) {

        console.error(err)
        popup({ mensagem: 'Falha ao gerar o pagamento' })

    } finally {
        removerOverlay()
    }

}

function scrollAbas(valor, id) {

    const janela = document.querySelector(`#janela_${id}`)
    janela.scrollBy({
        left: valor,
        behavior: 'smooth'
    })
}

function exibirAba(idOcorrencia, aba) {

    const detalhamentos = [...document.querySelectorAll(`[id^="${idOcorrencia}_"]`)]

    for (const det of detalhamentos)
        det.style.display = 'none'

    const abas = [...document.querySelectorAll(`[id^="aba_${idOcorrencia}_"]`)]

    for (const aba of abas)
        aba.classList.remove('ativa')

    document.getElementById(`${idOcorrencia}_${aba}`).style.display = ''
    document.getElementById(`aba_${idOcorrencia}_${aba}`).classList.add('ativa')

}

// Vinculados escondidos no esquema do chamado: o clique no principal (ou na seta) desce/sobe a hierarquia.
// Fica aberto enquanto a tela não recarrega (a lista se redesenha a cada atualização).
// Guarda o x da linha (centro do balão do principal) para redesenhar já no lugar.
const arvoresOrcamentosAbertas = new Map()
function alternarArvoreOrcamentos(idOcorrencia, no) {
    const arvore = no.closest('.arvore-orcamentos')
    if (!arvore) return
    const abrir = !arvore.classList.contains('aberta')
    if (abrir) {
        // A linha dos vinculados desce do centro do balão de cima (a seta e a largura do número mudam o ponto).
        const balao = arvore.querySelector(':scope > .arvore-no .aba-orcamento')
        if (balao) {
            const caixa = arvore.getBoundingClientRect(), b = balao.getBoundingClientRect()
            const inicio = caixa.left + arvore.clientLeft + parseFloat(getComputedStyle(arvore).paddingLeft || 0)
            const x = Math.round(b.left + b.width / 2 - inicio - 1)
            arvore.style.setProperty('--linha-x', `${x}px`)
            arvoresOrcamentosAbertas.set(idOcorrencia, x)
        } else arvoresOrcamentosAbertas.set(idOcorrencia, null)
    }
    arvore.classList.toggle('aberta', abrir)
    if (!abrir) {
        arvoresOrcamentosAbertas.delete(idOcorrencia)
        // Fechando com um vinculado filtrado: volta a mostrar todas as abas.
        const sel = arvore.querySelector('.arvore-filhos .arvore-no.selecionado')
        if (sel) filtrarAbasOrcamento(idOcorrencia, sel.dataset.contrato, sel)
    }
}

// Clique num orçamento do esquema: só as abas dele ficam no trilho (abre a primeira); clicar de novo mostra todas.
function filtrarAbasOrcamento(idOcorrencia, contrato, no) {
    const arvore = no.closest('.arvore-orcamentos')
    const jaAtivo = no.classList.contains('selecionado')
    arvore?.querySelectorAll('.arvore-no').forEach(n => n.classList.remove('selecionado'))
    if (!jaAtivo) no.classList.add('selecionado')
    arvore?.classList.toggle('filtrando', !jaAtivo)

    const abas = [...document.querySelectorAll(`[id^="aba_${idOcorrencia}_"]`)]
    for (const aba of abas)
        // Aba unida (fluxos unidos) aparece para todos os orçamentos dela.
        aba.style.display = jaAtivo || String(aba.dataset.orcamentos || aba.dataset.orcamento || '').split(' ').includes(contrato) ? '' : 'none'

    if (jaAtivo) return
    const visiveis = abas.filter(a => a.style.display !== 'none')
    const alvo = visiveis.find(a => a.classList.contains('ativa')) || visiveis[0]
    if (alvo)
        exibirAba(idOcorrencia, alvo.id.slice(`aba_${idOcorrencia}_`.length))
    else
        popup({ mensagem: `${contrato} ainda não tem aba neste chamado. Use "+ Novo fluxo" e escolha ${contrato}.` })
}

function abaCorrecao({ idOcorrencia, aba = crypto.randomUUID(), corrHTML, abaInicial }) {
    let btnCorrecao = ''
    const pagParceiro = corrHTML.some(corr => corr.includes('24e1ea27-1bd8-451a-b5bf-edda134cfdd6'))

    if (acesso.permissao != 'cliente' && !pagParceiro)
        btnCorrecao = `<button class="botao-correcao" onclick="formularioCorrecao('${idOcorrencia}', null, '${aba}')">Incluir Correção</button>`

    const elemento = `
        <div class="detalhamento-correcoes" style="display: ${aba == abaInicial ? '' : 'none'};" id="${idOcorrencia}_${aba}">
            ${btnCorrecao}
            ${corrHTML.join('')}
        </div>
    `

    return elemento
}

async function salvarAnexosCorrecoes(input, idOcorrencia, idCorrecao) {

    try {

        overlayAguarde()

        if (!input || !input.files || input.files.length === 0)
            return

        const resposta = (await importarAnexos({ input }) || [])

        if (!resposta.length)
            return popup({ mensagem: 'Escolha alguns anexos' })

        const anexosAtuais = Object.assign({},
            ...resposta.map(anexo => ({ [crypto.randomUUID()]: anexo }))
        )

        const { correcoes } = await recuperarDado('dados_ocorrencias', idOcorrencia) || {}
        const { anexos } = correcoes?.[idCorrecao] || {}

        await enviar(`dados_ocorrencias/${idOcorrencia}/correcoes/${idCorrecao}/anexos`, {
            ...anexosAtuais,
            ...anexos
        })

        removerOverlay()

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao anexas arquivos, tente novamente em breve' })
    }

}

async function reagendarCorrecao(idOcorrencia, idCorrecao) {

    overlayAguarde()

    const { correcoes, snapshots } = await recuperarDado('dados_ocorrencias', idOcorrencia) || {}
    const { dtCorrecao, dtCorrecaoFinal, tecnico } = correcoes[idCorrecao] || {}
    const estado = snapshots?.cliente?.estado || 'N'

    const linhas = [
        {
            texto: 'Período de execução',
            elemento: periodoExecucaoHtml(dtCorrecao, dtCorrecaoFinal)
        },
        {
            texto: tituloTecnicosHtml(estado),
            elemento: campoUsuariosHtml('tecnicos', tecnico, { aoMudar: 'verificarConflitos' })
        },
    ]

    const botoes = [
        { img: 'concluido', texto: 'Salvar', funcao: `salvarDataCorrecao('${idOcorrencia}', '${idCorrecao}')` }
    ]

    popup({ linhas, botoes, titulo: 'Reagendar' })

    await verificarConflitos()

}

function listasIguais(a, b) {
    const setA = new Set(a)
    const setB = new Set(b)

    if (setA.size !== setB.size) return false

    for (const item of setA) {
        if (!setB.has(item)) return false
    }

    return true
}

async function salvarDataCorrecao(idOcorrencia, idCorrecao) {

    const dtCorrecao = document.querySelector('[name="dtCorrecao"]').value
    const dtCorrecaoFinal = document.querySelector('[name="dtCorrecaoFinal"]').value
    if (!dtCorrecao || !dtCorrecaoFinal)
        return popup({ mensagem: 'Não deixe datas em branco' })

    // Final antes da inicial deixava o chamado "atrasado" com a execução ainda por vir.
    if (dtCorrecaoFinal < dtCorrecao)
        return popup({ mensagem: 'A <b>Data Final</b> não pode ser antes da <b>Data Inicial</b>. Ao adiar o início, adie também o fim.' })

    overlayAguarde()

    if (conflitoAgenda())
        return

    const ocorrencia = await recuperarDado('dados_ocorrencias', idOcorrencia) || {}
    const correcao = ocorrencia.correcoes[idCorrecao]
    let alterado = false

    // Técnicos;
    const tecnicos = usuariosDoCampo('tecnicos')

    if (!listasIguais(tecnicos, correcao.tecnico)) {
        correcao.tecnico = tecnicos
        alterado = true
    }

    // Inicial;
    if (dtCorrecao !== correcao.dtCorrecao) {
        correcao.datas_agendadas ??= []
        correcao.datas_agendadas.push(correcao.dtCorrecao)
        correcao.dtCorrecao = dtCorrecao
        alterado = true
    }

    // Final;
    if (dtCorrecaoFinal !== correcao.dtCorrecaoFinal) {
        correcao.datas_agendadas_final ??= []
        correcao.datas_agendadas_final.push(correcao.dtCorrecaoFinal)
        correcao.dtCorrecaoFinal = dtCorrecaoFinal
        alterado = true
    }

    if (alterado)
        await enviar(`dados_ocorrencias/${idOcorrencia}/correcoes/${idCorrecao}`, correcao)

    removerPopup()

}

async function telaOcorrencias() {

    // Mapa sempre aberto no canto direito do painel de pesquisa; o Limpar é o último da linha de filtros 2 (criarPesquisas).
    const mapa = criarMapa({ apenasMapa: true, ativo: true, path: 'cliente.estado', pag: 'ocorrencias', base: 'vw_dados_ocorrencias' })
    const btnExtras = `
    <div class="painel-filtros">

        <div id="ocorrencias-painel-pesquisas" class="divisao-filtro-botoes pesquisas-ocorrencias">

            <div class="pesquisas-ocorrencias-campos" style="${vertical}">
                <div id="visoes-ocorrencias" class="visoes-ocorrencias" hidden></div>
                <div id="filtros1" class="filtros"></div>
                <div id="filtros2" class="filtros"></div>
                <div id="filtros-ativos-ocorrencias" class="filtros-ativos-ocorrencias"></div>
            </div>

            <div class="pesquisas-ocorrencias-acoes">
                ${mapa}
            </div>

        </div>

    </div>

    `
    // Sem altura limitada: a tabela cresce e quem rola é a área da direita da página (.tela).
    // O cabeçalho continua fixo no topo enquanto rola (css/ocorrencias.css).
    const tabela = await modTab({
        alinPag: horizontal,
        scroll: false,
        funcaoAdicional: ['contadoresMapaOcorrencias', 'voltarTopoOcorrencias', 'carregarSelosGarantia', 'atualizarPainelFiltrosOcorrencias', 'carregarEnviosRequisicoesLog'],
        base: 'vw_dados_ocorrencias',
        prioridade: true,
        pag: 'ocorrencias',
        body: 'bodyOcorrencias',
        criarLinha: 'criarLinhaOcorrencia'
    })

    const acumulado = `
        <div class="tela-ocorrencias">
            ${btnExtras}
            ${tabela}
            ${botaoSubirFiltrosHTML()}
        </div>`

    tela.innerHTML = acumulado

    // Celular: "⋮" no topo da tabela recolhe o painel de filtros e o mapa (que ficam acima da
    // tabela, não dentro dela). Fora do celular o botão nem aparece (tabelas.css); o painel some
    // pela regra em ocorrencias.css enquanto a tabela não tiver .extras-abertos.
    document.querySelector('.tela-ocorrencias .modtab > .topo-tabela > [id^="paginacao_"]')
        ?.insertAdjacentHTML('afterend', `<button type="button" class="tabela-botao-mais" aria-expanded="false"
            aria-label="Filtros e mapa" title="Filtros e mapa" onclick="alternarExtrasCelular(this)">⋮</button>`)

    observarBotaoSubirFiltros('ocorrencias',
        document.querySelector('.tela-ocorrencias > .painel-filtros'),
        document.querySelector('.tela-ocorrencias .botao-subir-filtros'))

    // Filtros na hora (com as opções guardadas da última visita); a conferência no servidor
    // e a tabela correm juntas, sem uma esperar a outra.
    criarPesquisas()
    atualizarListasFiltrosOcorrencias().catch(erro => console.error(erro))

    // Tour (js/tour_telas.js): botão no topo e primeira vez de cada usuário.
    if (typeof botaoTourOcorrencias === 'function') botaoTourOcorrencias()
    // Vagas de prioridade 1 e 2 e capacidade da equipe (js/prioridades.js).
    if (typeof veSeloPrioridade === 'function' && veSeloPrioridade() && !document.querySelector('[data-vagas-prioridade]'))
        document.querySelector('[data-tour-ocorrencias]')?.insertAdjacentHTML('afterend', '<button type="button" class="tour-botao" data-vagas-prioridade onclick="abrirCotasPrioridade()" title="Vagas das prioridades 1 e 2 e capacidade da equipe">Vagas de prioridade</button>')

    await paginacao('ocorrencias')

    removerOverlay()

    if (typeof tourPrimeiraVez === 'function') tourPrimeiraVez('ocorrencias', TOUR_OCORRENCIAS, { atraso: 900 })

}

// funcaoAdicional do modTab: volta ao topo da tabela ao trocar página/filtro (tabelas.js).
function voltarTopoOcorrencias() {
    voltarTopoTabelaSeMudou('ocorrencias', document.querySelector('.tela-ocorrencias .modtab'))
}

// Mapa por estado (js/mapa.js): só conta com o mapa aberto e quando os filtros mudam.
async function contadoresMapaOcorrencias() {
    await atualizarMapa()
}

function criarLinhaOcorrencia(ocorrencia) {

    const {
        id,
        fotos,
        data_solicitacao,
        data_registro,
        unidade,
        anexos,
        usuario,
        id_usuario_funcionario,
        id_antigo,
        cliente,
        equipamentos,
        contratos_vinculados,
        buscar_tecnico,
        empresa,
        servico,
        tags,
        gestor_responsavel
    } = ocorrencia || {}

    // Tags: as mesmas do orçamento de mesmo número (e as dos vinculados); incluir/tirar aqui vale para os dois
    // (gcs migrations/servico-tags-chamado.sql). O alvo "chamado:<id>" faz o painel de tags gravar no chamado.
    const alvoTags = `chamado:${id}`
    const listaTags = Object.values(tags || {})
        .map(tag => modeloTag(tag, alvoTags))
        .join('')

    // Apenas autorizados;
    const apenasAutorizados = !['cliente', 'técnico'].includes(acesso.permissao)

    const imagens = Object.entries(fotos || {})
        .map(([link,]) => `<img name="foto" data-salvo="sim" id="${link}" src="${api}/uploads/${link}" class="foto" onclick="ampliarImagem(this, '${link}')">`)
        .join('')

    const imagensExistentes = imagens !== ''
        ? `<div class="fotos" style="display: flex;">${imagens}</div>`
        : '<img src="imagens/img.png" style="width: 4rem;">'

    const divCorrecoes = carregarCorrecoes(ocorrencia)

    const criador = ocorrencia?.usuario || 'Em branco'
    const descricao = ocorrencia?.descricao || 'Em branco'
    const podeGerenciar = autE.includes(acesso.permissao) || usuario == acesso.usuario
    const divAnexos = Object
        .entries(anexos || {})
        .map(([idAnexo, anexo]) => criarAnexoVisual(anexo.nome, anexo.link, podeGerenciar ? `removerAnexo(this, '${idAnexo}', '${id}')` : false))
        .join('')

    // Botões;
    // Ícones de traço (mesmo estilo da árvore dos orçamentos).
    const icone = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
    const btnChamado = ({ onclick, titulo, svg, texto = '', classe = '' }) =>
        `<button type="button" class="chamado-btn${texto ? '' : ' so-icone'}${classe ? ` ${classe}` : ''}" onclick="${onclick}" title="${titulo}">${svg ? icone(svg) : ''}${texto ? `<span>${texto}</span>` : ''}</button>`

    const botoes = []
    if (podeGerenciar)
        botoes.push(
            btnChamado({ onclick: `confirmarExclusao('${id}')`, titulo: 'Excluir chamado', classe: 'perigo', svg: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/>' }),
            btnChamado({ onclick: `formularioOcorrencia('${id}')`, titulo: 'Editar chamado', svg: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>' })
        )

    botoes.push(btnChamado({ onclick: `baixarPdfOS('${id}')`, titulo: 'Baixar a OS em PDF', texto: 'OS' }))

    if (id_usuario_funcionario)
        botoes.push(btnChamado({ onclick: `atalhoDocumentos(${unidade})`, titulo: 'Documentos do funcionário', texto: 'Documentos', svg: '<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 9.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>' }))

    if (!id_usuario_funcionario && apenasAutorizados)
        botoes.push(`
            <label class="chamado-chave" title="Marca o chamado como precisando de técnico">
                <input ${buscar_tecnico == 'S' ? 'checked' : ''} onclick="marcarBuscarTecnico(this, '${id}')" type="checkbox">
                <span class="chamado-chave-trilho"></span>
                <span>Busca de técnico</span>
            </label>
        `)

    const modeloCampos = (valor1, valor2) => {
        if (!valor2)
            return ''

        return `
            <label class="chamado-campo-rotulo">${valor1}</label>
            <div class="chamado-campo-valor">${valor2}</div>
        `
    }

    const existeAntigo = id_antigo
        ? modeloCampos('ID Antigo', rotuloOrcamentoAba(id_antigo))
        : ''

    const criarOrcamento = apenasAutorizados
        ? `<button type="button" class="chamado-btn primario" onclick="criarOrcamentoVinculado('${id}')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg><span>Criar orçamento</span></button>`
        : ''

    // Chamado próprio de um orçamento, sem interações (só o ORÇAMENTO CRIADO) e sem orçamentos vinculados:
    // pode ir para outro chamado. O servidor confere de novo (SCRIPTS/orcamento_chamado.js).
    const interacoesChamado = Object.values(ocorrencia?.correcoes || {}).filter(c => c?.tipoCorrecao !== 'WiGZl').length
    const vinculaveis = contratos_vinculados || []
    const vincularChamado = apenasAutorizados && /^ORC_\d+$/.test(id) && !interacoesChamado &&
        vinculaveis.length === 1 && vinculaveis[0]?.id_orcamento
        ? `<button type="button" class="chamado-btn" onclick="vincularChamadoOutro('${id}')" title="O orçamento ${id} passa a usar o outro chamado; este sai como vinculado">Vincular a outro chamado</button>`
        : ''

    // Esquema dos orçamentos do chamado: o principal (contrato = chamado) em cima e os vinculados
    // pendurados nele. Clicar num orçamento deixa só as abas dele; clicar de novo mostra todas.
    const listaOrcs = [...(contratos_vinculados || [])]
        .sort((a, b) => (b.contrato === id) - (a.contrato === id) || String(a.contrato).localeCompare(String(b.contrato)))
    const variosOrcs = listaOrcs.length > 1
    const abasSnap = ocorrencia?.snapshots?.abas || {}
    // qtdFilhos > 0: é a raiz com vinculados; o clique nela (ou na seta) abre/fecha os vinculados (escondidos de início).
    const noOrcamento = ({ contrato, id_orcamento, cliente_diferente }, principal, qtdFilhos = 0) => {
        const btns = apenasAutorizados && id_orcamento
            ? `
                <span class="arvore-icone" title="Atalhos do orçamento" onclick="event.stopPropagation(); abrirAtalhos('${id_orcamento}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                </span>
                <span class="arvore-icone" title="Esquema do orçamento" onclick="event.stopPropagation(); abrirEsquema('${id_orcamento}')">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 9.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><path d="M3 11h18"/></svg>
                </span>
            `
            : ''
        const status = variosOrcs
            ? Object.values(abasSnap).filter(a => (a?.orcamento === contrato || a?.unida?.orcamentos?.includes(contrato)) && a?.nome).map(a => a.nome)
            : []
        const statusHTML = status.length
            ? `<span class="arvore-status">${status.slice(0, 2).join(' · ')}${status.length > 2 ? ` +${status.length - 2}` : ''}</span>`
            : ''
        return `
            <div class="arvore-no${principal ? ' principal' : ''}" data-contrato="${contrato}"
                ${qtdFilhos
                    ? `onclick="alternarArvoreOrcamentos('${id}', this)" title="Mostrar ou esconder os orçamentos vinculados"`
                    : variosOrcs ? `onclick="filtrarAbasOrcamento('${id}', '${contrato}', this)" title="Mostrar só as abas de ${contrato}"` : ''}>
                ${qtdFilhos ? `<span class="arvore-abrir"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></span>` : ''}
                ${rotuloOrcamentoAba(contrato, principal && variosOrcs)}
                ${principal && variosOrcs ? '<span class="arvore-tag">principal</span>' : ''}
                ${qtdFilhos ? `<span class="arvore-contagem" title="${qtdFilhos} orçamento(s) vinculado(s)"><span class="longo">${qtdFilhos} vinculado${qtdFilhos > 1 ? 's' : ''}</span><span class="curto">+${qtdFilhos}</span></span>` : ''}
                ${cliente_diferente?.nome && acesso?.permissao !== 'cliente' ? `<span class="aba-cliente-diferente" title="Cliente diferente do principal: ${textoClienteDiferente(cliente_diferente)}">${textoClienteDiferente(cliente_diferente)}</span>` : ''}
                ${statusHTML}
                ${btns}
            </div>`
    }
    const [raiz, ...filhos] = listaOrcs
    const spanNumOrcs = raiz
        ? `
            <div class="arvore-orcamentos${filhos.length && arvoresOrcamentosAbertas.has(id) ? ' aberta' : ''}" style="--qtd-filhos: ${filhos.length};${arvoresOrcamentosAbertas.get(id) != null ? ` --linha-x: ${arvoresOrcamentosAbertas.get(id)}px;` : ''}">
                ${noOrcamento(raiz, raiz.contrato === id, filhos.length)}
                ${filhos.length ? `<div class="arvore-filhos">${filhos.map(f => `<div class="arvore-ramo">${noOrcamento(f, false)}</div>`).join('')}</div>` : ''}
            </div>`
        : ''

    const possiveisTags = apenasAutorizados
        ? `<div class="chamado-tags" style="${vertical}; gap: 1px;">
                <span class="chamado-tags-titulo"><b>Tags</b>
                    <button type="button" class="chamado-tags-mais" onclick="renderPainel('${alvoTags}')" title="Incluir ou tirar tags (valem também para o orçamento)">+ Tag</button>
                </span>
                <div name="tags" data-orcamento="${alvoTags}" style="${vertical}; gap: 1px;">${listaTags}</div>
            </div>`
        : ''

    const blocoPrincipal = `
        <div class="linha-orcamentos chamado-acoes">

            ${botoes.join('')}
            ${(criarOrcamento || vincularChamado) ? '<span class="chamado-acoes-sep"></span>' : ''}
            ${criarOrcamento}
            ${vincularChamado}

        </div>
        <br>

        <div class="marca-print" aria-hidden="true">
            <img src="imagens/logo-gcs-quadrado.png" alt="">
        </div>

        

        <div class="linha-divisor-tag">

            <div class="chamado-campos">
                ${existeAntigo}
                ${modeloCampos('Unidade', cliente?.nome)}
                ${cliente?.apelido ? modeloCampos('Local', `${escaparAtributo(cliente.apelido)}${cliente.tipo_endereco ? ` <small>(${escaparAtributo(TIPOS_ENDERECO[cliente.tipo_endereco] || cliente.tipo_endereco)})</small>` : ''}`) : ''}
                ${modeloCampos('Endereço', enderecoComNumero(cliente))}
                ${modeloCampos('Bairro', cliente?.bairro)}
                ${modeloCampos('Cidade', cliente?.cidade)}
                ${modeloCampos('Cep', cliente?.cep)}
                ${modeloCampos('Descrição', `<div style="white-space: pre-wrap;">${descricao}</div>`)}
                ${modeloCampos('Criado por', criador)}
                ${modeloCampos('Gestor Responsável', gestor_responsavel ? escaparAtributo(gestor_responsavel) : 'Em branco')}
                ${modeloCampos('Data Solicitação', data_solicitacao ? conversorDt(data_solicitacao) : null)}
                ${modeloCampos('Data Registro', data_registro)}
                ${modeloCampos('Empresa', empresa)}
                ${modeloCampos('Serviço', servico ? escaparAtributo(servico) : 'Em branco')}
                ${modeloCampos('Anexos', divAnexos ? `<div id="anexos" class="local-anexos">${divAnexos || 'Sem anexos'}</div>` : 'Sem anexos')}
                ${modeloCampos('Fotos', imagens ? imagensExistentes : 'Sem Imagens')}
            </div>

            ${possiveisTags}

        </div>
        
    `

    const partes = `
        <div id="${id}" class="div-linha ocorrencia-blocos-triangulo">

            <div class="bloco-linha">

                ${spanNumOrcs}

                <div class="bloco-principal">${blocoPrincipal}</div>

            </div>

            <div id="correcoes" class="bloco-linha">
                <div class="garantia-chamado" data-garantia-chamado="${id}">
                    <span class="garantia-chamado-rotulo">Garantia</span>
                    <span>Consultando…</span>
                </div>
                ${divCorrecoes.correcoes}
            </div>
            ${Object.keys(equipamentos || {}).length ? `
                <div class="bloco-linha ocorrencia-equipamentos-amplo">
                    ${tabEquipamentos(equipamentos)}
                </div>` : ''}
        </div>`

    return `
        <tr>
            <td>${partes}</td>
        </tr>`

}

async function marcarBuscarTecnico(input, id) {

    try {
        await enviar(`dados_ocorrencias/${id}/buscar_tecnico`, input.checked ? 'S' : 'N')
    } catch (err) {
        popup({ mensagem: `Falha ao marcar a opção BUSCAR TÉNICO no chamado <b>${id}</b>: Tente novamente.` })
    }

}

async function linPedidos(ped) {

    const {
        id,
        data,
        comentario,
        executor,
        empresa,
        pagamento,
        pedido,
        valor,
        anexos,
        fotos,
        autorizado_por
    } = ped

    const tabela = 'pedidos'
    const cor = '#4CAF50'

    const excluir = (executor == acesso.usuario || pode('ocorrencias.excluir_de_outros'))
        ? `<span 
            class="close" 
            style="font-size: 1.2rem; position: absolute; top: 5px; right: 15px;" 
            onclick="apagarGenerico('${id}', 'pedidos')">&times;</span>`
        : ''

    const bloco = `
        <div class="bloco-status-interno" style="border: 1px solid ${cor}; background-color: ${cor}1f;">

            ${excluir}
            ${labelDestaque('Executor', executor)}
            ${labelDestaque('Data', data)}
            ${labelDestaque('Comentário', comentario)}
            ${labelDestaque('Empresa a faturar', empresa)}
            ${labelDestaque('Pagamento', /^\d+$/.test(String(pagamento ?? '')) ? `${pagamento}x` : pagamento)}
            ${labelDestaque('Pedido', pedido)}
            ${labelDestaque('Autorizado por', autorizado_por)}
            ${labelDestaque('Valor', dinheiro(valor || 0))}

            <div class="painel-botoes">
                ${botaoAnexoStatus({ id, tabela, cor })}
                ${botaoFotoStatus({ id, tabela, cor })}
                ${botaoEditarStatus({ id, cor, funcao: `painelAdicionarPedido('${id}')` })}
            </div>

            <br>

            ${blocoAnexosCompleto({ id, tabela, anexos })}
            ${blocoFotosCompleto({ id, tabela, fotos })}

        </div>
    `

    return `
        <tr>
            <td>${bloco}</td>
        </tr>
    `

}

async function linRequisicoes(req) {

    const {
        data,
        comentario,
        avulso = 'N',
        id,
        executor,
        fotos,
        anexos,
        total_requisicao,
        volumes,
        transportadora,
        pedido
    } = req

    const cor = '#B12425'
    const tabela = 'requisicoes'
    const {
        pedido: numeroPedido
    } = pedido
            ? await recuperarDado('pedidos', pedido) || {}
            : {}

    const excluir = (executor == acesso.usuario || pode('ocorrencias.excluir_de_outros'))
        ? `<span 
            class="close" 
            style="font-size: 1.2rem; position: absolute; top: 5px; right: 15px;" 
            onclick="apagarGenerico('${id}', 'requisicoes')">&times;</span>`
        : ''

    const bloco = ` 
        <div class="bloco-status-interno" style="border: 1px solid ${cor}; background-color: ${cor}1f;">
            ${excluir}
            ${avulso == 'S' ? '<span><b>REQ AVULSA</b></span>' : ''}
            ${labelDestaque('Executor', executor)}
            ${labelDestaque('Data', data)}
            ${labelDestaque('Comentário', comentario)}
            ${labelDestaque('Número do Pedido', numeroPedido)}
            ${labelDestaque('Total Requisição', dinheiro(total_requisicao))}
            ${labelDestaque('Transportadora', transportadora)}
            ${labelDestaque('Volumes', volumes)}

            <div class="painel-botoes">
                ${botaoAnexoStatus({ id, tabela, cor })}
                ${botaoFotoStatus({ id, tabela, cor })}
                ${botaoEditarStatus({ id, cor, funcao: `formularioRequisicao('${id}')` })}

                <div style="background-color: ${cor};" 
                    class="contorno-botoes" onclick="gerarPdfRequisicao('${id}', true)">
                    <img src="imagens/pdfw.png" style="width: 1.5rem;">
                    <label>Visualizar</label>
                </div>

                <div style="background-color: ${cor}"
                    class="contorno-botoes"
                    onclick="gerarPdfRequisicao('${id}')">
                    <img src="imagens/pdfw.png" style="width: 1.5rem;">
                    <label>Baixar PDF</label>
                </div>
            </div>

            <br>

            ${blocoAnexosCompleto({ id, tabela, anexos })}
            ${blocoFotosCompleto({ id, tabela, fotos })}

        </div>
        `

    return `
    <tr>
        <td>${bloco}</td>
    </tr>
    `

}

async function linNotas(nota) {

    const {
        id,
        data,
        comentario,
        executor,
        n_nota,
        total,
        app,
        categoria,
        d_emi_inicial,
        anexos,
        fotos
    } = nota

    const cor = '#ff4500'
    const tabela = 'notas'
    // Nota é só consulta (24/11/2026, a pedido): entra pela emissão do GCS ou por importação, e o tipo é o
    // da natureza da nota. Sem excluir, editar, anexar ou foto (o servidor também recusa).

    const bloco = `
        <div class="bloco-status-interno" style="border: 1px solid ${cor}; background-color: ${cor}1f;">

            ${labelDestaque('Executor', executor || 'Integração')}
            ${labelDestaque('Data', data)}
            ${labelDestaque('Comentário', comentario)}
            ${labelDestaque('Nota', n_nota)}
            ${labelDestaque('Tipo', categoria)}
            ${labelDestaque('Valor', dinheiro(total))}
            ${labelDestaque('Data Emissão', d_emi_inicial)}

            ${pdfDanfe({ categoria, n_nota, id, total })}

            <br>

            ${blocoAnexosCompleto({ id, tabela, anexos })}
            ${blocoFotosCompleto({ id, tabela, fotos })}

        </div>
    `

    return `
        <tr>
            <td>${bloco}</td>
        </tr>
    `

}

async function linParceiros(par) {

    const {
        pedido,
        id,
        data,
        comentario,
        executor,
        anexos,
        fotos,
        totais,
        solicitacoes
    } = par

    const {
        pedido: numeroPedido
    } = pedido
            ? await recuperarDado('pedidos', pedido) || {}
            : {}

    // Com solicitação (mesmo cancelada) ou pagamento legado a LPU fica travada: sem editar nem excluir.
    const travada = Object.keys(solicitacoes || {}).length > 0 || Boolean(await recuperarDado('lista_pagamentos', id))

    const cor = '#0062d5'
    const tabela = 'parceiros'
    const excluir = !travada && (executor == acesso.usuario || pode('ocorrencias.excluir_de_outros'))
        ? `<span 
            class="close" 
            style="font-size: 1.2rem; position: absolute; top: 5px; right: 15px;" 
            onclick="apagarGenerico('${id}', 'parceiros')">&times;</span>`
        : ''

    const bloco = `
        <div class="bloco-status-interno" style="border: 1px solid ${cor}; background-color: ${cor}1f;">

            ${excluir}
            ${labelDestaque('Pedido', numeroPedido)}
            ${labelDestaque('Executor', executor)}
            ${labelDestaque('Data', data)}
            ${labelDestaque('Comentário', comentario)}
            ${labelDestaque('Total Parceiro', dinheiro(totais?.parceiro))}
            ${labelDestaque('Margem Disponível', dinheiro(totais?.margem))}
            ${labelDestaque('Desvio', dinheiro(totais?.desvio))}

            <div class="painel-botoes">
                ${botaoAnexoStatus({ id, tabela: 'parceiros', cor })}
                ${botaoFotoStatus({ id, tabela, cor })}
                ${travada ? '' : botaoEditarStatus({ id, cor, funcao: `formularioParceiro('${id}')` })}

                <div style="background-color: ${cor}" 
                    class="contorno-botoes" 
                    onclick="gerarPdfParceiro('${id}', true)">
                    <img src="imagens/pdfw.png" style="width: 1.5rem;">
                    <label>Visualizar</label>
                </div>

                <div style="background-color: ${cor}" 
                    class="contorno-botoes" 
                    onclick="gerarPdfParceiro('${id}')">
                    <img src="imagens/pdfw.png" style="width: 1.5rem;">
                    <label>Baixar PDF</label>
                </div>

                <div style="background-color: ${cor}" 
                    class="contorno-botoes" 
                    onclick="atualizarDadosParceiro('${id}')">
                    <img src="imagens/dinheirow.png" style="width: 1.5rem;">
                    <label>Solicitar pagamento parcial</label>
                </div>
                <div style="background-color: ${cor}" class="contorno-botoes" onclick="historicoPagamentosParceiro('${id}')">
                    <img src="imagens/historico.png" style="width: 1.5rem;">
                    <label>Pagamentos e saldo</label>
                </div>
            </div>

            <br>

            ${blocoAnexosCompleto({ id, tabela, anexos })}
            ${blocoFotosCompleto({ id, tabela, fotos })}

        </div>
    `

    return `
        <tr>
            <td>${bloco}</td>
        </tr>
    `

}

async function linMateriais(mat) {

    const {
        id,
        data,
        comentario,
        executor,
        rastreio,
        transportadora,
        data_saida,
        previsao,
        anexos,
        fotos
    } = mat

    const cor = '#b17724'
    const tabela = 'materiais'
    const excluir = (executor == acesso.usuario || pode('ocorrencias.excluir_de_outros'))
        ? `<span 
            class="close" 
            style="font-size: 1.2rem; position: absolute; top: 5px; right: 15px;" 
            onclick="apagarGenerico('${id}', 'materiais')">&times;</span>`
        : ''

    const bloco = `
        <div class="bloco-status-interno" style="border: 1px solid ${cor}; background-color: ${cor}1f;">

            ${excluir}
            ${labelDestaque('Executor', executor)}
            ${labelDestaque('Data', data)}
            ${labelDestaque('Comentário', comentario)}
            ${labelDestaque('Rastreio', rastreio)}
            ${labelDestaque('Transportadora', transportadora)}
            ${labelDestaque('Data de Saída', conversorData(data_saida))}
            ${labelDestaque('Data de Entrega', conversorData(previsao))}
            ${botaoAnexoStatus({ id, tabela: 'materiais', cor })}
            ${botaoFotoStatus({ id, tabela, cor })}
            ${botaoEditarStatus({ id, cor, funcao: `envioMaterial('${id}')` })}

            <br>

            ${blocoAnexosCompleto({ id, tabela, anexos })}
            ${blocoFotosCompleto({ id, tabela, fotos })}

        </div>
    `

    return `
        <tr>
            <td>${bloco}</td>
        </tr>
    `

}

async function linAnexos(doc) {

    const {
        id,
        link,
        formato,
        nome
    } = doc || {}

    return `
    <tr>
        <td>
            ${criarAnexoVisual(nome, link, `confirmarExclusaoDocAdicional('${id}')`)}
        </td>
    </tr>
`

}

async function verPdfOrcamento(idOcorrencia) {

    overlayAguarde()

    const pesquisa = await pesquisarDB({
        base: 'dados_orcamentos',
        filtros: {
            'dados_orcam.contrato': { op: '=', value: idOcorrencia }
        }
    })

    const idOrcamento = pesquisa?.resultados?.[0]?.id

    if (idOrcamento)
        await irPdf(idOrcamento)

    removerOverlay()

}

async function criarOrcamentoVinculado(idOcorrencia, idCorrecao) {

    overlayAguarde()

    const orcamento = await pesquisarDB({
        base: 'dados_orcamentos',
        filtros: {
            'dados_orcam.contrato': { op: '=', value: idOcorrencia }
        }
    })

    if (orcamento.resultados.length > 1)
        return popup({ mensagem: `Por alguma razão existem dois orçamentos com este número <b>${idOcorrencia}</b>, fale com o suporte.` })

    if (!orcamento.resultados.length && idOcorrencia.includes('ORC_'))
        return popup({ mensagem: `Não existe orçamento com este número <b>${idOcorrencia}</b>, o orçamento ${idOcorrencia} deve ter sido excluído.` })

    const { unidade, snapshots, correcoes } = await recuperarDado('dados_ocorrencias', idOcorrencia) || {}

    // Chave provisória para vínculo posterior;
    const empresa = snapshots?.empresa

    const lpu_ativa = empresa == 'BOTICARIO'
        ? 'LPU BOTICARIO'
        : empresa == 'ASSAÍ'
            ? 'LPU ASSAÍ'
            : 'LPU HOPE'

    // Equipamentos;
    const equipamentos = correcoes?.[idCorrecao]?.equipamentos || {}

    const dados_composicoes = {}

    for (const [chave, { quantidade }] of Object.entries(equipamentos)) {
        const { tipo, descricao, snapshots } = await recuperarDado('dados_composicoes', chave) || {}

        const custo = snapshots?.[lpu_ativa.toLowerCase()]?.[0] || 0

        dados_composicoes[chave] = {
            tipo,
            custo,
            descricao,
            codigo: chave,
            qtde: quantidade
        }
    }

    // Rascunho próprio: sem isso o orçamento do chamado ocupava o rascunho aberto nesta aba.
    sessionStorage.setItem('idEdicao', crypto.randomUUID())
    baseOrcamento({
        dados_composicoes,
        lpu_ativa,
        dados_orcam: {
            contrato: 'sequencial',
            omie_cliente: unidade,
            analista: acesso?.nome_completo || '',
            email_analista: acesso?.email || '',
            telefone: acesso?.telefone || ''
        },
        origem: {
            idOrcamento: orcamento?.resultados?.[0]?.id,
            idOcorrencia
        }
    })

    await telaCriarOrcamento()

    removerOverlay()

}

// Chamado próprio de um orçamento → outro chamado: o orçamento vira vinculado (slave) do escolhido e este
// chamado sai como excluído "Vinculado ao chamado ...". Só sem interações (o servidor recusa e explica).
function vincularChamadoOutro(idChamado) {

    const aberto = document.querySelector('[name="chamadoMaster"][data-slave]')
    if (aberto) {
        trazerJanelaParaFrente(aberto)
        if (aberto.dataset.slave !== idChamado)
            popup({ mensagem: `Já existe um <b>Vincular a outro chamado</b> aberto para o ${escaparAtributo(aberto.dataset.slave)}.<br>Conclua ou feche esse antes de abrir outro.` })
        return
    }

    controlesCxOpcoes.chamadoMaster = {
        base: 'vw_dados_ocorrencias',
        retornar: ['id'],
        ordenar: { path: 'timestamp', direcao: 'DESC' },
        colunas: {
            'Chamado': { chave: 'id' },
            'Unidade': { chave: 'cliente.nome' },
            'Cidade': { chave: 'cliente.cidade' },
            'Descrição': { chave: 'descricao' }
        }
    }

    const linhas = [
        {
            texto: `Escolha o chamado que o orçamento <b>${idChamado}</b> vai usar`,
            elemento: `<span class="opcoes" data-slave="${idChamado}" name="chamadoMaster" onclick="cxOpcoes('chamadoMaster')">Selecione</span>`
        },
        { texto: `O chamado ${idChamado} sai como excluído, com o motivo "Vinculado ao chamado ...". Desvincular o orçamento depois traz ele de volta.` }
    ]

    const botoes = [{ texto: 'Vincular', img: 'concluido', funcao: `confirmarVinculoChamado('${idChamado}')` }]

    popup({ linhas, botoes, titulo: `Vincular a outro chamado · ${idChamado}` })
}

async function confirmarVinculoChamado(slave) {

    const master = document.querySelector(`[name="chamadoMaster"][data-slave="${CSS.escape(slave)}"]`)?.textContent?.trim()

    if (!master || master == 'Selecione')
        return popup({ mensagem: 'Escolha um chamado' })

    if (master == slave)
        return popup({ mensagem: 'Os chamados são iguais!' })

    overlayAguarde()

    const { success, mensagem = 'Falha ao vincular: Fale com o suporte.' } = await enviarVinculo({ master, slave })

    if (success)
        removerTodosPopups()

    popup({ mensagem })
}

async function voltarOcorrencias() {

    criarMenus('inicial') // Resetar o menu;
    auxPendencias()
    await telaOcorrencias()

}

// ======================= Filtros do painel de ocorrências =======================
// Montagem instantânea: o painel sai na hora com as opções e as visões guardadas da última visita
// (memória + localStorage, por usuário) e a tabela carrega ao mesmo tempo. As listas são conferidas
// no servidor em segundo plano (mvw_opcoes_filtros + base filtros, com as regras de acesso de sempre)
// e só os menus fechados são trocados se algo mudou.
// Visões = grupos de filtros salvos (base filtros), compartilhados: todos menos cliente/técnico usam;
// só adm/diretoria criam, alteram, renomeiam e excluem.
// A barra "Filtrando por" mostra cada filtro ativo como etiqueta: clicar leva ao campo, o × tira só ele.

const PAG_OCORRENCIAS = 'ocorrencias'
const PATH_DATA_OCORRENCIAS = 'snapshots.ultimaCorrecao.*.dtCorrecao'
const PATH_PRAZO_OCORRENCIAS = 'snapshots.ultimaCorrecao.*.dtCorrecaoFinal'
const PATH_STATUS_OCORRENCIAS = 'snapshots.ultimaCorrecao.*.nome'
const PATH_AUTORIZACAO_OCORRENCIAS = 'snapshots.autorizacao'
const ORIGENS_FIXAS_OCORRENCIAS = ['atrasados_status', 'atrasados_data', 'data_de', 'data_ate']
// O chamado grava a sigla em cliente.estado: sem a lista na mvw_opcoes_filtros, as 27 UFs.
const UFS_OCORRENCIAS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']

const camposLivresOcorrencias = [
    { titulo: 'Chamado', path: 'chamados' },
    { titulo: 'Nº Série', path: 'equipamentos.*.serie' },
    { titulo: 'Cidade', path: 'snapshots.cliente.cidade' },
    { titulo: 'Descrição', path: 'descricao' },
    { titulo: 'Unidade', path: 'unidade' },
    { titulo: 'Autorização nº', path: 'correcoes.*.autorizacao' }
]

function camposListaOcorrencias() {
    return [
        { titulo: 'Criador', chave: 'criadores', path: 'usuario' },
        // Qualquer usuário pode ser gestor: mesma lista de logins do Criador.
        { titulo: 'Gestor Responsável', chave: 'criadores', path: 'gestor_responsavel' },
        // Serviço no lugar de Tipo, Sistema e a prioridade antiga (o sistema está nas Tags).
        { titulo: 'Serviço', chave: 'servicos', path: 'servico' },
        { titulo: 'Última Correção', chave: 'ultima_correcao', path: PATH_STATUS_OCORRENCIAS },
        { titulo: 'Solicitante', op: 'includes', chave: 'executores', path: 'correcoes.*.usuario' },
        { titulo: 'Executor', op: 'includes', chave: 'executores', path: 'snapshots.ultimaCorrecao.*.executor' },
        { titulo: 'Técnico', op: 'includes', chave: 'executores', path: 'snapshots.ultimaCorrecao.*.tecnico' },
        { titulo: 'Estado', chave: 'estados', path: 'cliente.estado' },
        ...(acesso?.permissao == 'cliente'
            ? []
            : [
                { titulo: 'Empresa', chave: 'empresas', path: 'empresa' },
                { titulo: 'Tags', chave: 'tags', path: 'tags.*.nome' }
            ])
    ]
}

const podeUsarVisoesOcorrencias = () => !['cliente', 'tecnico'].includes(acesso?.permissao)
const podeEditarVisoesOcorrencias = () => pode('ocorrencias.visoes_editar')

// ---------- Cache (memória + localStorage, por usuário) ----------
const memoriaFiltrosOcorrencias = {}

function cacheFiltrosOcorrencias(tipo, valor) {
    const chave = `filtrosOcorrencias:${tipo}:${acesso?.usuario || ''}`
    if (valor === undefined) {
        if (memoriaFiltrosOcorrencias[chave] !== undefined) return memoriaFiltrosOcorrencias[chave]
        try {
            return memoriaFiltrosOcorrencias[chave] = JSON.parse(localStorage.getItem(chave) || 'null')
        } catch {
            return null
        }
    }
    memoriaFiltrosOcorrencias[chave] = valor
    try { localStorage.setItem(chave, JSON.stringify(valor)) } catch { }
    return valor
}

async function buscarOpcoesFiltrosOcorrencias() {
    const dados = await recuperarDado('mvw_opcoes_filtros', 1)
    if (dados && typeof dados === 'object') cacheFiltrosOcorrencias('opcoes', dados)
}

async function buscarVisoesOcorrencias() {
    if (!podeUsarVisoesOcorrencias()) return
    const { resultados } = await pesquisarDB({ base: 'filtros', pagina: 1, limite: 200 }) || {}
    if (!Array.isArray(resultados)) return
    const visoes = resultados
        .filter(v => v?.id && !v.excluido)
        .map(({ id, nome, filtro }) => ({ id, nome: nome || 'Sem nome', filtro: filtro || {} }))
        .sort((a, b) => a.nome.localeCompare(b.nome))
    cacheFiltrosOcorrencias('visoes', visoes)
}

// Confere opções e visões no servidor sem travar a tela; redesenha só o que mudou.
async function atualizarListasFiltrosOcorrencias() {
    const antes = JSON.stringify([cacheFiltrosOcorrencias('opcoes'), cacheFiltrosOcorrencias('visoes')])
    const opcoesAntes = JSON.stringify(cacheFiltrosOcorrencias('opcoes'))

    await Promise.all([
        buscarOpcoesFiltrosOcorrencias().catch(erro => console.error('[filtros ocorrências] opções', erro)),
        buscarVisoesOcorrencias().catch(erro => console.error('[filtros ocorrências] visões', erro))
    ])

    if (!document.querySelector('.tela-ocorrencias')) return
    if (JSON.stringify(cacheFiltrosOcorrencias('opcoes')) !== opcoesAntes) trocarMenusFiltrosOcorrencias()
    if (JSON.stringify([cacheFiltrosOcorrencias('opcoes'), cacheFiltrosOcorrencias('visoes')]) !== antes)
        atualizarPainelFiltrosOcorrencias()
}

function opcoesFiltroOcorrencias(chave) {
    const lista = cacheFiltrosOcorrencias('opcoes')?.[chave]
    if (chave === 'estados' && !(Array.isArray(lista) && lista.some(Boolean))) return UFS_OCORRENCIAS
    return Array.isArray(lista) ? lista : []
}

function dropdownFiltroOcorrencias(conf) {
    return montarDropdownCheckbox({
        op: conf.op || '=',
        pag: PAG_OCORRENCIAS,
        titulo: conf.titulo,
        path: conf.path,
        funcao: 'paginarOcorrenciasDoInicio',
        opcoes: opcoesFiltroOcorrencias(conf.chave),
        vazio: cacheFiltrosOcorrencias('opcoes') ? 'Nenhuma opção' : 'Carregando opções…'
    })
}

// Opções novas do servidor: troca os menus fechados (o aberto fica como está para não sumir na mão).
function trocarMenusFiltrosOcorrencias() {
    camposListaOcorrencias().forEach(conf => {
        const drop = getDropdownElement(conf.path, PAG_OCORRENCIAS)
        if (!drop || drop.querySelector('.dropdown-menu')?.dataset.aberto === 'S') return
        drop.closest('.campo-pesquisa').outerHTML = dropdownFiltroOcorrencias(conf)
    })
}

// ---------- Leitura do estado (controles.ocorrencias.filtros) ----------
function regrasOcorrencias(path) {
    const atual = controles?.ocorrencias?.filtros?.[path]
    if (!atual) return []
    return Array.isArray(atual) ? [...atual] : [atual]
}

function gravarRegrasOcorrencias(path, regras) {
    controles.ocorrencias ??= {}
    controles.ocorrencias.filtros ??= {}
    if (!regras.length) delete controles.ocorrencias.filtros[path]
    else controles.ocorrencias.filtros[path] = regras.length === 1 ? regras[0] : regras
    if (!Object.keys(controles.ocorrencias.filtros).length) delete controles.ocorrencias.filtros
}

function valorTextoOcorrencias(path) {
    const f = controles?.ocorrencias?.filtros?.[path]
    return f && !Array.isArray(f) && !f.modo && !f.origem && f.op === 'includes' ? String(f.value ?? '') : ''
}

function valorAutorizacaoOcorrencias() {
    const f = controles?.ocorrencias?.filtros?.[PATH_AUTORIZACAO_OCORRENCIAS]
    return (!Array.isArray(f) && f?.value) || ''
}

function valorAtrasadosOcorrencias() {
    const regra = regrasOcorrencias(PATH_PRAZO_OCORRENCIAS).find(r => r?.origem === 'atrasados_data')
    return !regra ? '' : regra.op === '<d' ? 'Sim' : 'Não'
}

function valorDataOcorrencias(tipo) {
    return regrasOcorrencias(PATH_DATA_OCORRENCIAS).find(r => r?.origem === `data_${tipo}`)?.value || ''
}

// ---------- Escrita do estado (só mexem em controles; quem chama aplica) ----------
function definirTextoOcorrencias(path, valor) {
    gravarRegrasOcorrencias(path, valor ? [{ op: 'includes', value: valor }] : [])
}

function definirAutorizacaoOcorrencias(valor) {
    gravarRegrasOcorrencias(PATH_AUTORIZACAO_OCORRENCIAS, valor ? [{ op: '=', value: valor }] : [])
}

function definirDataOcorrencias(tipo, valor) {
    const origem = `data_${tipo}`
    const regras = regrasOcorrencias(PATH_DATA_OCORRENCIAS).filter(r => r?.origem !== origem)
    if (valor) regras.push({ op: tipo === 'de' ? '>=d' : '<=d', value: valor, origem })
    gravarRegrasOcorrencias(PATH_DATA_OCORRENCIAS, regras)
}

// Atrasado = data limite (dtCorrecaoFinal; o snapshot usa a inicial quando não há final)
// de ontem para trás, e ainda não terminado. Mesma regra de vw_correcoes_responsavel.
// A data vai como AAAA-MM-DD: assim o servidor compara só a data. Com DD/MM/AAAA ele comparava
// em milissegundos (meia-noite UTC x meia-noite local) e as correções de hoje entravam como atrasadas.
function definirAtrasadosOcorrencias(valor) {
    const agora = dataServidor()
    const hoje = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`

    const regrasStatus = regrasOcorrencias(PATH_STATUS_OCORRENCIAS).filter(r => r?.origem !== 'atrasados_status')
    // Versões antigas gravavam a regra na data inicial: limpa de lá também.
    const regrasInicial = regrasOcorrencias(PATH_DATA_OCORRENCIAS).filter(r => r?.origem !== 'atrasados_data')
    const regrasPrazo = regrasOcorrencias(PATH_PRAZO_OCORRENCIAS).filter(r => r?.origem !== 'atrasados_data')

    if (valor) {
        regrasStatus.push(...regrasNaoTerminado('atrasados_status'))
        // Etapas de espera não têm tarefa com prazo: nunca contam como atrasadas.
        if (valor == 'Sim') regrasStatus.push(...['ORÇAMENTO CRIADO', 'REPROVADO', 'POC', 'SEM RETORNO DO CLIENTE'].map(value => ({ op: '!=', value, origem: 'atrasados_status' })))
        regrasPrazo.push({ op: valor == 'Sim' ? '<d' : '>=d', value: hoje, origem: 'atrasados_data' })
    }

    gravarRegrasOcorrencias(PATH_STATUS_OCORRENCIAS, regrasStatus)
    gravarRegrasOcorrencias(PATH_DATA_OCORRENCIAS, regrasInicial)
    gravarRegrasOcorrencias(PATH_PRAZO_OCORRENCIAS, regrasPrazo)
}

// ---------- Montagem ----------
function criarPesquisas() {
    const divF1 = document.querySelector('#filtros1')
    const divF2 = document.querySelector('#filtros2')
    if (!divF1 || !divF2) return

    controles.ocorrencias ??= {}

    divF1.innerHTML = camposLivresOcorrencias.map(({ titulo, path }) => `
        <div class="campo-pesquisa pesquisa-livre">
            <label for="campo_${path}">${titulo}</label>
            <div class="pesquisa">
                <img src="imagens/pesquisar4.png" alt="">
                <input id="campo_${path}" placeholder="${titulo}" autocomplete="off"
                    oninput="digitarPesquisaOcorrencias('${path}', this)"
                    onkeydown="if (event.key === 'Enter') pesquisarOcorrencias('${path}', this.value)">
                <button type="button" class="pesquisa-limpar" title="Limpar" onclick="pesquisarOcorrencias('${path}', '')">×</button>
            </div>
        </div>`).join('')

    const alternador = (titulo, tipo, funcao) => `
        <div class="campo-pesquisa campo-alternador" data-alternador="${tipo}">
            <label style="color: white;">${titulo}</label>
            <div class="alternador-filtro">
                ${['', 'Sim', 'Não'].map(v => `
                    <button type="button" data-valor="${v}" onclick="${funcao}(this.dataset.valor)">${v || 'Todos'}</button>`).join('')}
            </div>
        </div>`

    const datas = [['De', 'de'], ['Até', 'ate']].map(([titulo, tipo]) => `
        <div class="campo-pesquisa campo-data" data-data="${tipo}">
            <label style="color: white;">${titulo}</label>
            <input type="date" data-operador="${titulo}" onchange="filtrarPorData(this)">
        </div>`).join('')

    divF2.innerHTML = [
        ...camposListaOcorrencias().map(dropdownFiltroOcorrencias),
        alternador('Autorização', 'autorizacao', 'filtrarAutorizados'),
        alternador('Atrasados', 'atrasados', 'filtrarAtrasados'),
        datas
    ].join('')

    atualizarPainelFiltrosOcorrencias()
}

// Campos, visões e etiquetas refletem sempre controles.ocorrencias.filtros
// (inclusive quando outra tela monta o filtro: atalhos, central de chamados, status).
function atualizarPainelFiltrosOcorrencias() {
    if (!document.querySelector('#filtros1')) return
    sincronizarCamposOcorrencias()
    renderizarVisoesOcorrencias()
    renderizarFiltrosAtivosOcorrencias()
}

function sincronizarCamposOcorrencias() {
    camposLivresOcorrencias.forEach(({ path }) => {
        const input = document.getElementById(`campo_${path}`)
        if (!input) return
        const valor = valorTextoOcorrencias(path)
        // Quem está digitando não perde o texto (a pesquisa entra na pausa).
        if (document.activeElement !== input) input.value = valor
        input.closest('.campo-pesquisa')?.classList.toggle('ativo', !!valor)
    })

    camposListaOcorrencias().forEach(({ path }) => atualizarVisualDropdown(path, PAG_OCORRENCIAS))

    const alternadores = {
        autorizacao: valorAutorizacaoOcorrencias(),
        atrasados: valorAtrasadosOcorrencias()
    }
    for (const [tipo, valor] of Object.entries(alternadores)) {
        const campo = document.querySelector(`.campo-alternador[data-alternador="${tipo}"]`)
        if (!campo) continue
        campo.classList.toggle('ativo', !!valor)
        campo.querySelectorAll('button').forEach(b => b.classList.toggle('selecionado', b.dataset.valor === valor))
    }

    ;['de', 'ate'].forEach(tipo => {
        const campo = document.querySelector(`.campo-data[data-data="${tipo}"]`)
        if (!campo) return
        const valor = valorDataOcorrencias(tipo)
        campo.querySelector('input').value = valor
        campo.classList.toggle('ativo', !!valor)
    })
}

// ---------- Barra "Filtrando por" ----------
let resumoFiltrosAtivosOcorrencias = []

function tituloPathOcorrencias(path) {
    const conhecido = [...camposLivresOcorrencias, ...camposListaOcorrencias()].find(c => c.path === path)
    if (conhecido) return conhecido.titulo
    return { id: 'Chamado (ID)', [PATH_STATUS_OCORRENCIAS]: 'Última Correção' }[path] || path
}

function resumirValoresOcorrencias(valores) {
    return valores.length <= 2
        ? valores.join(', ')
        : `${valores.slice(0, 2).join(', ')} +${valores.length - 2}`
}

function regraConhecidaOcorrencias(path, regra, livres, listas) {
    if (ORIGENS_FIXAS_OCORRENCIAS.includes(regra?.origem)) return true
    if (path === PATH_AUTORIZACAO_OCORRENCIAS) return true
    if (livres.has(path) && !regra?.modo && !regra?.origem && regra?.op === 'includes') return true
    if (listas.has(path) && regra?.modo === 'OR' && regra?.origem === 'dropdown') return true
    return false
}

function resumoFiltrosOcorrencias() {
    const itens = []
    const filtros = controles?.ocorrencias?.filtros || {}
    const listasConf = camposListaOcorrencias()
    const livres = new Set(camposLivresOcorrencias.map(c => c.path))
    const listas = new Set(listasConf.map(c => c.path))
    const data = v => { const [a, m, d] = String(v).split('-'); return d ? `${d}/${m}/${a}` : v }

    camposLivresOcorrencias.forEach(({ titulo, path }) => {
        const valor = valorTextoOcorrencias(path)
        if (valor) itens.push({ titulo, valor, focar: `#campo_${CSS.escape(path)}`, remover: () => definirTextoOcorrencias(path, '') })
    })

    listasConf.forEach(({ titulo, path }) => {
        const marcados = valoresMarcadosDropdown(path, PAG_OCORRENCIAS)
        if (!marcados.length) return
        itens.push({
            titulo,
            valor: resumirValoresOcorrencias(marcados),
            dica: marcados.join('\n'),
            abrir: path,
            remover: () => limparFiltroDropdown(path, PAG_OCORRENCIAS)
        })
    })

    const autorizacao = valorAutorizacaoOcorrencias()
    if (autorizacao) itens.push({ titulo: 'Autorização', valor: autorizacao, focar: '.campo-alternador[data-alternador="autorizacao"] button', remover: () => definirAutorizacaoOcorrencias('') })

    const atrasados = valorAtrasadosOcorrencias()
    if (atrasados) itens.push({ titulo: 'Atrasados', valor: atrasados, focar: '.campo-alternador[data-alternador="atrasados"] button', remover: () => definirAtrasadosOcorrencias('') })

    ;[['de', 'De'], ['ate', 'Até']].forEach(([tipo, titulo]) => {
        const valor = valorDataOcorrencias(tipo)
        if (valor) itens.push({ titulo, valor: data(valor), focar: `.campo-data[data-data="${tipo}"] input`, remover: () => definirDataOcorrencias(tipo, '') })
    })

    // Filtros que não têm campo no painel (atalhos, links de outras telas): etiqueta própria com ×.
    for (const path of Object.keys(filtros)) {
        const regras = regrasOcorrencias(path)
        const sobras = regras.filter(r => !regraConhecidaOcorrencias(path, r, livres, listas))
        if (!sobras.length) continue
        const valores = sobras
            .flatMap(r => r?.modo === 'OR' ? (r.regras || []) : [r])
            .map(r => `${r?.op && !['=', 'includes'].includes(r.op) ? `${r.op} ` : ''}${r?.value ?? ''}`)
        itens.push({
            titulo: tituloPathOcorrencias(path),
            valor: resumirValoresOcorrencias(valores),
            dica: valores.join('\n'),
            remover: () => gravarRegrasOcorrencias(path, regras.filter(r => !sobras.includes(r)))
        })
    }

    return itens
}

function renderizarFiltrosAtivosOcorrencias() {
    const div = document.querySelector('#filtros-ativos-ocorrencias')
    if (!div) return

    const itens = resumoFiltrosAtivosOcorrencias = resumoFiltrosOcorrencias()
    div.classList.toggle('vazio', !itens.length)

    if (!itens.length) {
        div.innerHTML = '<span class="filtros-ativos-titulo">Sem filtros: mostrando todos os chamados</span>'
        return
    }

    div.innerHTML = `
        <span class="filtros-ativos-titulo">Filtrando por</span>
        ${itens.map((item, i) => `
            <span class="filtro-ativo" title="${escaparAtributo(item.dica || `${item.titulo}: ${item.valor}`)}">
                <span class="filtro-ativo-texto" onclick="focarFiltroAtivoOcorrencias(${i})">
                    <small>${escaparAtributo(item.titulo)}</small>${escaparAtributo(item.valor)}
                </span>
                <button type="button" title="Tirar este filtro" onclick="removerFiltroAtivoOcorrencias(${i})">×</button>
            </span>`).join('')}
        <button type="button" class="filtros-ativos-limpar" onclick="limparFiltroOcorrencias()">Limpar tudo</button>
    `
}

async function removerFiltroAtivoOcorrencias(indice) {
    const item = resumoFiltrosAtivosOcorrencias[indice]
    if (!item) return
    item.remover()
    await aplicarFiltrosOcorrencias()
}

function focarFiltroAtivoOcorrencias(indice) {
    const item = resumoFiltrosAtivosOcorrencias[indice]
    if (!item) return
    if (item.abrir) {
        const botao = getDropdownElement(item.abrir, PAG_OCORRENCIAS)?.querySelector('.filtro-dropdown-botao')
        if (botao) {
            botao.scrollIntoView({ block: 'nearest' })
            if (botao.closest('.filtro-dropdown').querySelector('.dropdown-menu')?.dataset.aberto !== 'S') toggleDropdown(botao)
        }
        return
    }
    const alvo = item.focar && document.querySelector(item.focar)
    alvo?.scrollIntoView({ block: 'nearest' })
    alvo?.focus()
}

// ---------- Visões salvas ----------
// Compara filtros como conjunto (ordem das regras não importa); a data do "Atrasados" é sempre
// a de hoje, então não conta como alteração.
function assinaturaFiltrosOcorrencias(valor) {
    if (Array.isArray(valor)) return `[${valor.map(assinaturaFiltrosOcorrencias).sort().join(',')}]`
    if (valor && typeof valor === 'object') {
        const chaves = Object.keys(valor)
            .filter(k => !(k === 'value' && valor.origem === 'atrasados_data'))
            .sort()
        return `{${chaves.map(k => `${JSON.stringify(k)}:${assinaturaFiltrosOcorrencias(valor[k])}`).join(',')}}`
    }
    return JSON.stringify(valor ?? null)
}

function visaoAtivaOcorrencias() {
    const id = controles?.ocorrencias?.idFiltro
    return id ? (cacheFiltrosOcorrencias('visoes') || []).find(v => v.id === id) || null : null
}

function visaoModificadaOcorrencias(visao = visaoAtivaOcorrencias()) {
    return !!visao && assinaturaFiltrosOcorrencias(visao.filtro || {}) !== assinaturaFiltrosOcorrencias(controles?.ocorrencias?.filtros || {})
}

function renderizarVisoesOcorrencias() {
    const div = document.querySelector('#visoes-ocorrencias')
    if (!div) return

    if (!podeUsarVisoesOcorrencias()) {
        div.hidden = true
        return
    }

    const visoes = cacheFiltrosOcorrencias('visoes')
    const ativa = visaoAtivaOcorrencias()
    const modificada = visaoModificadaOcorrencias(ativa)
    const editar = podeEditarVisoesOcorrencias()
    const temFiltros = Object.keys(controles?.ocorrencias?.filtros || {}).length > 0

    // Mexeu nos filtros: a tela já não é a visão, então ela é esquecida (nada de "alterada"/"substituir").
    // Alterar uma visão é sempre pelo ✎ dela.
    if (modificada) {
        delete controles.ocorrencias.idFiltro
        delete controles.ocorrencias.nomeFiltro
    }
    const idAtiva = modificada ? null : ativa?.id

    const chips = (visoes || []).map(v => {
        const eAtiva = v.id === idAtiva
        const id = escaparAtributo(v.id)
        return `
            <span class="visao-chip ${eAtiva ? 'ativa' : ''}">
                <button type="button" class="visao-nome" onclick="alternarVisaoOcorrencias('${id}')"
                    title="${eAtiva ? 'Clique para sair desta visão' : 'Aplicar esta visão'}">
                    ${eAtiva ? '<span class="visao-check">✓</span>' : ''}${escaparAtributo(v.nome)}
                </button>
                ${editar ? `<button type="button" class="visao-editar" title="Editar visão" onclick="formFiltro('${id}')">✎</button>` : ''}
            </span>`
    }).join('')

    const vazio = !visoes
        ? '<span class="visoes-vazio">Carregando…</span>'
        : !visoes.length
            ? `<span class="visoes-vazio">Nenhuma visão salva${editar ? ': monte os filtros e salve aqui' : ''}</span>`
            : ''

    // Só adm/diretoria: "+ Nova visão" guarda o que está na tela.
    const acoes = []
    if (editar)
        acoes.push('<button type="button" class="visao-acao" onclick="formFiltro()">+ Nova visão</button>')

    div.hidden = false
    div.innerHTML = `
        <span class="visoes-titulo">Visões</span>
        ${chips}${vazio}
        ${acoes.length ? `<span class="visoes-acoes">${acoes.join('')}</span>` : ''}
    `
}

async function aplicarVisaoOcorrencias(id) {
    const visao = (cacheFiltrosOcorrencias('visoes') || []).find(v => v.id === id)
    if (!visao) return

    controles.ocorrencias ??= {}
    controles.ocorrencias.idFiltro = visao.id
    controles.ocorrencias.nomeFiltro = visao.nome
    controles.ocorrencias.filtros = structuredClone(visao.filtro || {})
    if (!Object.keys(controles.ocorrencias.filtros).length) delete controles.ocorrencias.filtros

    // "Atrasados" salvo numa visão vale para hoje, não para o dia em que foi salvo.
    const atrasados = valorAtrasadosOcorrencias()
    if (atrasados) definirAtrasadosOcorrencias(atrasados)

    await aplicarFiltrosOcorrencias()
}

// Clicar na visão selecionada sai dela (e limpa os filtros); em outra, aplica.
async function alternarVisaoOcorrencias(id) {
    if (controles?.ocorrencias?.idFiltro === id && !visaoModificadaOcorrencias()) return limparFiltroOcorrencias()
    await aplicarVisaoOcorrencias(id)
}

function guardarVisaoNoCacheOcorrencias(visao, remover = false) {
    const visoes = (cacheFiltrosOcorrencias('visoes') || []).filter(v => v.id !== visao.id)
    if (!remover) visoes.push(visao)
    visoes.sort((a, b) => a.nome.localeCompare(b.nome))
    cacheFiltrosOcorrencias('visoes', visoes)
}

// Etiquetas de um conjunto de filtros qualquer (ex.: o que a visão guarda), sem mexer na tela.
function resumoDeFiltrosOcorrencias(filtros) {
    controles.ocorrencias ??= {}
    const atual = controles.ocorrencias.filtros
    controles.ocorrencias.filtros = filtros
    try {
        return resumoFiltrosOcorrencias()
    } finally {
        if (atual === undefined) delete controles.ocorrencias.filtros
        else controles.ocorrencias.filtros = atual
    }
}

function listaResumoOcorrencias(itens) {
    const li = itens.map(i => `<li><b>${escaparAtributo(i.titulo)}:</b> ${escaparAtributo(i.dica ? i.dica.split('\n').join(', ') : i.valor)}</li>`).join('')
    return `<ul style="margin: 0; padding-left: 1.2rem; text-align: left; max-width: 420px;">${li || '<li>Nenhum filtro</li>'}</ul>`
}

// Sem id: nova visão com os filtros atuais. Com id: renomear, trocar os filtros pelos da tela ou excluir.
async function formFiltro(id) {
    const visao = id ? (cacheFiltrosOcorrencias('visoes') || []).find(v => v.id === id) : null

    // Visão nova guarda o que está na tela: sem filtro marcado, explica como fazer.
    if (!visao && !Object.keys(controles?.ocorrencias?.filtros || {}).length)
        return popup({
            titulo: 'Nova visão',
            mensagem: 'Marque primeiro os filtros que a visão deve guardar (status, criador, estado...) e depois clique em <b>+ Nova visão</b> para dar um nome.'
        })

    const linhas = [
        {
            texto: 'Nome da visão',
            elemento: `<input name="nome_visao" value="${escaparAtributo(visao?.nome || '')}" placeholder="Ex.: Acompanhar chamados"
                onkeydown="if (event.key === 'Enter') salvarFiltro(${visao ? `'${escaparAtributo(visao.id)}'` : ''})">`
        }
    ]

    const telaTemFiltros = Object.keys(controles?.ocorrencias?.filtros || {}).length > 0
    const telaDiferente = visao && telaTemFiltros && visaoModificadaOcorrencias(visao)

    if (!visao)
        linhas.push({ texto: 'Filtros que serão salvos', elemento: listaResumoOcorrencias(resumoFiltrosOcorrencias()) })
    else {
        linhas.push({ texto: 'Filtros guardados nesta visão', elemento: listaResumoOcorrencias(resumoDeFiltrosOcorrencias(structuredClone(visao.filtro || {}))) })
        if (telaDiferente)
            linhas.push({ texto: 'Filtros na tela agora', elemento: listaResumoOcorrencias(resumoFiltrosOcorrencias()) })
    }

    const idVisao = visao ? `'${escaparAtributo(visao.id)}'` : ''
    const botoes = [
        {
            img: 'concluido',
            texto: visao ? 'Salvar nome' : 'Salvar visão',
            funcao: `salvarFiltro(${idVisao})`
        }
    ]

    if (telaDiferente)
        botoes.push({ img: 'atualizar', texto: 'Trocar pelos filtros da tela', funcao: `salvarFiltro(${idVisao}, true)` })

    if (visao)
        botoes.push({ img: 'cancel', texto: 'Excluir visão', funcao: `confirmarExcluirFiltro(${idVisao})` })

    popup({ botoes, linhas, titulo: visao ? 'Editar visão' : 'Nova visão' })
    setTimeout(() => document.querySelector('[name="nome_visao"]')?.focus(), 50)
}

// usarTela: a visão existente passa a guardar os filtros que estão na tela.
async function salvarFiltro(id, usarTela = false) {
    if (!podeEditarVisoesOcorrencias()) return

    const nome = document.querySelector('[name="nome_visao"]')?.value.trim() || 'Sem nome'
    const existente = id ? (cacheFiltrosOcorrencias('visoes') || []).find(v => v.id === id) : null
    const filtrosTela = structuredClone(controles?.ocorrencias?.filtros || {})

    const visao = existente
        ? { ...existente, nome, ...(usarTela ? { filtro: filtrosTela } : {}) }
        : { id: crypto.randomUUID(), nome, filtro: filtrosTela }

    overlayAguarde()
    await enviar(`filtros/${visao.id}`, visao)
    guardarVisaoNoCacheOcorrencias(visao)

    if (!existente || usarTela || controles?.ocorrencias?.idFiltro === visao.id) {
        controles.ocorrencias ??= {}
        controles.ocorrencias.idFiltro = visao.id
        controles.ocorrencias.nomeFiltro = visao.nome
    }

    removerPopup()
    removerOverlay()
    atualizarPainelFiltrosOcorrencias()
}

async function confirmarExcluirFiltro(id) {
    const nome = (cacheFiltrosOcorrencias('visoes') || []).find(v => v.id === id)?.nome || ''
    const botoes = [
        { texto: 'Excluir', fechar: true, img: 'concluido', funcao: `excluirFiltroOcorrencias('${escaparAtributo(id)}')` }
    ]
    popup({ mensagem: `Excluir a visão <b>${escaparAtributo(nome)}</b> para todos?`, botoes, removerAnteriores: true })
}

// Excluir a visão não mexe nos filtros que estão aplicados.
async function excluirFiltroOcorrencias(id) {
    overlayAguarde()
    await deletar(`filtros/${id}`)
    guardarVisaoNoCacheOcorrencias({ id }, true)
    if (controles?.ocorrencias?.idFiltro === id) {
        delete controles.ocorrencias.idFiltro
        delete controles.ocorrencias.nomeFiltro
    }
    removerOverlay()
    atualizarPainelFiltrosOcorrencias()
}

// ---------- Aplicar ----------
async function aplicarFiltrosOcorrencias() {
    atualizarPainelFiltrosOcorrencias()
    await paginarOcorrenciasDoInicio()
}

// Filtro novo volta para a página 1 (senão a página 5 de antes pode nem existir).
async function paginarOcorrenciasDoInicio() {
    if (controles.ocorrencias) controles.ocorrencias.pagina = 1
    await paginacao(PAG_OCORRENCIAS)
}

// Marcar no menu atualiza etiquetas e visões na hora; a consulta sai na pausa (dropdown.js).
document.addEventListener('filtro-dropdown-alterado', evento => {
    if (evento.detail?.pag === PAG_OCORRENCIAS) atualizarPainelFiltrosOcorrencias()
})

async function limparFiltroOcorrencias() {
    if (controles.ocorrencias) {
        delete controles.ocorrencias.nomeFiltro
        delete controles.ocorrencias.idFiltro
        delete controles.ocorrencias.filtros
    }
    Object.values(timersPesquisaOcorrencias).forEach(clearTimeout)
    camposLivresOcorrencias.forEach(({ path }) => {
        const input = document.getElementById(`campo_${path}`)
        if (input) input.value = ''
    })
    await aplicarFiltrosOcorrencias()
}

async function filtrarAutorizados(valor) {
    definirAutorizacaoOcorrencias(typeof valor === 'string' ? valor : valor?.value || '')
    await aplicarFiltrosOcorrencias()
}

async function filtrarAtrasados(valor) {
    definirAtrasadosOcorrencias(typeof valor === 'string' ? valor : valor?.value || '')
    await aplicarFiltrosOcorrencias()
}

async function filtrarPorData(input) {
    definirDataOcorrencias(input.dataset.operador === 'De' ? 'de' : 'ate', input.value)
    await aplicarFiltrosOcorrencias()
}

// Pesquisa livre: entra sozinha na pausa da digitação (ou na hora com Enter).
const timersPesquisaOcorrencias = {}
const ESPERA_PESQUISA_OCORRENCIAS_MS = 700

function digitarPesquisaOcorrencias(path, input) {
    clearTimeout(timersPesquisaOcorrencias[path])
    timersPesquisaOcorrencias[path] = setTimeout(() => pesquisarOcorrencias(path, input.value), ESPERA_PESQUISA_OCORRENCIAS_MS)
}

async function pesquisarOcorrencias(path, valor) {
    clearTimeout(timersPesquisaOcorrencias[path])
    valor = String(valor ?? '').trim()

    const campo = document.getElementById(`campo_${path}`)
    if (campo && campo.value.trim() !== valor) campo.value = valor

    if (valorTextoOcorrencias(path) === valor && regrasOcorrencias(path).length === (valor ? 1 : 0)) {
        atualizarPainelFiltrosOcorrencias()
        return
    }

    definirTextoOcorrencias(path, valor)
    await aplicarFiltrosOcorrencias()
}


async function auxPendencias() {
    try {

        const divPendencias = document.querySelector('.painel-pendencias')

        if (!divPendencias)
            return

        // Ferramentas e materiais ficam num bloco reservado no topo (js/colaboradores.js).
        const [
            {
                contagens,
                contagens_adicionais
            } = {},
            reservado
        ] = await Promise.all([
            recuperarDado('mvw_contagem_ultima_correcao', acesso?.empresa).then(d => d || {}),
            atalhosColaboradoresHTML()
        ])

        const atalhos = [...contagens ?? [], ...contagens_adicionais ?? []]
            .map(item => {

                const {
                    chave,
                    local,
                    nome,
                    quantidade,
                    cor
                } = item || {}

                return `
                    <div class="pill" onclick="atalhoAuxiliar('${chave}', '${local}')">
                        <span class="pill-a" style="background-color: ${cor};">${quantidade}</span>
                        <span class="pill-b">${nome}</span>
                    </div>
                `
            })
            .join('')

        divPendencias.innerHTML = reservado + (atalhos || `
            <div class="atalhos-menu">
                <img src="gifs/interrogacao.gif">
                <span>Não disponível</span>
            </div>
        `)

    } catch (err) {
        console.error(err)
    }
}

async function atalhoAuxiliar(termo, chave, op = '=') {

    controles.ocorrencias ??= {}
    controles.ocorrencias.filtros = {}
    // O atalho troca todos os filtros: sai da visão salva que estiver aplicada.
    delete controles.ocorrencias.idFiltro
    delete controles.ocorrencias.nomeFiltro

    controles.ocorrencias.filtros[chave] = {
        modo: 'OR',
        origem: 'dropdown',
        regras: [
            { op, value: termo }
        ]
    }

    if (termo == 'todos')
        delete controles.ocorrencias.filtros

    if (document.querySelector('.tela-ocorrencias')) {
        await aplicarFiltrosOcorrencias()
    } else
        await telaOcorrencias()

}

// Gestor de um usuário pela hierarquia do RH: o cadastro do usuário (clientes.usuario) aponta o
// gestor em clientes.gestor (id do cadastro). Devolve o login do gestor, ou null se não houver
// (sem cadastro, sem gestor, gestor sem login, desligado ou excluído). Falha na consulta não trava o formulário.
async function gestorDoUsuario(usuario) {
    if (!usuario) return null
    try {
        const { resultados = [] } = await pesquisarDB({
            base: 'clientes',
            filtros: { usuario: { op: '=', value: usuario } },
            pagina: 1,
            limite: 10
        }) || {}
        const cadastro = resultados.find(c => !c.excluido && c.gestor) || null
        if (!cadastro) return null
        const gestor = await recuperarDado('clientes', cadastro.gestor)
        if (!gestor?.usuario || gestor.excluido || gestor.desligado) return null
        return gestor.usuario
    } catch (erro) {
        console.warn('[Ocorrências] gestor do usuário', erro)
        return null
    }
}

async function formularioOcorrencia(idOcorrencia) {

    try {

        overlayAguarde()

        if (!LPUS) {
            const { lpus } = await recuperarDado('mvw_lpus', 1) || {}
            LPUS = lpus
        }

        const ocorrencia = await recuperarDado('dados_ocorrencias', idOcorrencia) || {}

        const {
            data_solicitacao,
            unidade = unidadeOrc,
            snapshots,
            anexos,
            fotos,
            descricao,
            servico,
            endereco: enderecoChamado
        } = ocorrencia || {}

        // Gestor Responsável: chamado novo já vem com o gestor de quem está criando (hierarquia do RH).
        const gestorResponsavel = idOcorrencia
            ? ocorrencia.gestor_responsavel || null
            : await gestorDoUsuario(acesso.usuario)

        const equipamentos = (
            await Promise.all(
                Object.values(ocorrencia?.equipamentos || {})
                    .map(equip => maisLabel(equip))
            )
        ).join('')

        const cliente = unidade
            ? await recuperarDado('clientes', unidade)
            : snapshots?.cliente || {}

        const a = Object
            .entries(anexos || {})
            .map(([idAnexo, anexo]) => criarAnexoVisual(anexo.nome, anexo.link, `removerAnexo(this, '${idAnexo}', '${idOcorrencia}')`))
            .join('')

        // Serviço (30/11/2026) no lugar de Tipo, Sistema e a "prioridade" antiga: o sistema vem em tags pelos itens
        // do orçamento (gcs migrations/servico-tags-chamado.sql). Os campos antigos ficam só com os dados de antes.
        const pesqServico = servico ? await recuperarDado('servicos_chamado', servico) : null

        // Campos pesquisáveis de lista fechada (js/campos_gcs.js): o texto só busca, só vale item da lista.
        const escolha = (fonte, name, valor, rotulo, placeholder, extra = {}) =>
            campoEscolhaHtml({ fonte, name, valor: valor ?? '', rotulo: rotulo || (valor ? String(valor) : ''), placeholder, ...extra })

        const linhas = [
            {
                texto: 'Unidade de Manutenção',
                // Trocou a unidade: o endereço volta para o principal dela (js/enderecos.js).
                elemento: escolha('unidades', 'unidade', unidade, cliente?.nome, 'Nome, CNPJ, endereço, cidade…', { aoMudar: 'unidadeEscolhidaChamado' })
            },
            {
                // Vários endereços por cliente (js/enderecos.js): troca ou cadastra um novo aqui mesmo.
                texto: 'Endereço',
                elemento: seletorEnderecoHtml({ clienteId: unidade || '', foto: enderecoChamado, contexto: 'chamado', ref: idOcorrencia || '' })
            },
            {
                texto: 'Gestor Responsável',
                elemento: escolha('usuarios', 'gestor_responsavel', gestorResponsavel, gestorResponsavel, 'Pesquisar usuário…')
            },
            {
                texto: 'Serviço',
                elemento: escolha('servicos_chamado', 'servico', servico, pesqServico?.nome, 'Corretiva, instalação, venda…')
            },
            {
                texto: 'Data da Solicitação',
                elemento: `<input name="data_solicitacao" type="date" value="${data_solicitacao || ''}">`
            },
            {
                texto: 'Descrição',
                editor: descricao || ''
            },
            {
                elemento: secaoEquipamentosHtml('Registro de peças ou equipamentos', equipamentos, '')
            },
            {
                texto: 'Anexos',
                elemento: zonaAnexosHtml({ existentes: a })
            },
            {
                texto: 'Fotos',
                elemento: await blocoAuxiliarFotos(fotos, idOcorrencia)
            }
        ]

        const botoes = [
            { img: 'concluido', texto: 'Salvar', funcao: idOcorrencia ? `salvarOcorrencia('${idOcorrencia}')` : 'salvarOcorrencia()' },
        ]

        const titulo = idOcorrencia ? 'Editar Ocorrência' : 'Criar Ocorrência'

        popup({ linhas, botoes, titulo })

        visibilidadeFotos()

        // Limpeza da variável para novos;
        unidadeOrc = null

        removerOverlay()

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao abrir o formulário: Fale com o suporte.' })
    }

}

// GARANTIA DO CHAMADO
// A regra roda no servidor ao salvar (garantia_chamados.js); aqui só mostra a situação
// e limita os status quando a garantia acabou.
async function consultarGarantias(ids) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
    const resposta = await fetch(`${api}/garantia-chamados`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids })
    })
    if (!resposta.ok) throw new Error('Falha ao consultar a garantia.')
    return resposta.json()
}

function textoGarantia(garantia) {
    if (!garantia || garantia.situacao === 'sem_inicio') return ''
    const fim = garantia.fim.split('-').reverse().join('/')
    const origem = garantia.origem === 'nota' ? `NF ${garantia.nota}` : 'desde a solução'
    return garantia.situacao === 'vigente'
        ? `Garantia até ${fim} · ${origem}`
        : `Garantia encerrada em ${fim} · ${origem}`
}

// "faltam 11 meses" / "há 12 dias": dias até (ou desde) a data ISO informada.
function tempoGarantia(iso) {
    const [ano, mes, dia] = iso.split('-').map(Number)
    const hoje = new Date()
    const dias = Math.round((new Date(ano, mes - 1, dia) - new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / 86400000)
    const abs = Math.abs(dias)
    const meses = Math.round(abs / 30.44)
    const quanto = abs < 60
        ? `${abs} ${abs === 1 ? 'dia' : 'dias'}`
        : `${meses} ${meses === 1 ? 'mês' : 'meses'}`
    return dias >= 0 ? `faltam ${quanto}` : `há ${quanto}`
}

function detalheGarantia(garantia) {
    const situacao = garantia?.situacao || 'sem_inicio'
    const meses = `${garantia?.meses || 12} meses`

    if (situacao === 'sem_inicio')
        return { situacao, titulo: 'Ainda não iniciada', detalhe: `Começa na primeira nota ou na solução do chamado · prazo de ${meses}` }

    const data = iso => iso.split('-').reverse().join('/')
    const origem = garantia.origem === 'nota'
        ? `NF ${escaparAtributo(String(garantia.nota))}`
        : 'solução do chamado'
    const inicio = `Desde ${data(garantia.inicio)} (${origem}) · prazo de ${meses}`

    return situacao === 'vigente'
        ? { situacao, titulo: `Em garantia até ${data(garantia.fim)} · ${tempoGarantia(garantia.fim)}`, detalhe: inicio }
        : { situacao, titulo: `Encerrada em ${data(garantia.fim)} · ${tempoGarantia(garantia.fim)}`, detalhe: `${inicio}. Novo atendimento: abrir novo chamado.` }
}

// funcaoAdicional da lista de chamados: preenche a garantia dos chamados da página numa consulta só.
async function carregarSelosGarantia() {
    const campos = [...document.querySelectorAll('[data-garantia-chamado]:not([data-carregado])')]
    if (!campos.length) return

    for (const campo of campos) campo.dataset.carregado = ''

    try {
        const garantias = await consultarGarantias(campos.map(campo => campo.dataset.garantiaChamado))
        for (const campo of campos) {
            const { situacao, titulo, detalhe } = detalheGarantia(garantias[campo.dataset.garantiaChamado])
            campo.dataset.situacao = situacao
            campo.innerHTML = `
                <span class="garantia-chamado-rotulo">Garantia</span>
                <div class="garantia-chamado-texto">
                    <span class="garantia-chamado-titulo">${titulo}</span>
                    <small>${detalhe}</small>
                </div>`
        }
    } catch (err) {
        console.error(err)
        for (const campo of campos)
            campo.innerHTML = '<span class="garantia-chamado-rotulo">Garantia</span><span>Não foi possível consultar.</span>'
    }
}

function faixaGarantia(garantia, correcao) {
    const texto = textoGarantia(garantia)
    const desta = correcao?.garantia === 'S' ? ' Esta correção foi lançada em garantia.' : ''

    if (garantia?.situacao === 'encerrada')
        return `<div class="garantia-faixa encerrada"><b>${texto}.</b> Para novo atendimento, abra um novo chamado.
            Aqui só é possível lançar status administrativos.${desta}</div>`

    if (garantia?.situacao === 'vigente')
        return `<div class="garantia-faixa vigente"><b>Em garantia:</b> ${texto.replace('Garantia até', 'até')}.${desta}</div>`

    return `<div class="garantia-faixa">Chamado ainda não concluído: a garantia começa na primeira nota ou na solução.${desta}</div>`
}

// Etiqueta do orçamento na aba do chamado (e no formulário): "ORC" discreto + número em destaque.
// principal = orçamento principal de chamado com vinculados (pílula laranja).
function rotuloOrcamentoAba(contrato, principal = false) {
    const texto = String(contrato || '')
    const [, prefixo, numero] = texto.match(/^([A-Za-z]+)[_\s-]*(.+)$/) || [null, '', texto]
    return `<span class="aba-orcamento${principal ? ' principal' : ''}">${prefixo ? `<span class="aba-orcamento-prefixo">${prefixo}</span>` : ''}<span class="aba-orcamento-numero">${numero}</span></span>`
}

// preset (opcional): { tipoCorrecao, nome } abre a correção nova com o status já escolhido (ex.: atalho
// REPROVADO PELO FINANCEIRO do orçamento, que vai na aba do orçamento: novoFluxo = id do orçamento).
async function formularioCorrecao(idOcorrencia, idCorrecao, novoFluxo = null, preset = null) {

    overlayAguarde()

    // Sem a consulta da garantia o formulário abre igual; o servidor confere ao salvar.
    const [ocorrencia, garantias] = await Promise.all([
        recuperarDado('dados_ocorrencias', idOcorrencia),
        consultarGarantias([idOcorrencia]).catch(() => ({}))
    ])
    const garantia = garantias[idOcorrencia]
    const correcao = ocorrencia?.correcoes?.[idCorrecao] || {}
    const estado = ocorrencia?.snapshots?.cliente?.estado || 'N'

    const equipamentos = (
        await Promise.all(
            Object.values(correcao?.equipamentos || {})
                .map(equip => maisLabel({ ...equip, formulario: 'correcao' }))
        )
    ).join('')

    // Status da correção: lista fechada pesquisável. A FATURAR e EM GARANTIA não aparecem: só o sistema lança (o
    // servidor recusa à mão; EM GARANTIA vem do ⋮ do cartão em A faturar no Fluxo de Serviços). Garantia encerrada: só os status administrativos (fora_garantia = S).
    const foraGarantia = garantia?.situacao === 'encerrada'
    const fonteStatus = foraGarantia ? 'statusCorrecaoForaGarantia' : 'statusCorrecao'
    fontesEscolha[fonteStatus] = {
        base: 'correcoes',
        filtros: {
            nome: { op: '!=', value: 'A FATURAR' },
            id: { op: '!=', value: 'stGarant' },
            ...(foraGarantia ? { fora_garantia: { op: '=', value: 'S' } } : {})
        },
        campos: ['nome'],
        valor: 'id',
        rotulo: d => d.nome,
        local: true,
        ordenar: { path: 'nome', direcao: 'ASC' }
    }

    const { nome: nomeSalvo } = correcao?.tipoCorrecao ? await recuperarDado('correcoes', correcao.tipoCorrecao) || {} : {}
    const tipoInicial = preset?.tipoCorrecao || correcao?.tipoCorrecao
    const nome = preset?.nome || nomeSalvo
    if (preset && !correcao.dtCorrecao) correcao.dtCorrecao = dataServidor().toISOString().slice(0, 10)
    const { turno, executor, tecnico, autorizacao } = correcao
    // Destino por permissão (substitui o antigo "Setor"): gravado como lista, como lê a vw_correcoes_por_permissao.
    const permissaoAtual = [].concat(correcao?.permissao || [])[0] || ''
    const opcoesTurno = [
        { valor: 'MANHÃ', texto: 'Manhã', icone: 'manha' },
        { valor: 'TARDE', texto: 'Tarde', icone: 'tarde' },
        { valor: 'NOITE', texto: 'Noite', icone: 'noite' },
        { valor: 'MADRUGADA', texto: 'Madrugada', icone: 'madrugada' }
    ]
    // Sem executor, quem está lançando entra como executor.
    const executores = [executor].flat().filter(Boolean)

    // Novo fluxo num chamado com orçamentos vinculados: escolher de qual orçamento é a aba
    // (a correção leva o idOrcamento; status e rótulo da aba seguem esse orçamento).
    const orcamentosChamado = Array.isArray(ocorrencia?.snapshots?.orcamentos) ? ocorrencia.snapshots.orcamentos : []
    const escolherOrcamento = novoFluxo == 'S' && orcamentosChamado.length > 1
    // Correção dentro de uma aba (ou edição) num chamado com vinculados: mostra de qual orçamento é o fluxo.
    const abaDaCorrecao = novoFluxo && novoFluxo != 'S' ? novoFluxo : correcao?.aba
    const orcamentoDaAba = !escolherOrcamento && orcamentosChamado.length > 1
        ? (ocorrencia?.snapshots?.abas?.[abaDaCorrecao]?.orcamento
            || orcamentosChamado.find(o => o.id == novoFluxo || o.id == correcao?.idOrcamento)?.contrato
            || null)
        : null

    const anexosSalvos = Object
        .entries(correcao?.anexos || {})
        .map(([idAnexo, anexo]) => criarAnexoVisual(anexo.nome, anexo.link, `removerAnexo(this, '${idAnexo}', '${idOcorrencia}', '${idCorrecao}')`))
        .join('')

    const campoPrioridade = typeof campoPrioridadeCorrecaoHtml === 'function'
        ? await campoPrioridadeCorrecaoHtml({ chamado: idOcorrencia, aba: novoFluxo == 'S' ? null : (abaDaCorrecao || 'geral') })
        : ''

    const linhas = [
        ...(novoFluxo
            ? [{
                elemento: `
                    <div style="${horizontal}; gap: 1rem;" id="novoFluxo" data-aba="${novoFluxo}">
                        <img src="imagens/alerta.png">
                        <span>${preset ? `${nome}: descreva o motivo e escolha quem precisa resolver.` : 'Múltiplas ocorrências'}</span>
                    </div>
                    `
            }]
            : []
        ),
        ...(escolherOrcamento
            ? [{
                texto: 'Fluxo do orçamento',
                elemento: toggleOpcoesHtml({
                    name: 'fluxoOrcamento',
                    opcoes: orcamentosChamado.map(o => ({ valor: o.id, texto: `${o.contrato}${o.master ? ' (principal)' : ''}` })),
                    valor: orcamentosChamado[0]?.id,
                    desmarcavel: false
                })
            }]
            : []
        ),
        ...(orcamentoDaAba
            ? [{
                texto: 'Fluxo do orçamento',
                // Aba unida (fluxos unidos): todos os orçamentos dela.
                elemento: (ocorrencia?.snapshots?.abas?.[abaDaCorrecao]?.unida?.orcamentos?.length > 1
                    ? ocorrencia.snapshots.abas[abaDaCorrecao].unida.orcamentos
                    : [orcamentoDaAba])
                    .map(o => rotuloOrcamentoAba(o, orcamentosChamado.some(x => x.master && x.contrato === o)))
                    .join('<span class="aba-unida-mais">+</span>')
            }]
            : []
        ),
        {
            elemento: faixaGarantia(garantia, correcao)
        },
        {
            texto: 'Status da Correção',
            elemento: campoEscolhaHtml({ fonte: fonteStatus, name: 'tipoCorrecao', valor: tipoInicial || '', rotulo: nome || '', placeholder: 'Pesquisar status…', aoMudar: 'ajustarExecutorVisita' })
        },
        {
            texto: 'Código de autorização',
            elemento: `<input name="autorizacao" type="text" placeholder="Se o cliente passou um código" value="${escaparAtributo(autorizacao || '')}" style="flex: 1 1 260px; max-width: 520px;">`
        },
        {
            texto: 'Período de execução',
            elemento: periodoExecucaoHtml(correcao?.dtCorrecao, correcao?.dtCorrecaoFinal)
        },
        // Prioridade 1 a 5 do fluxo (js/prioridades.js): vem a atual; sugestão pelo prazo acima. Novo fluxo começa sem.
        ...(campoPrioridade ? [{ texto: 'Prioridade do fluxo', elemento: campoPrioridade }] : []),
        {
            texto: 'Turno da Execução',
            elemento: toggleOpcoesHtml({ name: 'turno', opcoes: opcoesTurno, valor: turno, dado: 'turno' })
        },
        {
            texto: 'Permissão',
            elemento: toggleOpcoesHtml({
                name: 'permissao',
                opcoes: PERMISSOES_CORRECAO.map(p => ({ valor: p, texto: p ? p.toUpperCase() : 'NENHUMA' })),
                valor: permissaoAtual,
                desmarcavel: false,
                compacto: true
            })
        },
        {
            texto: 'Executores',
            elemento: campoUsuariosHtml('executores', executores.length ? executores : [acesso.usuario])
        },
        {
            texto: tituloTecnicosHtml(estado),
            elemento: campoUsuariosHtml('tecnicos', tecnico, { aoMudar: 'verificarConflitos' })
        },
        {
            texto: 'Descrição',
            editor: correcao?.descricao || ''
        },
        {
            elemento: secaoEquipamentosHtml('Peças usadas na correção', equipamentos, 'correcao')
        },
        {
            texto: 'Fotos',
            elemento: await blocoAuxiliarFotos(correcao?.fotos, idOcorrencia, idCorrecao)
        },
        {
            texto: 'Anexos',
            elemento: zonaAnexosHtml({ existentes: anexosSalvos })
        }
    ]

    const botoes = [
        {
            img: 'concluido',
            texto: 'Salvar',
            funcao: idCorrecao
                ? `salvarCorrecao('${idOcorrencia}', '${idCorrecao}')`
                : `salvarCorrecao('${idOcorrencia}')`
        }
    ]

    popup({ linhas, botoes, titulo: 'Gerenciar Correção' })

    if (typeof atualizarSugestaoPrioridade === 'function')
        atualizarSugestaoPrioridade(document.querySelector('.prio-correcao')?.closest('.painel-padrao'))
    perguntarTecnicosMemorizados(ocorrencia)
    await ajustarExecutorVisita()
    await verificarConflitos()

    removerOverlay()

}

// Status de visita (correcoes.visita = 'S', 05/12/2026): os técnicos são os responsáveis (recebem a pendência
// em Minhas pendências), então o campo Executores some e não precisa repetir os nomes.
async function statusEhVisita(tipoCorrecao) {
    if (!tipoCorrecao) return false
    const status = await recuperarDado('correcoes', tipoCorrecao).catch(() => null)
    return status?.visita === 'S'
}

async function ajustarExecutorVisita() {
    const campo = obter('tipoCorrecao')
    const painel = campo?.closest('.painel-padrao')
    const area = painel?.querySelector('.executores')
    const linha = area?.closest('.linha-padrao')
    if (!linha) return
    const visita = await statusEhVisita(lerEscolha(campo))
    linha.hidden = visita
    linha.style.display = visita ? 'none' : ''
    const tecnicos = painel.querySelector('.tecnicos')?.closest('.linha-padrao')
    let dica = painel.querySelector('.dica-visita')
    if (visita && tecnicos && !dica) {
        dica = document.createElement('div')
        dica.className = 'dica-visita'
        dica.style.cssText = 'font-size: 12px; color: #5d6b62; text-align: left; margin: -4px 0 6px;'
        dica.textContent = 'Visita: os técnicos escolhidos recebem a pendência no GCS deles (Minhas pendências) e devolvem para você ao finalizar.'
        tecnicos.insertAdjacentElement('afterend', dica)
    } else if (!visita) dica?.remove()
}

// Início e fim lado a lado; os dois conferem a agenda dos técnicos ao mudar.
function periodoExecucaoHtml(inicio, fim) {
    return `
        <div class="ce-periodo">
            <input name="dtCorrecao" type="date" title="Início" aria-label="Data de início" onchange="verificarConflitos()" value="${inicio || ''}">
            <span>até</span>
            <input name="dtCorrecaoFinal" type="date" title="Fim" aria-label="Data final" onchange="verificarConflitos()" value="${fim || ''}">
        </div>`
}

function tituloTecnicosHtml(estado) {
    return `
        <div style="${horizontal}; gap: 0.6rem;">
            <span>Técnicos</span>
            <button type="button" class="ce-mais" title="Ver a agenda dos técnicos" onclick="telaAgenda({ flutuante: true, filtros: {estado: '${estado}'} })">
                <img src="imagens/reagendar.png" style="width: 16px;" alt=""> Agenda
            </button>
        </div>`
}

// Técnicos / executores: chips no próprio campo (js/campos_gcs.js). A área com a classe (".tecnicos") é a
// que verificarConflitos, a memória de técnicos e quem salva procuram (usuariosDoCampo).
function campoUsuariosHtml(classe, usuarios, { aoMudar = '' } = {}) {
    const valores = [].concat(usuarios || []).filter(Boolean).map(u => ({ valor: u, rotulo: u }))
    return `
        <div class="${classe} ce-area-usuarios">
            ${campoEscolhaHtml({ fonte: 'usuarios', name: classe, multiplo: true, valores, placeholder: 'Pesquisar e incluir usuário…', aoMudar })}
        </div>`
}

// Logins de uma área .tecnicos / .executores: campo novo (chips) ou o antigo (spans .opcoes com id).
function usuariosDoCampo(classe, raiz = document) {
    const area = raiz.querySelector(`.${classe}`)
    if (!area) return []
    const campo = area.querySelector('.ce-campo')
    if (campo) return lerEscolha(campo)
    return [...area.querySelectorAll('span')].filter(span => span.id).map(span => span.textContent)
}

function secaoEquipamentosHtml(titulo, equipamentos, formulario) {
    return `
        <div class="ce-secao">
            <div class="ce-secao-topo">
                <b>${titulo}</b>
                <button type="button" class="ce-mais" onclick="maisLabel({ formulario: '${formulario}' })">+ Adicionar peça</button>
            </div>
            <div class="ce-lista-equip" id="equipamentos">${equipamentos}</div>
        </div>`
}

async function maisUsuario(usuarios, campo) {

    if (typeof usuarios === 'string' && usuarios)
        usuarios = [usuarios]

    const area = document.querySelector(`.${campo}`)

    if (!area)
        return

    // Campo novo (chips): inclui ali mesmo; repetido não entra. [undefined] = só abrir a busca.
    const escolha = area.querySelector('.ce-campo')
    if (escolha) {
        for (const usuario of (usuarios || []).filter(Boolean))
            ceDefinir(escolha, usuario, usuario)
        if ((usuarios || []).some(u => !u))
            escolha.querySelector('.ce-input')?.focus()
        return
    }

    const spans = []

    for (const usuario of (usuarios || [])) {
        const nomeControle = crypto.randomUUID()

        controlesCxOpcoes[nomeControle] = {
            base: 'clientes',
            retornar: ['usuario'],
            filtros: {
                usuario: { op: 'NOT_EMPTY' }
            },
            funcaoAdicional: campo == 'tecnicos'
                ? 'verificarConflitos'
                : null,
            colunas: {
                'Usuário': { chave: 'usuario' },
                'Matrícula': { chave: 'matricula' },
                'Nome': { chave: 'nome' },
                'Cidade': { chave: 'cidade' },
                'Estado': { chave: 'estado' },
                'Permissão': { chave: 'permissao' }
            }
        }

        spans.push(`
            <div style="${horizontal}; gap: 0.5rem;">
                <img src="imagens/cancel.png" style="width: 1.5rem;" onclick="this.parentElement.remove()">
                <span
                    class="opcoes"
                    ${usuario ? `id="${usuario}"` : ''}
                    name="${nomeControle}"
                    onclick="cxOpcoes('${nomeControle}')">${usuario || 'Selecione'}</span>
            </div>
        `)
    }

    area.insertAdjacentHTML('beforeend', spans.join(''))

}

// Trocou a LPU da linha: a busca da descrição passa a filtrar por ela (fontesEscolha.composicoes).
function lpuEquipamentoMudou(select) {
    select.closest('.ce-equip')?.querySelector('.ce-campo .ce-input')?.focus()
}

// Linha de peça/equipamento. Com código, devolve o HTML (formulário abrindo); sem, acrescenta na lista.
async function maisLabel({ codigo, descricao, quantidade, origem, serie, formulario } = {}) {

    const div = document.getElementById('equipamentos')
    const temporario = crypto.randomUUID()
    const nova = !codigo

    const filtroLpu = acesso.permissao !== 'cliente' && Array.isArray(LPUS) && LPUS.length
        ? `<label class="ce-rotulo">LPU
                <select data-lpu onchange="lpuEquipamentoMudou(this)">
                    <option value="">Todas</option>
                    ${LPUS.map(lpu => `<option>${lpu}</option>`).join('')}
                </select>
            </label>`
        : ''

    const qtd = quantidade || (nova ? 1 : '')
    const listaSeries = Array.isArray(serie) ? serie : [serie]
    const series = (listaSeries.length ? listaSeries : [''])
        .map(s => `<input name="serie" placeholder="Nº de série" value="${escaparAtributo(s || '')}">`)
        .join('')

    const divOrigem = formulario == 'correcao'
        ? `
            <div class="ce-rotulo">Origem
                ${toggleOpcoesHtml({
                    name: `origem_${temporario}`,
                    opcoes: ['Kit', 'Ferramentas', 'Parceiro', 'Matriz', 'Compra Região'],
                    valor: origem,
                    dado: 'origem',
                    compacto: true
                })}
            </div>`
        : ''

    const label = `
        <div class="borda-equipamento ce-equip">
            <button type="button" class="ce-equip-tirar" title="Tirar peça" aria-label="Tirar peça" onclick="this.parentElement.remove()">&times;</button>
            <div name="equipamentos" class="ce-equip-linha" style="flex-direction: column; align-items: stretch;">
                <div class="ce-equip-linha">
                    <div class="ce-rotulo ce-cresce">Descrição
                        ${campoEscolhaHtml({ fonte: 'composicoes', name: `equip_${temporario}`, valor: codigo || '', rotulo: descricao || '', placeholder: 'Descrição, código, modelo, fabricante…' })}
                    </div>
                    ${filtroLpu}
                </div>
                <div class="ce-equip-linha">
                    <label class="ce-rotulo">Quantidade
                        <input id="quantidade" type="number" min="0" step="1" style="width: 6.5rem;" value="${qtd}" oninput="multiplicarCampoSerie(this)">
                    </label>
                    <div class="ce-rotulo" style="flex: 1 1 200px;">Nº de série
                        <div class="container-series">${series}</div>
                    </div>
                </div>
                ${divOrigem}
            </div>
        </div>`

    if (codigo)
        return label

    if (div) {
        div.insertAdjacentHTML('beforeend', label)
        div.lastElementChild.querySelector('.ce-input')?.focus()
    }
}

function multiplicarCampoSerie(input) {
    const bloco = input.closest('.borda-equipamento')
    const container = bloco.querySelector('.container-series')
    if (!container) return

    const qtdeAtual = Number(input.value) || 0
    const inputs = [...container.querySelectorAll('input')]
    const qtdeInputs = inputs.length

    // adicionar
    if (qtdeAtual > qtdeInputs) {
        for (let i = qtdeInputs; i < qtdeAtual; i++) {
            const novo = document.createElement('input')
            novo.name = 'serie'
            container.appendChild(novo)
        }
    }

    // remover
    if (qtdeAtual < qtdeInputs) {
        for (let i = qtdeInputs; i > qtdeAtual; i--) {
            container.lastElementChild?.remove()
        }
    }
}

async function verificarConflitos() {

    const dtCorrecao = document.querySelector('[name="dtCorrecao"]')?.value
    const dtCorrecaoFinal = document.querySelector('[name="dtCorrecaoFinal"]')?.value

    const alerta = (funcao, tecnico) => `<img src="gifs/alerta.gif" name="alerta" data-tecnico="${tecnico}" onclick="${funcao}">`

    for (const img of [...document.querySelectorAll('[name="alerta"]')])
        img.remove()

    if (!dtCorrecao)
        return

    const inicioNovo = dtCorrecao
    const fimNovo = dtCorrecaoFinal || dtCorrecao

    // Chips do campo novo (data-valor) ou spans do seletor antigo (id).
    const tecs = [...document.querySelectorAll('.tecnicos .ce-chip[data-valor], .tecnicos span.opcoes[id]')]
        .map(async (span) => {

            const tecnico = span.dataset.valor || span.id

            // O status não vai no filtro: ultimaCorrecao chega como texto do JSON com um
            // status por fluxo, e o != no servidor comparava o texto inteiro (nunca filtrava).
            // O conflito vale enquanto o chamado tiver algum fluxo não encerrado.
            const pesquisa = await pesquisarDB({
                base: 'vw_tecnicos',
                limite: 9999,
                filtros: {
                    tecnico: {
                        op: '=',
                        value: tecnico
                    },
                    dtCorrecao: {
                        op: '<=d',
                        value: fimNovo
                    },
                    dtCorrecaoFinal: {
                        op: '>=d',
                        value: inicioNovo
                    }
                }
            })

            const emAberto = (pesquisa?.resultados || []).filter(item => temFluxoAberto(item.ultimaCorrecao))
            const dtCorrecaoMaisAntiga = obterDataMaisAntiga(emAberto) // Retorna null para resultados vazios;

            if (dtCorrecaoMaisAntiga) {
                const funcao = `telaAgenda(
                    {
                        flutuante: true,
                        filtros: {
                            tecnico: '${tecnico}',
                            dtCorrecao: '${dtCorrecaoMaisAntiga}'}
                    })`
                if (span.classList.contains('ce-chip'))
                    span.querySelector('.ce-chip-tirar').insertAdjacentHTML('beforebegin', alerta(funcao, tecnico))
                else
                    span.parentElement.insertAdjacentHTML('beforeend', alerta(funcao, tecnico))
            }

        })

    await Promise.all(tecs)

}

function obterDataMaisAntiga(array) {

    const datasValidas = array
        .map(item => item.dtCorrecao)
        .filter(data => data)

    if (datasValidas.length === 0) return null

    const dataMaisAntiga = datasValidas.reduce((antiga, atual) => {
        return (atual < antiga)
            ? atual
            : antiga
    });

    return dataMaisAntiga
}

function removerAlertas(identificador) {
    removerPopup()
    for (const img of [...document.querySelectorAll(`[name="${identificador}"]`)])
        img.remove()
}

function conflitoAgenda() {

    const tecsConflitos = [...document.querySelectorAll('[name="alerta"]')]
        .map(img => img.dataset.tecnico)

    if (tecsConflitos.length > 0) {
        const concordancia = tecsConflitos.length > 1
            ? 'os técnicos'
            : 'o ténico'

        popup({
            titulo: 'Conflito de agenda',
            botoes: [
                { texto: 'Estou ciente', img: 'concluido', funcao: `removerAlertas('alerta')` }
            ],
            mensagem: `Existem outros agendamentos para ${concordancia} ${tecsConflitos.join(', ')} nessas datas, tem certeza que deseja agendar?`
        })
    }

    return tecsConflitos.length > 0

}

async function salvarCorrecao(idOcorrencia, idCorrecao = crypto.randomUUID()) {

    try {

        overlayAguarde()

        if (conflitoAgenda())
            return


        const painel = obter('tipoCorrecao').closest('.painel-padrao')
        const tipoCorrecao = lerEscolha(obter('tipoCorrecao'))
        const dtCorrecao = obter('dtCorrecao').value
        const dtCorrecaoFinal = obter('dtCorrecaoFinal').value

        if (!tipoCorrecao)
            return popup({ mensagem: 'Defina um <b>status</b> para a correção' })

        if (!dtCorrecao)
            return popup({ mensagem: 'Não deixe em branco <b>Data Limite</b>' })

        if (dtCorrecaoFinal && dtCorrecaoFinal < dtCorrecao)
            return popup({ mensagem: 'A <b>Data Final</b> não pode ser antes da <b>Data Inicial</b>.' })

        const ocorrencia = await recuperarDado('dados_ocorrencias', idOcorrencia) || {}

        const equipamentos = {}
        const fotos = {}
        const input = obter('anexos')
        const anexos = await anexosOcorrencias(input)

        // Técnicos;
        const tecnico = usuariosDoCampo('tecnicos', painel)

        // Equipamentos
        const divs = [...painel.querySelectorAll('[name="equipamentos"]')]

        const emMassa = divs
            .map(div => ({ div, codigo: lerEscolha(div.querySelector('.ce-campo')) }))
            .filter(({ codigo }) => codigo)
            .map(async ({ div, codigo }) => {

                const { unidade, modelo, descricao, fabricante } = await recuperarDado('dados_composicoes', codigo)
                const inputQuantidade = div.querySelector('#quantidade')
                const quantidade = Number(inputQuantidade.value)
                const serie = [...div.querySelectorAll('[name="serie"]')]
                    .map(input => input.value)
                const origem = div.querySelector('input[name^="origem_"]:checked')?.dataset.origem || ''

                equipamentos[codigo] = {
                    codigo,
                    modelo,
                    origem,
                    serie,
                    descricao,
                    fabricante,
                    quantidade,
                    unidade
                }

            })

        await Promise.all(emMassa)

        if (tecnico.length == 0 && Object.keys(equipamentos).length > 0)
            return popup({ mensagem: 'Quando existirem equipamentos, selecione pelo menos 1 Técnico' })

        // Fotos novas (as salvas já estão na correção);
        for (const img of painel.querySelectorAll('.fotos img[data-salvo="não"]')) {
            const foto = await importarAnexos({ foto: img.src })
            if (foto?.[0]?.link) fotos[foto[0].link] = foto[0]
        }

        // Permissão que recebe a correção;
        const permissaoDestino = lerToggle(painel, 'permissao')

        // Executores. Status de visita com técnicos: os técnicos são os responsáveis (sem repetir em Executores).
        const visita = await statusEhVisita(tipoCorrecao)
        const executor = visita && tecnico.length ? [] : usuariosDoCampo('executores', painel)

        if (visita && tecnico.length == 0 && !permissaoDestino)
            return popup({ mensagem: 'Visita: escolha pelo menos 1 <b>técnico</b>.' })

        if (executor.length == 0 && !permissaoDestino && !(visita && tecnico.length))
            return popup({ mensagem: 'Selecione pelo menos 1 executor ou uma permissão' })

        const turno = painel.querySelector('[name="turno"]:checked')?.dataset?.turno || ''
        const correcao = ocorrencia?.correcoes?.[idCorrecao] || {}
        // "garantia" da correção nova é calculada pelo servidor; nas antigas fica como está.
        const atualizado = {
            ...correcao,
            autorizacao: obter('autorizacao').value || '',
            fotos: {
                ...fotos,
                ...correcao?.fotos,
            },
            equipamentos,
            data: dataServidor().toLocaleString(),
            anexos: {
                ...anexos,
                ...correcao?.anexos
            },
            dtCorrecao,
            dtCorrecaoFinal,
            turno,
            tecnico,
            executor,
            permissao: permissaoDestino ? [permissaoDestino] : [],
            usuario: correcao.usuario || acesso.usuario,
            tipoCorrecao,
            descricao: painel.querySelector('.editor-conteudo')?.innerHTML || ''
        }
        delete atualizado.setor   // legado: o destino agora é só por permissão

        // Novo fluxo, se existir;
        const novoFluxo = painel.querySelector('#novoFluxo')
        if (novoFluxo)
            atualizado.aba = novoFluxo.dataset.aba == 'S'
                ? crypto.randomUUID()
                : novoFluxo.dataset.aba

        // Fluxo de um orçamento do chamado (chamado com vinculados): a aba passa a ser dele.
        const fluxoOrcamento = lerToggle(painel, 'fluxoOrcamento')
        if (novoFluxo && fluxoOrcamento)
            atualizado.idOrcamento = fluxoOrcamento

        // Recusa do servidor (ex.: garantia encerrada) mantém o formulário aberto.
        const resultado = await enviar(`dados_ocorrencias/${idOcorrencia}/correcoes/${idCorrecao}`, atualizado)
        if (!resultado || resultado.mensagem)
            return popup({ mensagem: resultado?.mensagem || 'Falha ao salvar a correção: tente de novo.' })

        // Prioridade marcada no formulário vai para o fluxo desta correção (não segura a tela).
        const prioridadeCorrecao = typeof lerPrioridadeCorrecao === 'function' ? lerPrioridadeCorrecao(painel) : null
        if (prioridadeCorrecao?.mudou)
            aplicarPrioridadeCorrecao(idOcorrencia, atualizado.aba || 'geral', prioridadeCorrecao.nivel)

        memorizarTecnicos(tecnico, ocorrencia, idOcorrencia)

        // Letreiro: tira na hora quem ficou ocupado e confirma com o servidor logo depois.
        if (typeof retirarDosLivresAgora === 'function')
            retirarDosLivresAgora(tecnico, dtCorrecao, dtCorrecaoFinal)
        atualizarTecnicosLivresJa()
        removerPopup()

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao salvar a correção: Fale com o suporte.' })
    }

}

// Quem salva/exclui uma correção vê o letreiro de técnicos livres mudar na hora; o aviso
// do websocket só chega depois do pós-salvamento do servidor (snapshot e views), e é
// ele que atualiza os demais usuários.
function atualizarTecnicosLivresJa() {
    if (typeof atualizarTecnicosLivres === 'function')
        atualizarTecnicosLivres().catch(err => console.error('Técnicos livres:', err))
}

// MEMÓRIA DE TÉCNICOS
// O chamado guarda os técnicos da última correção salva (dados_ocorrencias.tecnicos_memorizados,
// só o array). Agendamento, retorno etc. do mesmo chamado costumam repetir a equipe:
// num formulário de correção sem técnicos, pergunta se quer usá-los.
function memorizarTecnicos(tecnicos, ocorrencia, idOcorrencia) {
    if (!tecnicos?.length || !idOcorrencia) return
    const atuais = ocorrencia?.tecnicos_memorizados || []
    if (JSON.stringify(atuais) === JSON.stringify(tecnicos)) return
    // Não espera: a correção já foi salva; a memória é um complemento.
    enviar(`dados_ocorrencias/${idOcorrencia}/tecnicos_memorizados`, tecnicos)
        .catch(err => console.error('Memória de técnicos:', err))
}

function perguntarTecnicosMemorizados(ocorrencia) {
    const tecnicos = Array.isArray(ocorrencia?.tecnicos_memorizados) ? ocorrencia.tecnicos_memorizados : []
    const area = document.querySelector('.tecnicos')
    if (!tecnicos.length || !area || usuariosDoCampo('tecnicos').length) return

    area.insertAdjacentHTML('beforebegin', `
        <div class="tecnicos-memoria" role="group" aria-label="Técnicos memorizados"
            data-tecnicos="${escaparAtributo(JSON.stringify(tecnicos))}">
            <span>Deseja disparar os técnicos memorizados?
                <b>${tecnicos.map(t => escaparAtributo(String(t))).join(', ')}</b></span>
            <div class="tecnicos-memoria-acoes">
                <button type="button" onclick="dispararTecnicosMemorizados(this)">Sim</button>
                <button type="button" class="secundario" onclick="this.closest('.tecnicos-memoria').remove()">Não</button>
            </div>
        </div>`)
}

async function dispararTecnicosMemorizados(botao) {
    const pergunta = botao.closest('.tecnicos-memoria')
    let tecnicos = []
    try { tecnicos = JSON.parse(pergunta?.dataset.tecnicos || '[]') } catch { }
    pergunta?.remove()
    if (!tecnicos.length) return
    await maisUsuario(tecnicos, 'tecnicos')
    await verificarConflitos()
}

// O formulário mais recente que tem o campo (com o histórico do chamado aberto embaixo, o primeiro
// .painel-padrao da página nem sempre é o da correção).
function obter(name) {
    const paineis = [...document.querySelectorAll('.painel-padrao')].reverse()
    for (const painel of paineis) {
        const elemento = painel.querySelector(`[name="${name}"]`)
        if (elemento) return elemento
    }
    return null
}

// Campo pesquisável da Unidade (formularioOcorrencia): o seletor de endereço passa para a unidade nova.
function unidadeEscolhidaChamado(campo) {
    const painel = campo?.closest?.('.painel-padrao')
    if (painel?.querySelector('[data-end-seletor]')) clienteSeletorEndereco(painel, lerEscolha(campo) || '')
}

async function salvarOcorrencia(idOcorrencia) {

    const painel = [...document.querySelectorAll('.painel-padrao')].at(-1)

    if (!painel) {
        popup({ mensagem: 'Formulário do chamado não encontrado. Feche e abra novamente.' })
        return
    }

    if (painel.dataset.salvando === 'true') return
    painel.dataset.salvando = 'true'
    const modal = painel.closest('.popup')
    const campo = nome => painel.querySelector(`[name="${nome}"]`)
    let status = painel.querySelector('[data-status-salvar-ocorrencia]')
    if (!status) {
        status = document.createElement('p')
        status.dataset.statusSalvarOcorrencia = ''
        status.setAttribute('role', 'status')
        status.style.cssText = 'padding: 12px; margin: 0; text-align: left;'
        painel.appendChild(status)
    }
    let etapa = ''
    const informar = texto => { etapa = texto; status.textContent = texto }
    informar('Validando os dados do chamado…')
    const avisoDemora = setTimeout(() => {
        status.textContent = `${etapa} A operação está demorando. Aguarde a confirmação antes de tentar novamente.`
        removerOverlay()
    }, 15000)

    try {
    overlayAguarde()
    const unidade = lerEscolha(campo('unidade'))
    if (!unidade)
        throw new Error('O campo Unidade é obrigatório')
    const servico = lerEscolha(campo('servico'))
    if (!servico)
        throw new Error('Escolha o Serviço do chamado')

    informar('Consultando o chamado e preparando os anexos…')
    const [ocorrenciaBase, anexos] = await Promise.all([
        idOcorrencia ? consultarChamadoOrcamento(idOcorrencia) : null,
        anexosOcorrencias(campo('anexos'))
    ])

    const ocorrencia = ocorrenciaBase || {}
    if (ocorrencia.excluido != null)
        throw new Error(`O chamado ${idOcorrencia} foi excluído. Restaure o chamado antes de salvar alterações.`)

    informar('Preparando equipamentos e fotos…')
    const divs = [...painel.querySelectorAll('[name="equipamentos"]')]
    const promessasEquips = divs.map(async div => {
        const id = lerEscolha(div.querySelector('.ce-campo'))
        if (!id) return null

        const { unidade: un, modelo, descricao, fabricante } = await recuperarDado('dados_composicoes', id)
        const quantidade = Number(div.querySelector('#quantidade')?.value || 0)
        const serie = [...div.querySelectorAll('[name="serie"]')].map(input => input.value)

        return {
            id,
            dados: { codigo: id, modelo, serie, descricao, fabricante, quantidade, unidade: un }
        }
    })

    const imgs = [...painel.querySelectorAll('.fotos img')].filter(i => i.dataset.salvo == 'não')
    const promessasFotos = imgs.map(async img => {
        const [dados] = await importarAnexos({ foto: img.src })
        return dados
    })

    const [listaEquips, fotosCarregadas] = await Promise.all([
        Promise.all(promessasEquips),
        Promise.all(promessasFotos)
    ])

    const equipamentos = Object.fromEntries(
        listaEquips.filter(Boolean).map(e => [e.id, e.dados])
    )

    const novo = {
        data_solicitacao: campo('data_solicitacao')?.value || null,
        equipamentos,
        unidade: Number(unidade),
        // Endereço escolhido (js/enderecos.js): foto; null = principal da unidade.
        endereco: lerSeletorEndereco(painel) || null,
        // Tipo, Sistema e a "prioridade" antiga não vão mais: o chamado guarda o que tinha.
        servico,
        // Valor do campo = login (clientes.usuario).
        gestor_responsavel: lerEscolha(campo('gestor_responsavel')),
        descricao: painel.querySelector('.editor-conteudo')?.innerHTML || null,
        data_registro: dataServidor().toLocaleString('pt-BR'),
        usuario: ocorrencia.usuario || acesso.usuario,
        anexos: {
            ...ocorrencia.anexos,
            ...anexos
        }
    }

    ocorrencia.fotos ??= {}
    for (const foto of fotosCarregadas) {
        if (foto?.link) ocorrencia.fotos[foto.link] = foto
    }

    informar('Enviando o chamado ao servidor…')
    if (idOcorrencia) {
        Object.assign(ocorrencia, novo, { id: idOcorrencia })
        const resposta = await enviar(`dados_ocorrencias/${idOcorrencia}`, ocorrencia)
        if (!resposta || resposta.success === false || resposta.mensagem)
            throw new Error(resposta?.mensagem || 'Não foi possível salvar a ocorrência. Tente novamente.')
        informar('Chamado salvo com sucesso.')
        removerPopup(modal?.id)
        if (document.querySelector('.painel-historico'))
            await checklistChamado()
        perguntarVinculadosCliente(resposta.vinculadosCliente)
        return
    }

        const resposta = await enviar('dados_ocorrencias/0000', novo)
        if (!resposta || resposta.success === false || resposta.mensagem)
            throw new Error(resposta?.mensagem || 'Não foi possível salvar a ocorrência. Tente novamente.')

        const abertoPeloHistorico = Boolean(document.querySelector('.painel-historico'))
        removerTodosPopups()

        if (abertoPeloHistorico)
            await telaOcorrencias()

    } catch (err) {
        console.error('Falha ao salvar ocorrência:', err)
        status.textContent = `Não foi possível salvar: ${err?.message || err?.mensagem || 'falha inesperada'}`
        popup({ mensagem: escaparAtributo(err?.message || err?.mensagem || 'Falha ao salvar a ocorrência, fale com o Suporte!') })
    } finally {
        clearTimeout(avisoDemora)
        delete painel.dataset.salvando
        removerOverlay()
    }
}

async function anexosOcorrencias(input) {

    if (!input?.files?.length)
        return {}

    const anexos = await importarAnexos({ input }) || []

    const objeto = {}
    anexos.forEach(anexo => {
        const idAnexo = crypto.randomUUID()
        objeto[idAnexo] = anexo
    })

    return objeto
}

async function removerAnexo(img, idAnexo, idOcorrencia, idCorrecao) {

    overlayAguarde()

    if (idCorrecao) { // Se correção
        await deletar(`dados_ocorrencias/${idOcorrencia}/correcoes/${idCorrecao}/anexos/${idAnexo}`)
    } else { // Se ocorrência
        await deletar(`dados_ocorrencias/${idOcorrencia}/anexos/${idAnexo}`)
    }

    img.parentElement.remove()
    removerOverlay()

}

// Marca do chamado só no print (Windows): aparece ao apertar Win (Win+Shift+S), antes de a tela congelar.
// A captura tira o foco da janela, então a marca fica até o foco voltar; sem isso, some 3 s após soltar.
if (/^Win/i.test(navigator.platform)) {
    let timerMarca
    const esconderMarcaEm = ms => {
        clearTimeout(timerMarca)
        timerMarca = setTimeout(() => document.documentElement.classList.remove('mostrar-marca-print'), ms)
    }
    window.addEventListener('keydown', e => {
        if (e.key !== 'Meta') return
        document.documentElement.classList.add('mostrar-marca-print')
        esconderMarcaEm(15000) // se o navegador não avisar que a tecla foi solta
    }, true)
    window.addEventListener('keyup', e => { if (e.key === 'Meta') esconderMarcaEm(3000) }, true)
    window.addEventListener('blur', () => clearTimeout(timerMarca))
    window.addEventListener('focus', () => esconderMarcaEm(1500))
}

// ---------------------------------------------------------------- Fluxos unidos (01/12/2026)
// Orçamento vinculado criado com o fluxo esperando orçamento já segue nele (servidor). Para as exceções:
// clique direito (ou toque longo no celular) na aba abre "Juntar com…" e "Separar". Servidor: SCRIPTS/fluxos_unidos.js;
// ao separar, o que veio da aba arrastada volta sozinho e o lançado depois da união fica, salvo o que for marcado.
const podeUnirFluxos = () => !['cliente', 'técnico', 'novo', 'visitante'].includes(acesso?.permissao)

async function chamarFluxosUnidos(rota, corpo) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
    const resposta = await fetch(`${api}/chamados/fluxos/${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    const dados = await resposta.json().catch(() => ({}))
    if (!resposta.ok) throw new Error(dados.mensagem || `Falha (${resposta.status})`)
    return dados
}

function abaFluxoDoElemento(el) {
    const aba = el?.closest?.('.aba-correcao[data-aba]')
    return aba ? { el: aba, chamado: aba.dataset.chamado, aba: aba.dataset.aba } : null
}

// Nome curto da aba para os textos (ORC + status).
function nomeAbaFluxo(el) {
    return String(el?.innerText || '').replace(/\s+/g, ' ').trim() || 'esta aba'
}

async function confirmarUniaoFluxos(chamado, origem, destino) {
    removerTodosPopups()
    const elOrigem = document.getElementById(`aba_${chamado}_${origem}`)
    const elDestino = document.getElementById(`aba_${chamado}_${destino}`)
    const orcO = elOrigem?.dataset.orcamento, orcD = elDestino?.dataset.orcamento
    const mesmoStatus = orcO && orcD && orcO !== orcD
        ? `<br><br>Enquanto estiverem juntos, <b>${escaparAtributo(orcO)}</b> e <b>${escaparAtributo(orcD)}</b> terão o <b>mesmo status</b>.`
        : ''
    const ok = await confirmarPopup({
        titulo: 'Juntar fluxos',
        mensagem: `As correções de <b>${escaparAtributo(nomeAbaFluxo(elOrigem))}</b> passam para <b>${escaparAtributo(nomeAbaFluxo(elDestino))}</b>, na ordem das datas.${mesmoStatus}<br><br>Fica registrado quem juntou, e dá para separar depois (clique direito ou toque longo na aba).`,
        textoConfirmar: 'Juntar'
    })
    if (!ok) return
    try {
        overlayAguarde()
        await chamarFluxosUnidos('unir', { chamado, origem, destino })
        removerOverlay()
        popup({ mensagem: 'Fluxos unidos.' })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: err.message || 'Não foi possível juntar os fluxos.' })
    }
}

// Menu da aba (toque longo / clique direito): juntar com outra aba e, se for unida, separar.
function menuAbaFluxo(chamado, aba) {
    if (!podeUnirFluxos()) return
    const outras = [...document.querySelectorAll(`.aba-correcao[data-chamado="${CSS.escape(chamado)}"][data-aba]`)]
        .filter(el => el.dataset.aba !== aba && el.style.display !== 'none')
    const elAba = document.getElementById(`aba_${chamado}_${aba}`)
    const unida = elAba?.dataset.unida === 'S'
    if (!outras.length && !unida)
        return popup({ mensagem: 'Este chamado só tem um fluxo.' })

    const ch = escaparAtributo(chamado), ab = escaparAtributo(aba)
    const lista = outras.length
        ? `<div class="fluxo-unir-lista">
            <span>Juntar <b>${escaparAtributo(nomeAbaFluxo(elAba))}</b> com:</span>
            ${outras.map(el => `<button type="button" onclick="confirmarUniaoFluxos('${ch}', '${ab}', '${escaparAtributo(el.dataset.aba)}')">${escaparAtributo(nomeAbaFluxo(el))}</button>`).join('')}
           </div>`
        : ''
    const separar = unida
        ? `<div class="fluxo-unir-lista"><span>Esta aba junta fluxos.</span><button type="button" class="separar" onclick="abrirSepararFluxos('${ch}', '${ab}')">Separar fluxos</button></div>`
        : ''
    popup({ titulo: 'Fluxo', elemento: `<div class="fluxo-unir-menu">${lista}${separar}</div>` })
}

async function abrirSepararFluxos(chamado, aba) {
    try {
        removerTodosPopups()
        overlayAguarde()
        const { unioes = [] } = await chamarFluxosUnidos('consultar', { chamado })
        removerOverlay()
        const daAba = unioes.filter(u => u.aba_destino === aba)
        if (!daAba.length) return popup({ mensagem: 'Esta aba não tem fluxos unidos.' })

        const blocos = daAba.map(u => {
            const nome = escaparAtributo(u.orcamento_origem || 'o fluxo arrastado')
            const novas = u.novas.length
                ? `<span>Lançadas depois da união: ficam aqui, a não ser que você marque.</span>
                   ${u.novas.map(n => `
                    <label class="fluxo-separar-item">
                        <input type="checkbox" data-uniao="${u.id}" value="${escaparAtributo(n.chave)}">
                        <span><b>${escaparAtributo(n.nome || 'Correção')}</b> · ${escaparAtributo(n.usuario)} · ${escaparAtributo(n.data)}${n.descricao ? `<br><small>${escaparAtributo(n.descricao)}</small>` : ''}</span>
                        <em>volta com ${nome}</em>
                    </label>`).join('')}`
                : '<span style="opacity: .7;">Nada foi lançado depois da união.</span>'
            return `<div class="fluxo-separar-bloco">
                <span><b>${nome}</b> unido por ${escaparAtributo(u.unido_por)} em ${escaparAtributo(u.unido_em)}. ${u.qtd_origem} correção(ões) voltam sozinhas.</span>
                ${novas}
                <button type="button" onclick="separarFluxos(${u.id}, this)">Separar ${nome}</button>
            </div>`
        }).join('')
        popup({ titulo: 'Separar fluxos', elemento: `<div class="fluxo-separar">${blocos}</div>` })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: err.message || 'Não foi possível consultar os fluxos unidos.' })
    }
}

async function separarFluxos(id, botao) {
    const voltar = [...(botao.closest('.fluxo-separar-bloco')?.querySelectorAll(`input[data-uniao="${id}"]:checked`) || [])].map(i => i.value)
    try {
        overlayAguarde()
        await chamarFluxosUnidos('separar', { id, voltar })
        removerOverlay()
        removerTodosPopups()
        popup({ mensagem: 'Fluxos separados.' })
    } catch (err) {
        removerOverlay()
        popup({ mensagem: err.message || 'Não foi possível separar os fluxos.' })
    }
}

// Toque longo (celular) e clique direito (computador) nas abas: um ouvinte só para a página toda.
if (!window.__menuAbaFluxo) {
    window.__menuAbaFluxo = true
    let timer = null, inicio = null, abriu = false
    document.addEventListener('pointerdown', ev => {
        if (ev.pointerType === 'mouse') return
        const a = abaFluxoDoElemento(ev.target)
        if (!a || !podeUnirFluxos()) return
        abriu = false
        inicio = { x: ev.clientX, y: ev.clientY }
        clearTimeout(timer)
        timer = setTimeout(() => { timer = null; abriu = true; menuAbaFluxo(a.chamado, a.aba) }, 600)
    }, true)
    document.addEventListener('pointermove', ev => {
        if (timer && inicio && Math.hypot(ev.clientX - inicio.x, ev.clientY - inicio.y) > 10) { clearTimeout(timer); timer = null }
    }, true)
    for (const tipo of ['pointerup', 'pointercancel'])
        document.addEventListener(tipo, () => { clearTimeout(timer); timer = null }, true)
    // O toque longo não pode virar clique na aba logo depois.
    document.addEventListener('click', ev => {
        if (abriu && abaFluxoDoElemento(ev.target)) { ev.stopPropagation(); ev.preventDefault() }
        abriu = false
    }, true)
    document.addEventListener('contextmenu', ev => {
        const a = abaFluxoDoElemento(ev.target)
        if (!a || !podeUnirFluxos()) return
        ev.preventDefault()
        if (abriu) return
        // Android dispara o contextmenu no toque longo antes do nosso tempo: abre já e segura o clique.
        if (timer) { clearTimeout(timer); timer = null; abriu = true }
        menuAbaFluxo(a.chamado, a.aba)
    })
}
