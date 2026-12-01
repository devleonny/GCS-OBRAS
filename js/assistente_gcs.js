// Assistente GCS (gcs: SCRIPTS/assistente.js): chat de adm, diretoria e financeiro (chave assistente.usar).
// Consulta, gera Excel e propõe alterações; só grava depois do Confirmar, pelas mesmas rotas das telas.
const chatGCS = { aberto: false, conversa: null, turnos: [], situacao: null, timer: null, enviando: false }

async function apiChatGCS(rota, corpo = {}, arquivo = false) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
    const r = await fetch(`${api}/assistente/${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    if (arquivo && r.ok) return r.blob()
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.mensagem || `Falha (${r.status})`)
    return j
}

const escChatGCS = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Markdown mínimo, sempre sobre texto já escapado (nada do que vem do servidor vira HTML; sem links nem imagens).
function markdownChatGCS(textoBruto) {
    const linha = t => t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
    const saida = []
    let lista = false, tabela = []
    const fecharLista = () => { if (lista) saida.push('</ul>'); lista = false }
    const fecharTabela = () => {
        if (!tabela.length) return
        const celulas = t => t.trim().replace(/^\||\|$/g, '').split('|').map(c => linha(c.trim()))
        const corpo = tabela.filter(t => !/^[\s|:-]+$/.test(t)).map(celulas)
        saida.push(`<div class="chatgcs-tabela"><table>${corpo.map((l, i) =>
            `<tr>${l.map(c => i ? `<td>${c}</td>` : `<th>${c}</th>`).join('')}</tr>`).join('')}</table></div>`)
        tabela = []
    }
    for (const l of escChatGCS(textoBruto).split('\n')) {
        if (/^\s*\|.*\|\s*$/.test(l)) { fecharLista(); tabela.push(l); continue }
        fecharTabela()
        const item = l.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/)
        if (item) {
            if (!lista) saida.push('<ul>')
            lista = true
            saida.push(`<li>${linha(item[1])}</li>`)
            continue
        }
        fecharLista()
        const titulo = l.match(/^#{1,4}\s+(.*)/)
        if (titulo) saida.push(`<b>${linha(titulo[1])}</b>`)
        else if (l.trim()) saida.push(`<p>${linha(l)}</p>`)
    }
    fecharLista()
    fecharTabela()
    return saida.join('')
}

const ICONE_CHATGCS = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="#e4f2dc"/><circle cx="8" cy="10.5" r="1.4" fill="#356443"/><circle cx="12" cy="10.5" r="1.4" fill="#356443"/><circle cx="16" cy="10.5" r="1.4" fill="#356443"/></svg>`

// Botão do cabeçalho (websocket.js). Sem a chave da API, só o adm vê (é ele quem liga).
async function iniciarBotaoChatGCS() {
    const local = document.getElementById('botaoChatGCS')
    if (!local || !pode('assistente.usar')) return
    try { chatGCS.situacao = await apiChatGCS('situacao') } catch { return }
    if (!chatGCS.situacao.pronto && !chatGCS.situacao.adm) return
    local.innerHTML = `<button type="button" class="atalho-cabecalho-gcs chatgcs-botao" title="Assistente GCS" aria-label="Assistente GCS" onclick="alternarChatGCS()">${ICONE_CHATGCS}</button>`
}

async function alternarChatGCS() {
    if (chatGCS.aberto) return fecharChatGCS()
    chatGCS.aberto = true
    document.getElementById('painelChatGCS')?.remove()
    document.body.insertAdjacentHTML('beforeend', `
        <aside id="painelChatGCS" class="chatgcs" aria-label="Assistente GCS">
            <header>
                <b>Assistente GCS</b>
                <select id="conversasChatGCS" aria-label="Conversas" onchange="abrirConversaChatGCS(this.value)"></select>
                <button type="button" id="excluirChatGCS" title="Excluir esta conversa" onclick="excluirConversaChatGCS()">Excluir</button>
                <button type="button" id="configChatGCS" hidden onclick="configurarChatGCS()">Ajustes</button>
                <button type="button" title="Fechar" aria-label="Fechar" onclick="fecharChatGCS()">✕</button>
            </header>
            <div class="chatgcs-mensagens" id="mensagensChatGCS" aria-live="polite"></div>
            <form onsubmit="enviarChatGCS(event)">
                <textarea id="textoChatGCS" rows="2" maxlength="8000" placeholder="Pergunte ou peça uma alteração..."
                    onkeydown="if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) enviarChatGCS(event)"></textarea>
                <button type="submit">Enviar</button>
            </form>
        </aside>`)
    await atualizarSituacaoChatGCS()
    if (chatGCS.conversa) await carregarConversaChatGCS()
    else desenharChatGCS()
    document.getElementById('textoChatGCS')?.focus()
}

function fecharChatGCS() {
    chatGCS.aberto = false
    clearTimeout(chatGCS.timer)
    document.getElementById('painelChatGCS')?.remove()
}

async function atualizarSituacaoChatGCS() {
    try { chatGCS.situacao = await apiChatGCS('situacao') } catch (e) { return popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) }) }
    const s = chatGCS.situacao
    const seletor = document.getElementById('conversasChatGCS')
    if (!seletor) return
    seletor.innerHTML = `<option value="">Nova conversa</option>${s.conversas.map(c =>
        `<option value="${escChatGCS(c.id)}" ${c.id === chatGCS.conversa ? 'selected' : ''}>${escChatGCS(c.titulo)}</option>`).join('')}`
    document.getElementById('configChatGCS').hidden = !s.adm
    document.getElementById('excluirChatGCS').hidden = !chatGCS.conversa
}

