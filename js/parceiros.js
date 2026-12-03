function arredondarValorParceiro(valor) {
    return Math.round((Number(valor) + Number.EPSILON) * 100) / 100
}

async function salvarEtapaParceiro(caminho, dados) {
    const resultado = await enviar(caminho, dados)
    if (!resultado?.success)
        throw new Error(resultado?.mensagem || 'Não foi possível salvar o fluxo do parceiro.')
    return resultado
}

async function validarSaldoPagamentoParceiro(pagamento, id) {
    if (!pagamento?.lpu_parceiro_id) return
    const c = await obterControlePagamentosParceiro(pagamento.lpu_parceiro_id, id)
    const valor = arredondarValorParceiro((pagamento.param_estavel ? [pagamento.param_estavel] : pagamento.param || []).reduce((soma, item) => soma + Number(item.valor_documento || 0), 0))
    const solicitacao = c.parceiro.solicitacoes?.[id]
    if (solicitacao && valor !== arredondarValorParceiro(solicitacao.valor))
        throw new Error('O valor do pagamento deve permanecer igual ao da solicitação parcial aprovada.')
    if (!(valor > 0) || valor > c.disponivel)
        throw new Error('Saldo insuficiente na LPU para liberar este pagamento.')
}

// ---------------------------------------------------------------------------
// Fluxo do pagamento de parceiro no chamado (aba = id da solicitação parcial):
//   PAGAMENTO DE PARCEIRO (aguardando gerente) → SOLUCIONADA (gerente aprovou, pagamento na Diretoria)
//   Reprovação (gerente ou diretoria):
//     - "Devolver para correção": PAGAMENTO DE PARCEIRO REPROVADO, executor = quem pediu; a solicitação fica
//       "Devolvida para correção" e o valor continua reservado na LPU. Quem pediu corrige (comentários, anexos,
//       data, valor) e reenvia: volta para quem reprovou; se o valor mudou depois do gerente, volta ao gerente
//       (fila "Aguardando aprovação da Gerência" do pagamento). Também pode cancelar e liberar o saldo.
//     - "Reprovar de vez": PAGAMENTO DE PARCEIRO REPROVADO sem executor; solicitação encerrada, saldo liberado.
// Registros automáticos usam chaves `${id}_<evento>_<ms>` para saber a ordem sem depender do texto da data.
// Nada disso aparece para o cliente (ocorrencias.js).
// ---------------------------------------------------------------------------
const TIPO_PARCEIRO_PAGAMENTO = '24e1ea27-1bd8-451a-b5bf-edda134cfdd6'
const TIPO_PARCEIRO_REPROVADO = '2bfa34c1-1c48-4570-8b12-6ed8e58807c4'
const STATUS_PARCEIRO_DEVOLVIDA = 'Devolvida para correção'

// Último evento automático da aba: { evento, ts } (a aprovação sem número conta pelo campo ts, se houver).
function ultimoEventoParceiro(correcoes = {}, id) {
    const padrao = new RegExp(`^${id}_(aprovacao|reprovacao|reaprovacao|reenvio|devolucao)(?:_(\\d+))?$`)
    return Object.entries(correcoes)
        .map(([chave, c]) => {
            const m = chave.match(padrao)
            return m ? { evento: m[1], ts: Number(m[2] || c?.ts || 0) } : null
        })
        .filter(Boolean)
        .sort((a, b) => b.ts - a.ts)[0] || null
}

// Observação que o gerente escreveu ao aprovar (entrada "Aprovado pela Gerência" do histórico do pagamento).
function observacaoGerenteParceiro(pagamento) {
    const entrada = Object.values(pagamento?.historico || {})
        .find(h => h?.status === 'Aprovado pela Gerência' && h.usuario === pagamento.aprovado_gerente_por)
    const texto = String(entrada?.justificativa || '').trim()
    return texto === 'Aprovado pela gerência no chamado.' ? '' : texto
}

async function concluirAprovacaoParceiro(id, idLpu, idOcorrencia, pagamento) {
    const ocorrencia = await recuperarDado('dados_ocorrencias', idOcorrencia)
    const correcoes = ocorrencia?.correcoes || {}
    const ultimo = ultimoEventoParceiro(correcoes, id)
    // Primeira aprovação usa a chave de sempre; depois de uma devolução/reenvio, um registro novo.
    const idRegistro = !correcoes[`${id}_aprovacao`]
        ? `${id}_aprovacao`
        : ['reenvio', 'devolucao', 'reprovacao'].includes(ultimo?.evento) ? `${id}_aprovacao_${Date.now()}` : null
    if (idRegistro) {
        const valor = (pagamento.param_estavel ? [pagamento.param_estavel] : pagamento.param || []).reduce((soma, item) => soma + Number(item.valor_documento || 0), 0)
        await salvarEtapaParceiro(`dados_ocorrencias/${idOcorrencia}/correcoes/${idRegistro}`, {
            usuario: pagamento.aprovado_gerente_por || acesso.usuario,
            data: idRegistro === `${id}_aprovacao` ? pagamento.data_registro : dataServidor().toLocaleString(),
            ts: Date.now(),
            aba: correcoes[id]?.aba || id,
            descricao: `🟢 Pagamento aprovado por ${pagamento.aprovado_gerente_por || acesso.usuario} no valor de ${dinheiroTexto(valor)}${observacaoGerenteParceiro(pagamento) ? `
Observação: ${escaparAtributo(observacaoGerenteParceiro(pagamento))}` : ''}`,
            dtCorrecao: '', tipoCorrecao: 'WRuo2'
        })
    }
    if (id !== idLpu) {
        const parceiro = await recuperarDado('parceiros', idLpu)
        if (parceiro?.solicitacoes?.[id]?.status === 'Aguardando gerente')
            await salvarEtapaParceiro(`parceiros/${idLpu}/solicitacoes/${id}/status`, 'Enviada ao financeiro')
    }
}

// Chamado que recebe os registros do pagamento do parceiro: o da solicitação parcial ou, no legado,
// o master do departamento da LPU (mesma regra do envio em parceiros.js e da aprovação do gerente).
async function ocorrenciaDoPagamentoParceiro(pagamento) {
    const parceiro = await recuperarDado('parceiros', pagamento.lpu_parceiro_id)
    const solicitacao = parceiro?.solicitacoes?.[pagamento.solicitacao_parceiro_id]
    if (solicitacao?.ocorrencia_id) return { parceiro, solicitacao, idOcorrencia: solicitacao.ocorrencia_id }
    const { master } = await recuperarDado('contratos_vinculados', parceiro?.departamento) || {}
    return { parceiro, solicitacao, idOcorrencia: master || parceiro?.departamento }
}

// Reprovação (gerente no chamado ou diretoria no pagamento). modo: 'devolver' | 'definitiva'.
// Legado (sem solicitação parcial) só tem a reprovação definitiva.
async function registrarReprovacaoParceiro({ idOcorrencia, id, idLpu, solicitacao, modo, etapa, motivo, executor }) {
    const { usuario, permissao } = acesso || {}
    const ocorrencia = await recuperarDado('dados_ocorrencias', idOcorrencia)
    if (!ocorrencia) return
    const aba = ocorrencia.correcoes?.[id]?.aba || id
    const devolver = modo === 'devolver' && Boolean(solicitacao) && id !== idLpu
    const ts = Date.now()
    const textoMotivo = String(motivo || '').trim()

    await salvarEtapaParceiro(`dados_ocorrencias/${idOcorrencia}/correcoes/${id}_${devolver ? 'devolucao' : 'reprovacao'}_${ts}`, {
        usuario, aba, ts, lpu_id: idLpu, solicitacao_id: id,
        tipoCorrecao: TIPO_PARCEIRO_REPROVADO,
        devolvida: devolver,
        etapa,
        executor: devolver ? [executor].filter(Boolean) : [],
        data: dataServidor().toLocaleString(),
        descricao: devolver
            ? `🟠 Pagamento devolvido para correção por ${usuario} (${permissao}).\nMotivo: ${escaparAtributo(textoMotivo) || '—'}\nQuem pediu corrige e reenvia pelo botão "Corrigir e reenviar".`
            : `🔴 Pagamento reprovado de vez por ${usuario} (${permissao}); saldo liberado na LPU.${textoMotivo ? `\nMotivo: ${escaparAtributo(textoMotivo)}` : ''}`
    })

    if (solicitacao && id !== idLpu)
        await salvarEtapaParceiro(`parceiros/${idLpu}/solicitacoes/${id}`, {
            ...solicitacao,
            status: devolver ? STATUS_PARCEIRO_DEVOLVIDA : `Reprovada por ${permissao}`,
            devolucao: devolver ? { etapa, usuario, permissao, motivo: textoMotivo, data: dataServidor().toLocaleString(), ts } : null
        })
}

