const modeloCampos = (valor1, elemento) => `
    <div style="${horizontal}; justify-content: start; gap: 5px;">
        <label><b>${valor1}:</b></label>
        <div style="text-align: justify;">${elemento}</div>
    </div>`

const btnImagem = (img, funcao) => `
    <div class="botao-imagem-ocorrencias">
        <img src="imagens/${img}.png" onclick="${funcao}">
    </div>`

const btnRodape = (texto, funcao) => `
    <button class="btnRodape" onclick="${funcao}">${texto}</button>
`
const btnPadrao = (texto, funcao) => `
    <span class="btnPadrao" onclick="${funcao}">${texto}</span>
`
const btn = ({ img, nome, funcao, id, elemento }) => `
    <div class="botao-lateral" ${id ? `id="${id}"` : ''} onclick="${funcao}">
        ${img ? `<img src="imagens/${img}.png">` : ''}
        ${elemento || ''}
        <div>${nome}</div>
    </div>
`

function solicitarPermissoes() {
    return new Promise((resolve, reject) => {
        if (!(cordova.plugins && cordova.plugins.permissions)) {
            popup({ mensagem: 'Plugin de permissões não está disponível. Algumas funcionalidades podem não funcionar.' })
            return resolve();
        }

        const permissions = cordova.plugins.permissions;
        const androidVersion = (device && device.version) || '0';
        const lista = [
            permissions.CAMERA,
            permissions.ACCESS_FINE_LOCATION,
            permissions.ACCESS_COARSE_LOCATION,
            permissions.FOREGROUND_SERVICE,
            permissions.FOREGROUND_SERVICE_LOCATION,
            ...(cordova.platformId === 'android' && parseFloat(androidVersion) >= 13
                ? [permissions.POST_NOTIFICATIONS]
                : [])
        ];

        permissions.requestPermissions(lista, (status) => {
            if (!status || typeof status.hasPermission === 'undefined') {
                popup({ mensagem: `Falha ao verificar permissões. Verifique as configurações do dispositivo.` })
                return reject(new Error('Verificação de permissões falhou'));
            }

            resolve();
        }, (error) => {
            popup({ mensagem: `Erro ao solicitar permissões: ${error}`, titulo: 'Erro' })
            reject(error);
        });
    });
}

function exibirSenha(img) {

    const inputSenha = img.previousElementSibling
    const atual = inputSenha.type == 'password'
    inputSenha.type = atual ? 'text' : 'password'
    img.src = `imagens/${atual ? 'olhoAberto' : 'olhoFechado'}.png`

}

