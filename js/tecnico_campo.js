// ---------------------------------------------------------------------------
// Técnico em campo (05/12/2026). Menu Ocorrências → Minhas pendências (chave ocorrencias.tecnico).
// Servidor: gcs/SCRIPTS/tecnico_campo.js (POST /tecnico/*).
//
// • Lista só o que está com o técnico: executor da correção, ou técnico quando o status é de visita.
// • Visita: Iniciar atendimento (carimbo de GPS) → Cheguei → Finalizar (carimbo de GPS, resumo, fotos, OS e
//   relatório fotográfico). Ao finalizar volta para quem agendou, que confere e dá SOLUCIONADA.
// • Pendência comum: Responder e devolver (padrão: quem pediu).
// • Perfil técnico sem permissão de localização não usa o GCS (tela de bloqueio). Não há rastreio
//   contínuo: a posição é lida só nos cliques de iniciar/finalizar e nas fotos do relatório.
// ---------------------------------------------------------------------------

const campoTec = { usuario: '', pendencias: [], relatorios: [], chamado: null, rel: null, salvarRelTimer: null, vigiaPermissao: false }

const MOTIVOS_PENDENCIA_TEC = ['Falta de peça ou material', 'Loja não liberou o acesso', 'Equipamento do cliente com defeito', 'Precisa de retorno', 'Outro']

const escTec = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const jsTec = v => escTec(JSON.stringify(String(v ?? '')))

const ICONES_TEC = {
    mapa: '<path d="M9 18l-6 3V6l6-3 6 3 6-3v15l-6 3-6-3z"/><path d="M9 3v15M15 6v15"/>',
    pino: '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
    camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
    clipe: '<path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.5 3.5 0 0 1 5 5l-8.6 8.6a2 2 0 0 1-2.8-2.8l7.9-7.9"/>',
    voltar: '<path d="M15 18l-6-6 6-6"/>',
    atualizar: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
    telefone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    relatorio: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    cima: '<path d="M18 15l-6-6-6 6"/>',
    baixo: '<path d="M6 9l6 6 6-6"/>',
    lixo: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
    relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
}
const iconeTec = (nome, classe = 'tec-ico') =>
    `<svg class="${classe}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES_TEC[nome] || ''}</svg>`