async function abrirConversaChatGCS(id) {
    chatGCS.conversa = id || null
    chatGCS.turnos = []
    clearTimeout(chatGCS.timer)
    document.getElementById('excluirChatGCS').hidden = !id
    if (id) await carregarConversaChatGCS()
    else desenharChatGCS()
}

async function carregarConversaChatGCS() {
    clearTimeout(chatGCS.timer)
    const id = chatGCS.conversa
    if (!id || !chatGCS.aberto) return
    let espera = 1200
    try {
        const { turnos } = await apiChatGCS('conversa', { id })
        if (id !== chatGCS.conversa) return
        const antes = JSON.stringify(chatGCS.turnos)
        chatGCS.turnos = turnos
        if (JSON.stringify(turnos) !== antes) desenharChatGCS()
    } catch (e) {
        if (/não encontrada/.test(e.message)) { chatGCS.conversa = null; chatGCS.turnos = []; return desenharChatGCS() }
        espera = 5000
    }
    if (chatGCS.aberto && id === chatGCS.conversa && chatGCS.turnos.some(t => t.situacao === 'PENSANDO' || t.acoes?.some(a => a.situacao === 'EXECUTANDO')))
        chatGCS.timer = setTimeout(carregarConversaChatGCS, espera)
}

const valorChatGCS = v => v == null || v === '' ? '<i>vazio</i>' : escChatGCS(v)

function propostaChatGCS(a) {
    const r = a.resultado
    const falhas = (r?.linhas || []).filter(l => !l.ok)
    const itens = a.itens || []
    const rodape = {
        PENDENTE: `<div class="chatgcs-acoes"><button type="button" onclick="descartarChatGCS('${a.id}')">Descartar</button><button type="button" class="sim" onclick="confirmarChatGCS('${a.id}')">Confirmar ${itens.length > 1 ? `${itens.length} alterações` : 'alteração'}</button></div>`,
        EXECUTANDO: `<em>Gravando... ${r ? `${r.feitos + r.falhas} de ${itens.length}` : ''}</em>`,
        EXECUTADA: `<em>${r?.feitos || 0} gravada(s)${falhas.length ? `, ${falhas.length} não` : ''}.</em>`,
        INTERROMPIDA: '<em>O servidor reiniciou durante a gravação. Confira os registros antes de repetir.</em>',
        DESCARTADA: '<em>Descartada.</em>',
        VENCIDA: '<em>Proposta vencida (30 minutos). Peça de novo.</em>'
    }[a.situacao] || ''
    return `
        <div class="chatgcs-proposta ${itens.some(i => i.grave) ? 'grave' : ''}">
            <b>${escChatGCS(a.resumo)}</b>
            <div class="chatgcs-itens">${itens.map(i => `
                <div><span>${escChatGCS(i.rotulo)}</span>${(i.mudancas || []).map(m =>
        `<small>${escChatGCS(m.campo)}: <s>${valorChatGCS(m.antes)}</s> → <strong>${valorChatGCS(m.depois)}</strong></small>`).join('')}</div>`).join('')}
            </div>
            ${rodape}
            ${falhas.length ? `<ul>${falhas.map(l => `<li>${escChatGCS(l.rotulo)}: ${escChatGCS(l.motivo)}</li>`).join('')}</ul>` : ''}
        </div>`
}

