let autoDestruicaoGlobal = {}
let configPopupGlobal = {}

// Janelas independentes (js/janelas.js) — padrões para páginas sem ele e para o modo clássico:
// traz para frente a janela que contém o elemento (aqui não faz nada; o janelas.js substitui).
let trazerJanelaParaFrente = () => { }

// Etiqueta da janela na barra do rodapé (js/janelas.js): código em destaque + nome no lugar do título
// (o título fica na dica). Também pela opção do popup: popup({ ..., etiquetaBarra: { codigo, nome } }).
// Ex.: etiquetarJanela(idJanela, { codigo: 'ORC_5880', nome: 'NBA STORE ARENA CURITIBA' })
let etiquetarJanela = (id, { codigo = '', nome = '' } = {}) => {
    const el = id ? document.getElementById(id) : null
    if (!el) return
    el.dataset.barraCodigo = codigo || ''
    el.dataset.barraNome = nome || ''
}

// Janela (.popup) que abriu a que contém o elemento — ex.: o formulário dono de uma lista do cxOpcoes.
let janelaQueAbriu = elemento => {
    const id = elemento?.closest?.('.popup')?.dataset?.janelaPai
    return id ? document.getElementById(id) : null
}

// Texto de identificação no rodapé da janela (conteudoRodape do popup): o ORC em destaque e,
// depois dele, o texto (cliente, descrição...). Ex.: popup({ ..., conteudoRodape: rodapeOrcamento(contrato, cliente) })
function rodapeOrcamento(orc, texto = '') {
    if (!orc && !texto) return ''
    return `
        <div class="rodape-orcamento">
            ${orc ? `<span class="rodape-orcamento-orc">${escaparAtributo(orc)}</span>` : ''}
            ${texto ? `<span class="rodape-orcamento-texto" title="${escaparAtributo(texto)}">${escaparAtributo(texto)}</span>` : ''}
        </div>`
}

function confirmarPopup({ mensagem, titulo = 'Confirmar', textoConfirmar = 'Confirmar', textoCancelar = 'Cancelar' }) {
    return new Promise(resolve => {
        const chave = crypto.randomUUID()
        const id = popup({
            titulo, mensagem,
            botoes: [
                { id: `cancelar-${chave}`, texto: textoCancelar, img: 'cancel' },
                { id: `confirmar-${chave}`, texto: textoConfirmar }
            ]
        })
        const observador = new MutationObserver(() => {
            if (!document.getElementById(id)) finalizar(false)
        })
        function finalizar(confirmado) {
            observador.disconnect()
            removerPopup(id)
            resolve(confirmado)
        }
        document.getElementById(`cancelar-${chave}`).addEventListener('click', () => finalizar(false), { once: true })
        document.getElementById(`confirmar-${chave}`).addEventListener('click', () => finalizar(true), { once: true })
        observador.observe(document.body, { childList: true })
    })
}

// ---------------------------------------------------------------- saída com alterações não salvas
// Tela com edição (ex.: formulário da fatura) registra a guarda: { elemento, sujo(), salvar() }. Quem navega
// (menu, Voltar, Incluir...) chama podeSairDaTela() antes: sem mudanças segue; com mudanças pergunta
// Salvar / Descartar / Continuar editando. salvar() resolve true quando gravou (e não deve navegar sozinho).
let guardaSaidaTela = null

function guardaSaidaAtiva() {
    const g = guardaSaidaTela
    if (!g) return null
    if (!g.elemento?.isConnected) { guardaSaidaTela = null; return null }
    try { return g.sujo() ? g : null } catch { return null }
}