async function apiTec(rota, corpo = {}) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
    const resposta = await fetch(`${api}/tecnico/${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    const retorno = await resposta.json().catch(() => ({}))
    if (!resposta.ok) throw new Error(retorno.mensagem || 'Falha ao falar com o servidor.')
    return retorno
}

// ------------------------------------------------------------------ localização

function ehTecnicoCampo() {
    return acesso?.permissao === 'técnico'
}

async function estadoLocalizacaoTec() {
    if (!('geolocation' in navigator)) return 'sem_suporte'
    try {
        const p = await navigator.permissions?.query({ name: 'geolocation' })
        if (p?.state) return p.state
    } catch { }
    return 'prompt'
}

function posicaoTec({ timeout = 20000, maximumAge = 30000, alta = true } = {}) {
    return new Promise((resolve, reject) => {
        if (!('geolocation' in navigator)) return reject(Object.assign(new Error('sem suporte'), { code: 2 }))
        navigator.geolocation.getCurrentPosition(
            p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy }),
            reject,
            { enableHighAccuracy: alta, timeout, maximumAge }
        )
    })
}

// Perfil técnico: sem permissão de localização não usa nada (bloqueio em tela cheia). Os outros perfis passam.
async function exigirLocalizacaoTec() {
    if (!ehTecnicoCampo()) return true
    vigiarPermissaoTec()
    const estado = await estadoLocalizacaoTec()
    if (estado === 'granted') return liberarBloqueioTec()
    if (estado === 'sem_suporte') return bloquearTec('sem_suporte')
    if (estado === 'denied') return bloquearTec('negada')
    try {
        await posicaoTec({ timeout: 15000, maximumAge: 600000, alta: false })
        return liberarBloqueioTec()
    } catch (e) {
        // Negou no aviso do navegador: bloqueia. GPS desligado ou sem sinal: entra, e as ações pedem de novo.
        if (e?.code === 1) return bloquearTec('negada')
        return liberarBloqueioTec()
    }
}

function vigiarPermissaoTec() {
    if (campoTec.vigiaPermissao) return
    campoTec.vigiaPermissao = true
    navigator.permissions?.query({ name: 'geolocation' })
        .then(p => { p.onchange = () => exigirLocalizacaoTec() })
        .catch(() => { })
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && ehTecnicoCampo()) exigirLocalizacaoTec()
    })
}

function liberarBloqueioTec() {
    document.querySelector('.tec-bloqueio')?.remove()
    return true
}

function bloquearTec(motivo) {
    if (document.querySelector('.tec-bloqueio')) return false
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
    const passos = motivo === 'sem_suporte'
        ? '<li>Este navegador não informa a localização. Abra o GCS no Chrome (Android) ou no Safari (iPhone).</li>'
        : ios
            ? `<li>Abra <b>Ajustes</b> do iPhone → <b>Privacidade e Segurança</b> → <b>Serviços de Localização</b> e deixe ligado.</li>
               <li>Na mesma tela, toque em <b>Safari</b> (ou no app GCS) e escolha <b>Ao Usar o App</b>.</li>
               <li>Volte ao GCS e toque em <b>Tentar de novo</b>.</li>`
            : `<li>Toque no <b>cadeado</b> ao lado do endereço (ou em ⋮ → <b>Configurações do site</b>).</li>
               <li>Em <b>Localização</b>, escolha <b>Permitir</b>. No app instalado: segure o ícone do GCS → <b>Informações do app</b> → <b>Permissões</b> → <b>Localização</b>.</li>
               <li>Confira se o GPS do celular está ligado e toque em <b>Tentar de novo</b>.</li>`
    const div = document.createElement('div')
    div.className = 'tec-bloqueio'
    div.setAttribute('role', 'alertdialog')
    div.setAttribute('aria-modal', 'true')
    div.innerHTML = `
        <div class="tec-bloqueio-caixa">
            ${iconeTec('pino', 'tec-bloqueio-ico')}
            <h2>Lamentamos, mas para acessar as funcionalidades precisamos de algumas permissões</h2>
            <p>O GCS usa a localização do aparelho para registrar o início e o fim de cada atendimento e
               orientar o deslocamento das equipes até as lojas. Sem ela, as funções de campo ficam bloqueadas.</p>
            <ol>${passos}</ol>
            <div class="tec-bloqueio-botoes">
                <button type="button" class="tec-btn tec-btn-principal" onclick="tentarLocalizacaoTec(this)">Tentar de novo</button>
                <a class="tec-link" href="politicas.html" target="_blank" rel="noopener">Política de privacidade</a>
                <button type="button" class="tec-link" onclick="sairDoGcsTec()">Sair</button>
            </div>
        </div>`
    document.body.appendChild(div)
    return false
}

async function tentarLocalizacaoTec(botao) {
    botao.disabled = true
    botao.textContent = 'Verificando…'
    try {
        await posicaoTec({ timeout: 15000, maximumAge: 0 })
        liberarBloqueioTec()
        if (pode('ocorrencias.tecnico')) telaTecnicoCampo()
    } catch {
        botao.disabled = false
        botao.textContent = 'Tentar de novo'
        popup({ mensagem: 'A localização continua bloqueada. Siga os passos da tela e tente de novo.' })
    }
}

function sairDoGcsTec() {
    liberarBloqueioTec()
    if (typeof sair === 'function') return sair()
    location.reload()
}

// Chamado pela tela inicial (central_gcs.js): técnico entra direto nas pendências.
async function iniciarTecnicoCampo() {
    if (!ehTecnicoCampo()) return
    const liberado = await exigirLocalizacaoTec()
    if (liberado && pode('ocorrencias.tecnico')) telaTecnicoCampo()
}

// Ações com carimbo: pede a posição na hora; sem ela, avisa e não segue.
async function carimboTec(acao) {
    try {
        return await posicaoTec({ timeout: 25000, maximumAge: 15000 })
    } catch (e) {
        if (e?.code === 1) {
            bloquearTec('negada')
            return null
        }
        popup({ mensagem: `Não consegui a localização do aparelho para <b>${acao}</b>. Ligue o GPS, vá para um lugar aberto e tente de novo.` })
        return null
    }
}

// ------------------------------------------------------------------ datas

// "DD/MM/AAAA" ou "AAAA-MM-DD" → "AAAA-MM-DD"
function isoTec(d) {
    const s = String(d || '')
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
    if (br) return `${br[3]}-${br[2]}-${br[1]}`
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
    return iso ? iso[0] : ''
}

function hojeTec() {
    const d = typeof dataServidor === 'function' ? dataServidor() : new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function dataCurtaTec(d) {
    const iso = isoTec(d)
    if (!iso) return ''
    const hoje = hojeTec()
    if (iso === hoje) return 'Hoje'
    const amanha = new Date(`${hoje}T12:00:00`)
    amanha.setDate(amanha.getDate() + 1)
    if (iso === amanha.toISOString().slice(0, 10)) return 'Amanhã'
    return iso.split('-').reverse().join('/')
}

function agoraTextoTec() {
    const d = typeof dataServidor === 'function' ? dataServidor() : new Date()
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function textoPuroTec(html, max = 160) {
    const div = document.createElement('div')
    div.innerHTML = String(html || '')
    const t = (div.textContent || '').replace(/\s+/g, ' ').trim()
    return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

// Descrição das correções é HTML do próprio GCS: tira script/estilo e eventos antes de mostrar.
function htmlSeguroTec(html) {
    const doc = new DOMParser().parseFromString(`<div>${String(html || '')}</div>`, 'text/html')
    doc.querySelectorAll('script, style, iframe, object, embed, link, meta').forEach(n => n.remove())
    doc.querySelectorAll('*').forEach(n => {
        for (const a of [...n.attributes])
            if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name)
    })
    return doc.body.firstElementChild?.innerHTML || ''
}

const ETAPAS_TEC = {
    agendada: { rotulo: 'Agendada', acao: 'Iniciar atendimento', classe: 'agendada' },
    deslocamento: { rotulo: 'A caminho', acao: 'Cheguei no local', classe: 'deslocamento' },
    no_local: { rotulo: 'No local', acao: 'Finalizar atendimento', classe: 'no-local' },
    comum: { rotulo: 'Responder', acao: 'Responder', classe: 'comum' }
}

// ------------------------------------------------------------------ lista

async function telaTecnicoCampo() {
    if (ehTecnicoCampo() && !(await exigirLocalizacaoTec())) return
    titulo.textContent = 'Minhas pendências'
    tela.innerHTML = `
        <div class="tec">
            <div class="tec-topo">
                <div>
                    <h2>Minhas pendências</h2>
                    <p class="tec-sub" id="tec-sub">Carregando…</p>
                </div>
                <button type="button" class="tec-btn-icone" onclick="telaTecnicoCampo()" title="Atualizar" aria-label="Atualizar">${iconeTec('atualizar')}</button>
            </div>
            <div id="tec-lista" class="tec-lista"><div class="tec-carregando"><img src="gifs/loading-gcs.png" alt=""></div></div>
        </div>`
    try {
        const r = await apiTec('pendencias')
        campoTec.usuario = r.usuario
        campoTec.pendencias = r.pendencias || []
        campoTec.relatorios = r.relatorios || []
        desenharListaTec()
    } catch (e) {
        document.getElementById('tec-lista').innerHTML = `<div class="tec-vazio">${escTec(e.message)}</div>`
    }
}

function desenharListaTec() {
    const lista = document.getElementById('tec-lista')
    if (!lista) return
    const hoje = hojeTec()
    const ordem = { deslocamento: 0, no_local: 0, agendada: 1, comum: 2 }
    const itens = [...campoTec.pendencias].sort((a, b) =>
        (ordem[a.etapa] - ordem[b.etapa]) || isoTec(a.dtCorrecao).localeCompare(isoTec(b.dtCorrecao)))

    const emCurso = itens.filter(p => p.etapa === 'deslocamento' || p.etapa === 'no_local')
    const visitasHoje = itens.filter(p => p.etapa === 'agendada' && (!isoTec(p.dtCorrecao) || isoTec(p.dtCorrecao) <= hoje))
    const proximas = itens.filter(p => p.etapa === 'agendada' && isoTec(p.dtCorrecao) > hoje)
    const outras = itens.filter(p => p.etapa === 'comum')

    const total = itens.length
    document.getElementById('tec-sub').textContent = total
        ? `${total} ${total === 1 ? 'pendência' : 'pendências'} com você`
        : 'Nada pendente com você agora'

    const grupo = (tituloGrupo, arr) => arr.length ? `
        <section class="tec-grupo">
            <h3>${tituloGrupo} <span>${arr.length}</span></h3>
            ${arr.map(cartaoTec).join('')}
        </section>` : ''

    lista.innerHTML = total
        ? grupo('Em atendimento', emCurso) + grupo('Visitas de hoje e atrasadas', visitasHoje) + grupo('Próximas visitas', proximas) + grupo('Outras pendências', outras)
        : `<div class="tec-vazio">Tudo em dia. Quando o analista agendar uma visita ou pedir algo para você, aparece aqui.</div>`
}

function cartaoTec(p) {
    const etapa = ETAPAS_TEC[p.etapa] || ETAPAS_TEC.comum
    const atrasada = p.atrasada || (p.etapa === 'agendada' && isoTec(p.dtCorrecao) && isoTec(p.dtCorrecao) < hojeTec())
    const fotosRel = campoTec.relatorios.find(r => r.chamado === p.chamado && r.aba === p.aba)?.fotos
    return `
        <article class="tec-cartao tec-${etapa.classe}" onclick="abrirChamadoTec(${jsTec(p.chamado)}, ${jsTec(p.aba)})">
            <div class="tec-cartao-topo">
                <span class="tec-etapa">${escTec(p.status || etapa.rotulo)}</span>
                ${atrasada ? '<span class="tec-atrasada">Atrasada</span>' : ''}
                <span class="tec-quando">${iconeTec('relogio', 'tec-ico-p')}${escTec(dataCurtaTec(p.dtCorrecao))}${p.turno ? ` · ${escTec(p.turno.toLowerCase())}` : ''}</span>
            </div>
            <div class="tec-loja">${escTec(p.loja || 'Sem loja')}</div>
            <div class="tec-cidade">${escTec([p.cidade, p.estado].filter(Boolean).join('/'))} · ${escTec(p.chamado)}</div>
            ${p.descricao ? `<div class="tec-desc">${escTec(textoPuroTec(p.descricao))}</div>` : ''}
            <div class="tec-cartao-rodape">
                ${fotosRel ? `<span class="tec-mini">${iconeTec('camera', 'tec-ico-p')}${fotosRel} no relatório</span>` : '<span></span>'}
                <button type="button" class="tec-btn tec-btn-principal" onclick="event.stopPropagation(); abrirChamadoTec(${jsTec(p.chamado)}, ${jsTec(p.aba)}, true)">${escTec(etapa.acao)}</button>
            </div>
        </article>`
}

// ------------------------------------------------------------------ chamado

async function abrirChamadoTec(chamado, aba, direto = false) {
    titulo.textContent = chamado
    tela.innerHTML = `<div class="tec"><div class="tec-carregando"><img src="gifs/loading-gcs.png" alt=""></div></div>`
    try {
        const r = await apiTec('chamado', { chamado })
        campoTec.chamado = { ...r, aba }
        desenharChamadoTec()
        if (direto) {
            const p = r.pendencias.find(x => x.aba === aba)
            if (p?.etapa === 'agendada') return iniciarAtendimentoTec()
            if (p?.etapa === 'deslocamento') return chegarTec()
            if (p?.etapa === 'no_local') return formFinalizarTec()
            if (p?.etapa === 'comum') return formResponderTec()
        }
    } catch (e) {
        tela.innerHTML = `<div class="tec"><button type="button" class="tec-voltar" onclick="telaTecnicoCampo()">${iconeTec('voltar')}Minhas pendências</button><div class="tec-vazio">${escTec(e.message)}</div></div>`
    }
}

function pendenciaAtualTec() {
    const c = campoTec.chamado
    return c?.pendencias?.find(p => p.aba === c.aba) || c?.pendencias?.[0] || null
}

function linksMapaTec(loja) {
    const destino = loja.lat != null ? `${loja.lat},${loja.lng}` : loja.endereco
    if (!destino) return ''
    const q = encodeURIComponent(destino)
    return `
        <a class="tec-btn" href="https://www.google.com/maps/dir/?api=1&destination=${q}" target="_blank" rel="noopener">${iconeTec('mapa')}Google Maps</a>
        <a class="tec-btn" href="https://waze.com/ul?${loja.lat != null ? `ll=${q}` : `q=${q}`}&navigate=yes" target="_blank" rel="noopener">${iconeTec('pino')}Waze</a>`
}

function anexosTec(anexos) {
    const lista = Object.values(anexos || {}).filter(a => a?.link)
    if (!lista.length) return ''
    return `<div class="tec-anexos">${lista.map(a => criarAnexoVisual(a.nome || a.link, a.link, null)).join('')}</div>`
}

function fotosTec(fotos) {
    const lista = Object.values(fotos || {}).filter(f => f?.link)
    if (!lista.length) return ''
    return `<div class="tec-fotos">${lista.map(f => `<img src="${api}/uploads/${escTec(f.link)}" alt="" loading="lazy" onclick="ampliarImagem(this)">`).join('')}</div>`
}

function slaTec(c) {
    const partes = []
    if (c.gps?.inicio) partes.push(`Início ${escTec(c.gps.inicio.em.slice(0, 17))}`)
    if (c.sla?.chegada) partes.push(`chegada ${escTec(c.sla.chegada.slice(12, 17))}`)
    if (c.gps?.fim) partes.push(`fim ${escTec(c.gps.fim.em.slice(12, 17))}`)
    if (c.sla?.minutos_total != null) partes.push(`${c.sla.minutos_total} min no total`)
    const dist = c.gps?.fim?.distancia_loja_m ?? c.gps?.inicio?.distancia_loja_m
    if (c.gps?.fim?.distancia_loja_m != null) partes.push(`encerrado a ${distanciaTextoTec(c.gps.fim.distancia_loja_m)} da loja`)
    else if (dist != null && c.gps?.inicio) partes.push(`saiu a ${distanciaTextoTec(dist)} da loja`)
    return partes.length ? `<div class="tec-sla">${iconeTec('pino', 'tec-ico-p')}${partes.join(' · ')}</div>` : ''
}

function distanciaTextoTec(m) {
    return m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m} m`
}