async function criarElementosIniciais() {

    const pFundo = document.querySelector('.planoFundo')

    if (!pFundo)
        return

    const hora = dataServidor().getHours()
    const saudacao = hora > 18
        ? 'Boa noite'
        : hora > 12
            ? 'Boa tarde'
            : 'Bom dia'

    // Um só modelo de balão para todos os blocos; muda só o título, os campos e o clique.
    // tipo 'colaboradores': ferramentas e materiais (js/colaboradores.js), abre a ficha do colaborador.
    // tipo 'documentos': documentos do próprio usuário vencendo/vencidos (abre a lista dele).
    // tipo 'precos': preços a confirmar, um cartão por LPU (abre o painel de preços).
    // Documentos do RH (adm e fin): um cartão por funcionário com vencidos e obrigatórios faltando.
    const cartaoDocumento = ({ funcionario, nome, cargo, vencidos = [], faltantes = [] }) => `
        <div class="pendencia-card" onclick="abrirDocumentosAVencer('${escaparAtributo(funcionario)}')">
            <div class="pendencia-card-topo">
                ${vencidos.length ? '<span class="documento-situacao vencido">VENCIDO</span>' : ''}
                ${faltantes.length ? '<span class="documento-situacao vence">FALTANDO</span>' : ''}
            </div>
            <b class="pendencia-card-titulo">${escaparAtributo(nome || 'Sem nome')}</b>
            <div class="pendencia-card-campos">
                ${cargo ? `<span><small>Cargo</small>${escaparAtributo(cargo)}</span>` : ''}
                ${vencidos.length ? `<span><small>Vencidos</small>${vencidos.map(v => escaparAtributo(v.doc)).join(', ')}</span>` : ''}
                ${faltantes.length ? `<span><small>Faltam</small>${faltantes.map(d => escaparAtributo(d)).join(', ')}</span>` : ''}
            </div>
        </div>`

    // Recuperação de ferramentas (log e adm): desligado com ferramenta em mãos; abre a ficha.
    const cartaoRecuperacao = ({ colaborador, nome, desligado, unidades, ferramentas = [] }) => `
        <div class="pendencia-card" onclick="irParaColaborador('${escaparAtributo(colaborador)}')">
            <div class="pendencia-card-topo">
                <span class="etiqueta-desligado">DESLIGADO</span>
            </div>
            <b class="pendencia-card-titulo">${escaparAtributo(nome || 'Sem cadastro')}</b>
            <div class="pendencia-card-campos">
                <span><small>Em mãos</small>${ferramentas.length} ferramenta(s) · ${unidades} un.</span>
                ${desligado?.data ? `<span><small>Desligado em</small>${escaparAtributo(desligado.data.split('-').reverse().join('/'))}</span>` : ''}
            </div>
            <p class="pendencia-card-descricao">${escaparAtributo(ferramentas.slice(0, 4).map(f => f.descricao).join(', '))}${ferramentas.length > 4 ? '…' : ''}</p>
        </div>`

    // NFs a despachar (Central de Acessos → Alertas da tela inicial): venda sem envio; abre a decisão (js/logistica.js).
    const cartaoDespacho = ({ nota_id, nf, app, origem, emissao, loja, uf, orcamento, valor_nota }) => `
        <div class="pendencia-card" onclick="abrirNotaADespacharLog('${escaparAtributo(nota_id)}')">
            <div class="pendencia-card-topo">
                <span class="documento-situacao vence">SEM ENVIO</span>
                <small>${escaparAtributo(app || '')} · ${origem === 'GCS' ? 'GCS' : 'Omie'}</small>
            </div>
            <b class="pendencia-card-titulo">NF ${escaparAtributo(nf || '')}</b>
            <div class="pendencia-card-campos">
                ${emissao ? `<span><small>Emissão</small>${escaparAtributo(emissao)}</span>` : ''}
                ${loja ? `<span><small>Loja</small>${escaparAtributo(loja)}${uf ? ` (${escaparAtributo(uf)})` : ''}</span>` : ''}
                ${orcamento ? `<span><small>Departamento</small>${escaparAtributo(orcamento)}</span>` : ''}
                <span><small>Valor</small>${dinheiro(valor_nota || 0)}</span>
            </div>
        </div>`

    const cartaoPrecos = ({ lpu, quantidade, maisAntigo }) => `
        <div class="pendencia-card" onclick="abrirPrecosVencidos('${escaparAtributo(lpu)}')">
            <div class="pendencia-card-topo">
                <span class="documento-situacao vence">CONFIRMAR PREÇOS</span>
            </div>
            <b class="pendencia-card-titulo">${escaparAtributo(String(lpu).toUpperCase())}</b>
            <div class="pendencia-card-campos">
                <span><small>Itens</small>${quantidade}</span>
                <span><small>Mais antigo</small>${maisAntigo ? `${maisAntigo} dias` : 'sem data'}</span>
            </div>
        </div>`

    // A descrição vem do editor com <div>/<br>: vira texto puro com quebras de linha
    // (DOMParser não executa scripts; o resultado ainda passa pelo escape)
    const textoDeHtml = (html) => {
        const doc = new DOMParser().parseFromString(
            String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li)>/gi, '\n'),
            'text/html'
        )
        return (doc.body.textContent || '').replace(/\n{2,}/g, '\n').trim()
    }

    const modeloTabPendencias = ({ tipo, t1, t2, linhas }) => {

        const baloes = linhas
            .map(linha => {

                if (tipo == 'documentos') return cartaoDocumento(linha)
                if (tipo == 'precos') return cartaoPrecos(linha)
                if (tipo == 'recuperacao') return cartaoRecuperacao(linha)
                if (tipo == 'despacho') return cartaoDespacho(linha)

                const {
                    nome,
                    chamado,
                    aba,
                    descricao,
                    usuario,
                    unidade,
                    dtCorrecaoFinal,
                    movimento
                } = linha.correcao || {}

                const colaborador = tipo == 'colaboradores'

                const clique = colaborador
                    ? `irParaColaborador('${escaparAtributo(linha.colaborador)}', '${escaparAtributo(linha.requisicao || '')}')`
                    : `atalhoAuxiliar('${chamado}', 'chamados', 'includes')`

                const titulo = colaborador ? unidade || 'Sem cadastro' : chamado

                const campos = (colaborador
                    ? [['Movimento', movimento == 'DEVOLUÇÃO' ? 'Devolução' : 'Saída']]
                    : [['Data limite', dtCorrecaoFinal], ['Unidade', unidade]])
                    .filter(([, valor]) => valor)
                    .map(([rotulo, valor]) => `<span><small>${rotulo}</small>${escaparAtributo(valor)}</span>`)
                    .join('')

                return `
                <div class="pendencia-card" onclick="${clique}">
                    <div class="pendencia-card-topo">
                        ${formatacaoTipoCorrecao(nome)}
                        ${usuario ? `<small>por ${escaparAtributo(usuario)}</small>` : ''}
                        ${colaborador ? '' : seloPrioridade({ chamado, aba })}
                    </div>
                    <b class="pendencia-card-titulo">${escaparAtributo(titulo || '')}</b>
                    ${campos ? `<div class="pendencia-card-campos">${campos}</div>` : ''}
                    ${descricao ? `<div class="pendencia-card-descricao">${escaparAtributo(textoDeHtml(descricao))}</div>` : ''}
                </div>
                `
            })
            .join('')

        return `
            <div class="b-atalhos">
                <div class="cabecalho-pendencias">
                    <div class="cabecalho-pendencias-linha">
                        <b class="cabecalho-pendencias-num">${tipo == 'precos' ? linhas.reduce((soma, l) => soma + (l.quantidade || 0), 0) : linhas.length}</b>
                        <span class="cabecalho-pendencias-titulo">${String(t1 || '').replace(/:\s*$/, '')}</span>
                    </div>
                    <span class="tag-pendencias">${t2}</span>
                </div>
                <div class="contorno-pendencias">
                    <div class="bloco-pendencias">${baloes}</div>
                </div>
            </div>
        `
    }

    // "Ver como" (só adm): a tela inicial de outra pessoa, só para ver (gcs /dados-iniciais?como=).
    const como = acesso?.permissao === 'adm' ? verComoInicial : null
    const resposta = await dadosIniciais(como) || {}
    if (como && !Array.isArray(resposta.dados)) {
        verComoInicial = null
        popup({ mensagem: resposta.mensagem || 'Não foi possível abrir as pendências desta pessoa.' })
        return criarElementosIniciais()
    }
    const { dados, timestamp } = resposta

    // NFs a despachar vem primeiro (30/11/2026, pedido do dono); os demais seguem a ordem do servidor.
    const blocos = (await pendenciasPorPrioridade(dados || []))
        .filter(dados => dados?.linhas.length)
        .sort((a, b) => (b.tipo === 'despacho') - (a.tipo === 'despacho'))
        .map(dados => modeloTabPendencias(dados))
        .join('')

    // Técnico na Rota fora para cliente e técnico (03/12/2026, pedido do dono; o servidor também recusa o placar).
    const semJogo = ['cliente', 'técnico'].includes(acesso?.permissao)
    const jogo = semJogo ? '' : `<canvas id="jogoPendencias" width="620" height="180"></canvas>`

    const mensagem = como
        ? `você está vendo as pendências de <b>${escaparAtributo(como)}</b>, como aparecem para essa pessoa (só para ver).${blocos ? '' : '<br>Não existem pendências para essa pessoa.'}`
        : blocos
            ? `Logo abaixo veja alguns atalhos para ocorrências que precisam de atenção:`
            : 'Não existem pendências para você!'

    // Engrenagem no canto de cima, à direita (05/12/2026): abre o popup do "Ver pendências de" (abrirVerComoInicial).
    // Laranja enquanto se vê as pendências de outra pessoa.
    const botaoVerComo = acesso?.permissao !== 'adm' ? '' : `
        <button type="button" class="inicio-ver-como-botao${como ? ' ativo' : ''}" onclick="abrirVerComoInicial()"
            title="${como ? `Vendo as pendências de ${escaparAtributo(como)}` : 'Ver pendências de outra pessoa'}"
            aria-label="Ver pendências de outra pessoa">⚙</button>`

    // Painel vazio (sem pendências nem jogo): sem a faixa clara, só a saudação no centro (03/12/2026).
    const conteudoPainel = `${blocos || (como ? '' : jogo)}`
    // Árvore de Natal (js/natal_arvore.js): 05/12/2026 a tela vira dois blocos lado a lado, a árvore à esquerda na altura
    // toda e, à direita, a saudação em cima e as pendências embaixo (festas.css .inicio-natal).
    const arvore = como || typeof colunaArvoreNatal !== 'function' ? '' : colunaArvoreNatal()

    const conteudoInicio = `
        <div class="inicio-saudacao" style="${horizontal}; gap: 1rem;">
            <span class="logo-gcs-natal"><img src="imagens/BG.png" style="width: 10rem;"></span>
            <span style="padding: 1rem; font-size: 1rem; color: white;">
                <b>${saudacao}</b>,<br> ${mensagem}
            </span>
        </div>

        ${conteudoPainel.trim() ? `<div class="b-painel">${conteudoPainel}</div>` : ''}`

    pFundo.innerHTML = botaoVerComo + (arvore
        ? `<div class="inicio-natal"><div class="inicio-natal-arvore">${arvore}</div><div class="inicio-natal-resto">${conteudoInicio}</div></div>`
        : conteudoInicio)

    ajustarAlturaPendencias()
    if (!como && typeof carregarArvoreNatal === 'function') carregarArvoreNatal()

    if (como)
        return

    if (!blocos && !semJogo)
        await atribuirFuncoesJogo()

    // Popup de aniversariantes do dia (uma vez por dia; não espera para não travar a tela).
    if (typeof verificarAniversarios === 'function')
        verificarAniversarios()

}