function desenharChatGCS() {
    const alvo = document.getElementById('mensagensChatGCS')
    if (!alvo) return
    if (!chatGCS.turnos.length) {
        alvo.innerHTML = `<div class="chatgcs-vazio">${chatGCS.situacao?.pronto === false
            ? 'Falta a chave da API. Abra <b>Ajustes</b> para ligar o assistente.'
            : 'Tire dúvidas sobre os dados, peça relatórios em Excel ou alterações, uma ou várias de uma vez. Nada é gravado sem o seu Confirmar.'}</div>`
        return
    }
    const noFim = alvo.scrollHeight - alvo.scrollTop - alvo.clientHeight < 120
    alvo.innerHTML = chatGCS.turnos.map(t => `
        <div class="chatgcs-eu">${escChatGCS(t.pergunta)}</div>
        <div class="chatgcs-ele">
            ${t.situacao === 'PENSANDO' ? `<em>${escChatGCS(t.passo || 'Pensando')}...</em>` : ''}
            ${t.situacao === 'ERRO' ? `<em class="erro">${escChatGCS(t.erro)}</em>` : ''}
            ${t.resposta ? markdownChatGCS(t.resposta) : ''}
            ${(t.relatorios || []).map((r, i) => `<button type="button" class="chatgcs-excel" onclick="baixarChatGCS('${t.id}', ${i})">Baixar Excel: ${escChatGCS(r.titulo)} (${Number(r.total) || 0})</button>`).join('')}
            ${(t.acoes || []).map(propostaChatGCS).join('')}
        </div>`).join('')
    if (noFim || chatGCS.enviando) alvo.scrollTop = alvo.scrollHeight
}

async function enviarChatGCS(evento) {
    evento?.preventDefault()
    const campo = document.getElementById('textoChatGCS')
    const pergunta = campo?.value.trim()
    if (!pergunta || chatGCS.enviando || chatGCS.turnos.some(t => t.situacao === 'PENSANDO')) return
    chatGCS.enviando = true
    const turno = crypto.randomUUID()
    campo.value = ''
    const daConversa = chatGCS.conversa
    chatGCS.turnos = [...chatGCS.turnos, { id: turno, pergunta, situacao: 'PENSANDO', acoes: [], relatorios: [] }]
    desenharChatGCS()
    try {
        const { conversa } = await apiChatGCS('enviar', { turno, conversa: daConversa, pergunta })
        // A pessoa pode ter trocado de conversa enquanto o envio ia.
        if (chatGCS.conversa === daConversa) {
            chatGCS.conversa = conversa
            if (!daConversa) atualizarSituacaoChatGCS()
            carregarConversaChatGCS()
        }
    } catch (e) {
        chatGCS.turnos = chatGCS.turnos.filter(t => t.id !== turno)
        desenharChatGCS()
        const atual = document.getElementById('textoChatGCS')
        if (atual && !atual.value) atual.value = pergunta
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    } finally {
        chatGCS.enviando = false
    }
}