function desenharChamadoTec() {
    const { loja, correcoes } = campoTec.chamado
    const p = pendenciaAtualTec()
    const etapa = p ? ETAPAS_TEC[p.etapa] : null
    const visita = p && p.etapa !== 'comum'
    const fotosRel = p ? campoTec.relatorios.find(r => r.chamado === p.chamado && r.aba === p.aba)?.fotos : 0

    const acoes = !p ? '<p class="tec-nota">Nenhuma pendência sua neste chamado: só consulta.</p>' : {
        agendada: `
            <button type="button" class="tec-btn tec-btn-principal tec-btn-grande" onclick="iniciarAtendimentoTec()">${iconeTec('pino')}Iniciar atendimento</button>
            <button type="button" class="tec-btn" onclick="formResponderTec()">Não consigo ir / responder</button>`,
        deslocamento: `
            <button type="button" class="tec-btn tec-btn-principal tec-btn-grande" onclick="chegarTec()">Cheguei no local</button>
            <button type="button" class="tec-btn" onclick="formFinalizarTec()">Finalizar atendimento</button>`,
        no_local: `<button type="button" class="tec-btn tec-btn-principal tec-btn-grande" onclick="formFinalizarTec()">Finalizar atendimento</button>`,
        comum: `<button type="button" class="tec-btn tec-btn-principal tec-btn-grande" onclick="formResponderTec()">Responder</button>`
    }[p.etapa]

    tela.innerHTML = `
        <div class="tec">
            <button type="button" class="tec-voltar" onclick="telaTecnicoCampo()">${iconeTec('voltar')}Minhas pendências</button>

            <section class="tec-bloco tec-bloco-loja">
                <div class="tec-loja">${escTec(loja.nome || 'Sem loja')}</div>
                <div class="tec-cidade">${escTec(loja.endereco || 'Endereço não cadastrado')}</div>
                <div class="tec-linha-botoes">
                    ${linksMapaTec(loja)}
                    ${loja.telefone ? `<a class="tec-btn" href="tel:${escTec(loja.telefone.replace(/\D/g, ''))}">${iconeTec('telefone')}Ligar</a>` : ''}
                </div>
            </section>

            ${p ? `
            <section class="tec-bloco tec-${etapa.classe}">
                <div class="tec-cartao-topo">
                    <span class="tec-etapa">${escTec(p.status)}</span>
                    <span class="tec-quando">${iconeTec('relogio', 'tec-ico-p')}${escTec(dataCurtaTec(p.dtCorrecao))}${p.turno ? ` · ${escTec(p.turno.toLowerCase())}` : ''}</span>
                </div>
                ${p.pedido_por ? `<div class="tec-nota">Pedido por <b>${escTec(p.pedido_por)}</b>${p.tecnicos.length > 1 ? ` · equipe: ${escTec(p.tecnicos.join(', '))}` : ''}</div>` : ''}
                ${p.descricao ? `<div class="tec-html">${htmlSeguroTec(p.descricao)}</div>` : ''}
                <div class="tec-acoes" id="tec-acoes">${acoes}</div>
                ${visita ? `<button type="button" class="tec-btn tec-btn-largo" onclick="abrirRelatorioTec()">${iconeTec('relatorio')}Relatório fotográfico${fotosRel ? ` (${fotosRel} ${fotosRel === 1 ? 'foto' : 'fotos'})` : ''}</button>` : ''}
                <div id="tec-form"></div>
            </section>` : ''}

            <section class="tec-bloco">
                <h3>Escopo do chamado</h3>
                <div class="tec-html">${htmlSeguroTec(loja.escopo) || '<span class="tec-nota">Sem descrição.</span>'}</div>
                ${anexosTec(loja.anexos)}
            </section>

            <section class="tec-bloco">
                <h3>Histórico com você</h3>
                ${correcoes.length ? correcoes.map(c => `
                    <div class="tec-hist">
                        <div class="tec-hist-topo"><b>${escTec(c.status || '—')}</b><span>${escTec(String(c.data).slice(0, 17))} · ${escTec(c.usuario)}</span></div>
                        ${c.descricao ? `<div class="tec-html">${htmlSeguroTec(c.descricao)}</div>` : ''}
                        ${slaTec(c)}
                        ${fotosTec(c.fotos)}
                        ${anexosTec(c.anexos)}
                    </div>`).join('') : '<p class="tec-nota">Nada ainda.</p>'}
            </section>
        </div>`
}