// "Ver como" da tela inicial (só adm): login escolhido no campo, ou null para voltar às próprias pendências.
// Fica só na memória da aba: recarregar a página volta para as do adm.
let verComoInicial = null

// Popup da engrenagem: escolher a pessoa fecha o popup e recarrega a tela inicial com as pendências dela.
function abrirVerComoInicial() {
    const como = verComoInicial
    const elemento = `
        <div class="inicio-ver-como-popup">
            <span>Ver as pendências da tela inicial como esta pessoa vê (só para ver):</span>
            ${campoEscolhaHtml({ fonte: 'usuarios', name: 'verComoInicial', valor: como || '', rotulo: como || '', placeholder: 'Escolha uma pessoa…', aoMudar: 'escolherVerComoInicial' })}
            ${como ? `<button type="button" class="inicio-ver-como-voltar" onclick="escolherVerComoInicial(null)">Voltar às minhas pendências</button>` : ''}
        </div>`
    popup({ elemento, titulo: 'Ver pendências de' })
}

async function escolherVerComoInicial(campo) {
    const janela = document.querySelector('.inicio-ver-como-popup')?.closest('.popup')
    if (janela) removerPopup(janela.id)
    await trocarVerComoInicial(campo)
}

async function trocarVerComoInicial(campo) {
    const escolhido = campo ? lerEscolha(campo) || null : null
    if (escolhido === verComoInicial)
        return
    verComoInicial = escolhido
    const pFundo = document.querySelector('.planoFundo')
    if (pFundo)
        pFundo.innerHTML = `<img src="gifs/loading-gcs.png" style="width: 5rem;">`
    await criarElementosIniciais()
}

