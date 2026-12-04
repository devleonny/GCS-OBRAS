// Menu Fiscal (03/12/2026): pastas de documentos como num diretório comum, em grade ou em lista.
// Servidor: gcs/SCRIPTS/fiscal_pastas.js (rotas /fiscal-pastas/*), tabelas em gcs/migrations/fiscal-pastas.sql.
// - Pastas de cada empresa com as dos impostos; o adm cria, renomeia, move e exclui pastas (fiscal_pastas.pastas).
// - Arquivos: quem tem fiscal_pastas.arquivos envia (botão ou arrastando do computador), renomeia, move e exclui.
// - Pastas do sistema (especial): abrem uma tabela no layout financeiro, com caixinhas e "selecionar todos do filtro":
//     XML_RECEBIDAS     → vw_fiscal_documentos (entrada), ZIP de XML/PDF pela rota fiscal/lote
//     XML_EMITIDAS      → vw_fiscal_emitidas (NF-e de venda e NFS-e de serviço), ZIP pela rota fiscal/lote
//     VALORES_RECEBIDOS → vw_fiscal_recebimentos (baixas das faturas a receber), Excel
// O perfil "fiscal" (contabilidade) só vê este menu.

const fpa = {
    pastas: [], arquivos: [], pode: {},
    atual: null,              // id da pasta aberta (null = raiz)
    modo: 'grade',            // grade | lista
    busca: '',
    selecao: new Set(),       // 'p:id' (pasta) e 'a:id' (arquivo)
    ultimoClique: null,
    especial: null            // pasta do sistema aberta: { tipo, app, situacao, modelo }
}
const escFpa = v => escaparAtributo(v ?? '')
const EMPRESAS_FPA = ['AC', 'IAC', 'HNK', 'HNW']