function podeSairDaTela() {
    const g = guardaSaidaAtiva()
    if (!g) return Promise.resolve(true)
    return new Promise(resolve => {
        const chave = crypto.randomUUID()
        const id = popup({
            titulo: 'Alterações não salvas', modal: true,
            mensagem: g.mensagem || 'Antes de sair, confirme o salvamento.<br>Se preferir, descarte o que foi alterado.',
            botoes: [
                { id: `ficar-${chave}`, texto: 'Continuar editando', img: 'cancel' },
                { id: `descartar-${chave}`, texto: 'Descartar', img: 'excluir' },
                { id: `salvar-${chave}`, texto: 'Salvar' }
            ]
        })
        const observador = new MutationObserver(() => { if (!document.getElementById(id)) finalizar(false) })
        let feito = false
        function finalizar(sair) {
            if (feito) return
            feito = true
            observador.disconnect()
            removerPopup(id)
            if (sair) guardaSaidaTela = null
            resolve(sair)
        }
        document.getElementById(`ficar-${chave}`).addEventListener('click', () => finalizar(false), { once: true })
        document.getElementById(`descartar-${chave}`).addEventListener('click', () => finalizar(true), { once: true })
        document.getElementById(`salvar-${chave}`).addEventListener('click', async () => {
            observador.disconnect()
            removerPopup(id)
            feito = true
            let ok = false
            try { ok = (await g.salvar()) === true } catch { ok = false }
            if (ok) guardaSaidaTela = null
            resolve(ok)
        }, { once: true })
        observador.observe(document.body, { childList: true })
    })
}

// Recarregar/fechar a aba com alterações: o navegador pergunta (única saída que não passa pelo podeSairDaTela).
window.addEventListener('beforeunload', e => { if (guardaSaidaAtiva()) e.preventDefault() })

// Pede um texto (motivo, justificativa...) num popup modal (bloqueia o resto da tela) no lugar do prompt().
// Resolve com o texto digitado (sem espaços nas pontas) ou null se cancelar/fechar.
function pedirTextoPopup({ mensagem, titulo = 'Informe', textoConfirmar = 'Confirmar', minimo = 0, maximo = 255, valor = '' }) {
    return new Promise(resolve => {
        const chave = crypto.randomUUID()
        const id = popup({
            titulo, modal: true,
            elemento: `
                <div style="display: flex; flex-direction: column; gap: 0.5rem; padding: 1rem; min-width: min(28rem, 80vw); text-align: left;">
                    <label for="texto-${chave}">${mensagem}</label>
                    <textarea id="texto-${chave}" rows="3" maxlength="${maximo}"
                        style="width: 100%; box-sizing: border-box; resize: vertical; padding: 0.5rem; border-radius: 6px; border: 1px solid #aaa; font: inherit;">${escaparAtributo(valor)}</textarea>
                    <small id="aviso-${chave}" style="color: #888;"></small>
                </div>`,
            botoes: [
                { id: `cancelar-${chave}`, texto: 'Cancelar', img: 'cancel' },
                { id: `confirmar-${chave}`, texto: textoConfirmar }
            ]
        })
        const campo = document.getElementById(`texto-${chave}`)
        const aviso = document.getElementById(`aviso-${chave}`)
        const contar = () => {
            const n = campo.value.trim().length
            aviso.style.color = n < minimo ? '#c0392b' : '#888'
            aviso.textContent = minimo ? `${n} de no mínimo ${minimo} caracteres (máx. ${maximo})` : `${n}/${maximo}`
        }
        campo.addEventListener('input', contar)
        contar()
        setTimeout(() => campo.focus(), 0)

        const observador = new MutationObserver(() => {
            if (!document.getElementById(id)) finalizar(null)
        })
        let finalizado = false
        function finalizar(texto) {
            if (finalizado) return
            finalizado = true
            observador.disconnect()
            removerPopup(id)
            resolve(texto)
        }
        const confirmar = () => {
            const texto = campo.value.trim()
            if (texto.length < minimo) { contar(); campo.focus(); return }
            finalizar(texto)
        }
        campo.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); confirmar() }
        })
        document.getElementById(`cancelar-${chave}`).addEventListener('click', () => finalizar(null), { once: true })
        document.getElementById(`confirmar-${chave}`).addEventListener('click', confirmar)
        observador.observe(document.body, { childList: true })
    })
}