// Decisão da diretoria (lista_pagamentos, js/pagamentos.js) volta para o chamado.
async function registrarDecisaoDiretoriaParceiro(id, pagamento, aprovado, justificativa = '', modo = 'definitiva') {
    if (!pagamento?.lpu_parceiro_id) return
    const { solicitacao, idOcorrencia } = await ocorrenciaDoPagamentoParceiro(pagamento)
    if (!idOcorrencia) return
    const ocorrencia = await recuperarDado('dados_ocorrencias', idOcorrencia)
    if (!ocorrencia) return
    const correcoes = ocorrencia.correcoes || {}
    const { usuario, permissao } = acesso || {}

    if (aprovado) {
        // Só registra quando a aba está num reenvio/devolução; a aprovação normal da diretoria não muda o chamado.
        const ultimo = ultimoEventoParceiro(correcoes, id)
        if (!['reprovacao', 'devolucao', 'reenvio'].includes(ultimo?.evento)) return
        const ts = Date.now()
        await salvarEtapaParceiro(`dados_ocorrencias/${idOcorrencia}/correcoes/${id}_reaprovacao_${ts}`, {
            usuario, aba: correcoes[id]?.aba || id, ts, tipoCorrecao: 'WRuo2', dtCorrecao: '',
            data: dataServidor().toLocaleString(),
            descricao: `🟢 Pagamento aprovado por ${usuario} (${permissao}) depois da correção.`
        })
        if (solicitacao && pagamento.solicitacao_parceiro_id !== pagamento.lpu_parceiro_id && solicitacao.status !== 'Enviada ao financeiro')
            await salvarEtapaParceiro(`parceiros/${pagamento.lpu_parceiro_id}/solicitacoes/${pagamento.solicitacao_parceiro_id}/status`, 'Enviada ao financeiro')
        return
    }

    await registrarReprovacaoParceiro({
        idOcorrencia, id, idLpu: pagamento.lpu_parceiro_id, solicitacao, modo,
        // Gerente reprovando na fila do pagamento (reenvio com valor alterado): a correção volta para o gerente.
        etapa: permissao === 'gerente' ? 'gerente' : 'diretoria', motivo: justificativa,
        executor: correcoes[id]?.usuario || solicitacao?.usuario || pagamento.criado
    })
}

// Quem pode corrigir e reenviar: quem pediu a parcela, quem montou a LPU, quem criou o pagamento, adm/gerente/diretoria.
function podeCorrigirParceiro(parceiro, solicitacao, pagamento) {
    const { usuario, permissao } = acesso || {}
    return ['adm', 'gerente', 'diretoria'].includes(permissao)
        || [solicitacao?.usuario, parceiro?.executor, pagamento?.criado].includes(usuario)
}

async function formularioCorrecaoParceiro(idLpu, id) {
    try {
        overlayAguarde()
        const c = await obterControlePagamentosParceiro(idLpu, id)
        const solicitacao = c.parceiro.solicitacoes?.[id]
        const pagamento = c.linhas.find(l => l.id === id)?.pagamento
        if (!solicitacao || solicitacao.status !== STATUS_PARCEIRO_DEVOLVIDA)
            return popup({ mensagem: 'Esta solicitação não está aguardando correção.' })
        if (!podeCorrigirParceiro(c.parceiro, solicitacao, pagamento))
            return popup({ mensagem: 'Só quem pediu o pagamento (ou adm, gerente e diretoria) pode corrigir.' })

        const { devolucao = {} } = solicitacao
        const anexosAtuais = Object.values(c.parceiro.anexos || {})
            .filter(a => a?.link)
            .map(a => criarAnexoVisual(escaparAtributo(a.nome || a.link), escaparAtributo(a.link)))
            .join('')
        const etapa = devolucao?.etapa === 'diretoria' ? 'diretoria' : 'gerente'

        popup({
            titulo: 'Corrigir e reenviar pagamento',
            linhas: [
                {
                    elemento: `<div style="display: flex; flex-direction: column; gap: 4px; text-align: left; max-width: 480px; padding: 0.5rem; border-left: 4px solid #e67e22; background: rgba(230, 126, 34, 0.08);">
                        <b>Devolvido por ${escaparAtributo(devolucao?.usuario || '—')} (${escaparAtributo(devolucao?.permissao || etapa)})${devolucao?.data ? ` em ${escaparAtributo(devolucao.data)}` : ''}</b>
                        <div style="white-space: pre-wrap;">${escaparAtributo(devolucao?.motivo || 'Sem motivo informado.')}</div>
                    </div>`
                },
                { texto: 'Valor da parcela', elemento: `<input name="corr_valor" type="number" min="0.01" step="0.01" max="${c.disponivel}" value="${arredondarValorParceiro(solicitacao.valor)}">` },
                { elemento: `<small>Disponível na LPU para esta parcela: <b>${dinheiro(c.disponivel)}</b>${etapa === 'diretoria' ? '. Se mudar o valor, o pagamento volta para o gerente aprovar.' : ''}</small>` },
                { texto: 'Data do pagamento', elemento: `<input name="corr_data" type="date" value="${solicitacao.data_pagamento || ''}">` },
                { texto: 'Comentário desta parcela', elemento: `<textarea name="corr_comentario_parcela" rows="2">${escaparAtributo(solicitacao.comentario || '')}</textarea>` },
                { texto: 'Comentário da LPU', elemento: `<textarea name="corr_comentario_lpu" rows="2">${escaparAtributo(c.parceiro.comentario || '')}</textarea>` },
                {
                    texto: 'Anexos da LPU', elemento: `<div style="display: flex; flex-direction: column; gap: 4px; align-items: start;">
                    ${anexosAtuais ? `<div style="display: flex; flex-wrap: wrap; gap: 4px;">${anexosAtuais}</div>` : '<small>Nenhum anexo ainda.</small>'}
                    <input name="corr_anexos" type="file" multiple>
                </div>`
                },
                { texto: 'O que foi corrigido', elemento: '<textarea name="corr_resposta" rows="3" placeholder="Responda ao motivo da devolução"></textarea>' }
            ],
            botoes: [
                { texto: `Reenviar ${etapa === 'diretoria' ? 'à diretoria' : 'ao gerente'}`, img: 'concluido', funcao: `reenviarPagamentoParceiro('${idLpu}', '${id}')` },
                { texto: 'Cancelar solicitação', img: 'cancel', funcao: `cancelarSolicitacaoDevolvidaParceiro('${idLpu}', '${id}')` }
            ]
        })
    } catch (erro) {
        console.error(erro)
        popup({ mensagem: erro.message || 'Falha ao abrir a correção do pagamento.' })
    }
}