async function enviarAcaoTec(corpo, mensagemOk) {
    const p = pendenciaAtualTec()
    overlayAguarde()
    try {
        await apiTec('acao', { chamado: p.chamado, aba: p.aba, idCorrecao: p.idCorrecao, ...corpo })
        removerOverlay()
        popup({ imagem: 'imagens/concluido.png', mensagem: mensagemOk, tempo: 3 })
        telaTecnicoCampo()
    } catch (e) {
        removerOverlay()
        popup({ mensagem: escTec(e.message) })
    }
}

async function iniciarAtendimentoTec() {
    const p = pendenciaAtualTec()
    const ok = await confirmarPopup({
        titulo: 'Iniciar atendimento',
        mensagem: `Vou registrar o início do atendimento em <b>${escTec(p.loja)}</b> com a sua localização atual. A loja passa a ver "Equipe a caminho".`,
        textoConfirmar: 'Iniciar'
    })
    if (!ok) return
    overlayAguarde()
    const gps = await carimboTec('iniciar o atendimento')
    removerOverlay()
    if (!gps) return
    enviarAcaoTec({ acao: 'iniciar', gps }, 'Atendimento iniciado. Bom deslocamento!')
}

async function chegarTec() {
    const ok = await confirmarPopup({ titulo: 'Cheguei no local', mensagem: 'Registrar que a equipe chegou na loja agora?', textoConfirmar: 'Cheguei' })
    if (!ok) return
    // Na chegada a posição é opcional: sem ela, vale só a hora.
    const gps = await posicaoTec({ timeout: 10000, maximumAge: 30000 }).catch(() => null)
    enviarAcaoTec({ acao: 'chegar', gps }, 'Chegada registrada.')
}