function popup({
    tempo = null,
    autoDestruicao = [],
    elemento,
    mensagem,
    imagem,
    cor = '#ebebeb',
    linhas = [],
    botoes = [],
    conteudoRodape = '',
    titulo,
    removerAnteriores = false,
    // Decisão que precisa ser respondida antes de tudo (ex.: "Manter preços" ao abrir um orçamento):
    // com janelas independentes, volta ao fundo escuro que bloqueia a tela, sem barra do rodapé,
    // sem minimizar e sem minimizar no clique fora (js/janelas.js).
    modal = false,
    // Perguntar antes de fechar pelo × (o usuário). Padrão: só formulários (linhas), menos os modais;
    // painéis e mensagens fecham direto. Fechar pelo código (depois de salvar) nunca pergunta.
    confirmarFechar = linhas.length > 0 && !modal
}) {

    if (!elemento && !mensagem)
        mensagem = 'Função <b>inativa</b>. <br>Fale com o suporte para reativação.'

    // Mensagem simples (sem formulário, painel, botões nem rodapé): vira o balão que desce do topo.
    if (mensagem && !elemento && !linhas.length && !botoes.length && !conteudoRodape && !modal)
        return balaoAviso({ mensagem, imagem, tempo })

    const idPopup = crypto.randomUUID()

    autoDestruicaoGlobal[idPopup] = autoDestruicao
    configPopupGlobal[idPopup] = { removerAnteriores }

    const arredondado = botoes.length || conteudoRodape
        ? ''
        : 'border-bottom-left-radius: 10px; border-bottom-right-radius: 10px;'

    const linhaFormulario = ({ texto, elemento, editor }) => {
        if (texto) texto = `<span style="text-align: left;">${texto}</span>`

        if (editor !== undefined) {
            // O ID vira só interno para não conflitar caso existam dois editores,
            // mas você não precisa se preocupar com ele na hora de chamar a função
            const idGerado = `editor-${crypto.randomUUID()}`

            elemento = `
                <div class="editor-container">
                    ${barraEditor()}
                    <div id="${idGerado}"
                    class="editor-conteudo"
                    onpaste="colarNoEditor(event)"
                    contenteditable="true">${editor}</div>
                </div>
            `
        }

        return `
            <div class="linha-padrao${editor !== undefined ? ' linha-editor' : ''}">
                ${texto || ''}
                ${elemento || ''}
            </div>`
    }

    const botaoPadrao = ({ id, funcao = '', img = 'concluido', texto, fechar = false }) => {

        img = img.includes('/')
            ? img 
            : `imagens/${img}.png` 
            
        return `
        <div ${id ? `id="${escaparAtributo(id)}"` : ''} onclick="${funcao}${fechar ? `${funcao ? ';' : ''}${removerAnteriores ? 'removerTodosPopups()' : `removerPopup('${idPopup}')`}` : ''}" class="botoes-rodape">
            <img src="${img}">
            <span>${texto}</span>
        </div>
    `
    }

    let conteudo = ''

    if (linhas.length) {
        conteudo = `
            <div class="painel-padrao">
                ${linhas.map(linhaFormulario).join('')}
            </div>
        `
    } else if (mensagem) {
        conteudo = `
            <div class="mensagem" style="${arredondado}; background-color: ${cor};">
                <img src="${imagem || 'gifs/alerta.gif'}">
                <label>${mensagem}</label>
            </div>
        `
    } else {
        conteudo = `
            <div class="janela" style="background-color: ${cor}; ${arredondado};">
                ${elemento}
            </div>
        `
    }

    const rodape = botoes.length || conteudoRodape
        ? `<div class="rodape-padrao">
            ${conteudoRodape ? `<div class="rodape-conteudo">${conteudoRodape}</div>` : ''}
            ${botoes.length ? `<div class="rodape-acoes">${botoes.map(botaoPadrao).join('')}</div>` : ''}
        </div>`
        : ''

    const html = `
        <div id="${idPopup}" class="popup"${confirmarFechar ? ' data-confirmar-fechar="S"' : ''}>
            <div class="popup-janela-fora">
                <div class="popup-top">
                    <label style="color:white;margin:0 1rem;">${titulo || 'GCS'}</label>
                    <span onclick="fecharPopupUsuario('${idPopup}')">×</span>
                </div>
                ${conteudo}
                ${rodape}
            </div>
        </div>
    `

    document.querySelector('.aguarde')?.remove()
    document.body.insertAdjacentHTML('beforeend', html)
    document.body.style.overflow = 'hidden'

    if (tempo)
        setTimeout(() => removerPopup(idPopup), tempo * 1000)

    return idPopup
}