async function reenviarPagamentoParceiro(idLpu, id) {
    try {
        const resposta = document.querySelector('[name="corr_resposta"]')?.value.trim() || ''
        if (!resposta) return popup({ mensagem: 'Descreva o que foi corrigido.' })
        const novoValor = arredondarValorParceiro(Number(document.querySelector('[name="corr_valor"]')?.value))
        const novaData = document.querySelector('[name="corr_data"]')?.value || null
        const comentarioParcela = document.querySelector('[name="corr_comentario_parcela"]')?.value.trim() || ''
        const comentarioLpu = document.querySelector('[name="corr_comentario_lpu"]')?.value.trim() || ''
        const inputAnexos = document.querySelector('[name="corr_anexos"]')

        overlayAguarde()
        const c = await obterControlePagamentosParceiro(idLpu, id)
        const solicitacao = c.parceiro.solicitacoes?.[id]
        const pagamento = c.linhas.find(l => l.id === id)?.pagamento
        if (!solicitacao || solicitacao.status !== STATUS_PARCEIRO_DEVOLVIDA)
            return popup({ mensagem: 'Esta solicitação não está mais aguardando correção.' })
        if (!podeCorrigirParceiro(c.parceiro, solicitacao, pagamento))
            return popup({ mensagem: 'Só quem pediu o pagamento (ou adm, gerente e diretoria) pode corrigir.' })
        if (!Number.isFinite(novoValor) || novoValor <= 0 || novoValor > c.disponivel)
            return popup({ mensagem: `Informe um valor positivo dentro do disponível da LPU (${dinheiroTexto(c.disponivel)}).` })

        const { usuario } = acesso
        const data = dataServidor().toLocaleString()
        const ts = Date.now()
        const valorAnterior = arredondarValorParceiro(solicitacao.valor)
        const mudouValor = novoValor !== valorAnterior
        const etapa = solicitacao.devolucao?.etapa === 'diretoria' ? 'diretoria' : 'gerente'
        const idOcorrencia = solicitacao.ocorrencia_id

        // Anexos novos vão para a LPU (gerente e diretoria veem os "Anexos da LPU") e para o pagamento, se existir.
        let anexosNovos = {}
        if (inputAnexos?.files?.length) {
            const enviados = await importarAnexos({ input: inputAnexos })
            if (!Array.isArray(enviados) || !enviados.length) return
            anexosNovos = Object.fromEntries(enviados.map(a => [crypto.randomUUID(), a]))
            await salvarEtapaParceiro(`parceiros/${idLpu}/anexos`, { ...(c.parceiro.anexos || {}), ...anexosNovos })
        }
        const mudouComentarioLpu = comentarioLpu !== String(c.parceiro.comentario || '').trim()
        if (mudouComentarioLpu)
            await salvarEtapaParceiro(`parceiros/${idLpu}/comentario`, comentarioLpu)

        const mudancas = [
            mudouValor ? `valor de ${dinheiroTexto(valorAnterior)} para ${dinheiroTexto(novoValor)}` : '',
            novaData !== (solicitacao.data_pagamento || null) ? `data do pagamento para ${novaData ? dtFormatada(novaData) : 'a regra da modalidade'}` : '',
            comentarioParcela !== String(solicitacao.comentario || '').trim() ? 'comentário da parcela' : '',
            mudouComentarioLpu ? 'comentário da LPU' : '',
            Object.keys(anexosNovos).length ? `${Object.keys(anexosNovos).length} anexo(s): ${Object.values(anexosNovos).map(a => a.nome || a.link).join(', ')}` : ''
        ].filter(Boolean)

        // Destino: sem pagamento ainda → gerente no chamado. Com pagamento → diretoria; com valor mudado → gerente
        // pela fila de aprovação do pagamento (Reembolsos), que depois segue para a diretoria.
        let destino = 'gerente'
        if (pagamento) {
            destino = etapa === 'diretoria' && !mudouValor ? 'diretoria' : 'gerente_pagamento'
            const status = destino === 'diretoria' ? 'Aguardando aprovação da Diretoria' : 'Aguardando aprovação da Gerência'
            const { param_estavel = {}, snapshots = {} } = pagamento
            const dataEstipulada = novaData ? dtFormatada(novaData) : null
            await salvarEtapaParceiro(`lista_pagamentos/${id}/param_estavel`, {
                ...param_estavel,
                ...(dataEstipulada ? { data_previsao: dataEstipulada, data_vencimento: dataEstipulada } : {}),
                ...(mudouValor ? {
                    valor_documento: novoValor,
                    categorias: redistribuirValorParceiro(param_estavel.categorias, 'valor', novoValor),
                    distribuicao: redistribuirValorParceiro(param_estavel.distribuicao, 'nValDep', novoValor)
                } : {})
            })
            if (mudouValor)
                await salvarEtapaParceiro(`lista_pagamentos/${id}/snapshots`, {
                    ...snapshots,
                    valor: novoValor,
                    categorias: redistribuirValorParceiro(snapshots.categorias, 'valor', novoValor),
                    departamentos: redistribuirValorParceiro(snapshots.departamentos, 'valor', novoValor)
                })
            if (Object.keys(anexosNovos).length)
                await salvarEtapaParceiro(`lista_pagamentos/${id}/anexos`, { ...(pagamento.anexos || {}), ...anexosNovos })
            await salvarEtapaParceiro(`lista_pagamentos/${id}/historico/${crypto.randomUUID()}`, {
                status, usuario, data,
                justificativa: `Corrigido e reenviado. ${mudancas.length ? `Alterado: ${mudancas.join('; ')}. ` : ''}Resposta: ${resposta}`
            })
            await salvarEtapaParceiro(`lista_pagamentos/${id}/status`, status)
        }

        await salvarEtapaParceiro(`parceiros/${idLpu}/solicitacoes/${id}`, {
            ...solicitacao,
            valor: novoValor,
            comentario: comentarioParcela,
            data_pagamento: novaData,
            status: pagamento ? 'Enviada ao financeiro' : 'Aguardando gerente',
            devolucao: null,
            correcoes: {
                ...(solicitacao.correcoes || {}),
                [ts]: { usuario, data, resposta, mudancas, devolucao: solicitacao.devolucao || null, destino }
            }
        })

        if (idOcorrencia) {
            // A correção original guarda o valor e a data que o gerente vê ao aprovar no chamado.
            const origem = (await recuperarDado('dados_ocorrencias', idOcorrencia))?.correcoes?.[id]
            if (origem) {
                await salvarEtapaParceiro(`dados_ocorrencias/${idOcorrencia}/correcoes/${id}/valor_parcial`, novoValor)
                await salvarEtapaParceiro(`dados_ocorrencias/${idOcorrencia}/correcoes/${id}/data_pagamento`, novaData)
            }
            const textoDestino = { gerente: 'ao gerente', diretoria: 'à diretoria', gerente_pagamento: 'ao gerente (valor alterado)' }[destino]
            await salvarEtapaParceiro(`dados_ocorrencias/${idOcorrencia}/correcoes/${id}_reenvio_${ts}`, {
                usuario, aba: origem?.aba || id, ts, data,
                lpu_id: idLpu, solicitacao_id: id, valor_parcial: novoValor, data_pagamento: novaData,
                tecnico: origem?.tecnico || c.parceiro.tecnicos,
                permissao: [destino === 'diretoria' ? 'diretoria' : 'gerente'],
                aguardando: destino,
                tipoCorrecao: TIPO_PARCEIRO_PAGAMENTO,
                descricao: `🔁 Corrigido e reenviado ${textoDestino} por ${usuario}.${mudancas.length ? `\nAlterado: ${escaparAtributo(mudancas.join('; '))}.` : ''}\nResposta: ${escaparAtributo(resposta)}`
            })
        }

        removerTodosPopups()
        popup({
            mensagem: {
                gerente: 'Correção enviada: aguardando o gerente aprovar no chamado.',
                diretoria: 'Correção enviada: pagamento aguardando a aprovação da Diretoria.',
                gerente_pagamento: 'Correção enviada: com o valor alterado, o pagamento aguarda a aprovação da Gerência e depois a da Diretoria.'
            }[destino],
            imagem: 'imagens/concluido.png'
        })
        if (typeof verificarPagamentosReprovados === 'function') verificarPagamentosReprovados()
    } catch (erro) {
        console.error(erro)
        popup({ mensagem: erro.message || 'Falha ao reenviar a correção.' })
    }
}