// ------------------------------------------------------------------ formulários (finalizar / responder)

// Fotos e anexos do formulário: guardados aqui até enviar.
const envioTec = { fotos: [], anexos: [] }

function areaArquivosTec() {
    return `
        <div class="tec-campo">
            <span class="tec-rotulo">Fotos</span>
            <div class="tec-linha-botoes">
                <button type="button" class="tec-btn" onclick="fotosFormTec()">${iconeTec('camera')}Tirar fotos</button>
                <label class="tec-btn">${iconeTec('clipe')}Anexar arquivo (OS, PDF…)<input type="file" multiple hidden onchange="anexosFormTec(this)"></label>
            </div>
            <div class="tec-fotos" id="tec-fotos-form"></div>
            <div class="tec-anexos" id="tec-anexos-form"></div>
        </div>`
}

function desenharArquivosTec() {
    const fotos = document.getElementById('tec-fotos-form')
    const anexos = document.getElementById('tec-anexos-form')
    if (fotos) fotos.innerHTML = envioTec.fotos.map((f, i) => `
        <div class="tec-foto-form"><img src="${api}/uploads/${escTec(f.link)}" alt=""><button type="button" onclick="envioTec.fotos.splice(${i}, 1); desenharArquivosTec()" aria-label="Remover foto">&times;</button></div>`).join('')
    if (anexos) anexos.innerHTML = envioTec.anexos.map((a, i) => criarAnexoVisual(a.nome, a.link, `envioTec.anexos.splice(${i}, 1); desenharArquivosTec()`)).join('')
}