// Balão de aviso (23/11/2026): desce do topo, com a barra verde regressiva; quando a barra acaba, o balão some.
// Salvo/concluído (imagem concluido) = verde; o resto (erro, alerta) = vermelho. Mouse em cima pausa a contagem;
// o × fecha na hora. Vários ficam empilhados. Devolve o id (removerPopup(id) também o fecha).
function balaoAviso({ mensagem, imagem, tempo = null }) {
    const ok = /concluido/i.test(imagem || '')
    let pilha = document.querySelector('.balao-pilha')
    if (!pilha) {
        pilha = document.createElement('div')
        pilha.className = 'balao-pilha'
        document.body.appendChild(pilha)
    }
    document.querySelector('.aguarde')?.remove()
    // Tempo: o pedido pelo código, senão 4 s (ok) / 7 s (erro), mais um pouco para texto longo.
    const tamanho = String(mensagem).replace(/<[^>]*>/g, '').length
    const segundos = Number(tempo) > 0 ? Number(tempo) : Math.min(15, (ok ? 4 : 7) + Math.floor(tamanho / 60))
    const id = crypto.randomUUID()
    const balao = document.createElement('div')
    balao.id = id
    balao.className = `balao-aviso ${ok ? 'balao-ok' : 'balao-erro'}`
    balao.setAttribute('role', ok ? 'status' : 'alert')
    balao.innerHTML = `
        <div class="balao-corpo">
            <img src="${imagem || 'gifs/alerta.gif'}" alt="">
            <div class="balao-texto">${mensagem}</div>
            <button type="button" class="balao-fechar" aria-label="Fechar">×</button>
        </div>
        <div class="balao-barra" style="animation-duration: ${segundos}s"></div>`
    const fechar = () => {
        if (balao.classList.contains('saindo')) return
        balao.classList.add('saindo')
        setTimeout(() => balao.remove(), 250)
    }
    balao.querySelector('.balao-fechar').addEventListener('click', fechar)
    balao.querySelector('.balao-barra').addEventListener('animationend', fechar)
    pilha.appendChild(balao)
    return id
}

// × do usuário: formulários perguntam antes, mas só se algo mudou (o que foi preenchido se perde).
// "Mudou" = o estado dos campos é diferente do retrato tirado no primeiro clique/tecla dentro do
// formulário: nessa hora o que a tela preenche sozinha ao abrir já está lá. Sem interação nenhuma,
// ou mexeu e voltou tudo como era, fecha direto. O retrato inclui o texto visível do formulário,
// então escolhas feitas por listas (cxOpcoes), anexos e linhas adicionadas também contam.
const confirmacoesFechar = new Set()
const retratosFormulario = new Map()

function estadoFormularioPopup(alvo) {
    const valor = campo => ['checkbox', 'radio'].includes(campo.type) ? campo.checked
        : campo.type === 'file' ? [...(campo.files || [])].map(f => f.name).join('|')
            : campo.value
    return JSON.stringify([
        [...alvo.querySelectorAll('input, select, textarea')].map(valor),
        [...alvo.querySelectorAll('[contenteditable="true"]')].map(e => e.innerHTML),
        [...alvo.querySelectorAll('.painel-padrao, .janela, .rodape-conteudo')].map(e => e.textContent.replace(/\s+/g, ' ').trim())
    ])
}