// Quem pediu desiste da parcela devolvida: encerra e libera o saldo. O pagamento (se houver) fica reprovado.
async function cancelarSolicitacaoDevolvidaParceiro(idLpu, id, confirmar = false) {
    if (!confirmar)
        return popup({
            mensagem: 'Cancelar esta solicitação? O valor volta a ficar disponível na LPU e ela não poderá ser reenviada.',
            botoes: [{ texto: 'Confirmar cancelamento', img: 'cancel', funcao: `cancelarSolicitacaoDevolvidaParceiro('${idLpu}', '${id}', true)` }]
        })
    try {
        overlayAguarde()
        const c = await obterControlePagamentosParceiro(idLpu)
        const solicitacao = c.parceiro.solicitacoes?.[id]
        const pagamento = c.linhas.find(l => l.id === id)?.pagamento
        if (!solicitacao || solicitacao.status !== STATUS_PARCEIRO_DEVOLVIDA)
            return popup({ mensagem: 'Esta solicitação não está mais aguardando correção.' })
        if (!podeCorrigirParceiro(c.parceiro, solicitacao, pagamento))
            return popup({ mensagem: 'Só quem pediu o pagamento (ou adm, gerente e diretoria) pode cancelar.' })

        if (solicitacao.ocorrencia_id) {
            const origem = (await recuperarDado('dados_ocorrencias', solicitacao.ocorrencia_id))?.correcoes?.[id]
            await salvarEtapaParceiro(`dados_ocorrencias/${solicitacao.ocorrencia_id}/correcoes/${id}_cancelamento`, {
                aba: origem?.aba || id, tipoCorrecao: 'WRuo2', data: dataServidor().toLocaleString(), ts: Date.now(),
                usuario: acesso.usuario, descricao: 'Solicitação devolvida cancelada por quem pediu; saldo liberado.'
            })
        }
        await salvarEtapaParceiro(`parceiros/${idLpu}/solicitacoes/${id}`, {
            ...solicitacao, status: 'Cancelada', devolucao: null,
            cancelado_por: acesso.usuario, cancelado_em: dataServidor().toLocaleString()
        })
        removerTodosPopups()
        popup({ mensagem: 'Solicitação cancelada; o saldo voltou para a LPU.', imagem: 'imagens/concluido.png' })
        if (typeof verificarPagamentosReprovados === 'function') verificarPagamentosReprovados()
    } catch (erro) {
        console.error(erro)
        popup({ mensagem: erro.message || 'Falha ao cancelar a solicitação.' })
    }
}

async function obterControlePagamentosParceiro(id, ignorarSolicitacao = null) {
    const parceiro = await recuperarDado('parceiros', id)
    if (!parceiro) throw new Error('LPU do parceiro não encontrada.')
    const total = arredondarValorParceiro(parceiro.total ?? parceiro.totais?.parceiro ?? 0)
    const solicitacoes = Object.entries(parceiro.solicitacoes || {})
    const pagamentos = await Promise.all([
        recuperarDado('lista_pagamentos', id),
        ...solicitacoes.map(([chave]) => recuperarDado('lista_pagamentos', chave))
    ])
    const linhas = solicitacoes.map(([chave, solicitacao], indice) => ({
        ...solicitacao, id: chave, pagamento: pagamentos[indice + 1]
    }))
    if (pagamentos[0]) {
        linhas.unshift({ id, valor: total, data: pagamentos[0].data_registro, status: 'Pagamento legado', pagamento: pagamentos[0], legado: true })
    } else {
        const { master } = await recuperarDado('contratos_vinculados', parceiro.departamento) || {}
        const ocorrencia = await recuperarDado('dados_ocorrencias', master || parceiro.departamento)
        if (ocorrencia?.correcoes?.[id]?.tipoCorrecao === '24e1ea27-1bd8-451a-b5bf-edda134cfdd6')
            linhas.unshift({ id, valor: total, status: 'Solicitação legada aguardando gerente', legado: true })
    }
    let pago = 0, reservado = 0
    for (const linha of linhas) {
        const pagamento = linha.pagamento
        // Devolvida para correção: o pagamento pode estar "Reprovado por ...", mas o valor segue reservado.
        const devolvida = linha.status === STATUS_PARCEIRO_DEVOLVIDA && !pagamento?.excluido
        const status = devolvida ? STATUS_PARCEIRO_DEVOLVIDA : String(pagamento?.status || linha.status || '')
        const liberado = !devolvida && (pagamento?.excluido || /reprovad|cancelad|excluíd|excluid|falha na solicitação/i.test(status))
        const valor = arredondarValorParceiro(pagamento
            ? (pagamento.param_estavel ? [pagamento.param_estavel] : pagamento.param || []).reduce((soma, item) => soma + Number(item.valor_documento || 0), 0)
            : linha.valor)
        linha.valor = valor
        linha.statusAtual = status
        linha.encerrada = Boolean(liberado)
        if (linha.id === ignorarSolicitacao || liberado) continue
        if (/^(PAGO|RECEBIDO)$/i.test(status.trim())) pago += valor
        else reservado += valor
    }
    pago = arredondarValorParceiro(pago)
    reservado = arredondarValorParceiro(reservado)
    return { parceiro, total, pago, reservado, disponivel: arredondarValorParceiro(total - pago - reservado), faltaPagar: arredondarValorParceiro(total - pago), linhas }
}

async function historicoPagamentosParceiro(id) {
    try {
        overlayAguarde()
        const c = await obterControlePagamentosParceiro(id)
        const pctPago = c.total > 0 ? (c.pago / c.total) * 100 : 0
        const balaoPago = `<em class="parceiro-balao-pct" title="Percentual já pago do combinado">${pctPago.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</em>`
        const indicadores = [['Combinado', c.total], ['Pago', c.pago, balaoPago], ['Em aprovação / pagamento', c.reservado], ['Disponível', c.disponivel], ['Falta pagar', c.faltaPagar]]
            .map(([nome, valor, extra = '']) => `<div>${extra}<span>${nome}</span><strong>${dinheiro(valor)}</strong></div>`).join('')
        const linhas = c.linhas.map(linha => `<tr>
            <td>${escaparAtributo(linha.data || '')}</td>
            <td>${dinheiro(linha.valor)}</td>
            <td>${escaparAtributo(linha.statusAtual)}</td>
            <td>${escaparAtributo(linha.comentario || (linha.legado ? 'Fluxo anterior' : ''))}</td>
            <td><div class="parceiro-acoes">
                ${linha.pagamento ? `<button onclick="abrirDetalhesPagamentos('${linha.id}')">Ver pagamento</button>` : ''}
                ${linha.ocorrencia_id ? `<button onclick="irOcorrenciaParceiro('${linha.ocorrencia_id}', '${linha.id}')">Ver correções</button>` : ''}
                ${linha.status === STATUS_PARCEIRO_DEVOLVIDA ? `<button onclick="removerTodosPopups(); formularioCorrecaoParceiro('${id}', '${linha.id}')">Corrigir e reenviar</button>` : ''}
                ${!linha.legado && !linha.pagamento && !linha.encerrada && linha.status !== STATUS_PARCEIRO_DEVOLVIDA ? `<button onclick="cancelarSolicitacaoParceiro('${id}', '${linha.id}')">Cancelar solicitação</button>` : ''}
                ${podeAjustarValorParceiro(c.parceiro, linha) ? `<button onclick="ajustarValorParceiro('${id}', '${linha.id}')">Ajustar valor</button>` : ''}
                ${/^(PAGO|RECEBIDO)$/i.test(String(linha.statusAtual).trim()) ? `<span title="Pagamento já pago: o valor não pode mais ser alterado. Para pagar a diferença, solicite um pagamento parcial complementar." style="opacity: 0.75;">🔒 Pago, sem ajuste</span>` : ''}
            </div></td></tr>`).join('')
        popup({ titulo: 'Pagamentos da LPU Parceiro', elemento: `<div class="parceiro-historico">
            <div class="parceiro-indicadores">${indicadores}</div>
            <div class="parceiro-historico-tabela"><table class="tabela"><thead><tr><th>Solicitado em</th><th>Valor</th><th>Status</th><th>Etapa / motivo</th><th>Ações</th></tr></thead><tbody>${linhas || '<tr><td colspan="5">Nenhum pagamento solicitado.</td></tr>'}</tbody></table></div>
            </div>`, botoes: c.disponivel > 0 ? [{ texto: 'Solicitar pagamento parcial', funcao: `atualizarDadosParceiro('${id}')`, img: 'baixar' }] : [] })
    } catch (erro) { popup({ mensagem: erro.message }) }
}

async function irOcorrenciaParceiro(id, aba) {
    removerTodosPopups()
    await telaOcorrencias()
    await pesquisarOcorrencias('id', id)
    const tab = document.getElementById(`aba_${id}_${aba}`)
    const conteudo = document.getElementById(`${id}_${aba}`)
    if (tab && conteudo) {
        exibirAba(id, aba)
        tab.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
    }
}