async function confirmarChatGCS(id) {
    const acao = chatGCS.turnos.flatMap(t => t.acoes || []).find(a => a.id === id)
    if (!acao || acao.situacao !== 'PENDENTE') return
    const n = acao.itens?.length || 0
    // Dinheiro, exclusão, etapa ou muitos registros: pergunta mais uma vez.
    if ((acao.itens?.some(i => i.grave) || n > 10)
        && !await confirmarPopup({ titulo: 'Assistente GCS', mensagem: `Gravar ${n} alteração(ões) em seu nome?<br><small>${escChatGCS(acao.resumo)}</small>` })) return
    acao.situacao = 'EXECUTANDO'
    desenharChatGCS()
    try {
        const { ok } = await apiChatGCS('confirmar', { id })
        if (!ok) popup({ titulo: 'Assistente GCS', mensagem: 'Esta proposta já foi tratada ou venceu.' })
    } catch (e) {
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    }
    carregarConversaChatGCS()
}

async function descartarChatGCS(id) {
    try { await apiChatGCS('descartar', { id }) } catch (e) { popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) }) }
    carregarConversaChatGCS()
}

async function excluirConversaChatGCS() {
    if (!chatGCS.conversa || !await confirmarPopup({ titulo: 'Assistente GCS', mensagem: 'Excluir esta conversa da sua lista?', textoConfirmar: 'Excluir' })) return
    try { await apiChatGCS('excluir', { id: chatGCS.conversa }) } catch (e) { return popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) }) }
    await abrirConversaChatGCS(null)
    atualizarSituacaoChatGCS()
}

async function baixarChatGCS(turno, indice) {
    try {
        const arquivo = await apiChatGCS('relatorio', { turno, indice }, true)
        const titulo = chatGCS.turnos.find(t => t.id === turno)?.relatorios?.[indice]?.titulo || 'relatorio'
        const url = URL.createObjectURL(arquivo)
        const a = Object.assign(document.createElement('a'), { href: url, download: `${titulo.replace(/[\\/:*?"<>|]/g, ' ')}.xlsx` })
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) {
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    }
}

function configurarChatGCS() {
    const s = chatGCS.situacao
    if (!s?.adm) return
    const us = v => `US$ ${Number(v || 0).toFixed(2)}`
    const campo = (nome, html) => `<label class="chatgcs-campo"><span>${nome}</span>${html}</label>`
    popup({
        titulo: 'Assistente GCS: ajustes',
        elemento: `
            <div class="chatgcs-config" id="formConfigChatGCS">
                ${campo('Chave da API', `<input type="password" name="chave" autocomplete="new-password" placeholder="${s.pronto ? 'Já cadastrada (cole outra para trocar)' : 'sk-ant-api...'}">`)}
                ${campo('Modelo', `<select name="modelo">${s.modelos.map(m => `<option ${m === s.config.modelo ? 'selected' : ''}>${m}</option>`).join('')}</select>`)}
                ${campo('Limite do mês (US$, todos)', `<input type="number" min="0" step="0.5" name="teto_mes" value="${Number(s.config.teto_mes)}">`)}
                ${campo('Limite por dia e pessoa (US$)', `<input type="number" min="0" step="0.5" name="teto_dia_usuario" value="${Number(s.config.teto_dia_usuario)}">`)}
                <p>Gasto estimado no mês: <b>${us(s.gasto.mes)}</b></p>
                ${s.porUsuario.map(p => `<p>${escChatGCS(p.usuario)}: ${p.perguntas} pergunta(s), ${us(p.custo)}</p>`).join('')}
                <button type="button" class="chatgcs-excel" onclick="salvarConfigChatGCS(this)">Salvar</button>
            </div>`
    })
}

async function salvarConfigChatGCS(botao) {
    const form = document.getElementById('formConfigChatGCS')
    const v = n => form.querySelector(`[name="${n}"]`).value
    botao.disabled = true
    try {
        await apiChatGCS('configurar', { chave: v('chave'), modelo: v('modelo'), teto_mes: Number(v('teto_mes')), teto_dia_usuario: Number(v('teto_dia_usuario')) })
        form.querySelector('[name="chave"]').value = ''
        await atualizarSituacaoChatGCS()
        desenharChatGCS()
        popup({ mensagem: 'Ajustes do assistente salvos' })
    } catch (e) {
        popup({ titulo: 'Assistente GCS', mensagem: escChatGCS(e.message) })
    } finally {
        botao.disabled = false
    }
}