async function apiFpa(rota, corpo = {}) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
    const r = await fetch(`${api}/fiscal-pastas/${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.mensagem || `Falha (${r.status})`)
    return j
}

async function baixarBlobFpa(url, corpo, nomePadrao) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
    const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    if (!r.ok) {
        const j = await r.json().catch(() => ({}))
        throw new Error(j.mensagem || `Falha ao gerar o arquivo (${r.status})`)
    }
    const blob = await r.blob()
    const disp = r.headers.get('Content-Disposition') || ''
    const nome = decodeURIComponent((disp.match(/filename\*=UTF-8''([^;]+)/) || [])[1] || '') || (disp.match(/filename="([^"]+)"/) || [])[1] || nomePadrao
    const link = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = link
    a.download = nome
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(link), 60000)
}

// ---------------------------------------------------------------- dados

const pastaFpa = id => fpa.pastas.find(p => Number(p.id) === Number(id))
const filhasFpa = pai => fpa.pastas
    .filter(p => (p.pai_id == null ? null : Number(p.pai_id)) === (pai == null ? null : Number(pai)))
    .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.nome).localeCompare(String(b.nome), 'pt-BR', { numeric: true }))
const arquivosDaPastaFpa = pasta => fpa.arquivos
    .filter(a => Number(a.pasta_id) === Number(pasta))
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR', { numeric: true }))

function caminhoFpa(id) {
    const lista = []
    for (let p = pastaFpa(id); p; p = p.pai_id == null ? null : pastaFpa(p.pai_id)) lista.unshift(p)
    return lista
}

// Quantos itens (pastas + arquivos) há dentro, contando as subpastas.
function contarDentroFpa(id) {
    let pastas = 0, arquivos = arquivosDaPastaFpa(id).length
    for (const f of filhasFpa(id)) {
        const r = contarDentroFpa(f.id)
        pastas += 1 + r.pastas
        arquivos += r.arquivos
    }
    return { pastas, arquivos }
}

async function carregarFpa() {
    const r = await apiFpa('listar')
    fpa.pastas = r.pastas || []
    fpa.arquivos = r.arquivos || []
    fpa.pode = r.pode || {}
    if (fpa.atual != null && !pastaFpa(fpa.atual)) fpa.atual = null
}

// ---------------------------------------------------------------- tela

async function telaFiscalPastas() {
    if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()
    fpa.modo = await preferenciaUsuario('fiscal_pastas_modo', 'grade').catch(() => 'grade') || 'grade'
    tela.innerHTML = `
        <div class="fis-pagina fin-tela fpa-tela">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Fiscal</h2>
                    <div class="fin-barra" data-fpa-barra></div>
                </header>
                <div class="fpa-corpo">
                    <aside class="fpa-arvore" data-fpa-arvore aria-label="Pastas"></aside>
                    <div class="fpa-principal">
                        <div class="fpa-topo">
                            <nav class="fpa-caminho" data-fpa-caminho aria-label="Caminho"></nav>
                            <div class="fpa-topo-direita" data-fpa-topo-direita></div>
                        </div>
                        <div class="fpa-conteudo" data-fpa-conteudo></div>
                    </div>
                </div>
            </section>
            <input type="file" multiple hidden data-fpa-arquivo onchange="enviarArquivosFpa(this.files); this.value = ''">
        </div>`
    const conteudo = document.querySelector('[data-fpa-conteudo]')
    conteudo.innerHTML = '<div class="fpa-vazio">Carregando…</div>'
    try {
        await carregarFpa()
    } catch (err) {
        conteudo.innerHTML = `<div class="fpa-vazio">Não foi possível abrir as pastas: ${escFpa(err.message)}</div>`
        return
    }
    ligarArrastarArquivosFpa()
    abrirPastaFpa(fpa.atual)
}

function abrirPastaFpa(id) {
    const p = id == null ? null : pastaFpa(id)
    fpa.atual = p ? Number(p.id) : null
    fpa.selecao.clear()
    fpa.ultimoClique = null
    if (p?.especial) {
        fpa.especial = { tipo: p.especial, app: fpa.especial?.app || '', situacao: null, modelo: '' }
        desenharFpa()
        return abrirTabelaEspecialFpa()
    }
    fpa.especial = null
    delete controles.fpaTabela
    desenharFpa()
}

function desenharFpa() {
    desenharArvoreFpa()
    desenharCaminhoFpa()
    desenharBarraFpa()
    if (!fpa.especial) desenharConteudoFpa()
}

// Árvore da esquerda (sempre aberta até a pasta atual).
function desenharArvoreFpa() {
    const alvo = document.querySelector('[data-fpa-arvore]')
    if (!alvo) return
    const abertas = new Set(caminhoFpa(fpa.atual).map(p => Number(p.id)))
    const ramo = (pai, nivel) => filhasFpa(pai).map(p => {
        const filhas = filhasFpa(p.id)
        const aberta = abertas.has(Number(p.id))
        return `
            <div class="fpa-no ${Number(p.id) === fpa.atual ? 'atual' : ''}" style="--nivel:${nivel}" data-fpa-destino="${p.especial ? '' : p.id}"
                onclick="abrirPastaFpa(${p.id})" title="${escFpa(p.nome)}">
                <span class="fpa-no-seta">${filhas.length ? (aberta ? '▾' : '▸') : ''}</span>
                ${iconePastaFpa(p, 18)}
                <span class="fpa-no-nome">${escFpa(p.nome)}</span>
            </div>
            ${aberta && filhas.length ? ramo(p.id, nivel + 1) : ''}`
    }).join('')
    alvo.innerHTML = `
        <div class="fpa-no fpa-no-raiz ${fpa.atual == null ? 'atual' : ''}" style="--nivel:0" data-fpa-destino="raiz" onclick="abrirPastaFpa(null)">
            <span class="fpa-no-seta"></span>${iconePastaFpa(null, 18)}<span class="fpa-no-nome">Fiscal</span>
        </div>
        ${ramo(null, 1)}`
}

function desenharCaminhoFpa() {
    const alvo = document.querySelector('[data-fpa-caminho]')
    if (!alvo) return
    const partes = [{ id: null, nome: 'Fiscal' }, ...caminhoFpa(fpa.atual)]
    alvo.innerHTML = partes.map((p, i) => i === partes.length - 1
        ? `<span class="fpa-caminho-atual">${escFpa(p.nome)}</span>`
        : `<button type="button" onclick="abrirPastaFpa(${p.id == null ? 'null' : p.id})" data-fpa-destino="${p.id == null ? 'raiz' : p.id}">${escFpa(p.nome)}</button><span class="fpa-sep">›</span>`).join('')

    const direita = document.querySelector('[data-fpa-topo-direita]')
    if (!direita) return
    if (fpa.especial) { direita.innerHTML = filtrosEspecialFpa(); return }
    direita.innerHTML = `
        <label class="fpa-busca" title="Procura em todas as pastas pelo nome">
            <svg class="fin-icone" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/></svg><input type="search" placeholder="Pesquisar nas pastas" value="${escFpa(fpa.busca)}"
                oninput="fpa.busca = this.value; fpa.selecao.clear(); desenharConteudoFpa(); desenharBarraFpa()">
        </label>
        <div class="fluxo-chave-empresa" role="group" aria-label="Exibição">
            <button type="button" class="${fpa.modo === 'grade' ? 'ativo' : ''}" aria-pressed="${fpa.modo === 'grade'}" onclick="trocarModoFpa('grade')" title="Ícones em grade">${iconeModoFpa('grade')} Grade</button>
            <button type="button" class="${fpa.modo === 'lista' ? 'ativo' : ''}" aria-pressed="${fpa.modo === 'lista'}" onclick="trocarModoFpa('lista')" title="Lista com detalhes">${iconeModoFpa('lista')} Lista</button>
        </div>`
}

function trocarModoFpa(modo) {
    if (fpa.modo === modo) return
    fpa.modo = modo
    salvarPreferenciaUsuario('fiscal_pastas_modo', modo).catch(() => { })
    desenharCaminhoFpa()
    desenharConteudoFpa()
}

// Barra do topo: muda com a pasta aberta e com o que está marcado.
function desenharBarraFpa() {
    const alvo = document.querySelector('[data-fpa-barra]')
    if (!alvo) return
    if (fpa.especial) { alvo.innerHTML = barraEspecialFpa(); return }
    const sel = itensSelecionadosFpa()
    const temPastas = sel.some(i => i.tipo === 'p'), temArquivos = sel.some(i => i.tipo === 'a')
    const podeMexer = (!temPastas || fpa.pode.pastas) && (!temArquivos || fpa.pode.arquivos)
    const dentroDePasta = fpa.atual != null && !fpa.busca
    const b = []
    // Uma guia/boleto marcado: lançar a fatura a pagar com ela (ou abrir a que já tem o arquivo).
    const guia = sel.length === 1 && sel[0].tipo === 'a' && ehGuiaFpa(sel[0].item) ? sel[0].item : null
    if (guia && fpa.pode.faturas) {
        const f = guia.faturas?.[0]
        b.push(f
            ? `<button type="button" onclick="abrirFaturaFpa(${f.id})" title="Esta guia já está anexada numa fatura a pagar">${iconeFin('ver')} Ver fatura (${escFpa(textoSituacaoFpa(f))})</button>`
            : `<button type="button" class="fpa-destaque" onclick="lancarFaturaFpa(${guia.id})" title="Abre uma fatura a pagar nova com o valor, o vencimento e o código lidos do arquivo, a empresa da pasta e a categoria do imposto">${iconeFin('incluir')} Lançar fatura a pagar</button>`)
    }
    if (fpa.pode.pastas && !fpa.busca) b.push(`<button type="button" onclick="novaPastaFpa()">${iconeFin('incluir')} Nova pasta</button>`)
    if (fpa.pode.arquivos && dentroDePasta) b.push(`<button type="button" onclick="document.querySelector('[data-fpa-arquivo]').click()" title="Também dá para arrastar os arquivos do computador para cá">${iconeFin('salvar')} Enviar arquivos</button>`)
    if (sel.length || fpa.atual != null)
        b.push(`<button type="button" onclick="baixarSelecaoFpa()" title="${sel.length ? 'Baixa o que está marcado num ZIP' : 'Baixa esta pasta inteira num ZIP'}">${iconeFin('baixar')} ${sel.length ? `Baixar (${sel.length})` : 'Baixar pasta'}</button>`)
    if (sel.length === 1 && podeMexer) b.push(`<button type="button" onclick="renomearFpa()">${iconeFin('editar')} Renomear</button>`)
    if (sel.length && podeMexer) {
        b.push(`<button type="button" onclick="moverFpa()">${iconeFin('seta')} Mover</button>`)
        b.push(`<button type="button" class="fpa-perigo" onclick="excluirFpa()">${iconeFin('excluir')} Excluir</button>`)
    }
    if (sel.length) b.push(`<button type="button" onclick="limparSelecaoFpa()">${iconeFin('fechar')} Desmarcar</button>`)
    alvo.innerHTML = b.join('')
}

// Itens mostrados agora: os da pasta aberta ou, com pesquisa, os de todas as pastas.
function itensVisiveisFpa() {
    const termo = fpa.busca.trim().toLowerCase()
    if (termo) {
        const casa = n => String(n || '').toLowerCase().includes(termo)
        return [
            ...fpa.pastas.filter(p => casa(p.nome)).map(p => ({ tipo: 'p', item: p })),
            ...fpa.arquivos.filter(a => casa(a.nome)).map(a => ({ tipo: 'a', item: a }))
        ]
    }
    return [
        ...filhasFpa(fpa.atual).map(p => ({ tipo: 'p', item: p })),
        ...(fpa.atual == null ? [] : arquivosDaPastaFpa(fpa.atual).map(a => ({ tipo: 'a', item: a })))
    ]
}

function itensSelecionadosFpa() {
    return [...fpa.selecao].map(chave => {
        const [tipo, id] = chave.split(':')
        const item = tipo === 'p' ? pastaFpa(id) : fpa.arquivos.find(a => String(a.id) === id)
        return item ? { tipo, item } : null
    }).filter(Boolean)
}

function desenharConteudoFpa() {
    const alvo = document.querySelector('[data-fpa-conteudo]')
    if (!alvo || fpa.especial) return
    const itens = itensVisiveisFpa()
    const comBusca = !!fpa.busca.trim()
    if (!itens.length) {
        const podeEnviar = fpa.pode.arquivos && fpa.atual != null && !comBusca
        alvo.innerHTML = `<div class="fpa-vazio">
            ${iconePastaFpa(null, 56)}
            <b>${comBusca ? 'Nada encontrado com esse nome' : 'Pasta vazia'}</b>
            ${podeEnviar ? '<span>Arraste arquivos do computador para cá ou use <b>Enviar arquivos</b>.</span>' : ''}
        </div>`
        return
    }
    alvo.innerHTML = fpa.modo === 'lista' ? listaFpa(itens, comBusca) : gradeFpa(itens, comBusca)
    setTimeout(lerCodigosFpa, 300)
}

const chaveItemFpa = ({ tipo, item }) => `${tipo}:${item.id}`
const atributosItemFpa = (i, especialSemArrastar) => {
    const chave = chaveItemFpa(i)
    const arrastavel = !especialSemArrastar && (i.tipo === 'p' ? fpa.pode.pastas && !i.item.especial : fpa.pode.arquivos)
    const destino = i.tipo === 'p' && !i.item.especial ? `data-fpa-destino="${i.item.id}"` : ''
    return `data-fpa-item="${chave}" ${destino} ${arrastavel ? 'draggable="true"' : ''}
        onclick="cliqueItemFpa(event, '${chave}')" ondblclick="abrirItemFpa('${chave}')"`
}

function gradeFpa(itens, comBusca) {
    return `<div class="fpa-grade">${itens.map(i => {
        const marcado = fpa.selecao.has(chaveItemFpa(i))
        const nome = i.item.nome
        const local = comBusca ? localItemFpa(i) : ''
        const titulo = [nome, local && `Em: ${local}`, i.tipo === 'a' ? `${tamanhoFpa(i.item.tamanho)} · ${dataHoraFpa(i.item.criado_em)}` : resumoPastaFpa(i.item)].filter(Boolean).join('\n')
        return `
            <div class="fpa-cartao ${marcado ? 'marcado' : ''} ${i.item.especial ? 'especial' : ''}" ${atributosItemFpa(i)} title="${escFpa(titulo)}">
                <input type="checkbox" class="fpa-marca" ${marcado ? 'checked' : ''} onclick="event.stopPropagation(); alternarItemFpa('${chaveItemFpa(i)}')" ondblclick="event.stopPropagation()" aria-label="Marcar">
                <div class="fpa-cartao-icone">${i.tipo === 'p' ? iconePastaFpa(i.item, 64) : iconeArquivoFpa(i.item.nome, 56)}</div>
                <div class="fpa-cartao-nome">${escFpa(nome)}</div>
                ${i.tipo === 'a' ? seloFaturaFpa(i.item) : ''}
                ${local ? `<div class="fpa-cartao-local">${escFpa(local)}</div>` : i.tipo === 'p' ? `<div class="fpa-cartao-local">${escFpa(resumoPastaFpa(i.item))}</div>` : ''}
            </div>`
    }).join('')}</div>`
}

function listaFpa(itens, comBusca) {
    const todas = itens.length && itens.every(i => fpa.selecao.has(chaveItemFpa(i)))
    return `
        <table class="fpa-lista">
            <thead><tr>
                <th class="fin-col-marcar"><input type="checkbox" class="fin-marcar" ${todas ? 'checked' : ''} onclick="marcarTodosFpa(this.checked)" title="Marcar todos"></th>
                <th>Nome</th>
                ${comBusca ? '<th>Local</th>' : ''}
                <th>Tipo</th>
                <th>Fatura</th>
                <th class="fpa-num">Tamanho</th>
                <th>Alterado em</th>
                <th>Por</th>
            </tr></thead>
            <tbody>${itens.map(i => {
                const marcado = fpa.selecao.has(chaveItemFpa(i))
                const a = i.item
                const ext = i.tipo === 'a' ? extensaoFpa(a.nome) : ''
                return `
                <tr class="${marcado ? 'marcado' : ''}" ${atributosItemFpa(i)}>
                    <td class="fin-col-marcar"><input type="checkbox" class="fin-marcar" ${marcado ? 'checked' : ''} onclick="event.stopPropagation(); alternarItemFpa('${chaveItemFpa(i)}')" ondblclick="event.stopPropagation()" aria-label="Marcar"></td>
                    <td class="fpa-lista-nome" title="${escFpa(a.nome)}"><span>${i.tipo === 'p' ? iconePastaFpa(a, 20) : iconeArquivoFpa(a.nome, 18)}<span class="fpa-txt">${escFpa(a.nome)}</span></span></td>
                    ${comBusca ? `<td class="fpa-lista-local" title="${escFpa(localItemFpa(i))}"><span class="fpa-txt">${escFpa(localItemFpa(i))}</span></td>` : ''}
                    <td>${i.tipo === 'p' ? (a.especial ? 'Tabela do sistema' : 'Pasta') : escFpa(ext ? ext.toUpperCase() : 'Arquivo')}</td>
                    <td>${i.tipo === 'a' ? seloFaturaFpa(a) : ''}</td>
                    <td class="fpa-num">${i.tipo === 'p' ? escFpa(resumoPastaFpa(a)) : tamanhoFpa(a.tamanho)}</td>
                    <td>${dataHoraFpa(a.atualizado_em || a.criado_em)}</td>
                    <td>${escFpa(a.atualizado_por || a.criado_por || '')}</td>
                </tr>`
            }).join('')}</tbody>
        </table>`
}

function resumoPastaFpa(p) {
    if (p.especial) return 'Tabela do sistema'
    const { pastas, arquivos } = contarDentroFpa(p.id)
    if (!pastas && !arquivos) return 'Vazia'
    return [pastas && `${pastas} pasta${pastas === 1 ? '' : 's'}`, arquivos && `${arquivos} arquivo${arquivos === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
}

function localItemFpa({ tipo, item }) {
    const pai = tipo === 'p' ? item.pai_id : item.pasta_id
    return ['Fiscal', ...caminhoFpa(pai).map(p => p.nome)].join(' › ')
}

// ---------------------------------------------------------------- seleção e abertura

function cliqueItemFpa(evento, chave) {
    const visiveis = itensVisiveisFpa().map(chaveItemFpa)
    if (evento.shiftKey && fpa.ultimoClique && visiveis.includes(fpa.ultimoClique)) {
        const [a, b] = [visiveis.indexOf(fpa.ultimoClique), visiveis.indexOf(chave)].sort((x, y) => x - y)
        if (!evento.ctrlKey && !evento.metaKey) fpa.selecao.clear()
        visiveis.slice(a, b + 1).forEach(c => fpa.selecao.add(c))
    } else if (evento.ctrlKey || evento.metaKey) {
        fpa.selecao.has(chave) ? fpa.selecao.delete(chave) : fpa.selecao.add(chave)
        fpa.ultimoClique = chave
    } else {
        fpa.selecao.clear()
        fpa.selecao.add(chave)
        fpa.ultimoClique = chave
    }
    redesenharSelecaoFpa()
}

function alternarItemFpa(chave) {
    fpa.selecao.has(chave) ? fpa.selecao.delete(chave) : fpa.selecao.add(chave)
    fpa.ultimoClique = chave
    redesenharSelecaoFpa()
}

function marcarTodosFpa(marcar) {
    itensVisiveisFpa().forEach(i => marcar ? fpa.selecao.add(chaveItemFpa(i)) : fpa.selecao.delete(chaveItemFpa(i)))
    redesenharSelecaoFpa()
}

function limparSelecaoFpa() {
    fpa.selecao.clear()
    redesenharSelecaoFpa()
}

function redesenharSelecaoFpa() {
    document.querySelectorAll('[data-fpa-item]').forEach(el => {
        const marcado = fpa.selecao.has(el.dataset.fpaItem)
        el.classList.toggle('marcado', marcado)
        const caixa = el.querySelector('input[type=checkbox]')
        if (caixa) caixa.checked = marcado
    })
    const todas = document.querySelector('.fpa-lista thead input[type=checkbox]')
    if (todas) {
        const visiveis = itensVisiveisFpa().map(chaveItemFpa)
        const n = visiveis.filter(c => fpa.selecao.has(c)).length
        todas.checked = visiveis.length > 0 && n === visiveis.length
        todas.indeterminate = n > 0 && n < visiveis.length
    }
    desenharBarraFpa()
}

function abrirItemFpa(chave) {
    const [tipo, id] = chave.split(':')
    if (tipo === 'p') {
        fpa.busca = ''
        return abrirPastaFpa(Number(id))
    }
    const a = fpa.arquivos.find(x => String(x.id) === id)
    if (!a) return
    // PDF e imagens abrem; os demais baixam com o nome certo.
    const ext = extensaoFpa(a.nome)
    if (['png', 'jpg', 'jpeg', 'pdf', 'gif', 'webp', 'txt'].includes(ext)) return abrirArquivo(a.link, a.nome)
    baixarArquivoUnicoFpa(a)
}

async function baixarArquivoUnicoFpa(a) {
    try {
        overlayAguarde()
        const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
        const r = await fetch(`${api}/uploads/${encodeURIComponent(a.link)}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!r.ok) throw new Error('O arquivo não está mais no servidor.')
        const blob = await r.blob()
        const url = URL.createObjectURL(blob)
        const el = document.createElement('a')
        el.href = url
        el.download = a.nome
        document.body.appendChild(el)
        el.click()
        el.remove()
        setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
        popup({ mensagem: escFpa(err.message) })
    } finally {
        removerOverlay()
    }
}

// ---------------------------------------------------------------- ações

async function novaPastaFpa() {
    const nome = await pedirTextoPopup({
        titulo: 'Nova pasta',
        mensagem: `Nome da pasta em <b>${escFpa(['Fiscal', ...caminhoFpa(fpa.atual).map(p => p.nome)].join(' › '))}</b>`,
        textoConfirmar: 'Criar', minimo: 1, maximo: 150
    })
    if (!nome) return
    try {
        overlayAguarde()
        await apiFpa('pasta', { pai_id: fpa.atual, nome })
        await carregarFpa()
        desenharFpa()
    } catch (err) {
        popup({ mensagem: escFpa(err.message) })
    } finally {
        removerOverlay()
    }
}

async function renomearFpa() {
    const [sel] = itensSelecionadosFpa()
    if (!sel) return
    if (sel.tipo === 'p' && sel.item.especial) return popup({ mensagem: 'As pastas do sistema não mudam de nome.' })
    const nome = await pedirTextoPopup({
        titulo: sel.tipo === 'p' ? 'Renomear pasta' : 'Renomear arquivo',
        mensagem: 'Novo nome', textoConfirmar: 'Renomear', minimo: 1, maximo: 150, valor: sel.item.nome
    })
    if (!nome || nome === sel.item.nome) return
    try {
        overlayAguarde()
        if (sel.tipo === 'p') await apiFpa('pasta', { id: sel.item.id, nome })
        else await apiFpa('renomear-arquivo', { id: sel.item.id, nome })
        await carregarFpa()
        desenharFpa()
    } catch (err) {
        popup({ mensagem: escFpa(err.message) })
    } finally {
        removerOverlay()
    }
}

async function excluirFpa() {
    const sel = itensSelecionadosFpa()
    if (!sel.length) return
    if (sel.some(i => i.tipo === 'p' && i.item.especial)) return popup({ mensagem: 'As pastas do sistema não podem ser excluídas. Desmarque-as.' })
    const pastas = sel.filter(i => i.tipo === 'p'), arquivos = sel.filter(i => i.tipo === 'a')
    let dentroP = 0, dentroA = 0
    pastas.forEach(p => { const r = contarDentroFpa(p.item.id); dentroP += r.pastas; dentroA += r.arquivos })
    const partes = [
        pastas.length && `${pastas.length} pasta${pastas.length === 1 ? '' : 's'}`,
        arquivos.length && `${arquivos.length} arquivo${arquivos.length === 1 ? '' : 's'}`
    ].filter(Boolean).join(' e ')
    const dentro = dentroP || dentroA
        ? `<br><br><b style="color:#b91c1c">Vai junto o que está dentro: ${[dentroP && `${dentroP} pasta(s)`, dentroA && `${dentroA} arquivo(s)`].filter(Boolean).join(' e ')}.</b>`
        : ''
    const nomes = sel.slice(0, 6).map(i => `• ${escFpa(i.item.nome)}`).join('<br>') + (sel.length > 6 ? `<br>… e mais ${sel.length - 6}` : '')
    const ok = await confirmarPopup({ titulo: 'Excluir', mensagem: `Excluir ${partes}?<br><br>${nomes}${dentro}`, textoConfirmar: 'Excluir' })
    if (!ok) return
    try {
        overlayAguarde()
        await apiFpa('excluir', { pastas: pastas.map(p => p.item.id), arquivos: arquivos.map(a => a.item.id) })
        fpa.selecao.clear()
        await carregarFpa()
        desenharFpa()
    } catch (err) {
        popup({ mensagem: escFpa(err.message) })
    } finally {
        removerOverlay()
    }
}

// Mover: escolhe a pasta de destino numa árvore (a raiz só recebe pastas).
function moverFpa() {
    const sel = itensSelecionadosFpa()
    if (!sel.length) return
    if (sel.some(i => i.tipo === 'p' && i.item.especial)) return popup({ mensagem: 'As pastas do sistema ficam onde estão. Desmarque-as.' })
    const soPastas = sel.every(i => i.tipo === 'p')
    const proibidas = new Set()
    const marcarProibidas = id => { proibidas.add(Number(id)); filhasFpa(id).forEach(f => marcarProibidas(f.id)) }
    sel.filter(i => i.tipo === 'p').forEach(i => marcarProibidas(i.item.id))
    const chave = crypto.randomUUID()
    const opcao = (id, nome, nivel, bloqueada) => `
        <label class="fpa-mover-opcao ${bloqueada ? 'bloqueada' : ''}" style="--nivel:${nivel}">
            <input type="radio" name="destino-${chave}" value="${id == null ? 'raiz' : id}" ${bloqueada ? 'disabled' : ''}>
            ${iconePastaFpa(id == null ? null : pastaFpa(id), 18)} <span>${escFpa(nome)}</span>
        </label>`
    const ramo = (pai, nivel) => filhasFpa(pai).filter(p => !p.especial)
        .map(p => opcao(p.id, p.nome, nivel, proibidas.has(Number(p.id))) + ramo(p.id, nivel + 1)).join('')
    const id = popup({
        titulo: `Mover ${sel.length} ${sel.length === 1 ? 'item' : 'itens'} para…`,
        elemento: `<div class="fpa-mover">${opcao(null, 'Fiscal (raiz)', 0, !soPastas)}${ramo(null, 1)}</div>`,
        botoes: [
            { id: `cancelar-${chave}`, texto: 'Cancelar', img: 'cancel' },
            { id: `mover-${chave}`, texto: 'Mover aqui' }
        ]
    })
    document.getElementById(`cancelar-${chave}`)?.addEventListener('click', () => removerPopup(id), { once: true })
    document.getElementById(`mover-${chave}`)?.addEventListener('click', async () => {
        const v = document.querySelector(`input[name="destino-${chave}"]:checked`)?.value
        if (!v) return
        removerPopup(id)
        await executarMoverFpa(sel, v === 'raiz' ? null : Number(v))
    })
}

async function executarMoverFpa(sel, destino) {
    try {
        overlayAguarde()
        await apiFpa('mover', {
            pastas: sel.filter(i => i.tipo === 'p').map(i => i.item.id),
            arquivos: sel.filter(i => i.tipo === 'a').map(i => i.item.id),
            destino
        })
        fpa.selecao.clear()
        await carregarFpa()
        desenharFpa()
    } catch (err) {
        popup({ mensagem: escFpa(err.message) })
    } finally {
        removerOverlay()
    }
}

async function baixarSelecaoFpa() {
    let sel = itensSelecionadosFpa()
    if (!sel.length && fpa.atual != null) sel = [{ tipo: 'p', item: pastaFpa(fpa.atual) }]
    if (sel.some(i => i.tipo === 'p' && i.item.especial))
        return popup({ mensagem: 'As pastas do sistema se baixam por dentro delas (marque as notas e use Baixar XML ou Excel).' })
    if (!sel.length) return
    // Um arquivo só: baixa direto, sem ZIP.
    if (sel.length === 1 && sel[0].tipo === 'a') return baixarArquivoUnicoFpa(sel[0].item)
    try {
        overlayAguarde()
        await baixarBlobFpa(`${api}/fiscal-pastas/zip`, {
            pastas: sel.filter(i => i.tipo === 'p').map(i => i.item.id),
            arquivos: sel.filter(i => i.tipo === 'a').map(i => i.item.id)
        }, 'fiscal.zip')
    } catch (err) {
        popup({ mensagem: escFpa(err.message) })
    } finally {
        removerOverlay()
    }
}

async function enviarArquivosFpa(arquivos, pastaId = fpa.atual) {
    const lista = [...(arquivos || [])]
    if (!lista.length) return
    if (!fpa.pode.arquivos) return popup({ mensagem: 'Sem permissão para enviar arquivos.' })
    const pasta = pastaFpa(pastaId)
    if (!pasta || pasta.especial) return popup({ mensagem: 'Abra uma pasta (de empresa ou imposto) para colocar os arquivos.' })
    try {
        overlayAguarde()
        // Em lotes de até 40 (limite do /upload).
        const enviados = []
        for (let i = 0; i < lista.length; i += 40) {
            const parte = await importarAnexos({ input: { files: lista.slice(i, i + 40) } })
            if (!Array.isArray(parte)) throw new Error('Falha no envio dos arquivos.')
            enviados.push(...parte)
        }
        await apiFpa('arquivos', { pasta_id: pasta.id, arquivos: enviados.map(a => ({ nome: a.nome, link: a.link })) })
        await carregarFpa()
        desenharFpa()
        popup({ mensagem: `${enviados.length} arquivo${enviados.length === 1 ? '' : 's'} em <b>${escFpa(pasta.nome)}</b>.` })
    } catch (err) {
        popup({ mensagem: escFpa(err.message) })
    } finally {
        removerOverlay()
    }
}

// Arrastar: arquivos do computador entram na pasta aberta (ou na pasta onde forem soltos);
// itens da tela soltos numa pasta (cartão, árvore ou caminho) são movidos para ela.
function ligarArrastarArquivosFpa() {
    const raiz = document.querySelector('.fpa-tela')
    if (!raiz || raiz.dataset.arrastar) return
    raiz.dataset.arrastar = '1'
    let arrastando = null

    raiz.addEventListener('dragstart', e => {
        const el = e.target.closest?.('[data-fpa-item][draggable="true"]')
        if (!el) return
        const chave = el.dataset.fpaItem
        if (!fpa.selecao.has(chave)) { fpa.selecao.clear(); fpa.selecao.add(chave); redesenharSelecaoFpa() }
        arrastando = itensSelecionadosFpa()
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', chave)
    })
    raiz.addEventListener('dragend', () => {
        arrastando = null
        raiz.querySelectorAll('.fpa-alvo').forEach(x => x.classList.remove('fpa-alvo'))
    })
    const destinoDe = e => {
        const el = e.target.closest?.('[data-fpa-destino]')
        if (el && el.dataset.fpaDestino !== '') return { el, id: el.dataset.fpaDestino === 'raiz' ? null : Number(el.dataset.fpaDestino) }
        const area = e.target.closest?.('[data-fpa-conteudo]')
        if (area && !fpa.especial) return { el: area, id: fpa.atual }
        return null
    }
    const vemDoComputador = e => [...(e.dataTransfer?.types || [])].includes('Files')
    raiz.addEventListener('dragover', e => {
        const d = destinoDe(e)
        if (!d) return
        const ok = vemDoComputador(e)
            ? fpa.pode.arquivos && d.id != null
            : arrastando && (d.id != null || arrastando.every(i => i.tipo === 'p')) && !arrastando.some(i => i.tipo === 'p' && Number(i.item.id) === d.id)
        if (!ok) return
        e.preventDefault()
        raiz.querySelectorAll('.fpa-alvo').forEach(x => x !== d.el && x.classList.remove('fpa-alvo'))
        d.el.classList.add('fpa-alvo')
    })
    raiz.addEventListener('dragleave', e => {
        const el = e.target.closest?.('.fpa-alvo')
        if (el && !el.contains(e.relatedTarget)) el.classList.remove('fpa-alvo')
    })
    raiz.addEventListener('drop', e => {
        const d = destinoDe(e)
        raiz.querySelectorAll('.fpa-alvo').forEach(x => x.classList.remove('fpa-alvo'))
        if (!d) return
        e.preventDefault()
        if (vemDoComputador(e)) return enviarArquivosFpa(e.dataTransfer.files, d.id)
        if (arrastando?.length) {
            const itens = arrastando
            arrastando = null
            const jaLa = itens.every(i => (i.tipo === 'p' ? i.item.pai_id : i.item.pasta_id) == d.id)
            if (!jaLa) executarMoverFpa(itens, d.id)
        }
    })
}

// ---------------------------------------------------------------- guia → fatura a pagar (04/12/2026, pedido da Lívia)
// Marcar um PDF (ou foto) de boleto/guia mostra "Lançar fatura a pagar" na barra: abre a fatura nova com o código lido
// do arquivo (valor, vencimento, linha digitável, favorecido), a empresa da pasta, a categoria do imposto (nome do
// arquivo ou da pasta) e o arquivo já anexado. A ligação fatura ↔ arquivo é o próprio anexo (mesmo link do /uploads):
// o servidor devolve no listar as faturas não excluídas com o arquivo, e o selo mostra a situação delas.

const ehGuiaFpa = a => ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(extensaoFpa(a?.nome))
const textoSituacaoFpa = f => (typeof SITUACOES_FIN !== 'undefined' && SITUACOES_FIN[f.situacao]?.texto) || f.situacao || ''

function seloFaturaFpa(a) {
    const lista = a?.faturas || []
    if (!lista.length) return ''
    const f = lista[0]
    const cor = (typeof SITUACOES_FIN !== 'undefined' && SITUACOES_FIN[f.situacao]?.cor) || '#64748b'
    const titulo = lista.map(x => `Fatura a ${x.tipo === 'RECEBER' ? 'receber' : 'pagar'} #${x.id} · ${x.app} · ${x.participante_nome || 'sem favorecido'} · vence ${dataFpa(x.vencimento)} · R$ ${Number(x.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · ${textoSituacaoFpa(x)}`).join('\n')
    const abre = fpa.pode.faturas ? `onclick="event.stopPropagation(); abrirFaturaFpa(${f.id}, '${f.tipo === 'RECEBER' ? 'RECEBER' : 'PAGAR'}')" ondblclick="event.stopPropagation()"` : ''
    return `<span class="fpa-selo-fatura ${fpa.pode.faturas ? 'clicavel' : ''}" style="--cor:${cor}" title="${escFpa(titulo)}${fpa.pode.faturas ? '\nClique para abrir' : ''}" ${abre}>
        Fatura · ${escFpa(textoSituacaoFpa(f))}${lista.length > 1 ? ` +${lista.length - 1}` : ''}</span>`
}

// Código de barras dos PDFs da pasta aberta, lido aqui no navegador (sem segurar a tela) e gravado no servidor: assim a
// linha mostra também a fatura lançada por fora com a mesma guia. Cada arquivo é lido uma vez (codigo_lido_em).
const tentadosCodigoFpa = new Set()
let lendoCodigosFpa = false
async function lerCodigosFpa() {
    if (lendoCodigosFpa || fpa.especial || typeof codigoDoArquivoFin !== 'function') return
    const fila = itensVisiveisFpa()
        .filter(i => i.tipo === 'a' && extensaoFpa(i.item.nome) === 'pdf' && !i.item.codigo_lido_em && !tentadosCodigoFpa.has(i.item.id))
        .map(i => i.item).slice(0, 10)
    if (!fila.length) return
    lendoCodigosFpa = true
    const lidos = []
    try {
        const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
        for (const a of fila) {
            tentadosCodigoFpa.add(a.id)
            try {
                const r = await fetch(`${api}/uploads/${encodeURIComponent(a.link)}`, { headers: { Authorization: `Bearer ${token}` } })
                if (!r.ok) continue
                const codigo = await codigoDoArquivoFin(await r.blob(), a.nome)
                const l = codigo ? interpretarCodigoFin(codigo) : null
                // Só boleto/guia (o que vai para Faturas a Pagar); Pix e chave de nota ficam como "sem código".
                lidos.push({ id: a.id, codigo_barras: l && !l.erro && l.linha ? l.linha : null })
            } catch { }
        }
        if (!lidos.length) return
        await apiFpa('codigos', { itens: lidos })
        lidos.forEach(x => { const a = fpa.arquivos.find(y => y.id === x.id); if (a) Object.assign(a, { codigo_barras: x.codigo_barras, codigo_lido_em: new Date().toISOString() }) })
        // Achou código: recarrega para trazer a fatura que tiver a mesma guia (mantém o que está marcado).
        if (lidos.some(x => x.codigo_barras) && document.querySelector('.fpa-tela')) {
            await carregarFpa()
            desenharConteudoFpa()
            redesenharSelecaoFpa()
        }
    } catch (err) {
        console.warn('[Fiscal] leitura dos códigos', err)
    } finally {
        lendoCodigosFpa = false
    }
}

function abrirFaturaFpa(id, tipo = 'PAGAR') {
    if (typeof formularioFaturaFin !== 'function') return
    formularioFaturaFin(tipo, String(id))
}

async function lancarFaturaFpa(id) {
    const a = fpa.arquivos.find(x => String(x.id) === String(id))
    if (!a) return
    if (a.faturas?.length) {
        const ok = await confirmarPopup({
            titulo: 'Guia já lançada',
            mensagem: `Este arquivo já está anexado ${a.faturas.length === 1 ? 'numa fatura' : `em ${a.faturas.length} faturas`} (${a.faturas.map(f => `#${f.id} · ${escFpa(textoSituacaoFpa(f))}`).join(', ')}).<br><br>Lançar outra assim mesmo?`,
            textoConfirmar: 'Lançar outra'
        })
        if (!ok) return
    }
    let codigo = null, sug = null, falhaLeitura = ''
    try {
        overlayAguarde()
        const { token } = JSON.parse(localStorage.getItem('acesso') || 'null') || {}
        const r = await fetch(`${api}/uploads/${encodeURIComponent(a.link)}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!r.ok) throw new Error('O arquivo não está mais no servidor.')
        const blob = await r.blob()
        try {
            codigo = await codigoDoArquivoFin(blob, a.nome)
        } catch (err) {
            falhaLeitura = err?.message || String(err)
        }
        const lido = codigo ? interpretarCodigoFin(codigo) : null
        sug = await apiFpa('sugestao-fatura', { arquivo_id: a.id, codigo_barras: lido?.linha || '' })
    } catch (err) {
        removerOverlay()
        return popup({ mensagem: escFpa(err.message) })
    }
    removerOverlay()

    await formularioFaturaFin('PAGAR')
    const form = document.querySelector('[data-form-fatura]')
    if (!form || form.dataset.id) return

    // Empresa da pasta (troca também as contas correntes da lista).
    const empresa = form.querySelector('[name="app"]')
    if (sug.app && empresa && [...empresa.options].some(o => o.value === sug.app) && empresa.value !== sug.app) {
        empresa.value = sug.app
        trocarEmpresaFormFin(empresa)
    }
    // O arquivo da pasta vira anexo (o mesmo link: é o que liga a fatura à linha do Fiscal).
    anexosFormFin.push({ nome: a.nome, link: a.link })
    desenharAnexosFin()
    if (sug.categoria) {
        const linhas = form.querySelector('[data-linhas-categorias]')
        if (linhas) {
            linhas.innerHTML = linhaCategoriaFin({ categoria_id: sug.categoria.id, percentual: 100 }, 'PAGAR')
            somarCategoriasFin()
        }
    }
    const obs = form.querySelector('[name="observacao"]')
    if (obs && !obs.value.trim()) obs.value = `Guia do Fiscal: ${sug.caminho}`
    // Valor, vencimento, forma, linha digitável e favorecido pelo código (mesmo caminho do botão Arquivo do leitor).
    if (codigo) await lerCodigoFin(codigo, 'arquivo')
    if (sug.favorecido && !form.querySelector('[name="participante_nome"]')?.value.trim())
        await aplicarCamposLeituraFin([{
            nome: 'favorecido', rotulo: termoFin('favorecido', 'PAGAR'),
            valor: { id: sug.favorecido.id || '', nome: sug.favorecido.nome, documento: sug.favorecido.documento || '' }
        }])

    const pontos = [
        `Arquivo <b>${escFpa(a.nome)}</b> anexado`,
        sug.app ? `empresa <b>${escFpa(sug.app)}</b> pela pasta` : '',
        sug.categoria ? `categoria <b>${escFpa(sug.categoria.nome)}</b> (${escFpa(sug.categoria.por)})` : 'categoria não identificada: escolha na aba <b>Categorias</b>',
        sug.favorecido ? `favorecido sugerido pela ${escFpa(sug.favorecido.por)}` : '',
        codigo ? '' : `<b>código do boleto não encontrado no arquivo</b>${falhaLeitura ? ` (${escFpa(falhaLeitura)})` : ''}: preencha valor e vencimento`
    ].filter(Boolean)
    form.querySelector('.fin-form-topo')?.insertAdjacentHTML('afterend',
        `<div class="fis-info">Lançamento pela guia do Fiscal: ${pontos.join('; ')}. Confira e salve.</div>`)
}

// ---------------------------------------------------------------- ícones e formatos

function iconePastaFpa(p, tamanho = 20) {
    const cores = p?.especial ? ['#2f7d4f', '#3f9a63'] : ['#e0a526', '#f2c14e']
    const marca = !p?.especial ? '' : p.especial === 'VALORES_RECEBIDOS'
        ? '<text x="24" y="31" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" font-family="Arial">R$</text>'
        : '<text x="24" y="31" text-anchor="middle" font-size="10" font-weight="700" fill="#fff" font-family="Arial">XML</text>'
    return `<svg class="fpa-icone-pasta" width="${tamanho}" height="${tamanho}" viewBox="0 0 48 48" aria-hidden="true">
        <path d="M4 12a3 3 0 0 1 3-3h11l4 4h19a3 3 0 0 1 3 3v3H4z" fill="${cores[0]}"/>
        <path d="M4 17h40v21a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="${cores[1]}"/>${marca}</svg>`
}

const extensaoFpa = nome => (String(nome || '').match(/\.([a-z0-9]{1,6})$/i)?.[1] || '').toLowerCase()

function iconeArquivoFpa(nome, tamanho = 20) {
    const ext = extensaoFpa(nome)
    const cor = ext === 'xml' ? '#e07b00' : typeof corTipoAnexo === 'function' ? corTipoAnexo(ext) : '#6b7a72'
    const rotulo = (ext || 'arq').slice(0, 4).toUpperCase()
    return `<svg class="fpa-icone-arquivo" width="${tamanho}" height="${tamanho}" viewBox="0 0 40 48" aria-hidden="true">
        <path d="M5 2h21l10 10v32a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#fff" stroke="${cor}" stroke-width="2"/>
        <path d="M26 2v10h10" fill="none" stroke="${cor}" stroke-width="2" stroke-linejoin="round"/>
        <rect x="1" y="26" width="30" height="13" rx="2" fill="${cor}"/>
        <text x="16" y="35.5" text-anchor="middle" font-size="9" font-weight="700" fill="#fff" font-family="Arial">${escFpa(rotulo)}</text></svg>`
}

function iconeModoFpa(modo) {
    return modo === 'grade'
        ? '<svg class="fpa-icone-modo" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>'
        : '<svg class="fpa-icone-modo" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="3" rx="1"/><rect x="3" y="10.5" width="18" height="3" rx="1"/><rect x="3" y="17" width="18" height="3" rx="1"/></svg>'
}

function tamanhoFpa(b) {
    const n = Number(b)
    if (!n) return ''
    if (n < 1024) return `${n} B`
    if (n < 1024 * 1024) return `${(n / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} KB`
    return `${(n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
}
const dataHoraFpa = v => v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
const dataFpa = v => v ? new Date(`${String(v).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : ''
const docFpa = v => typeof docFormatadoFis === 'function' ? docFormatadoFis(v) : (v || '')

// ================================================================ PASTAS DO SISTEMA (tabelas)
// Uma tabela por vez (controles.fpaTabela), no molde das Notas recebidas: caixinhas, aviso "selecionar todos
// deste filtro", total no pé, paginação no rodapé e filtros no cabeçalho (cabecalhoAvancadoTabela).

const POR_PAGINA_FPA = 50
const selecaoTabFpa = new Map()   // id -> valor
let somaFiltroFpa = null, assinaturaSomaFpa = null

const SITUACOES_FPA = {
    XML_RECEBIDAS: [['COMPLETA', 'Com XML'], ['CANCELADA', 'Canceladas'], ['', 'Todas']],
    XML_EMITIDAS: [['AUTORIZADA', 'Autorizadas'], ['CANCELADA', 'Canceladas'], ['', 'Todas']]
}

function configEspecialFpa() {
    const e = fpa.especial
    if (!e) return null
    const empresa = e.app ? { app: { op: '=', value: e.app } } : {}
    const situacao = e.situacao ? { status: { op: '=', value: e.situacao } } : {}
    if (e.tipo === 'XML_RECEBIDAS') return {
        titulo: 'XML das notas recebidas', base: 'vw_fiscal_documentos', unidade: ['nota', 'notas', 'todas as'], valor: 'valor_total', lote: true,
        ordenar: [{ path: 'emissao', direcao: 'desc' }],
        filtrosFixos: { direcao: { op: '=', value: 'entrada' }, ...empresa, ...situacao },
        colunas: {
            '': {},
            'Emissão': { chave: 'dia', tipoPesquisa: 'data' },
            'Empresa': { chave: 'app', tipoPesquisa: 'select' },
            'Nº': { chave: 'numero', tipoPesquisa: 'nota' },
            'Série': { chave: 'serie' },
            'Fornecedor': { chave: 'participante_nome' },
            'CPF/CNPJ': { chave: 'participante_documento' },
            'UF': { chave: 'participante_uf', tipoPesquisa: 'select' },
            'Valor': { chave: 'valor_total', tipoPesquisa: 'valor' },
            'CFOP': { chave: 'cfops' },
            'Situação': { chave: 'status', tipoPesquisa: 'select' },
            'Chave': { chave: 'chave' },
            'Arquivos': {}
        }
    }
    if (e.tipo === 'XML_EMITIDAS') return {
        titulo: 'XML das notas de saída', base: 'vw_fiscal_emitidas', unidade: ['nota', 'notas', 'todas as'], valor: 'valor_total', lote: true,
        ordenar: [{ path: 'criado_em', direcao: 'desc' }],
        filtrosFixos: { ...(e.modelo ? { modelo: { op: '=', value: e.modelo } } : {}), ...empresa, ...situacao },
        colunas: {
            '': {},
            'Data': { chave: 'dia', tipoPesquisa: 'data' },
            'Empresa': { chave: 'app', tipoPesquisa: 'select' },
            'Modelo': { chave: 'modelo', tipoPesquisa: 'select' },
            'Nº': { chave: 'numero', tipoPesquisa: 'nota' },
            'Série': { chave: 'serie' },
            'Destinatário / Tomador': { chave: 'participante_nome' },
            'CPF/CNPJ': { chave: 'participante_documento' },
            'Operação': { chave: 'natureza_operacao' },
            'Valor': { chave: 'valor_total', tipoPesquisa: 'valor' },
            'Situação': { chave: 'status', tipoPesquisa: 'select' },
            'Origem': { chave: 'fonte', tipoPesquisa: 'select' },
            'Arquivos': {}
        }
    }
    if (e.tipo === 'VALORES_RECEBIDOS') return {
        titulo: 'Valores recebidos', base: 'vw_fiscal_recebimentos', unidade: ['recebimento', 'recebimentos', 'todos os'], valor: 'total', lote: false,
        ordenar: [{ path: 'data', direcao: 'desc' }],
        filtrosFixos: { ...empresa },
        colunas: {
            '': {},
            'Recebido em': { chave: 'dia', tipoPesquisa: 'data' },
            'Empresa': { chave: 'app', tipoPesquisa: 'select' },
            'Cliente': { chave: 'participante_nome' },
            'CPF/CNPJ': { chave: 'participante_documento' },
            'Nota fiscal': { chave: 'nota_fiscal', tipoPesquisa: 'nota' },
            'Parcela': { chave: 'parcela_texto' },
            'Categoria': { chave: 'categoria', tipoPesquisa: 'select' },
            'Conta': { chave: 'conta', tipoPesquisa: 'select' },
            'Forma': { chave: 'forma', tipoPesquisa: 'select' },
            'Valor': { chave: 'valor', tipoPesquisa: 'valor' },
            'Juros/multa': { chave: 'juros_multa', tipoPesquisa: 'valor' },
            'Desconto': { chave: 'desconto', tipoPesquisa: 'valor' },
            'Total recebido': { chave: 'total', tipoPesquisa: 'valor' }
        }
    }
    return null
}

// Seletores do topo (empresa, situação, modelo): mesmo toggle das outras telas do layout financeiro.
function filtrosEspecialFpa() {
    const e = fpa.especial
    if (!e) return ''
    if (e.situacao == null && SITUACOES_FPA[e.tipo]) e.situacao = SITUACOES_FPA[e.tipo][0][0]
    const grupo = (rotulo, opcoes, atual, funcao) => `
        <div class="fluxo-chave-empresa" role="group" aria-label="${rotulo}">
            ${opcoes.map(([v, nome]) => `<button type="button" class="${atual === v ? 'ativo' : ''}" aria-pressed="${atual === v}" onclick="${funcao}('${v}')">${nome}</button>`).join('')}
        </div>`
    return [
        e.tipo === 'XML_EMITIDAS' ? grupo('Modelo', [['', 'Todas'], ['NFE', 'NF-e (venda)'], ['NFSE', 'NFS-e (serviço)']], e.modelo, 'trocarModeloFpa') : '',
        SITUACOES_FPA[e.tipo] ? grupo('Situação', SITUACOES_FPA[e.tipo], e.situacao, 'trocarSituacaoFpa') : '',
        grupo('Empresa', [['', 'Todas'], ...EMPRESAS_FPA.map(a => [a, a])], e.app, 'trocarEmpresaFpa')
    ].join('')
}

function trocarEmpresaFpa(app) { if (fpa.especial) { fpa.especial.app = app; recarregarEspecialFpa() } }
function trocarSituacaoFpa(s) { if (fpa.especial) { fpa.especial.situacao = s; recarregarEspecialFpa() } }
function trocarModeloFpa(m) { if (fpa.especial) { fpa.especial.modelo = m; recarregarEspecialFpa() } }
function recarregarEspecialFpa() {
    desenharCaminhoFpa()
    abrirTabelaEspecialFpa()
}

function barraEspecialFpa() {
    const cfg = configEspecialFpa()
    if (!cfg) return ''
    return [
        cfg.lote ? `<button type="button" onclick="baixarLoteFpa('xml')" title="ZIP só com os XMLs das notas marcadas (rápido)">${iconeFin('baixar')} Baixar XML</button>` : '',
        cfg.lote ? `<button type="button" onclick="baixarLoteFpa('ambos')" title="ZIP com o XML e o PDF (DANFE/DANFSe) das notas marcadas">${iconeFin('danfe')} XML + PDF</button>` : '',
        `<button type="button" onclick="baixarExcelFpa()" title="Com linhas marcadas, só as marcadas; sem marcação, tudo o que está no filtro">${iconeFin('excel')} Excel</button>`
    ].join('')
}

async function abrirTabelaEspecialFpa() {
    const area = document.querySelector('[data-fpa-conteudo]')
    const cfg = configEspecialFpa()
    if (!area || !cfg) return
    selecaoTabFpa.clear()
    somaFiltroFpa = null
    assinaturaSomaFpa = null
    delete controles.fpaTabela
    area.innerHTML = '<div class="fpa-tabela" data-fpa-tabela></div>'
    const alvo = area.querySelector('[data-fpa-tabela]')
    try {
        alvo.innerHTML = await modTab({
            base: cfg.base,
            pag: 'fpaTabela',
            body: 'bodyFpaTabela',
            criarLinha: 'criarLinhaFpa',
            caber: true,
            limite: POR_PAGINA_FPA,
            funcaoAdicional: ['aposCarregarFpa'],
            filtrosFixos: cfg.filtrosFixos,
            ordenar: cfg.ordenar,
            colunas: cfg.colunas
        })
        alvo.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-fpa></div>')
        alvo.querySelector('.modtab')?.insertAdjacentHTML('afterbegin', '<div class="fin-aviso-selecao" data-aviso-fpa hidden></div>')
        await paginacao('fpaTabela')
    } catch (err) {
        console.error(err)
        alvo.innerHTML = `<div class="fpa-vazio">Não foi possível abrir: ${escFpa(err.message)}</div>`
    }
}

function criarLinhaFpa(d) {
    const tipo = fpa.especial?.tipo
    const cfg = configEspecialFpa()
    const id = escFpa(d.id)
    const valor = Number(d[cfg?.valor]) || 0
    const marcar = `<td class="fin-col-marcar"><input type="checkbox" class="fin-marcar" data-marcar-fpa value="${id}" data-valor="${valor}" ${selecaoTabFpa.has(String(d.id)) ? 'checked' : ''}
        onclick="event.stopPropagation(); marcarLinhaFpa(this)" ondblclick="event.stopPropagation()" aria-label="Marcar"></td>`
    const nome = v => `<td class="fin-obs fin-nome" title="${escFpa(v || '')}"><span class="fin-obs-txt">${escFpa(v || '')}</span></td>`
    const etiqueta = s => typeof etiquetaFis === 'function' && typeof STATUS_FISCAL !== 'undefined' ? etiquetaFis(STATUS_FISCAL, s) : escFpa(s || '')
    const dinheiroOuVazio = v => v != null && Number(v) ? dinheiro(v) : ''
    if (tipo === 'VALORES_RECEBIDOS') return `
        <tr class="fin-linha" onclick="alternarLinhaFpa(this)">
            ${marcar}
            <td class="fin-centro">${dataFpa(d.dia)}</td>
            <td class="fin-centro">${escFpa(d.app)}</td>
            ${nome(d.participante_nome)}
            <td class="fin-centro fin-doc">${docFpa(d.participante_documento)}</td>
            <td class="fin-centro">${escFpa(d.nota_fiscal || '')}${d.nota_modelo ? ` <small class="fpa-cinza">${escFpa(d.nota_modelo)}</small>` : ''}</td>
            <td class="fin-centro">${escFpa(d.parcela_texto || '')}</td>
            ${nome(d.categoria)}
            ${nome(d.conta)}
            <td class="fin-centro">${escFpa(d.forma || '')}</td>
            <td class="fis-num">${dinheiroOuVazio(d.valor)}</td>
            <td class="fis-num">${dinheiroOuVazio(d.juros_multa)}</td>
            <td class="fis-num">${dinheiroOuVazio(d.desconto)}</td>
            <td class="fis-num"><b>${dinheiro(d.total || 0)}</b></td>
        </tr>`
    // Notas: duplo clique abre o PDF; ícones de PDF e XML na última coluna.
    const omie = d.fonte === 'OMIE'
    const rota = omie ? 'omie/arquivo' : 'arquivo'
    const arquivos = `<td class="fin-centro fpa-arquivos-nota">
        <button type="button" onclick="event.stopPropagation(); baixarArquivoFiscal('${id}', 'pdf', '${rota}')" title="Abrir o PDF (DANFE/DANFSe)">PDF</button>
        <button type="button" onclick="event.stopPropagation(); baixarArquivoFiscal('${id}', 'xml', '${rota}')" title="Baixar o XML">XML</button></td>`
    const abrir = `ondblclick="baixarArquivoFiscal('${id}', 'pdf', '${rota}')" title="Duplo clique abre o PDF da nota"`
    if (tipo === 'XML_RECEBIDAS') return `
        <tr class="fin-linha" onclick="alternarLinhaFpa(this)" ${abrir}>
            ${marcar}
            <td class="fin-centro">${dataFpa(d.dia || d.emissao)}</td>
            <td class="fin-centro">${escFpa(d.app)}</td>
            <td class="fin-centro fin-doc">${escFpa(d.numero || '')}</td>
            <td class="fin-centro">${escFpa(d.serie || '')}</td>
            ${nome(d.participante_nome)}
            <td class="fin-centro fin-doc">${docFpa(d.participante_documento)}</td>
            <td class="fin-centro">${escFpa(d.participante_uf || '')}</td>
            <td class="fis-num">${d.valor_total != null ? dinheiro(d.valor_total) : ''}</td>
            <td class="fin-centro">${escFpa(d.cfops || '')}</td>
            <td>${etiqueta(d.status)}</td>
            <td class="fin-obs fpa-chave" title="${escFpa(d.chave || '')}"><span class="fin-obs-txt">${escFpa(d.chave || '')}</span></td>
            ${arquivos}
        </tr>`
    return `
        <tr class="fin-linha" onclick="alternarLinhaFpa(this)" ${abrir}>
            ${marcar}
            <td class="fin-centro">${dataFpa(d.dia || d.emissao || d.criado_em)}</td>
            <td class="fin-centro">${escFpa(d.app)}</td>
            <td class="fin-centro">${d.modelo === 'NFSE' ? 'NFS-e' : 'NF-e'}</td>
            <td class="fin-centro fin-doc">${escFpa(d.numero || '')}</td>
            <td class="fin-centro">${escFpa(d.serie || '')}</td>
            ${nome(d.participante_nome)}
            <td class="fin-centro fin-doc">${docFpa(d.participante_documento)}</td>
            ${nome(d.natureza_operacao)}
            <td class="fis-num">${d.valor_total != null ? dinheiro(d.valor_total) : ''}</td>
            <td>${etiqueta(d.status)}</td>
            <td class="fin-centro">${omie ? 'Omie' : 'GCS'}</td>
            ${arquivos}
        </tr>`
}

// Clique na linha marca/desmarca (mais fácil que acertar a caixinha).
function alternarLinhaFpa(tr) {
    if (window.getSelection?.().toString()) return
    const caixa = tr.querySelector('[data-marcar-fpa]')
    if (!caixa) return
    caixa.checked = !caixa.checked
    marcarLinhaFpa(caixa)
}

async function aposCarregarFpa() {
    const tabela = document.getElementById('bodyFpaTabela')?.closest('table')
    const cfg = configEspecialFpa()
    if (!tabela || !cfg) return
    const th = tabela.querySelector('thead tr:first-child th:first-child')
    if (th && !th.querySelector('[data-marcar-todas-fpa]'))
        th.innerHTML = '<input type="checkbox" class="fin-marcar" data-marcar-todas-fpa title="Marcar todas desta página" onclick="event.stopPropagation(); marcarTodasFpa(this)">'
    // Colunas sem pesquisa (caixinha, arquivos): sem o ícone de "não pesquisa".
    tabela.querySelectorAll('thead tr:nth-child(2) th').forEach(f => { if (f.querySelector('img[onclick="campoBloq()"]')) f.innerHTML = '' })
    if (!tabela.tFoot) {
        const chaves = Object.values(controles.fpaTabela?.colunas || {}).map(c => c.chave || '')
        const linha = tabela.createTFoot().insertRow()
        linha.className = 'fin-totais'
        chaves.forEach(chave => {
            const td = linha.insertCell()
            if (chave === cfg.valor) { td.dataset.totalFpa = 'S'; td.className = 'fis-num' }
        })
        const enchimento = document.createElement('tbody')
        enchimento.className = 'fin-enchimento'
        enchimento.innerHTML = `<tr><td colspan="${chaves.length}"></td></tr>`
        tabela.insertBefore(enchimento, tabela.tFoot)
    }
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('fpaTabela', { prefKey: `fiscal_pastas_${fpa.especial?.tipo || ''}`.toLowerCase() })
    desenharSelecaoFpa()
    desenharRodapeFpa()
    await somarFiltroFpa()
}

async function somarFiltroFpa() {
    const ctrl = controles.fpaTabela
    const cfg = configEspecialFpa()
    if (!ctrl || !cfg) return
    const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos)
    const assinatura = cfg.base + JSON.stringify(filtros)
    if (assinatura === assinaturaSomaFpa) return escreverTotalFpa()
    assinaturaSomaFpa = assinatura
    let soma = null
    try { soma = Number((await contarPorCampo({ base: cfg.base, path: cfg.valor, modo: 'soma', filtros }))?.total || 0) } catch { }
    if (assinatura !== assinaturaSomaFpa) return
    somaFiltroFpa = soma
    escreverTotalFpa()
}

function escreverTotalFpa() {
    const td = document.querySelector('[data-total-fpa]')
    if (!td) return
    const n = selecaoTabFpa.size
    if (n) {
        const soma = [...selecaoTabFpa.values()].reduce((s, v) => s + (Number(v) || 0), 0)
        td.title = `Soma das ${n} linha(s) marcada(s). Desmarque todas para ver o total do filtro.`
        td.innerHTML = `<small class="fin-total-rotulo">${n} marcada${n === 1 ? '' : 's'}</small> <span class="fin-sigma">Σ</span> ${dinheiro(Math.round(soma * 100) / 100)}`
        td.classList.add('fin-total-selecao')
    } else {
        td.title = 'Total de tudo o que está no filtro'
        td.innerHTML = `<span class="fin-sigma">Σ</span> ${somaFiltroFpa == null ? '—' : dinheiro(somaFiltroFpa)}`
        td.classList.remove('fin-total-selecao')
    }
}

function marcarLinhaFpa(caixa) {
    if (caixa.checked) selecaoTabFpa.set(caixa.value, Number(caixa.dataset.valor) || 0)
    else selecaoTabFpa.delete(caixa.value)
    caixa.closest('tr')?.classList.toggle('fin-marcada', caixa.checked)
    desenharSelecaoFpa()
}

function marcarTodasFpa(caixa) {
    document.querySelectorAll('#bodyFpaTabela [data-marcar-fpa]').forEach(c => {
        c.checked = caixa.checked
        if (caixa.checked) selecaoTabFpa.set(c.value, Number(c.dataset.valor) || 0)
        else selecaoTabFpa.delete(c.value)
    })
    desenharSelecaoFpa()
}

function limparSelecaoTabFpa() {
    selecaoTabFpa.clear()
    document.querySelectorAll('#bodyFpaTabela [data-marcar-fpa]').forEach(c => { c.checked = false })
    desenharSelecaoFpa()
}

async function selecionarTodasFiltroFpa() {
    const ctrl = controles.fpaTabela
    const cfg = configEspecialFpa()
    if (!ctrl || !cfg) return
    overlayAguarde()
    try {
        const filtros = combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: cfg.base, filtros, pagina, limite: 2000 })
            ;(r?.resultados || []).forEach(d => selecaoTabFpa.set(String(d.id), Number(d[cfg.valor]) || 0))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        document.querySelectorAll('#bodyFpaTabela [data-marcar-fpa]').forEach(c => { c.checked = selecaoTabFpa.has(c.value) })
        desenharSelecaoFpa()
    } catch (err) {
        popup({ mensagem: `Falha ao marcar o filtro: ${escFpa(err.message)}` })
    } finally {
        removerOverlay()
    }
}

function desenharSelecaoFpa() {
    const cfg = configEspecialFpa()
    const pagina = [...document.querySelectorAll('#bodyFpaTabela [data-marcar-fpa]')]
    pagina.forEach(c => c.closest('tr')?.classList.toggle('fin-marcada', c.checked))
    const marcadas = pagina.filter(c => c.checked).length
    const paginaToda = pagina.length > 0 && marcadas === pagina.length
    const todas = document.querySelector('[data-marcar-todas-fpa]')
    if (todas) {
        todas.checked = paginaToda
        todas.indeterminate = marcadas > 0 && marcadas < pagina.length
    }
    const aviso = document.querySelector('[data-aviso-fpa]')
    if (aviso && cfg) {
        const n = selecaoTabFpa.size
        const total = Number(document.getElementById('resultados_fpaTabela')?.textContent) || 0
        const [um, varios, todosOs] = cfg.unidade
        const plural = q => `${q.toLocaleString('pt-BR')} ${q === 1 ? um : varios}`
        const limpar = '<a href="#" onclick="event.preventDefault(); limparSelecaoTabFpa()">limpar a seleção</a>'
        aviso.hidden = !(n && paginaToda)
        aviso.innerHTML = aviso.hidden ? '' : n < total
            ? `Você selecionou ${plural(n)}. Você pode ${limpar} ou <a href="#" onclick="event.preventDefault(); selecionarTodasFiltroFpa()">selecionar ${todosOs} ${plural(total)} deste filtro</a>`
            : `Você selecionou ${n === total ? `${todosOs} ` : ''}${plural(n)}${n === total ? ' deste filtro' : ''}. Você pode ${limpar}`
    }
    escreverTotalFpa()
}

function desenharRodapeFpa() {
    const alvo = document.querySelector('[data-rodape-fpa]')
    const ctrl = controles.fpaTabela
    const cfg = configEspecialFpa()
    if (!alvo || !ctrl || !cfg) return
    const total = Number(document.getElementById('resultados_fpaTabela')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * POR_PAGINA_FPA + 1 : 0
    const fim = Math.min(total, pagina * POR_PAGINA_FPA)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaFpa(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} ${total === 1 ? cfg.unidade[0] : cfg.unidade[1]}</span>${typeof filtrosAtivosRodapeCab === 'function' ? filtrosAtivosRodapeCab(ctrl.pag) : ''}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaFpa(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaFpa(n) {
    const ctrl = controles.fpaTabela
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeFpa()
    ctrl.pagina = pagina
    await paginacao('fpaTabela')
}

// ZIP com XML (e PDF, se pedido) das notas marcadas: rota fiscal/lote (a mesma das Notas emitidas/recebidas).
async function baixarLoteFpa(arquivos) {
    const n = selecaoTabFpa.size
    if (!n) return popup({ titulo: 'Baixar', mensagem: 'Marque as notas nas caixinhas da 1ª coluna.<br><small>Para pegar todas de um filtro (um mês, por exemplo), marque a página toda e clique em "selecionar todos deste filtro".</small>' })
    if (arquivos !== 'xml' && n > 1000) return popup({ titulo: 'Baixar', mensagem: 'Com PDF são até 1.000 notas por vez. Para mais, baixe só os XMLs ou divida o filtro.' })
    try {
        overlayAguarde()
        await baixarBlobFpa(`${api}/fiscal/lote`, { ids: [...selecaoTabFpa.keys()], arquivos }, 'notas.zip')
    } catch (err) {
        popup({ mensagem: escFpa(err.message) })
    } finally {
        removerOverlay()
    }
}

async function baixarExcelFpa() {
    const ctrl = controles.fpaTabela
    const cfg = configEspecialFpa()
    if (!ctrl || !cfg) return
    overlayAguarde()
    try {
        const marcadas = [...selecaoTabFpa.keys()]
        const filtros = marcadas.length
            ? { ...(ctrl.filtrosFixos || {}), id: { modo: 'OR', regras: marcadas.map(id => ({ op: '=', value: id })) } }
            : combinarFiltros(ctrl.filtros, ctrl.filtrosFixos) || {}
        const linhas = []
        let pagina = 1, paginas = 1
        do {
            const r = await pesquisarDB({ base: cfg.base, filtros, ordenar: ctrl.ordenar || cfg.ordenar, pagina, limite: 2000 })
            linhas.push(...(r?.resultados || []))
            paginas = Number(r?.paginas) || 1
            pagina++
        } while (pagina <= paginas && pagina <= 50)
        const data = v => v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`) : null
        const num = v => v == null || v === '' ? null : Number(v)
        const statusTexto = s => (typeof STATUS_FISCAL !== 'undefined' && STATUS_FISCAL[s]?.texto) || s || ''
        const empresa = fpa.especial.app ? ` · empresa ${fpa.especial.app}` : ''
        const filtrosTexto = marcadas.length
            ? `Linhas marcadas na tela: ${marcadas.length}`
            : `Filtros: ${typeof descreverFiltrosFin === 'function' ? descreverFiltrosFin(ctrl).replace('nenhum (todas as faturas)', 'nenhum') : ''}${empresa}`
        const comuns = {
            XML_RECEBIDAS: [
                { titulo: 'Emissão', largura: 12, tipo: 'data', valor: d => data(d.emissao) },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Nº', largura: 10, centro: true, valor: d => d.numero || '' },
                { titulo: 'Série', largura: 7, centro: true, valor: d => d.serie || '' },
                { titulo: 'Fornecedor', largura: 42, valor: d => d.participante_nome || '' },
                { titulo: 'CPF/CNPJ', largura: 19, valor: d => docFpa(d.participante_documento) },
                { titulo: 'UF', largura: 6, centro: true, valor: d => d.participante_uf || '' },
                { titulo: 'Valor', largura: 15, tipo: 'moeda', soma: true, valor: d => Number(d.valor_total) || 0 },
                { titulo: 'CFOP', largura: 10, centro: true, valor: d => d.cfops || '' },
                ...(typeof colunasImpostosExcelFis === 'function' && typeof IMPOSTOS_NFE_FIS !== 'undefined' ? colunasImpostosExcelFis(IMPOSTOS_NFE_FIS) : []),
                { titulo: 'Situação', largura: 14, valor: d => statusTexto(d.status) },
                { titulo: 'Chave', largura: 48, valor: d => d.chave || '' }
            ],
            XML_EMITIDAS: [
                { titulo: 'Data', largura: 12, tipo: 'data', valor: d => data(d.emissao || d.criado_em) },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Modelo', largura: 9, centro: true, valor: d => d.modelo === 'NFSE' ? 'NFS-e' : 'NF-e' },
                { titulo: 'Nº', largura: 10, centro: true, valor: d => d.numero || '' },
                { titulo: 'Série', largura: 7, centro: true, valor: d => d.serie || '' },
                { titulo: 'Destinatário / Tomador', largura: 42, valor: d => d.participante_nome || '' },
                { titulo: 'CPF/CNPJ', largura: 19, valor: d => docFpa(d.participante_documento) },
                { titulo: 'Operação', largura: 28, valor: d => d.natureza_operacao || '' },
                { titulo: 'CFOP', largura: 10, centro: true, valor: d => d.modelo === 'NFSE' ? '' : d.cfops || '' },
                { titulo: 'Valor', largura: 15, tipo: 'moeda', soma: true, valor: d => Number(d.valor_total) || 0 },
                ...(typeof colunasImpostosExcelFis === 'function' && typeof IMPOSTOS_NFE_FIS !== 'undefined'
                    ? colunasImpostosExcelFis([...IMPOSTOS_NFE_FIS, ...IMPOSTOS_NFSE_FIS]) : []),
                { titulo: 'Situação', largura: 14, valor: d => statusTexto(d.status) },
                { titulo: 'Origem', largura: 9, centro: true, valor: d => d.fonte === 'OMIE' ? 'Omie' : 'GCS' }
            ],
            VALORES_RECEBIDOS: [
                { titulo: 'Recebido em', largura: 12, tipo: 'data', valor: d => data(d.dia) },
                { titulo: 'Empresa', largura: 9, centro: true, valor: d => d.app || '' },
                { titulo: 'Cliente', largura: 42, valor: d => d.participante_nome || '' },
                { titulo: 'CPF/CNPJ', largura: 19, valor: d => docFpa(d.participante_documento) },
                { titulo: 'Nota fiscal', largura: 11, centro: true, valor: d => d.nota_fiscal || '' },
                { titulo: 'Modelo', largura: 9, centro: true, valor: d => d.nota_modelo || '' },
                { titulo: 'Parcela', largura: 8, centro: true, valor: d => d.parcela_texto || '' },
                { titulo: 'Descrição', largura: 30, valor: d => d.descricao || '' },
                { titulo: 'Categoria', largura: 30, valor: d => [d.categoria_codigo, d.categoria].filter(Boolean).join(' ') },
                { titulo: 'Conta', largura: 22, valor: d => d.conta || '' },
                { titulo: 'Forma', largura: 12, valor: d => d.forma || '' },
                { titulo: 'Emissão da fatura', largura: 12, tipo: 'data', valor: d => data(d.emissao) },
                { titulo: 'Vencimento', largura: 12, tipo: 'data', valor: d => data(d.vencimento) },
                { titulo: 'Valor da fatura', largura: 15, tipo: 'moeda', valor: d => num(d.valor_fatura) },
                { titulo: 'Valor', largura: 15, tipo: 'moeda', soma: true, valor: d => num(d.valor) },
                { titulo: 'Juros/multa', largura: 13, tipo: 'moeda', soma: true, valor: d => num(d.juros_multa) },
                { titulo: 'Desconto', largura: 13, tipo: 'moeda', soma: true, valor: d => num(d.desconto) },
                { titulo: 'Total recebido', largura: 15, tipo: 'moeda', soma: true, valor: d => num(d.total) }
            ]
        }
        await baixarExcelRelatorioGCS({
            titulo: cfg.titulo,
            resumo: `${linhas.length} ${linhas.length === 1 ? cfg.unidade[0] : cfg.unidade[1]}`,
            filtrosTexto,
            linhas,
            colunas: comuns[fpa.especial.tipo]
        })
    } catch (err) {
        console.error(err)
        popup({ mensagem: `Falha ao gerar o Excel: ${escFpa(err.message)}` })
    } finally {
        removerOverlay()
    }
}