async function cancelarSolicitacaoParceiro(id, idSolicitacao, confirmar = false) {
    if (!confirmar)
        return popup({ mensagem: 'Cancelar esta solicitação e liberar seu saldo?', botoes: [{ texto: 'Confirmar cancelamento', funcao: `cancelarSolicitacaoParceiro('${id}', '${idSolicitacao}', true)`, img: 'cancel' }] })
    try {
        overlayAguarde()
        const c = await obterControlePagamentosParceiro(id)
        const linha = c.linhas.find(item => item.id === idSolicitacao)
        if (!linha || linha.legado || linha.pagamento) throw new Error('Esta solicitação já possui pagamento. O cancelamento deve seguir o fluxo do financeiro.')
        if (linha.usuario !== acesso.usuario && acesso.permissao !== 'adm') throw new Error('Apenas o solicitante ou administrador pode cancelar.')
        await salvarEtapaParceiro(`dados_ocorrencias/${linha.ocorrencia_id}/correcoes/${idSolicitacao}_cancelamento`, {
            aba: idSolicitacao, tipoCorrecao: 'WRuo2', data: dataServidor().toLocaleString(), usuario: acesso.usuario,
            descricao: 'Solicitação de pagamento parcial cancelada; saldo liberado.'
        })
        await salvarEtapaParceiro(`parceiros/${id}/solicitacoes/${idSolicitacao}/status`, 'Cancelada')
        removerTodosPopups()
        await historicoPagamentosParceiro(id)
    } catch (erro) { popup({ mensagem: erro.message }) }
}

// Ajuste de valor (ex.: aprovado 350, precisa ser 400) sem refazer LPU e solicitação.
// Pagamento já lançado volta para a Diretoria com o novo valor; PAGO não se ajusta (vira complemento).
function podeAjustarValorParceiro(parceiro, linha) {
    // Devolvida para correção: o valor muda pelo "Corrigir e reenviar".
    if (linha.encerrada || linha.status === STATUS_PARCEIRO_DEVOLVIDA || /^(PAGO|RECEBIDO)$/i.test(String(linha.statusAtual).trim())) return false
    if (linha.pagamento ? !linha.pagamento.param_estavel : linha.legado) return false
    const { usuario } = acesso || {}
    const analistas = [linha.usuario, linha.pagamento?.criado, parceiro?.executor]
    return pode('reembolsos.ajustar_parceiro') || analistas.includes(usuario)
}

function redistribuirValorParceiro(lista = [], campo, novoTotal) {
    const atual = lista.reduce((soma, item) => soma + Number(item[campo] || 0), 0)
    let restante = novoTotal
    return lista.map((item, indice) => {
        const valor = indice === lista.length - 1
            ? arredondarValorParceiro(restante)
            : arredondarValorParceiro(atual ? Number(item[campo] || 0) * novoTotal / atual : novoTotal / lista.length)
        restante -= valor
        return { ...item, [campo]: valor }
    })
}

// Confere a fatura no Financeiro (gcs/server.js, /pagamentos/parceiro/ajuste): com pagamento é recusado
// com o motivo. Com executar, cancela a fatura ainda aberta para o pagamento voltar à aprovação.
async function conferirAjusteFinanceiroParceiro(idPagamento, executar = false) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
    const resposta = await fetch(`${api}/pagamentos/parceiro/ajuste`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: idPagamento, executar })
    })
    const retorno = await resposta.json().catch(() => ({}))
    if (!resposta.ok) throw new Error(retorno.mensagem || `Não foi possível conferir a fatura no Financeiro (${resposta.status}).`)
    return retorno
}

async function ajustarValorParceiro(id, idSolicitacao) {
    try {
        overlayAguarde()
        const c = await obterControlePagamentosParceiro(id)
        const linha = c.linhas.find(item => item.id === idSolicitacao)
        if (!linha || !podeAjustarValorParceiro(c.parceiro, linha))
            throw new Error('Este pagamento não pode ser ajustado. Se já foi pago, solicite um pagamento parcial complementar.')
        const conferencia = linha.pagamento ? await conferirAjusteFinanceiroParceiro(idSolicitacao) : {}
        popup({
            titulo: 'Ajustar valor do pagamento',
            linhas: [
                { elemento: `<div class="rodape-resumo"><span>Valor atual</span><strong>${dinheiro(linha.valor)}</strong></div>` },
                { elemento: `<div class="rodape-resumo"><span>Disponível na LPU</span><strong>${dinheiro(c.disponivel)}</strong></div>` },
                { texto: 'Novo valor', elemento: `<input name="valor_ajuste" type="number" min="0.01" step="0.01" value="${linha.valor}">` },
                { texto: 'Motivo do ajuste', elemento: '<textarea name="motivo_ajuste" rows="2"></textarea>' },
                { elemento: `<span style="max-width: 360px; text-align: left;">${linha.pagamento ? 'O pagamento volta para <b>aprovação da Diretoria</b> com o novo valor.' : 'A solicitação segue para o gerente com o novo valor.'}${conferencia.tituloAberto ? ' A fatura atual (com o valor antigo) será <b>cancelada no Financeiro</b>; ao aprovar, uma nova é criada.' : ''} Se faltar saldo, o total da LPU é aumentado com a diferença.</span>` }
            ],
            botoes: [{ texto: 'Confirmar ajuste', img: 'concluido', funcao: `confirmarAjusteValorParceiro('${id}', '${idSolicitacao}')` }]
        })
    } catch (erro) { popup({ mensagem: erro.message }) }
}

async function confirmarAjusteValorParceiro(id, idSolicitacao) {
    try {
        const novoValor = arredondarValorParceiro(Number(document.querySelector('[name="valor_ajuste"]').value))
        const motivo = document.querySelector('[name="motivo_ajuste"]').value.trim()
        if (!Number.isFinite(novoValor) || novoValor <= 0) return popup({ mensagem: 'Informe um valor positivo.' })
        if (!motivo) return popup({ mensagem: 'Descreva o motivo do ajuste.' })

        overlayAguarde()
        const c = await obterControlePagamentosParceiro(id)
        const linha = c.linhas.find(item => item.id === idSolicitacao)
        if (!linha || !podeAjustarValorParceiro(c.parceiro, linha))
            throw new Error('Este pagamento não pode mais ser ajustado.')
        const valorAnterior = linha.valor
        if (novoValor === valorAnterior) return popup({ mensagem: 'O novo valor é igual ao atual.' })

        // Primeiro o Financeiro: fatura com pagamento recusa sem mudar nada aqui; fatura aberta é cancelada.
        if (linha.pagamento)
            await conferirAjusteFinanceiroParceiro(idSolicitacao, true)

        const data = dataServidor().toLocaleString()
        const { usuario } = acesso
        const registro = { data, usuario, valor_anterior: valorAnterior, valor_novo: novoValor, motivo }

        // Saldo: se a diferença não cabe no disponível, a LPU sobe só o que falta.
        const falta = arredondarValorParceiro(novoValor - valorAnterior - c.disponivel)
        // Registro da revisão antes do total: se a gravação falhar, o total não muda sem motivo.
        if (falta > 0) {
            const totalNovo = arredondarValorParceiro(c.total + falta)
            await salvarEtapaParceiro(`parceiros/${id}/revisoes/${crypto.randomUUID()}`, {
                ...registro, total_anterior: c.total, total_novo: totalNovo, solicitacao: idSolicitacao
            })
            await salvarEtapaParceiro(`parceiros/${id}/total`, totalNovo)
        }

        if (!linha.legado) {
            await salvarEtapaParceiro(`parceiros/${id}/solicitacoes/${idSolicitacao}/valor`, novoValor)
            await salvarEtapaParceiro(`parceiros/${id}/solicitacoes/${idSolicitacao}/ajustes/${crypto.randomUUID()}`, registro)
            if (!linha.pagamento && linha.ocorrencia_id)
                await salvarEtapaParceiro(`dados_ocorrencias/${linha.ocorrencia_id}/correcoes/${idSolicitacao}/valor_parcial`, novoValor)
        }

        let ocorrencia = linha.ocorrencia_id
        if (linha.pagamento) {
            const { param_estavel, snapshots = {} } = linha.pagamento
            const status = 'Aguardando aprovação da Diretoria'
            await salvarEtapaParceiro(`lista_pagamentos/${idSolicitacao}/param_estavel`, {
                ...param_estavel,
                valor_documento: novoValor,
                categorias: redistribuirValorParceiro(param_estavel.categorias, 'valor', novoValor),
                distribuicao: redistribuirValorParceiro(param_estavel.distribuicao, 'nValDep', novoValor)
            })
            await salvarEtapaParceiro(`lista_pagamentos/${idSolicitacao}/snapshots`, {
                ...snapshots,
                valor: novoValor,
                categorias: redistribuirValorParceiro(snapshots.categorias, 'valor', novoValor),
                departamentos: redistribuirValorParceiro(snapshots.departamentos, 'valor', novoValor)
            })
            await salvarEtapaParceiro(`lista_pagamentos/${idSolicitacao}/historico/${crypto.randomUUID()}`, {
                status, usuario, data,
                justificativa: `Valor ajustado de ${dinheiroTexto(valorAnterior)} para ${dinheiroTexto(novoValor)}. Motivo: ${motivo}`
            })
            await salvarEtapaParceiro(`lista_pagamentos/${idSolicitacao}/status`, status)
            if (!ocorrencia) {
                const { master } = await recuperarDado('contratos_vinculados', c.parceiro.departamento) || {}
                ocorrencia = master || c.parceiro.departamento
            }
        }

        if (ocorrencia)
            await salvarEtapaParceiro(`dados_ocorrencias/${ocorrencia}/correcoes/${idSolicitacao}_ajuste_${Date.now()}`, {
                aba: idSolicitacao, tipoCorrecao: 'WRuo2', data, usuario,
                descricao: `✏️ Valor ajustado de ${dinheiroTexto(valorAnterior)} para ${dinheiroTexto(novoValor)} por ${usuario}.${falta > 0 ? ` LPU aumentada em ${dinheiroTexto(falta)}.` : ''} Motivo: ${motivo}`
            })

        removerTodosPopups()
        await historicoPagamentosParceiro(id)
    } catch (erro) { popup({ mensagem: erro.message || 'Falha ao ajustar o valor.' }) }
}