// Os blocos de pendências da tela inicial descem até o fim da janela: a altura máxima é o
// espaço que sobra abaixo do topo de cada bloco, descontados os espaçamentos de baixo dos
// contêineres em volta. Com os blocos empilhados (tela em pé) fica o limite do CSS.
function ajustarAlturaPendencias() {

    const blocos = [...document.querySelectorAll('.planoFundo .bloco-pendencias')]
    if (!blocos.length)
        return

    // Lado a lado pelo topo das colunas (o do bloco varia com a altura do título de cada uma).
    const colunas = blocos.map(b => b.closest('.b-atalhos') || b)
    const lado = colunas.every(c => Math.abs(c.getBoundingClientRect().top - colunas[0].getBoundingClientRect().top) < 2)

    for (const bloco of blocos) {

        if (!lado) {
            bloco.style.maxHeight = ''
            continue
        }

        let folga = 0
        for (let el = bloco; el && el !== document.body; el = el.parentElement) {
            const est = getComputedStyle(el)
            folga += parseFloat(est.marginBottom) || 0
            if (el !== bloco) {
                const bordas = (parseFloat(est.borderTopWidth) || 0) + (parseFloat(est.borderBottomWidth) || 0)
                // + a barra de rolagem horizontal do painel, quando as colunas não cabem.
                const barra = Math.max(0, el.offsetHeight - el.clientHeight - bordas)
                folga += (parseFloat(est.paddingBottom) || 0) + (parseFloat(est.borderBottomWidth) || 0) + barra
            }
        }

        const topo = bloco.getBoundingClientRect().top + window.scrollY
        bloco.style.maxHeight = `${Math.max(200, window.innerHeight - topo - folga)}px`
    }

    if (!window._alturaPendenciasLigada) {
        window._alturaPendenciasLigada = true
        window.addEventListener('resize', ajustarAlturaPendencias)

        // Roda do mouse fora de uma lista (títulos, fundo do painel): rola as colunas para o lado.
        // Dentro da lista, a roda continua rolando os cartões.
        document.addEventListener('wheel', e => {
            const painel = e.target.closest?.('.planoFundo .b-painel')
            if (!painel || e.shiftKey || !e.deltaY || painel.scrollWidth <= painel.clientWidth)
                return
            const lista = e.target.closest('.bloco-pendencias')
            if (lista && lista.scrollHeight > lista.clientHeight)
                return
            painel.scrollLeft += e.deltaY
            e.preventDefault()
        }, { passive: false })
    }
}