function fotosFormTec() {
    abrirCameraGCS({
        titulo: 'Fotos do atendimento',
        aoCapturar: async dataUrl => {
            const r = await importarAnexos({ foto: dataUrl })
            if (!r?.[0]?.link) throw new Error('falha no envio')
            envioTec.fotos.push({ link: r[0].link, nome: r[0].nome })
            desenharArquivosTec()
        }
    })
}

async function anexosFormTec(input) {
    overlayAguarde()
    try {
        const r = await importarAnexos({ input })
        for (const a of r || []) if (a?.link) envioTec.anexos.push({ link: a.link, nome: a.nome })
        desenharArquivosTec()
    } catch (e) {
        popup({ mensagem: `Falha ao anexar: ${escTec(e.message)}` })
    } finally {
        removerOverlay()
        input.value = ''
    }
}

function arquivosParaEnvioTec() {
    const comoObjeto = lista => Object.fromEntries(lista.map(a => [crypto.randomUUID(), { link: a.link, nome: a.nome || a.link }]))
    return { fotos: comoObjeto(envioTec.fotos), anexos: comoObjeto(envioTec.anexos) }
}

function formFinalizarTec() {
    envioTec.fotos = []
    envioTec.anexos = []
    const p = pendenciaAtualTec()
    const fotosRel = campoTec.relatorios.find(r => r.chamado === p.chamado && r.aba === p.aba)?.fotos || 0
    const area = document.getElementById('tec-form')
    area.innerHTML = `
        <div class="tec-form">
            <h3>Finalizar atendimento</h3>
            <div class="tec-campo">
                <span class="tec-rotulo">Como ficou?</span>
                <div class="tec-pilulas">
                    <label><input type="radio" name="tec-resultado" value="resolvido" checked onchange="trocarResultadoTec()"><span>Resolvido</span></label>
                    <label><input type="radio" name="tec-resultado" value="pendente" onchange="trocarResultadoTec()"><span>Ficou pendente</span></label>
                </div>
            </div>
            <div class="tec-campo" id="tec-motivo" hidden>
                <span class="tec-rotulo">O que ficou pendente?</span>
                <div class="tec-pilulas tec-pilulas-col">
                    ${MOTIVOS_PENDENCIA_TEC.map(m => `<label><input type="radio" name="tec-motivo" value="${escTec(m)}"><span>${escTec(m)}</span></label>`).join('')}
                </div>
            </div>
            <label class="tec-campo">
                <span class="tec-rotulo">Resumo do atendimento</span>
                <textarea id="tec-resumo" rows="5" placeholder="O que foi feito, testes realizados e como o sistema ficou."></textarea>
            </label>
            <label class="tec-campo">
                <span class="tec-rotulo">Código de autorização do cliente</span>
                <input id="tec-autorizacao" type="text" placeholder="Se a loja passou um código">
            </label>
            ${areaArquivosTec()}
            ${fotosRel ? `<label class="tec-check"><input type="checkbox" id="tec-incluir-rel" checked> Anexar o relatório fotográfico (${fotosRel} ${fotosRel === 1 ? 'foto' : 'fotos'})</label>` : ''}
            <p class="tec-nota">Ao finalizar registramos data, hora e a sua localização. O chamado volta para quem agendou conferir.</p>
            <div class="tec-linha-botoes">
                <button type="button" class="tec-btn" onclick="document.getElementById('tec-form').innerHTML = ''">Cancelar</button>
                <button type="button" class="tec-btn tec-btn-principal" onclick="finalizarTec()">Finalizar</button>
            </div>
        </div>`
    area.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function trocarResultadoTec() {
    const pendente = document.querySelector('input[name="tec-resultado"]:checked')?.value === 'pendente'
    document.getElementById('tec-motivo').hidden = !pendente
}

async function finalizarTec() {
    const resultado = document.querySelector('input[name="tec-resultado"]:checked')?.value || 'resolvido'
    const motivo = document.querySelector('input[name="tec-motivo"]:checked')?.value || ''
    const descricao = document.getElementById('tec-resumo').value.trim()
    if (descricao.length < 10) return popup({ mensagem: 'Escreva o <b>resumo do atendimento</b>: o que foi feito e como ficou.' })
    if (resultado === 'pendente' && !motivo) return popup({ mensagem: 'Escolha <b>o que ficou pendente</b>.' })

    const p = pendenciaAtualTec()
    const incluirRel = document.getElementById('tec-incluir-rel')?.checked
    let relatorio = null
    if (incluirRel) {
        try { relatorio = (await apiTec('relatorio', { chamado: p.chamado, aba: p.aba })).relatorio?.id || null } catch { }
    }

    overlayAguarde()
    const gps = await carimboTec('finalizar')
    removerOverlay()
    if (!gps) return
    enviarAcaoTec({
        acao: 'finalizar', gps, resultado, motivo, descricao,
        autorizacao: document.getElementById('tec-autorizacao').value.trim(),
        relatorio, ...arquivosParaEnvioTec()
    }, resultado === 'pendente' ? 'Atendimento encerrado com pendência. O analista foi avisado.' : 'Atendimento finalizado. Obrigado!')
}

function formResponderTec() {
    envioTec.fotos = []
    envioTec.anexos = []
    const p = pendenciaAtualTec()
    const area = document.getElementById('tec-form')
    const temCampoUsuarios = typeof campoUsuariosHtml === 'function'
    area.innerHTML = `
        <div class="tec-form">
            <h3>${p.etapa === 'agendada' ? 'Responder sobre a visita' : 'Responder'}</h3>
            <label class="tec-campo">
                <span class="tec-rotulo">Resposta</span>
                <textarea id="tec-resposta" rows="5" placeholder="${p.etapa === 'agendada' ? 'Explique por que não consegue ir ou o que precisa para a visita.' : 'Escreva o que foi pedido.'}"></textarea>
            </label>
            ${temCampoUsuarios ? `
            <div class="tec-campo">
                <span class="tec-rotulo">Devolver para</span>
                ${campoUsuariosHtml('tec-devolver', p.pedido_por ? [p.pedido_por] : [])}
            </div>` : ''}
            ${areaArquivosTec()}
            <div class="tec-linha-botoes">
                <button type="button" class="tec-btn" onclick="document.getElementById('tec-form').innerHTML = ''">Cancelar</button>
                <button type="button" class="tec-btn tec-btn-principal" onclick="responderTec()">Enviar resposta</button>
            </div>
        </div>`
    area.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function responderTec() {
    const descricao = document.getElementById('tec-resposta').value.trim()
    if (descricao.length < 3) return popup({ mensagem: 'Escreva a <b>resposta</b>.' })
    const executor = typeof usuariosDoCampo === 'function' ? usuariosDoCampo('tec-devolver', document.getElementById('tec-form')) : []
    enviarAcaoTec({ acao: 'responder', descricao, executor, ...arquivosParaEnvioTec() }, 'Resposta enviada. A pendência saiu da sua lista.')
}

// ------------------------------------------------------------------ relatório fotográfico

async function abrirRelatorioTec() {
    const p = pendenciaAtualTec()
    overlayAguarde()
    try {
        const { relatorio } = await apiTec('relatorio', { chamado: p.chamado, aba: p.aba })
        campoTec.rel = { ...relatorio, itens: relatorio.itens || [], layout: relatorio.layout || 'lista' }
        removerOverlay()
        desenharRelatorioTec()
    } catch (e) {
        removerOverlay()
        popup({ mensagem: escTec(e.message) })
    }
}

function desenharRelatorioTec() {
    const rel = campoTec.rel
    const p = pendenciaAtualTec()
    titulo.textContent = 'Relatório fotográfico'
    tela.innerHTML = `
        <div class="tec">
            <button type="button" class="tec-voltar" onclick="voltarDoRelatorioTec()">${iconeTec('voltar')}${escTec(p?.loja || 'Voltar')}</button>
            <section class="tec-bloco">
                <label class="tec-campo">
                    <span class="tec-rotulo">Título do relatório</span>
                    <input type="text" id="tec-rel-titulo" value="${escTec(rel.titulo || '')}" oninput="agendarSalvarRelTec()">
                </label>
                <div class="tec-campo">
                    <span class="tec-rotulo">Montagem do PDF</span>
                    <div class="tec-pilulas">
                        <label><input type="radio" name="tec-layout" value="lista" ${rel.layout !== 'grande' ? 'checked' : ''} onchange="campoTec.rel.layout = this.value; salvarRelTec()"><span>4 por página</span></label>
                        <label><input type="radio" name="tec-layout" value="grande" ${rel.layout === 'grande' ? 'checked' : ''} onchange="campoTec.rel.layout = this.value; salvarRelTec()"><span>2 por página (fotos grandes)</span></label>
                    </div>
                </div>
                <div class="tec-linha-botoes">
                    <button type="button" class="tec-btn tec-btn-principal" onclick="fotosRelatorioTec()">${iconeTec('camera')}Adicionar fotos</button>
                    <button type="button" class="tec-btn" onclick="pdfRelatorioTec()">${iconeTec('relatorio')}Ver PDF</button>
                </div>
                <p class="tec-nota" id="tec-rel-situacao">${rel.itens.length} ${rel.itens.length === 1 ? 'foto' : 'fotos'} · salvo automaticamente. O relatório vai junto quando você finalizar o atendimento.</p>
            </section>
            <div class="tec-rel-itens" id="tec-rel-itens"></div>
        </div>`
    desenharItensRelTec()
}

function desenharItensRelTec() {
    const area = document.getElementById('tec-rel-itens')
    if (!area) return
    const itens = campoTec.rel.itens
    area.innerHTML = itens.length ? itens.map((f, i) => `
        <article class="tec-rel-item">
            <div class="tec-rel-foto">
                <img src="${api}/uploads/${escTec(f.link)}" alt="" loading="lazy" onclick="ampliarImagem(this)">
                <span class="tec-rel-num">${i + 1}</span>
            </div>
            <div class="tec-rel-texto">
                <input type="text" placeholder="Título (ex.: Rack CFTV, NVR 01)" value="${escTec(f.titulo)}" oninput="campoTec.rel.itens[${i}].titulo = this.value; agendarSalvarRelTec()">
                <textarea rows="3" placeholder="Comentário: o que a foto mostra, problema encontrado, o que foi feito…" oninput="campoTec.rel.itens[${i}].comentario = this.value; agendarSalvarRelTec()">${escTec(f.comentario)}</textarea>
                <div class="tec-rel-meta">
                    <span>${escTec(f.criada_em || '')}${f.gps ? ' · com localização' : ''}</span>
                    <span class="tec-rel-mover">
                        <button type="button" onclick="moverItemRelTec(${i}, -1)" ${i === 0 ? 'disabled' : ''} aria-label="Subir">${iconeTec('cima', 'tec-ico-p')}</button>
                        <button type="button" onclick="moverItemRelTec(${i}, 1)" ${i === itens.length - 1 ? 'disabled' : ''} aria-label="Descer">${iconeTec('baixo', 'tec-ico-p')}</button>
                        <button type="button" onclick="removerItemRelTec(${i})" aria-label="Remover foto">${iconeTec('lixo', 'tec-ico-p')}</button>
                    </span>
                </div>
            </div>
        </article>`).join('')
        : `<div class="tec-vazio">Nenhuma foto ainda. Toque em <b>Adicionar fotos</b>: cada foto ganha título e comentário e vira uma linha do relatório.</div>`
}

function fotosRelatorioTec() {
    abrirCameraGCS({
        titulo: 'Fotos do relatório',
        aoCapturar: async dataUrl => {
            const [r, gps] = await Promise.all([
                importarAnexos({ foto: dataUrl }),
                posicaoTec({ timeout: 8000, maximumAge: 120000, alta: false }).catch(() => null)
            ])
            if (!r?.[0]?.link) throw new Error('falha no envio')
            campoTec.rel.itens.push({ link: r[0].link, titulo: '', comentario: '', criada_em: agoraTextoTec(), gps })
            desenharItensRelTec()
            agendarSalvarRelTec()
        },
        aoConcluir: () => salvarRelTec()
    })
}

function moverItemRelTec(i, passo) {
    const itens = campoTec.rel.itens
    const j = i + passo
    if (j < 0 || j >= itens.length) return
    ;[itens[i], itens[j]] = [itens[j], itens[i]]
    desenharItensRelTec()
    agendarSalvarRelTec()
}

async function removerItemRelTec(i) {
    const ok = await confirmarPopup({ titulo: 'Remover foto', mensagem: 'Tirar esta foto do relatório?', textoConfirmar: 'Remover' })
    if (!ok) return
    campoTec.rel.itens.splice(i, 1)
    desenharItensRelTec()
    salvarRelTec()
}

function agendarSalvarRelTec() {
    clearTimeout(campoTec.salvarRelTimer)
    const situacao = document.getElementById('tec-rel-situacao')
    if (situacao) situacao.textContent = 'Salvando…'
    campoTec.salvarRelTimer = setTimeout(salvarRelTec, 900)
}

async function salvarRelTec() {
    clearTimeout(campoTec.salvarRelTimer)
    const rel = campoTec.rel
    if (!rel) return
    const tituloRel = document.getElementById('tec-rel-titulo')?.value
    if (tituloRel !== undefined) rel.titulo = tituloRel
    const situacao = document.getElementById('tec-rel-situacao')
    try {
        await apiTec('relatorio/salvar', { id: rel.id, titulo: rel.titulo, layout: rel.layout, itens: rel.itens })
        const item = campoTec.relatorios.find(r => r.chamado === rel.chamado && r.aba === rel.aba)
        if (item) item.fotos = rel.itens.length
        else campoTec.relatorios.push({ chamado: rel.chamado, aba: rel.aba, fotos: rel.itens.length })
        if (situacao) situacao.textContent = `${rel.itens.length} ${rel.itens.length === 1 ? 'foto' : 'fotos'} · salvo. O relatório vai junto quando você finalizar o atendimento.`
    } catch (e) {
        if (situacao) situacao.textContent = `Não salvou: ${e.message}`
    }
}

async function pdfRelatorioTec() {
    await salvarRelTec()
    if (!campoTec.rel.itens.length) return popup({ mensagem: 'Inclua pelo menos uma foto.' })
    overlayAguarde()
    try {
        const { link } = await apiTec('relatorio/pdf', { id: campoTec.rel.id, layout: campoTec.rel.layout })
        removerOverlay()
        window.open(`${api}/uploads/${link}`, '_blank')
    } catch (e) {
        removerOverlay()
        popup({ mensagem: escTec(e.message) })
    }
}

async function voltarDoRelatorioTec() {
    await salvarRelTec()
    const c = campoTec.chamado
    abrirChamadoTec(c.loja.chamado, c.aba)
}