async function formularioParceiro(id = crypto.randomUUID()) {

    try {
        overlayAguarde()

        // Verificar se tem pagamento ativo;
        const pagamento = id
            ? await recuperarDado('lista_pagamentos', id) || null
            : null

        const lpuExistente = await recuperarDado('parceiros', id)
        if (pagamento || Object.keys(lpuExistente?.solicitacoes || {}).length)
            return popup({ mensagem: 'Já existe uma solicitação de pagamento: não é possível editar.' })

        const {
            itens,
            margem,
            tecnicos,
            comentario,
            pedido
        } = id
                ? await recuperarDado('parceiros', id) || {}
                : {}
        const { 
            pedido: numeroPedido
         } = pedido ? await recuperarDado('pedidos', pedido) || {} : {}

        const tecnico = tecnicos?.[0]

        const ativo = controles?.ocorrencias?.ativo

        const orcamentos = await pesquisarDB({
            base: 'dados_orcamentos',
            filtros: {
                'dados_orcam.contrato': {
                    op: '=',
                    value: ativo
                }
            }
        })

        const orcamento = orcamentos?.resultados?.[0]
        const base = Object.values(itens || orcamento?.dados_composicoes || {})
            .filter(i => i?.tipo !== 'VENDA')

        const colunas = {
            'Código': { chave: 'codigo' },
            'Descrição': { chave: 'descricao' },
            'Unidade': { chave: 'unidade' },
            'Quantidade': { chave: 'qtde' },
            'Valor Orçamento': { chave: 'custo', tipoPesquisa: 'valor' },
            'Valor Total Orçado': {},
            'Impostos (20%)': {},
            'Margem Unitária': {},
            'Margem Total': {},
            'Parceiro Unitário': {},
            'Parceiro Total': {},
            'Desvio': {},
        }

        const tabela = await modTab({
            base,
            colunas,
            funcaoAdicional: ['calcularLpuParceiro'],
            criarLinha: 'adicionarLinhaParceiro',
            pag: 'lpu_parceiro',
            alturaMinima: '60dvh',
            body: 'bodyParceiros'
        })

        controlesCxOpcoes.tecnico = {
            btnExtras: `<button onclick="formularioCliente()">Adicionar Técnico</button>`,
            retornar: ['usuario'],
            base: 'clientes',
            filtros: {
                usuario: { op: 'NOT_EMPTY' }
            },
            colunas: {
                'Usuário': { chave: 'usuario' },
                'Matrícula': { chave: 'matricula' },
                'Nome': { chave: 'nome' },
                'CNPJ': { chave: 'cnpj' },
                'Permissão': { chave: 'permissao', tipoPesquisa: 'select' },
                'Estado': { chave: 'estado' },
                'Cidade': { chave: 'cidade' }
            }
        }

        const modeloLabel = ({ v1, v2 }) => {

            return `
            <div class="campo-requisicao${v1 === 'Comentário' ? ' requisicao-campo-comentario' : ''}">
                ${v1 ? `<span><small><b>${v1}</b></small></span>` : ''}
                <div>${v2}</div>
            </div>
        `
        }

        controlesCxOpcoes.pedido = {
            base: 'pedidos',
            filtros: {
                departamento: { op: 'codigo', value: ativo }
            },
            retornar: ['pedido'],
            colunas: {
                'Pedido': { chave: 'pedido' },
                'Tipo': { chave: 'tipo' },
                'Valor': { chave: 'valor', tipoPesquisa: 'valor' },
            }
        }

        const campos = [
            {
                linha: 1,
                v1: 'Selecione o técnico',
                v2: `
                <span ${tecnico ? `id="${tecnico}"` : ''} 
                    class="opcoes" 
                    name="tecnico" 
                    onclick="cxOpcoes('tecnico')">${tecnico || 'Selecione'}
                </span>
            `
            },
            {
                linha: 1,
                v1: 'Número do Pedido',
                v2: `
                    <span ${pedido ? `id="${pedido}"` : ''} name="pedido" class="opcoes" onclick="cxOpcoes('pedido')">
                        ${numeroPedido || 'Selecione'}
                    </span>
            `
            },
            {
                linha: 1,
                v1: 'Margem Geral (%)',
                v2: `<input id="margem_lpu" value="${margem || '40'}" oninput="calcularLpuParceiro()">`
            },
            {
                linha: 1,
                v1: 'Comentário',
                v2: `<textarea rows="2" id="comentario">${comentario || ''}</textarea>`
            },
            {
                linha: 2,
                v1: 'Total do Orçamento',
                v2: `<label class="campo-valor verde" id="total_orcamento"></label>`
            },
            {
                linha: 2,
                v1: 'Total Margem Disponível',
                v2: `<label class="campo-valor verde" id="total_margem"></label>`
            },
            {
                linha: 2,
                v1: 'Total Desvio',
                v2: `<label class="campo-valor verde" id="total_desvio"></label>`
            }

        ]

        const linhas = [
            {
                linha: 1,
                titulo: 'Dados da LPU Parceiro'
            },
            {
                linha: 2,
                titulo: 'Totais'
            }
        ]
            .map(({ linha, titulo }) => {

                const c = campos
                    .filter(c => c.linha == linha)
                    .map(c => modeloLabel(c))
                    .join('')

                return `
                <section class="requisicao-contorno">
                    <div class="requisicao-titulo">
                        ${titulo}
                    </div>
                    <div class="requisicao-dados">
                        ${c}
                    </div>
                </section>
            `
            })
            .join('')

        const elemento = `
        <div class="requisicao-tela requisicao-formulario lpu-parceiro-formulario">

            <div class="requisicao-cabecalho-cartoes">${linhas}</div>
            ${tabela}

        </div>
        `

        const botoes = [
            {
                texto: 'Adicionar Serviço',
                funcao: 'itemAdicional()',
                img: 'baixar'
            },
            {
                texto: 'Salvar LPU',
                funcao: `salvarLpuParceiro('${id}')`,
                img: 'concluido'
            },
        ]

        popup({
            botoes,
            elemento,
            conteudoRodape: `<div class="rodape-resumo"><span>Total do parceiro</span><strong id="total_parceiro">${dinheiro(0)}</strong></div>`,
            cor: 'white',
            titulo: 'LPU Parceiro',
            autoDestruicao: ['lpu_parceiro']
        })

        await paginacao('lpu_parceiro')

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao abrir a LPU do Parceiro: Fale com o suporte.' })
    }

}