function retratarFormularioPopup(evento) {
    const alvo = evento.target?.closest?.('.popup[data-confirmar-fechar="S"]')
    if (!alvo || retratosFormulario.has(alvo.id) || evento.target.closest('.popup-top')) return
    retratosFormulario.set(alvo.id, estadoFormularioPopup(alvo))
}
document.addEventListener('pointerdown', retratarFormularioPopup, true)
document.addEventListener('keydown', retratarFormularioPopup, true)

// Mudou um campo sem clique/tecla antes (preenchimento automático do navegador, colar pelo menu):
// não há retrato para comparar, então conta como alterado.
const ALTERADO_SEM_RETRATO = '\u0000alterado'
function alteracaoSemRetrato(evento) {
    const alvo = evento.target?.closest?.('.popup[data-confirmar-fechar="S"]')
    if (alvo && !retratosFormulario.has(alvo.id)) retratosFormulario.set(alvo.id, ALTERADO_SEM_RETRATO)
}
document.addEventListener('input', alteracaoSemRetrato, true)
document.addEventListener('change', alteracaoSemRetrato, true)

function formularioAlterado(alvo) {
    const retrato = retratosFormulario.get(alvo.id)
    return retrato !== undefined && retrato !== estadoFormularioPopup(alvo)
}

async function fecharPopupUsuario(id, fechar = removerPopup) {
    const alvo = document.getElementById(id)
    if (!alvo) return
    // Janela que só fecha quando uma pendência é resolvida (ex.: nota recebida com itens a vincular):
    // o conteúdo marca data-guarda-fechar="nomeDaFuncao"; a função recebe a janela e devolve true para fechar.
    const guarda = alvo.querySelector('[data-guarda-fechar]')?.dataset.guardaFechar
    if (guarda && typeof window[guarda] === 'function' && !(await window[guarda](alvo))) return
    if (alvo.dataset.confirmarFechar === 'S' && formularioAlterado(alvo)) {
        if (confirmacoesFechar.has(id)) return
        confirmacoesFechar.add(id)
        try {
            const titulo = alvo.querySelector('.popup-top label')?.textContent.trim()
            const confirmado = await confirmarPopup({
                titulo: 'Fechar formulário',
                mensagem: `Deseja realmente fechar${titulo ? ` <b>${titulo}</b>` : ''}?<br><small>O que não foi salvo será perdido.</small>`,
                textoConfirmar: 'Fechar'
            })
            if (!confirmado) return
        } finally {
            confirmacoesFechar.delete(id)
        }
    }
    fechar(id)
}

function limparRecursosPopup(id) {
    ; (autoDestruicaoGlobal?.[id] || []).forEach(chave => {
        delete controles?.[chave]
        delete controlesCxOpcoes?.[chave]
    })

    delete autoDestruicaoGlobal[id]
    delete configPopupGlobal[id]
    retratosFormulario.delete(id)
}

function removerTodosPopups() {

    removerOverlay()

    const popups = [...document.querySelectorAll('.popup')]
    if (!popups.length)
        return

    popups.forEach(p => {
        limparRecursosPopup(p.id)
        p.remove()
    })

    document.querySelector('.aguarde')?.remove()
    document.body.style.overflow = 'auto'
}

function removerPopup(id = null) {
    const popups = [...document.querySelectorAll('.popup')]
    if (!popups.length) return

    const alvo = id
        ? document.getElementById(id)
        : popups[popups.length - 1]

    if (!alvo) return

    limparRecursosPopup(alvo.id)
    alvo.remove()

    document.querySelector('.aguarde')?.remove()
    document.body.style.overflow = 'auto'
}