async function filtrarMinhasOcorrencias(st) {

    controles.ocorrencias ??= {}
    controles.ocorrencias.filtros = {
        'usuario': {
            modo: 'OR',
            origem: 'dropdown',
            regras: [
                {
                    op: '=',
                    value: acesso.usuario
                }
            ]
        },
        'snapshots.ultimaCorrecao.*.nome': {
            modo: 'OR',
            origem: 'dropdown',
            regras: [
                {
                    op: '=',
                    value: st == 'EM BRANCO' ? '' : st
                }
            ]
        }

    }

    await telaOcorrencias()

}

async function linCorrecoes(ocorrencia) {

    const { id, snapshots, correcoes, nome, dtCorrecao, idCorrecao } = ocorrencia || {} // Explode
    const { cliente } = snapshots || {}
    const { descricao, usuario, executor } = correcoes?.[idCorrecao] || {}

    const listaExecutores = Array.isArray(executor)
        ? executor.join(', ')
        : executor

    const titulo = executor
        ? ` para <b>${listaExecutores}</b>`
        : ', sem executor definido'

    return `
        <tr>
            <td>
                <div class="balao-correcao"
                    onclick="minhaCorrecao('${id}')">
                    <span>Solicitado por <b>${usuario || 'Desconhecido'}</b>${titulo}</span>
                    <div style="${horizontal}; gap: 1rem;">

                        <img src="imagens/alerta.png">

                        <div style="${vertical}">
                            ${formatacaoTipoCorrecao(nome)}
                            <span style="font-size: 1rem;"><b>${id}</b></span>                       
                            <span><b>Data Limite:</b> ${dtCorrecao || ''}</span>
                            <span><b>Unidade:</b> ${cliente?.nome || ''}</span>
                            <span><b>Descrição:</b> ${descricao || ''}</span>
                        </div>
                    </div>
                </div>
            </td>
        </tr>`

}

async function minhaCorrecao(id) {

    controles.ocorrencias ??= {}
    controles.ocorrencias.filtros = {
        'chamados': { op: 'includes', value: id }
    }

    await telaOcorrencias()

}

function mostrarPendencias() {
    const p = document.querySelector('.painel-pendencias')
    const visivel = p.style.display

    p.style.display = (visivel === 'none' || visivel === '')
        ? 'flex'
        : 'none'
}