async function adicionarLinhaParceiro(composicao) {

    const { codigo, avulso, descricao, vUnitParc, vTotalParc, unidade, qtde, custo } = composicao || {}

    const tds = `
        <td>${codigo}</td>
        <td>${descricao || ''}</td>
        <td>${unidade || ''}</td>
        <td>
            <input 
                name="qtde"
                oninput="calcularLpuParceiro()" 
                type="number" 
                value="${qtde || ''}">
        </td>
        <td name="custo" style="white-space: nowap;">${dinheiro(custo || 0)}</td>
        <td name="vTotalOrcado" style="white-space: nowrap;"></td>
        <td name="tImpostos" style="white-space: nowrap;"></td>
        <td name="mUnit" style="white-space: nowrap;"></td>
        <td name="mTotal" style="white-space: nowrap;"></td>
        <td>
            <input 
            name="vUnitParc"
            oninput="this.closest('tr').dataset.edicao = 'unitario'; calcularLpuParceiro()" 
            type="number" 
            value="${vUnitParc || ''}">
        </td>
        <td>
            <input 
            name="vTotalParc"
            oninput="this.closest('tr').dataset.edicao = 'total'; calcularLpuParceiro()" 
            type="number"
            value="${vTotalParc || ''}">
        </td>
        <td name="desvio" style="white-space: nowrap;"></td>`

    return `<tr  data-avulso=${avulso ? 'S' : 'N'} data-codigo="${codigo}">${tds}</tr>`

}

async function itemAdicional() {

    controlesCxOpcoes.composicao = {
        retornar: ['descricao'],
        base: 'dados_composicoes',
        ordenar: null,
        colunas: {
            'Código': { chave: 'codigo' },
            'Descrição': { chave: 'descricao' },
            'Tipo': { chave: 'tipo' },
            'Unidade': { chave: 'unidade' }
        }
    }

    const linhas = [
        {
            texto: 'Descrição',
            elemento: `<span name="composicao" class="opcoes" onclick="cxOpcoes('composicao')">Selecione</span>`
        },
        {
            texto: 'Quantidade',
            elemento: `<input name="qtde" type="number">`
        },
        {
            texto: 'Custo',
            elemento: `<input name="custo" type="number">`
        },
        {
            texto: 'Unidade',
            elemento: `<input name="unidade">`
        }
    ]

    const botoes = [
        { texto: 'Salvar', img: 'concluido', funcao: 'salvarAdicional()', autoDestruicao: ['composicao'] }
    ]

    popup({ linhas, botoes, titulo: 'Incluir Serviço' })
}

async function salvarAdicional() {

    const obVal = (n) => {
        const painel = document.querySelector('.painel-padrao')
        const el = painel.querySelector(`[name="${n}"]`)
        return el ? el : null
    }

    const composicao = obVal('composicao')

    if (!composicao.id)
        return popup({ mensagem: 'Descrição não pode ficar em branco' })

    upsertItemLpu({
        avulso: 'S',
        codigo: composicao.id,
        descricao: composicao.textContent,
        qtde: Number(obVal('qtde').value),
        custo: Number(obVal('custo').value),
        unidade: obVal('unidade').value
    })

    removerPopup()

    await paginacao('lpu_parceiro')

}

async function salvarLpuParceiro(id = crypto.randomUUID()) {

    overlayAguarde()

    const parceiro = await recuperarDado('parceiros', id)
    const pagamentoExistente = await recuperarDado('lista_pagamentos', id)
    if (pagamentoExistente || Object.keys(parceiro?.solicitacoes || {}).length)
        return popup({ mensagem: 'Esta LPU já possui solicitações. Seus itens, valor e parceiro não podem ser alterados.' })
    const departamento = controles?.ocorrencias?.ativo
    const tecnico = document.querySelector('[name="tecnico"]')

    if (!tecnico.id)
        return popup({ mensagem: 'O campo técnico é obrigatório' })

    if (!tecnico.textContent.trim())
        return popup({ mensagem: 'O parceiro selecionado não possui usuário cadastrado' })

    const dados = {
        ...parceiro,
        departamento,
        pedido: obVal('pedido'),
        total: conversor(document.getElementById('total_parceiro').textContent),
        itens: obterBaseLpuParceiro(),
        totais: controles.lpu_parceiro.totais || {},
        margem: Number(document.getElementById('margem_lpu').value),
        executor: acesso.usuario,
        data: dataServidor().toLocaleString(),
        comentario: document.getElementById('comentario').value,
        tecnicos: [String(tecnico.textContent).trim()] // Precisa ser uma lista... bem, é complicado...
    }

    await enviar(`parceiros/${id}`, dados)
    removerPopup()

}

function calcularLpuParceiro() {

    const elMargem = document.getElementById('margem_lpu')
    if (!elMargem)
        return

    const margemPercentual = Number(document.getElementById('margem_lpu').value) / 100;

    let totais = {
        orcamento: 0,
        parceiro: 0,
        desvio: 0,
        margem: 0
    }

    const trs = document.querySelectorAll('#bodyParceiros tr')

    for (const tr of trs) {

        const codigo = tr.dataset.codigo
        const removido = tr.dataset.removido == 'S'

        // Pode encerrar;
        if (!codigo)
            continue

        const avulso = tr.dataset.avulso == 'S'
        const qtde = Number(tr.querySelector('[name="qtde"]').value) || 0
        const valorOrcamento = conversor(tr.querySelector('[name="custo"]').textContent)
        const totalLinha = qtde * valorOrcamento

        const edicao = tr.dataset.edicao
        const vUnitParc = tr.querySelector('[name="vUnitParc"]')
        const vTotalParc = tr.querySelector('[name="vTotalParc"]')

        const totalParceiro = edicao == 'unitario'
            ? Number(vUnitParc.value) * qtde
            : Number(vTotalParc.value)

        if (edicao == 'unitario') {
            vTotalParc.value = totalParceiro
        } else {
            vUnitParc.value = qtde == 0 ? 0 : totalParceiro / qtde
        }

        const totalMargem = totalLinha * margemPercentual
        const margemPorItem = qtde == 0
            ? 0
            : totalMargem / qtde

        const desvio = avulso
            ? - totalParceiro
            : totalMargem - totalParceiro

        const img = desvio < 0
            ? 'offline'
            : 'online'

        if (edicao == 'unitario') {
            vTotalParc.value = (totalParceiro).toFixed(2)
        } else {
            vUnitParc.value = (totalParceiro / qtde).toFixed(2)
        }

        totais.parceiro += removido ? 0 : totalParceiro
        totais.desvio += removido ? 0 : desvio
        totais.orcamento += removido ? 0 : totalLinha

        tr.querySelector('[name="vTotalOrcado"]').innerHTML = dinheiro(totalLinha)
        tr.querySelector('[name="tImpostos"]').innerHTML = dinheiro(totalLinha * 0.2)

        // Para itens avulsos não existe margem;
        tr.querySelector('[name="mUnit"]').innerHTML = !avulso
            ? dinheiro(margemPorItem)
            : ''

        tr.querySelector('[name="mTotal"]').innerHTML = !avulso
            ? dinheiro(totalMargem)
            : ''

        tr.querySelector('[name="desvio"]').innerHTML = `
            <div style="${horizontal}; gap: 3px;">
                <img src="imagens/${img}.png" style="width: 1.5rem;">
                ${dinheiro(desvio)}
            </div>`

        // Salvamento no objeto;
        upsertItemLpu({
            codigo,
            vUnitParc: Number(vUnitParc.value),
            vTotalParc: Number(vTotalParc.value),
            qtde
        })

    }

    totais.margem = totais.orcamento * margemPercentual

    // Salvamento no objeto;
    controles.lpu_parceiro.totais = totais

    for (const [campo, total] of Object.entries(totais)) {
        const el = document.getElementById(`total_${campo}`)
        if (el)
            el.innerHTML = dinheiro(total)
    }

}

function obterBaseLpuParceiro() {
    if (!Array.isArray(controles?.lpu_parceiro?.base))
        controles.lpu_parceiro.base = Object.values(controles?.lpu_parceiro?.base || {})

    return controles.lpu_parceiro.base
}

function encontrarItemLpu(codigo) {
    return obterBaseLpuParceiro().find(item => String(item.codigo) === String(codigo))
}