function colarNoEditor(event) {
    event.preventDefault()

    const texto = event.clipboardData?.getData('text/plain') || ''
    const linhas = texto.replace(/\r\n/g, '\n').split('\n')
    const sel = window.getSelection()

    if (!sel || !sel.rangeCount) return

    const range = sel.getRangeAt(0)
    range.deleteContents()

    const fragment = document.createDocumentFragment()

    linhas.forEach((linha, i) => {
        if (i > 0) fragment.appendChild(document.createElement('br'))
        fragment.appendChild(document.createTextNode(linha))
    })

    range.insertNode(fragment)
    range.collapse(false)

    sel.removeAllRanges()
    sel.addRange(range)
}

// Editor de texto dos formulários (linhas com "editor" no popup).
// A seleção de cada editor fica guardada: clicar num botão, na paleta ou no seletor de cor tira o
// foco do texto, e sem restaurar a seleção o comando não tem onde aplicar (era o que fazia a cor
// não pintar nada). Botões usam mousedown + preventDefault para não roubar o foco.
const CORES_EDITOR = [
    ['#000000', 'Preto'], ['#434343', 'Cinza escuro'], ['#666666', 'Cinza'], ['#999999', 'Cinza médio'], ['#cccccc', 'Cinza claro'], ['#ffffff', 'Branco'],
    ['#b3202a', 'Vermelho'], ['#e8590c', 'Laranja'], ['#f2c200', 'Amarelo'], ['#249f41', 'Verde'], ['#0a4dff', 'Azul'], ['#6f42c1', 'Roxo'],
    ['#f8d7da', 'Vermelho claro'], ['#ffe8cc', 'Laranja claro'], ['#fff3bf', 'Amarelo claro'], ['#d3f9d8', 'Verde claro'], ['#d0ebff', 'Azul claro'], ['#e5dbff', 'Roxo claro']
]
const selecoesEditor = new WeakMap()

function barraEditor() {
    const botao = (comando, titulo, conteudo, estado = false) => `
        <button type="button" class="editor-botao" title="${titulo}" aria-label="${titulo}"
            ${estado ? `data-estado="${comando}"` : ''}
            onmousedown="event.preventDefault()" onclick="comandoEditor(this, '${comando}')">${conteudo}</button>`

    const paleta = (tipo, comando, semCor) => `
        <div class="editor-paleta" data-paleta="${tipo}" hidden>
            <div class="editor-paleta-cores">
                ${CORES_EDITOR.map(([cor, nome]) => `
                    <button type="button" class="editor-cor" style="background: ${cor};" title="${nome}" aria-label="${nome}"
                        onmousedown="event.preventDefault()" onclick="aplicarCorEditor(this, '${comando}', '${cor}')"></button>`).join('')}
            </div>
            <div class="editor-paleta-acoes">
                <button type="button" onmousedown="event.preventDefault()" onclick="aplicarCorEditor(this, '${comando}', '${semCor.valor}')">${semCor.texto}</button>
                <label>Outra cor…
                    <input type="color" onchange="aplicarCorEditor(this, '${comando}', this.value)">
                </label>
            </div>
        </div>`

    return `
        <div class="editor-toolbar" role="toolbar" aria-label="Formatação">
            <div class="editor-grupo">
                ${botao('bold', 'Negrito', '<b>B</b>', true)}
                ${botao('italic', 'Itálico', '<i>I</i>', true)}
                ${botao('underline', 'Sublinhado', '<u>U</u>', true)}
                ${botao('strikeThrough', 'Riscado', '<s>S</s>', true)}
            </div>
            <div class="editor-grupo">
                <button type="button" class="editor-botao editor-botao-cor" title="Cor do texto" aria-label="Cor do texto"
                    onmousedown="event.preventDefault()" onclick="alternarPaletaEditor(this, 'texto')">
                    <span>A</span><i data-cor-atual="texto" style="background: #b3202a;"></i>
                </button>
                <button type="button" class="editor-botao editor-botao-cor" title="Marca-texto" aria-label="Marca-texto"
                    onmousedown="event.preventDefault()" onclick="alternarPaletaEditor(this, 'destaque')">
                    <span>✎</span><i data-cor-atual="destaque" style="background: #fff3bf;"></i>
                </button>
            </div>
            <div class="editor-grupo">
                ${botao('insertUnorderedList', 'Lista com marcadores', '•', true)}
                ${botao('insertOrderedList', 'Lista numerada', '1.', true)}
            </div>
            <div class="editor-grupo">
                ${botao('justifyLeft', 'Alinhar à esquerda', '<span class="editor-alinhar" data-alinhar="esquerda"></span>', true)}
                ${botao('justifyCenter', 'Centralizar', '<span class="editor-alinhar" data-alinhar="centro"></span>', true)}
                ${botao('justifyRight', 'Alinhar à direita', '<span class="editor-alinhar" data-alinhar="direita"></span>', true)}
            </div>
            <div class="editor-grupo">
                ${botao('removeFormat', 'Limpar formatação', 'T<sub>×</sub>')}
                ${botao('undo', 'Desfazer', '↶')}
                ${botao('redo', 'Refazer', '↷')}
            </div>
            ${paleta('texto', 'foreColor', { valor: '#324b3c', texto: 'Automático' })}
            ${paleta('destaque', 'hiliteColor', { valor: 'transparent', texto: 'Sem destaque' })}
        </div>`
}