function upsertItemLpu(item) {
    const base = obterBaseLpuParceiro()
    const i = base.findIndex(atual => String(atual.codigo) === String(item.codigo))

    if (i >= 0) base[i] = { ...base[i], ...item }
    else base.push(item)
}

async function gerarPdfParceiro(id, visualizar) {

    overlayAguarde()

    const {
        tecnicos,
        itens,
        totais,
        comentario
    } = await recuperarDado('parceiros', id) || {}

    const listaTecnicos = (tecnicos || [])
        .map(t => `<span>${t}</span>`)
        .join('')

    const colunas = [
        'Código',
        'Descrição',
        'Quantidade',
        'Unidade',
        'Valor Unitário',
        'Valor Total'
    ]

    const linhas = (itens || [])
        .filter(({ vUnitParc = 0 }) => vUnitParc != 0)
        .map(({ codigo, descricao, qtde, unidade, vUnitParc, vTotalParc }) => {

            return `
                <tr>
                    <td>${codigo || ''}</td>
                    <td>${descricao || ''}</td>
                    <td>${qtde || ''}</td>
                    <td>${unidade || ''}</td>
                    <td>${dinheiro(vUnitParc)}</td>
                    <td>${dinheiro(vTotalParc)}</td>
                </tr>
            `
        }).join('')

    const html = `
        <div id="pdf" style="font-size: 12px; ${vertical}; width: 90%; gap: 1rem;">
            <img src="https://gcs.app.br/imagens/logo-gcs-quadrado.png" style="width: 5rem;">

            <table class="tabela-v2">
                <thead>
                    ${colunas.map(c => `<th>${c}</th>`).join('')}
                </thead>
                <tbody>
                    ${linhas}
                </tbody>
            </table>

            <table class="tabela-v2">
                <tbody>
                    <tr>
                        <td colspan="5" style="background-color: #eaeaea; text-align: right;">TOTAL</td>
                        <td>${dinheiro(totais?.parceiro)}</td>
                    </tr>
                </tbody>
            </table>

            <div style="${vertical};">
                <span><b>TÉCNICOS</b></span>
                ${listaTecnicos}
                <span><b>COMENTÁRIO</b></span>
                <div style="white-space: pre-wrap;">${comentario || ''}</div>
            </div>
        </div>
`

    const elemento = `<div style="padding: 2rem;">${html}</div>`

    if (visualizar)
        return popup({ cor: '#fbfbfb', elemento, titulo: 'PDF' })

    try {

        await pdf({
            html,
            estilos: ['tabelas-parceiro'],
            nome: `LPU PARCEIRO - ${agoraServidor()}`
        })

    } catch (err) {
        popup({ mensagem: err.message || 'Falha ao gerar o PDF' })
    }
}

async function atualizarDadosParceiro(id) {

    overlayAguarde()

    const controle = await obterControlePagamentosParceiro(id)
    const { parceiro } = controle
    if (controle.disponivel <= 0)
        return popup({ mensagem: 'Esta LPU não tem saldo disponível para novas solicitações.' })

    const { tecnicos } = parceiro

    const tecnico = tecnicos?.[0]

    const pesquisa = await pesquisarDB({
        base: 'clientes',
        filtros: {
            usuario: { op: '=', value: tecnico }
        }
    })

    const {
        id: idCliente,
        cnpj,
        ddd,
        celular,
        chave_pix
    } = pesquisa.resultados?.[0] || {}

    const linhas = [
        {
            elemento: `<div class="rodape-resumo"><span>Disponível para solicitar</span><strong>${dinheiro(controle.disponivel)}</strong></div>`
        },
        {
            texto: 'Valor deste pagamento',
            elemento: `<input name="valor_parcial" type="number" min="0.01" step="0.01" max="${controle.disponivel}" value="${controle.disponivel}">`
        },
        {
            texto: 'Etapa / motivo do pagamento',
            elemento: '<textarea name="comentario_parcela" rows="2"></textarea>'
        },
        {
            texto: 'CPF/CNPJ',
            elemento: `<input placeholder="CPF ou CNPJ" oninput="formatarCnpj(this)" name="cnpj" value="${cnpj || ''}">`
        },
        {
            texto: 'Chave Pix',
            elemento: `<textarea placeholder="Chave Pix" name="chave_pix">${chave_pix || ''}</textarea>`
        },
        {
            texto: 'Celular',
            elemento: `
            <input name="ddd" placeholder="DDD" style="width: 40px;" value="${ddd || ''}">
            <input name="celular" placeholder="Celular" value="${celular || ''}">
            `
        },
        {
            texto: 'Previsão de Pagamento',
            elemento: `<input name="data_pagamento" type="date">`
        }
    ]

    const botoes = [
        { texto: 'Salvar', img: 'concluido', funcao: `solicitarPagamentoParceiro('${id}', ${idCliente})` }
    ]

    popup({ linhas, botoes, titulo: 'Solicitar pagamento parcial' })

}

async function solicitarPagamentoParceiro(id, idCliente) {

    try {

        overlayAguarde()

        // Atualização cadastral;
        const chave_pix = document.querySelector('[name="chave_pix"]').value

        if (!chave_pix)
            return popup({ mensagem: 'A Chave Pix é obrigatória' })

        const dados = {
            chave_pix,
            cnpj: document.querySelector('[name="cnpj"]').value,
            ddd: document.querySelector('[name="ddd"]').value,
            celular: document.querySelector('[name="celular"]').value
        }

        const controle = await obterControlePagamentosParceiro(id)
        const valor = arredondarValorParceiro(Number(document.querySelector('[name="valor_parcial"]').value))
        if (!Number.isFinite(valor) || valor <= 0 || valor > controle.disponivel)
            return popup({ mensagem: 'Informe um valor positivo dentro do saldo disponível da LPU.' })
        const comentario = document.querySelector('[name="comentario_parcela"]').value.trim()
        const idSolicitacao = crypto.randomUUID()
        const { usuario } = acesso || {}
        const ativo = controle.parceiro.departamento

        const [parceiro, contrato] = await Promise.all([
            recuperarDado('parceiros', id),
            recuperarDado('contratos_vinculados', ativo)
        ])

        const {
            tecnicos
        } = parceiro ?? {}

        const {
            master
        } = contrato ?? {}

        const total = valor

        const correcao = {
            data_pagamento: document.querySelector('[name="data_pagamento"]')?.value || null,
            aba: idSolicitacao,
            lpu_id: id,
            valor_parcial: valor,
            data: dataServidor().toLocaleString(),
            tecnico: tecnicos,
            descricao: `[${ativo}] Solicitação parcial de ${dinheiroTexto(total)} para ${(tecnicos || []).join(', ')}. LPU: ${dinheiroTexto(controle.total)}.${comentario ? ` Etapa: ${comentario}` : ''}`,
            permissao: ['gerente'],
            usuario,
            tipoCorrecao: '24e1ea27-1bd8-451a-b5bf-edda134cfdd6' // PAGAMENTO DE PARCEIRO
        }

        // Departamento sempre do master, caso não exista, o ativo é o master;
        const chamadoPai = master || ativo
        if (!await recuperarDado('dados_ocorrencias', chamadoPai))
            return popup({ mensagem: 'A ocorrência principal não foi encontrada. Abra o chamado antes de solicitar o pagamento.' })

        const solicitacao = {
            valor, comentario, ocorrencia_id: chamadoPai,
            data: correcao.data, usuario, status: 'Aguardando gerente',
            data_pagamento: correcao.data_pagamento
        }
        await salvarEtapaParceiro(`clientes/${idCliente}`, dados)
        await salvarEtapaParceiro(`parceiros/${id}/solicitacoes/${idSolicitacao}`, solicitacao)
        try {
            await salvarEtapaParceiro(`dados_ocorrencias/${chamadoPai}/correcoes/${idSolicitacao}`, correcao)
        } catch (erro) {
            await salvarEtapaParceiro(`parceiros/${id}/solicitacoes/${idSolicitacao}/status`, 'Falha na solicitação')
            throw erro
        }

        removerTodosPopups()

        popup({ mensagem: 'Pagamento do parceiro enviado para aprovação do gerente' })

    } catch (err) {

        console.error(err)
        popup({ mensagem: err.message || 'Falha ao gerar o pagamento do parceiro' })

    }

}