function editorDoElemento(elemento) {
    return elemento.closest('.editor-container')?.querySelector('.editor-conteudo')
}

// Devolve o foco ao texto com a última seleção feita nele.
function restaurarSelecaoEditor(editor) {
    editor.focus()
    const range = selecoesEditor.get(editor)
    if (!range) return
    const selecao = window.getSelection()
    selecao.removeAllRanges()
    selecao.addRange(range)
}

function comandoEditor(botao, comando, valor = null) {
    const editor = editorDoElemento(botao)
    if (!editor) return
    restaurarSelecaoEditor(editor)
    // Cores em <span style>, não em <font> (styleWithCSS só para elas: negrito etc. seguem <b>, <i>...).
    const comCss = ['foreColor', 'hiliteColor'].includes(comando)
    if (comCss) document.execCommand('styleWithCSS', false, true)
    document.execCommand(comando, false, valor)
    if (comCss) document.execCommand('styleWithCSS', false, false)
    guardarSelecaoEditor(editor)
    atualizarBarraEditor(editor)
}

function alternarPaletaEditor(botao, tipo) {
    const barra = botao.closest('.editor-toolbar')
    barra.querySelectorAll('.editor-paleta').forEach(paleta => {
        paleta.hidden = paleta.dataset.paleta !== tipo || !paleta.hidden
    })
}

function aplicarCorEditor(elemento, comando, cor) {
    const barra = elemento.closest('.editor-toolbar')
    comandoEditor(elemento, comando, cor)
    const tipo = comando === 'foreColor' ? 'texto' : 'destaque'
    const indicador = barra.querySelector(`[data-cor-atual="${tipo}"]`)
    if (indicador && cor !== 'transparent') indicador.style.background = cor
    barra.querySelectorAll('.editor-paleta').forEach(paleta => { paleta.hidden = true })
}

function guardarSelecaoEditor(editor) {
    const selecao = window.getSelection()
    if (selecao.rangeCount && editor.contains(selecao.anchorNode))
        selecoesEditor.set(editor, selecao.getRangeAt(0).cloneRange())
}

// Botões ativos conforme o trecho do cursor (negrito, lista, alinhamento...).
function atualizarBarraEditor(editor) {
    editor.closest('.editor-container')?.querySelectorAll('[data-estado]').forEach(botao => {
        let ativo = false
        try { ativo = document.queryCommandState(botao.dataset.estado) } catch { }
        botao.classList.toggle('ativo', ativo)
    })
}

document.addEventListener('selectionchange', () => {
    const selecao = window.getSelection()
    const no = selecao.anchorNode
    const editor = (no?.nodeType === Node.ELEMENT_NODE ? no : no?.parentElement)?.closest?.('.editor-conteudo')
    if (!editor) return
    guardarSelecaoEditor(editor)
    atualizarBarraEditor(editor)
})
