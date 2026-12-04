// DASHBOARDS (menu "Dashboards", abaixo do Checklist; 04/12/2026). Acesso: dashboards.ver.
// telaDashboards() mostra a lista; cada item abre a própria tela. Gráficos e estilos reaproveitam o
// dashboard de chamados (js/dashboard_chamados.js, css/dashboard_chamados.css); o resto em css/dashboards.css.
//
// 1º: Boticário · Contagem de fluxo. O servidor (gcs SCRIPTS/dashboards.js) devolve um chamado por linha,
// já com tipo (franqueada/própria), lotes, status atual e concluído; as % e os filtros são feitos aqui.

const LISTA_DASHBOARDS = [
    {
        id: 'boticario-fluxo',
        nome: 'Boticário · Contagem de fluxo',
        descricao: 'Chamados de câmera de contagem de fluxo: % concluído e situação atual, franqueadas × próprias e os lotes 460, 52 e 60 lojas.',
        abrir: 'telaDashboardBoticarioFluxo'
    }
]

// Lista (04/12/2026): o servidor diz quais dashboards o usuário vê (cliente: só os ligados à empresa dele)
// e, para o adm, as empresas de cada um, que ele troca pela engrenagem.
const estadoDashboards = { info: {}, empresas: [], podeEditar: false }

async function chamarApiDashboards(rota, corpo = {}) {
    const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
    const resposta = await fetch(`${api}${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(corpo)
    })
    const retorno = await resposta.json().catch(() => ({}))
    if (!resposta.ok) throw new Error(retorno.mensagem || 'Falha ao falar com o servidor.')
    return retorno
}

async function telaDashboards() {
    tela.innerHTML = `
        <div class="dash">
            <div class="dash-topo">
                <div>
                    <h2 class="dash-titulo">Dashboards</h2>
                    <p class="dash-subtitulo">Painéis prontos para acompanhar projetos e clientes.</p>
                </div>
            </div>
            <div class="dbs-lista" id="dbsLista"><p class="dash-vazio">Carregando…</p></div>
        </div>`
    try {
        const r = await chamarApiDashboards('/dashboards/lista')
        estadoDashboards.info = Object.fromEntries((r.dashboards || []).map(d => [d.id, d]))
        estadoDashboards.empresas = r.empresas || []
        estadoDashboards.podeEditar = !!r.podeEditar
    } catch (err) {
        const lista = document.getElementById('dbsLista')
        if (lista) lista.innerHTML = `<p class="dash-vazio">${textoDash(err.message)}</p>`
        return
    }
    desenharListaDashboards()
}

function desenharListaDashboards() {
    const lista = document.getElementById('dbsLista')
    if (!lista) return
    const visiveis = LISTA_DASHBOARDS.filter(d => estadoDashboards.info[d.id])
    const ehCliente = acesso?.permissao === 'cliente'
    lista.innerHTML = !visiveis.length ? '<p class="dash-vazio">Nenhum dashboard liberado para você.</p>' : visiveis.map((d, i) => {
        const empresas = estadoDashboards.info[d.id].empresas || []
        return `
        <div class="dbs-linha">
            <button type="button" class="dbs-item" onclick="${d.abrir}()">
                <span class="dbs-numero">${i + 1}</span>
                <span class="dbs-texto">
                    <b>${textoDash(d.nome)}</b>
                    <span>${textoDash(d.descricao)}</span>
                    ${ehCliente ? '' : `<span class="dbs-empresas">${empresas.length
                        ? `Liberado para: ${empresas.map(e => `<i>${textoDash(e.nome)}</i>`).join('')}`
                        : 'Só equipe interna (nenhuma empresa ligada)'}</span>`}
                </span>
                <span class="dbs-seta" aria-hidden="true">›</span>
            </button>
            ${estadoDashboards.podeEditar ? `<button type="button" class="dbs-engrenagem" title="Empresas que veem este dashboard"
                aria-label="Empresas que veem ${textoDash(d.nome)}" onclick="empresasDashboard('${d.id}')">⚙</button>` : ''}
        </div>`
    }).join('')
}

// Engrenagem (só adm): marca as empresas cujos usuários-cliente veem o dashboard.
function empresasDashboard(id) {
    const d = LISTA_DASHBOARDS.find(x => x.id === id)
    const ligadas = new Set((estadoDashboards.info[id]?.empresas || []).map(e => e.id))
    const chave = crypto.randomUUID()
    const idPopup = popup({
        titulo: `Empresas · ${d.nome}`,
        elemento: `
            <div class="dbs-empresas-form" id="dbsEmp-${chave}">
                <p>Os usuários-cliente destas empresas veem este dashboard. A equipe interna vê sempre.</p>
                <input type="search" placeholder="Pesquisar empresa…" oninput="filtrarEmpresasDashboard('${chave}', this.value)">
                <div class="dbs-empresas-lista">
                    ${estadoDashboards.empresas.map(e => `
                        <label data-nome="${textoDash(String(e.nome || '').toLowerCase())}">
                            <input type="checkbox" value="${textoDash(e.id)}" ${ligadas.has(e.id) ? 'checked' : ''}>
                            ${textoDash(e.nome || e.id)}
                        </label>`).join('')}
                </div>
            </div>`,
        botoes: [{ id: `dbsSalvar-${chave}`, texto: 'Salvar' }]
    })
    document.getElementById(`dbsSalvar-${chave}`).addEventListener('click', async () => {
        const empresas = [...document.querySelectorAll(`#dbsEmp-${chave} input[type=checkbox]:checked`)].map(c => c.value)
        overlayAguarde()
        try {
            await chamarApiDashboards('/dashboards/empresas', { dashboard: id, empresas })
            removerPopup(idPopup)
            await telaDashboards()
        } catch (err) {
            popup({ mensagem: err.message })
        } finally {
            removerOverlay()
        }
    })
}

function filtrarEmpresasDashboard(chave, termo) {
    const t = String(termo || '').trim().toLowerCase()
    for (const l of document.querySelectorAll(`#dbsEmp-${chave} label`)) l.hidden = !!t && !l.dataset.nome.includes(t)
}

// ---------------------------------------------------------------------------------------------
// Boticário · Contagem de fluxo
// ---------------------------------------------------------------------------------------------

const LOTES_FLUXO = ['460 LOJAS', '52 LOJAS', '60 LOJAS']
// Situação pelo status atual do chamado (servidor: último status sem os internos/financeiros).
// Faturado não aparece: todas as instalações são faturadas (pedido do dono, 04/12/2026).
const SITUACOES_FLUXO = [
    { nome: 'Concluída', cor: '#2a78d6', teste: a => /^(SOLUCIONADA|ATENDIMENTO REALIZADO|A FATURAR)/.test(a) },
    { nome: 'Agendada / em execução', cor: '#6da7ec', teste: a => /AGENDA|EQUIPE|RETORNO TÉCNICO|CHECKLIST|INSTALAÇÃO|EM ANDAMENTO|SUPORTE/.test(a) },
    { nome: 'Aguardando peças', cor: '#f0a33a', teste: a => /PEÇA|REQUISIÇÃO|SEPARAÇÃO|LOGÍSTICA|MATERIAL/.test(a) },
    { nome: 'Pendência do cliente / orçamento', cor: '#eb6834', teste: a => /PENDÊNCIA DO CLIENTE|AGUARDANDO APROVAÇÃO|ORÇAMENTO/.test(a) },
    { nome: 'Sem retorno do cliente', cor: '#b42f2f', teste: a => /^SEM RETORNO/.test(a) },
    { nome: 'Outros em aberto', cor: '#c5cfc9', teste: () => true }
]

const estadoDashFluxo = { linhas: null, tipo: '', origem: '', uf: '', ano: '', busca: '', situacao: '', listaTipo: '', listaSla: '', sla: 60, geradoEm: null, base: null }

const situacaoFluxo = c => c.concluido ? SITUACOES_FLUXO[0].nome
    : SITUACOES_FLUXO.slice(1).find(s => s.teste(c.atual || '')).nome

const pctFluxo = (n, total) => total ? n / total * 100 : 0
const pctTextoFluxo = (n, total) => total ? `${pctFluxo(n, total).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '—'

async function telaDashboardBoticarioFluxo() {
    tela.innerHTML = `
        <div class="dash">
            <div class="dash-topo">
                <div>
                    <button type="button" class="dbs-voltar" onclick="telaDashboards()">‹ Dashboards</button>
                    <h2 class="dash-titulo">Boticário · Contagem de fluxo</h2>
                    <p class="dash-subtitulo" id="dbfSubtitulo">Carregando…</p>
                </div>
                <div class="dash-filtros">
                    <label class="dash-filtro"><span>Loja</span>
                        <select id="dbfTipo" onchange="filtrarDashFluxo()">
                            <option value="">Franqueadas e próprias</option>
                            <option value="Franqueada">Só franqueadas</option>
                            <option value="Própria">Só próprias</option>
                        </select>
                    </label>
                    <label class="dash-filtro"><span>Estado</span><select id="dbfUf" onchange="filtrarDashFluxo()"></select></label>
                    <label class="dash-filtro"><span>Aberto em</span><select id="dbfAno" onchange="filtrarDashFluxo()"></select></label>
                    <button type="button" class="dbs-atualizar" onclick="carregarDashFluxo(true)" title="Ler de novo do banco">Atualizar</button>
                    <button type="button" class="dbs-atualizar" onclick="baixarPdfDashFluxo()" title="Baixar este dashboard em PDF, com os filtros aplicados">Baixar PDF</button>
                </div>
            </div>
            <div id="dbfConteudo" class="dash-conteudo">
                <div class="dash-carregando"><img src="gifs/loading-gcs.png" alt="Carregando"></div>
            </div>
        </div>`

    await carregarDashFluxo(!estadoDashFluxo.linhas)
}

async function carregarDashFluxo(doServidor = true) {
    const conteudo = document.getElementById('dbfConteudo')
    if (!conteudo) return

    if (doServidor) {
        if (!conteudo.querySelector('.dash-carregando')) conteudo.classList.add('atualizando')
        try {
            const { token } = JSON.parse(localStorage.getItem('acesso') || '{}')
            const resposta = await fetch(`${api}/dashboards/boticario-fluxo`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: '{}'
            })
            const retorno = await resposta.json().catch(() => ({}))
            if (!resposta.ok) throw new Error(retorno.mensagem || 'Falha ao carregar o dashboard.')
            estadoDashFluxo.linhas = retorno.chamados || []
            estadoDashFluxo.geradoEm = retorno.gerado_em
            estadoDashFluxo.base = retorno.baseFranquias
        } catch (err) {
            console.error(err)
            conteudo.innerHTML = `<p class="dash-vazio">${textoDash(err.message)}</p>`
            return
        } finally {
            conteudo.classList.remove('atualizando')
        }
    }

    if (!document.getElementById('dbfConteudo')) return
    montarFiltrosFluxo()
    desenharDashFluxo()
}

function montarFiltrosFluxo() {
    const linhas = estadoDashFluxo.linhas || []
    const ufs = [...new Set(linhas.map(l => l.uf).filter(Boolean))].sort()
    const anos = [...new Set(linhas.map(l => (l.aberto_em || '').slice(0, 4)).filter(Boolean))].sort().reverse()

    const uf = document.getElementById('dbfUf')
    uf.innerHTML = `<option value="">Todos</option>` + ufs.map(u => `<option>${textoDash(u)}</option>`).join('')
    const ano = document.getElementById('dbfAno')
    ano.innerHTML = `<option value="">Qualquer ano</option>` + anos.map(a => `<option>${a}</option>`).join('')

    document.getElementById('dbfTipo').value = estadoDashFluxo.tipo
    uf.value = estadoDashFluxo.uf
    ano.value = estadoDashFluxo.ano
}

function filtrarDashFluxo() {
    estadoDashFluxo.tipo = document.getElementById('dbfTipo').value
    estadoDashFluxo.uf = document.getElementById('dbfUf').value
    estadoDashFluxo.ano = document.getElementById('dbfAno').value
    desenharDashFluxo()
}

// Filtros do topo (sem o de tipo, que os quadros franqueada × própria ignoram).
function linhasFluxo({ comTipo = true } = {}) {
    return (estadoDashFluxo.linhas || []).filter(l =>
        (!comTipo || !estadoDashFluxo.tipo || l.tipo === estadoDashFluxo.tipo)
        && (!estadoDashFluxo.uf || l.uf === estadoDashFluxo.uf)
        && (!estadoDashFluxo.ano || (l.aberto_em || '').startsWith(estadoDashFluxo.ano)))
}

// Números de um grupo de chamados (cancelados ficam fora das %).
function resumoFluxo(linhas) {
    const validos = linhas.filter(l => !l.cancelado)
    const r = {
        total: validos.length,
        cancelados: linhas.length - validos.length,
        concluidos: validos.filter(l => l.concluido).length,
        lojas: new Set(validos.map(l => l.codigo || l.loja)).size,
        situacoes: SITUACOES_FLUXO.map(s => ({ ...s, quantidade: 0 }))
    }
    for (const l of validos) r.situacoes.find(s => s.nome === situacaoFluxo(l)).quantidade++
    return r
}

function desenharDashFluxo() {
    const conteudo = document.getElementById('dbfConteudo')
    const linhas = linhasFluxo()
    const geral = resumoFluxo(linhas)
    const semTipo = linhasFluxo({ comTipo: false })
    const franq = resumoFluxo(semTipo.filter(l => l.tipo === 'Franqueada'))
    const proprias = resumoFluxo(semTipo.filter(l => l.tipo === 'Própria'))

    const gerado = estadoDashFluxo.geradoEm ? new Date(estadoDashFluxo.geradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
    document.getElementById('dbfSubtitulo').textContent =
        `${numeroDash(geral.total)} chamados em ${numeroDash(geral.lojas)} lojas · atualizado em ${gerado}`

    if (!linhas.length) {
        conteudo.innerHTML = `<p class="dash-vazio">Nenhum chamado com esses filtros.</p>`
        return
    }

    const foraServico = linhas.filter(l => !l.cancelado && !l.origem.includes('servico')).length
    const porUf = Object.entries(linhas.filter(l => !l.cancelado && l.uf).reduce((a, l) => (a[l.uf] = (a[l.uf] || 0) + 1, a), {}))
        .map(([uf, quantidade]) => ({ uf, quantidade })).sort((a, b) => b.quantidade - a.quantidade)
    const conclusaoUf = porUf.map(({ uf }) => {
        const r = resumoFluxo(linhas.filter(l => l.uf === uf))
        return { nome: uf, quantidade: Math.round(pctFluxo(r.concluidos, r.total)), total: r.total, concluidos: r.concluidos }
    }).sort((a, b) => b.total - a.total)
    const ultimos = Object.entries(linhas.filter(l => !l.cancelado && !l.concluido).reduce((a, l) => {
        const s = l.atual || 'NÃO INICIADO'
        a[s] = (a[s] || 0) + 1
        return a
    }, {})).map(([nome, quantidade]) => ({ nome, quantidade })).sort((a, b) => b.quantidade - a.quantidade)

    const largura = Math.max(520, conteudo.clientWidth - 34)

    conteudo.innerHTML = `
        <section class="dash-kpis dbf-kpis">
            <div class="dash-hero">
                <span class="dash-rotulo">Concluídas</span>
                <span class="dash-hero-valor">${pctTextoFluxo(geral.concluidos, geral.total)}</span>
                <span class="dash-nota">${numeroDash(geral.concluidos)} de ${numeroDash(geral.total)} chamados SOLUCIONADA / atendimento realizado, ou só faturados (sem atendimento a fazer)</span>
            </div>
            <div class="dash-hero dbf-hero-fat">
                <span class="dash-rotulo">Em aberto</span>
                <span class="dash-hero-valor">${pctTextoFluxo(geral.total - geral.concluidos, geral.total)}</span>
                <span class="dash-nota">${numeroDash(geral.total - geral.concluidos)} chamados ainda sem conclusão</span>
            </div>
            ${tileDash('Chamados', numeroDash(geral.total), `<span class="dash-nota">${numeroDash(geral.lojas)} lojas diferentes</span>`)}
            ${acesso?.permissao === 'cliente' ? '' : tileDash('Sem o serviço', numeroDash(foraServico), `<span class="dash-nota">${foraServico
                ? 'chamados de contagem de fluxo (tag ou descrição) com outro serviço: corrigir no chamado'
                : 'todos com o serviço Contagem de fluxo'}</span>`)}
            ${tileDash('Cancelados', numeroDash(geral.cancelados), '<span class="dash-nota">fora das porcentagens</span>')}
        </section>

        <section class="dash-linha">
            <div class="dash-card">
                <h3>Situação atual dos chamados</h3>
                ${roscaFluxo(geral)}
            </div>
            <div class="dash-card">
                <h3>Por que estão em aberto <span class="dash-nota">${numeroDash(geral.total - geral.concluidos)} chamados · % sobre os em aberto</span></h3>
                ${barrasDash(ultimos, { total: geral.total - geral.concluidos })}
                <p class="dash-nota">Status atual de cada chamado em aberto, sem os status internos (pagamento de parceiro, faturado, orçamento criado
                    automático e pendências internas). "NÃO INICIADO" = chamado ainda sem nenhum status de atendimento e sem faturamento.</p>
            </div>
        </section>

        ${secaoSlaFluxo(linhas)}

        <section class="dash-linha">
            ${cartaoTipoFluxo('Franqueadas', franq, 'Loja na aba Base Franquias da planilha de acompanhamento (código "123 | loja").')}
            ${cartaoTipoFluxo('Próprias', proprias, 'Fora da base de franquias ou da própria Boticário (código "L123 | nome", EUDORA, BLZ…).')}
        </section>

        <section class="dash-card">
            <h3>Conclusão dos lotes (tags dos orçamentos)</h3>
            <div class="dbf-lotes">${LOTES_FLUXO.map(lote => cartaoLoteFluxo(lote, linhas.filter(l => l.lotes.includes(lote)))).join('')}</div>
        </section>

        <section class="dash-card">
            <h3>Concluídos por mês</h3>
            ${mensalDash(mensalFluxo(linhas), largura, { series: [{ chave: 'concluidas', nome: 'Concluídos' }] })}
        </section>

        <section class="dash-linha dash-linha-mapa">
            <div class="dash-card">
                <h3>Chamados por estado</h3>
                ${mapaDash(porUf)}
            </div>
            <div class="dash-card">
                <h3>% concluída por estado</h3>
                ${barrasDash(conclusaoUf, { formatar: v => `${v}%`, complemento: u => `${numeroDash(u.concluidos)} de ${numeroDash(u.total)}` })}
            </div>
        </section>


        <section class="dash-card">
            <div class="dbf-lista-topo">
                <h3>Chamados</h3>
                <select id="dbfListaTipo" onchange="estadoDashFluxo.listaTipo = this.value; desenharListaFluxo()">
                    <option value="">Franqueadas e próprias</option>
                    <option value="Franqueada">Franqueadas</option>
                    <option value="Própria">Próprias</option>
                </select>
                <select id="dbfListaSla" onchange="estadoDashFluxo.listaSla = this.value; desenharListaFluxo()">
                    <option value="">Todos os prazos</option>
                    ${SLA_FAIXAS_FLUXO.map(f => `<option value="${f.chave}">${f.nome}</option>`).join('')}
                </select>
                <select id="dbfSituacao" onchange="estadoDashFluxo.situacao = this.value; desenharListaFluxo()">
                    <option value="">Todos os status</option>
                    ${opcoesStatusFluxo(linhas)}
                </select>
                <input type="search" id="dbfBusca" placeholder="Pesquisar chamado, loja, cidade…" value="${textoDash(estadoDashFluxo.busca)}"
                    oninput="estadoDashFluxo.busca = this.value; desenharListaFluxo()">
            </div>
            <div id="dbfLista"></div>
        </section>`
    // Nota de universo/regras removida do rodapé a pedido (04/12/2026); as regras estão no topo de SCRIPTS/dashboards.js.

    document.getElementById('dbfSituacao').value = estadoDashFluxo.situacao
    document.getElementById('dbfListaTipo').value = estadoDashFluxo.listaTipo || ''
    document.getElementById('dbfListaSla').value = estadoDashFluxo.listaSla || ''
    desenharListaFluxo()
    ligarTooltipsDash(conteudo)
}

// Barra empilhada das 4 situações, com legenda e % de cada uma.
// Rosca das situações (04/12/2026, a pedido: no lugar da barra empilhada no cartão geral). SVG, para sair no PDF.
// Centro = % concluída; legenda em lista ao lado, na ordem das situações.
function roscaFluxo(r) {
    if (!r.total) return '<p class="dash-vazio">Sem chamados.</p>'
    const raio = 48, circ = 2 * Math.PI * raio
    const partes = r.situacoes.filter(s => s.quantidade)
    const folga = partes.length > 1 ? 1.2 : 0
    let inicio = 0
    const arcos = partes.map(s => {
        const tam = s.quantidade / r.total * circ
        const dica = textoDash(`${s.nome} · ${numeroDash(s.quantidade)} (${pctTextoFluxo(s.quantidade, r.total)})`)
        const arco = `<circle cx="60" cy="60" r="${raio}" fill="none" stroke="${s.cor}" stroke-width="20"
            stroke-dasharray="${Math.max(tam - folga, 0.6)} ${circ}" stroke-dashoffset="${-inicio}"
            tabindex="0" role="img" aria-label="${dica}" data-dica="${dica}"></circle>`
        inicio += tam
        return arco
    }).join('')
    return `
        <div class="dbf-rosca">
            <svg viewBox="0 0 120 120" class="dbf-rosca-svg">
                <g transform="rotate(-90 60 60)">${arcos}</g>
                <text x="60" y="60" text-anchor="middle" class="dbf-rosca-valor">${pctTextoFluxo(r.concluidos, r.total)}</text>
                <text x="60" y="74" text-anchor="middle" class="dbf-rosca-rotulo">concluídas</text>
            </svg>
            <div class="dbf-pilha-legenda">
                ${r.situacoes.map(s => `
                    <span><i style="background: ${s.cor}"></i>${s.nome}
                        <b>${pctTextoFluxo(s.quantidade, r.total)}</b> <span class="dash-nota">${numeroDash(s.quantidade)}</span></span>`).join('')}
            </div>
        </div>`
}

function pilhaFluxo(r, semLegenda = false) {
    if (!r.total) return '<p class="dash-vazio">Sem chamados.</p>'
    const partes = r.situacoes.filter(s => s.quantidade)
    return `
        <div class="dbf-pilha" role="img" aria-label="${textoDash(partes.map(s => `${s.nome} ${pctTextoFluxo(s.quantidade, r.total)}`).join(', '))}">
            ${partes.map(s => {
                const dica = textoDash(`${s.nome} · ${numeroDash(s.quantidade)} (${pctTextoFluxo(s.quantidade, r.total)})`)
                return `<i style="flex: ${s.quantidade}; background: ${s.cor}" data-dica="${dica}" tabindex="0"></i>`
            }).join('')}
        </div>
        ${semLegenda ? '' : `<div class="dbf-pilha-legenda">
            ${r.situacoes.map(s => `
                <span><i style="background: ${s.cor}"></i>${s.nome}
                    <b>${pctTextoFluxo(s.quantidade, r.total)}</b> <span class="dash-nota">${numeroDash(s.quantidade)}</span></span>`).join('')}
        </div>`}`
}

function medidorFluxo(rotulo, n, total, cor) {
    const p = pctFluxo(n, total)
    return `
        <div class="dbf-medidor">
            <div class="dbf-medidor-topo"><span>${rotulo}</span><b>${pctTextoFluxo(n, total)}</b></div>
            <span class="dbf-medidor-trilho"><i style="width: ${p}%; background: ${cor}"></i></span>
            <span class="dash-nota">${numeroDash(n)} de ${numeroDash(total)}</span>
        </div>`
}

function cartaoTipoFluxo(titulo, r, regra) {
    // Com o filtro "só franqueadas/próprias", o outro quadro fica apagado (continua à mostra para comparar).
    const filtrado = estadoDashFluxo.tipo && `${estadoDashFluxo.tipo}s` !== titulo
    return `
        <div class="dash-card dbf-tipo${filtrado ? ' apagado' : ''}">
            <h3>${titulo} <span class="dash-nota">${numeroDash(r.total)} chamados · ${numeroDash(r.lojas)} lojas</span></h3>
            <div class="dbf-medidores">
                ${medidorFluxo('Concluídas', r.concluidos, r.total, '#2a78d6')}
                ${medidorFluxo('Em aberto', r.total - r.concluidos, r.total, '#c5cfc9')}
            </div>
            ${pilhaFluxo(r)}
            <p class="dash-nota">${regra}</p>
        </div>`
}

function cartaoLoteFluxo(lote, linhas) {
    const r = resumoFluxo(linhas)
    const vagas = Number(lote.match(/\d+/)[0])
    const franq = resumoFluxo(linhas.filter(l => l.tipo === 'Franqueada'))
    const prop = resumoFluxo(linhas.filter(l => l.tipo === 'Própria'))
    return `
        <div class="dbf-lote">
            <div class="dbf-lote-topo">
                <b>${lote}</b>
                <span class="dash-nota">${numeroDash(r.total)} orçamentos de ${numeroDash(vagas)} lojas previstas</span>
            </div>
            <span class="dbf-lote-pct">${pctTextoFluxo(r.concluidos, r.total)}</span>
            <span class="dash-rotulo">concluído · ${pctTextoFluxo(r.concluidos, vagas)} das ${numeroDash(vagas)} lojas</span>
            ${medidorFluxo('Concluídas', r.concluidos, r.total, '#2a78d6')}
            ${pilhaFluxo(r, true)}
            <div class="dbf-lote-tipos">
                <span>Franqueadas <b>${pctTextoFluxo(franq.concluidos, franq.total)}</b> <span class="dash-nota">${numeroDash(franq.concluidos)}/${numeroDash(franq.total)}</span></span>
                <span>Próprias <b>${pctTextoFluxo(prop.concluidos, prop.total)}</b> <span class="dash-nota">${numeroDash(prop.concluidos)}/${numeroDash(prop.total)}</span></span>
            </div>
        </div>`
}

// Concluídos por mês (data da conclusão atual), últimos 18 meses com movimento.
function mensalFluxo(linhas) {
    const meses = {}
    for (const l of linhas) {
        if (l.cancelado) continue
        if (l.concluido && l.concluido_em) (meses[l.concluido_em.slice(0, 7)] ||= { concluidas: 0 }).concluidas++
    }
    const chaves = Object.keys(meses).sort()
    if (!chaves.length) return []
    const lista = []
    let [ano, mes] = chaves[0].split('-').map(Number)
    const [anoFim, mesFim] = chaves.at(-1).split('-').map(Number)
    while (ano < anoFim || (ano === anoFim && mes <= mesFim)) {
        const chave = `${ano}-${String(mes).padStart(2, '0')}`
        lista.push({ mes: chave, ...(meses[chave] || { concluidas: 0 }) })
        if (++mes > 12) { mes = 1; ano++ }
    }
    return lista.slice(-18)
}

// ---------------------------------------------------------------------------------------------
// SLA (04/12/2026, a pedido): dias da abertura (1ª data conhecida do chamado, servidor) até a conclusão.
// Proposta pelo histórico: 60 dias (≈ 77% dos concluídos cumpriram; mediana 38, 80% em até 64).
// Atenção a partir de 3/4 do prazo. O prazo é escolhido no cartão (só nesta tela; não grava).
// ---------------------------------------------------------------------------------------------
const PRAZOS_SLA_FLUXO = [30, 45, 60, 90]
const SLA_FAIXAS_FLUXO = [
    { chave: 'ok', nome: 'Concluído no prazo' },
    { chave: 'fora', nome: 'Concluído fora do prazo' },
    { chave: 'prazo', nome: 'Aberto no prazo' },
    { chave: 'atencao', nome: 'Aberto em atenção' },
    { chave: 'atrasado', nome: 'Aberto atrasado' }
]
const diaFluxo = iso => iso ? Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5) : null
const hojeFluxo = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) }

// { chave, nome, dias, fim } — dias até a conclusão (concluído) ou desde a abertura (aberto); cancelado/sem data: chave ''.
function slaFluxo(l) {
    const ini = diaFluxo(l.aberto_em)
    if (l.cancelado || ini == null) return { chave: '', nome: '', dias: null }
    const prazo = estadoDashFluxo.sla
    if (l.concluido) {
        const fim = diaFluxo(l.concluido_em)
        if (fim == null) return { chave: '', nome: '', dias: null }
        const dias = Math.max(0, fim - ini)
        return { ...SLA_FAIXAS_FLUXO[dias <= prazo ? 0 : 1], dias, fim: true }
    }
    const dias = Math.max(0, hojeFluxo() - ini)
    const f = dias > prazo ? 4 : dias >= Math.round(prazo * 0.75) ? 3 : 2
    return { ...SLA_FAIXAS_FLUXO[f], dias, fim: false }
}

function seloSlaFluxo(l) {
    const s = slaFluxo(l)
    if (s.dias == null) return '<span class="dash-nota">—</span>'
    const dica = `${s.nome} · ${s.fim ? `concluído em ${s.dias} dia${s.dias === 1 ? '' : 's'}` : `aberto há ${s.dias} dia${s.dias === 1 ? '' : 's'}`} (prazo ${estadoDashFluxo.sla})`
    return `<span class="dbf-sla ${s.chave}" title="${textoDash(dica)}">${numeroDash(s.dias)} d</span>`
}

const percentilFluxo = (ordenados, p) => ordenados.length ? ordenados[Math.min(ordenados.length - 1, Math.ceil(p * ordenados.length) - 1)] : null

function secaoSlaFluxo(linhas) {
    const prazo = estadoDashFluxo.sla
    const conc = linhas.filter(l => l.concluido && !l.cancelado).map(slaFluxo).filter(s => s.dias != null)
    const abertos = linhas.filter(l => !l.concluido && !l.cancelado).map(slaFluxo).filter(s => s.dias != null)
    const dias = conc.map(s => s.dias).sort((a, b) => a - b)
    const noPrazo = conc.filter(s => s.chave === 'ok').length
    const conta = chave => abertos.filter(s => s.chave === chave).length
    const faixas = [['No mesmo dia', 0, 0], ['1 a 7 dias', 1, 7], ['8 a 15 dias', 8, 15], ['16 a 30 dias', 16, 30],
        ['31 a 60 dias', 31, 60], ['61 a 90 dias', 61, 90], ['Mais de 90 dias', 91, Infinity]]
    const porFaixa = lista => faixas.map(([nome, de, ate]) => ({ nome, quantidade: lista.filter(d => d >= de && d <= ate).length }))
    const d = v => v == null ? '—' : `${numeroDash(v)} dias`

    return `
        <section class="dash-linha">
            <div class="dash-card">
                <div class="dbf-sla-topo">
                    <h3>SLA · da abertura à conclusão</h3>
                    <label class="dash-nota">Prazo
                        <select onchange="estadoDashFluxo.sla = +this.value; desenharDashFluxo()">
                            ${PRAZOS_SLA_FLUXO.map(p => `<option value="${p}" ${p === prazo ? 'selected' : ''}>${p} dias</option>`).join('')}
                        </select>
                    </label>
                </div>
                <div class="dbf-sla-kpis">
                    ${tileDash('Concluídos no prazo', pctTextoFluxo(noPrazo, conc.length), `<span class="dash-nota">${numeroDash(noPrazo)} de ${numeroDash(conc.length)} em até ${prazo} dias</span>`)}
                    ${tileDash('Tempo mediano', d(percentilFluxo(dias, 0.5)), `<span class="dash-nota">metade concluída até aqui · 80% em até ${d(percentilFluxo(dias, 0.8))}</span>`)}
                    ${tileDash('Abertos atrasados', numeroDash(conta('atrasado')), `<span class="dash-nota">abertos há mais de ${prazo} dias · ${numeroDash(conta('atencao'))} em atenção (a partir de ${Math.round(prazo * 0.75)})</span>`)}
                </div>
                <h4 class="dbf-sla-sub">Há quanto tempo os em aberto estão abertos <span class="dash-nota">${numeroDash(abertos.length)} chamados</span></h4>
                ${barrasDash(porFaixa(abertos.map(s => s.dias)).filter(f => f.quantidade), { total: abertos.length })}
                <p class="dash-nota">Abertura = primeira data do chamado (registro ou primeira correção). Proposta pelo histórico: 60 dias
                    (cerca de 3 em cada 4 concluídos cumpriram); atenção a partir de 3/4 do prazo.</p>
            </div>
            <div class="dash-card">
                <h3>Quanto tempo levaram os concluídos <span class="dash-nota">${numeroDash(conc.length)} chamados</span></h3>
                ${barrasDash(porFaixa(dias), { total: conc.length })}
            </div>
        </section>`
}

// Status atual de um chamado como aparece na lista (sem atendimento: FATURADO se concluído pelo faturamento, senão Não iniciado).
const statusFluxo = l => l.atual || (l.concluido ? 'FATURADO' : 'NÃO INICIADO')

// Filtro da lista pelo status atual específico (04/12/2026, a pedido; antes era pela situação agrupada).
// Opções = status presentes, do mais comum ao menos comum, com a quantidade.
function opcoesStatusFluxo(linhas) {
    const cont = {}
    for (const l of linhas) cont[statusFluxo(l)] = (cont[statusFluxo(l)] || 0) + 1
    const atual = estadoDashFluxo.situacao
    if (atual && !cont[atual]) cont[atual] = 0
    return Object.entries(cont).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([s, n]) => `<option value="${textoDash(s)}">${textoDash(s)} (${numeroDash(n)})</option>`).join('')
}

function desenharListaFluxo() {
    const alvo = document.getElementById('dbfLista')
    if (!alvo) return
    const termo = String(estadoDashFluxo.busca || '').trim().toLowerCase()
    // Opções de status com as quantidades do tipo escolhido na lista.
    const sel = document.getElementById('dbfSituacao')
    if (sel) {
        sel.innerHTML = '<option value="">Todos os status</option>'
            + opcoesStatusFluxo(linhasFluxo().filter(l => !estadoDashFluxo.listaTipo || l.tipo === estadoDashFluxo.listaTipo))
        sel.value = estadoDashFluxo.situacao
    }
    const linhas = linhasFluxo().filter(l => {
        if (estadoDashFluxo.situacao && statusFluxo(l) !== estadoDashFluxo.situacao) return false
        if (estadoDashFluxo.listaTipo && l.tipo !== estadoDashFluxo.listaTipo) return false
        if (estadoDashFluxo.listaSla && slaFluxo(l).chave !== estadoDashFluxo.listaSla) return false
        if (!termo) return true
        return [l.chamado, l.loja, l.cidade, l.uf, l.atual, ...(l.lotes || [])].some(v => String(v || '').toLowerCase().includes(termo))
    })
    const MAX = 300

    alvo.innerHTML = !linhas.length ? '<p class="dash-vazio">Nenhum chamado.</p>' : `
        <div class="dbf-tabela-rolagem">
            <table class="dash-tabela dbf-tabela">
                <thead><tr><th>Chamado</th><th>Loja</th><th>Cidade</th><th>Tipo</th><th>Lote</th><th>Status atual</th><th>Situação</th><th>Dias</th></tr></thead>
                <tbody>${linhas.slice(0, MAX).map(l => {
                    const situacao = l.cancelado ? 'Cancelado' : situacaoFluxo(l)
                    const cor = SITUACOES_FLUXO.find(s => s.nome === situacao)?.cor || '#b42f2f'
                    return `
                    <tr>
                        <td><b>${textoDash(l.chamado)}</b></td>
                        <td title="${textoDash(l.loja)}">${textoDash(l.loja || '—')}</td>
                        <td>${textoDash(l.cidade || '')}</td>
                        <td>${textoDash(l.tipo)}${l.na_base ? '' : ' <span class="dash-nota" title="Fora da base de franquias: tipo pelo nome">pelo nome</span>'}</td>
                        <td>${textoDash((l.lotes || []).join(', '))}</td>
                        <td class="dbf-status" data-chamado="${textoDash(l.chamado)}" tabindex="0"
                            onmouseenter="dicaHistoricoFluxo(this)" onfocus="dicaHistoricoFluxo(this)"
                            onmouseleave="removerTooltipChamadoTecnicos()" onblur="removerTooltipChamadoTecnicos()">${textoDash(statusFluxo(l))}</td>
                        <td><span class="dbf-situacao"><i style="background: ${cor}"></i>${situacao}</span></td>
                        <td>${seloSlaFluxo(l)}</td>
                    </tr>`
                }).join('')}</tbody>
            </table>
        </div>
        <p class="dash-nota">${linhas.length > MAX ? `Mostrando ${MAX} de ${numeroDash(linhas.length)}; pesquise para achar os demais.` : `${numeroDash(linhas.length)} chamados.`}</p>`
}

// Dica do status na lista (04/12/2026): mesmo cartão do resumo de chamado do popup dos técnicos (.tooltip-chamado,
// js/tecnicos.js), com as últimas correções de atendimento. O servidor já tira as internas/financeiras.
function dicaHistoricoFluxo(celula) {
    removerTooltipChamadoTecnicos()
    const l = (estadoDashFluxo.linhas || []).find(x => x.chamado === celula.dataset.chamado)
    if (!l) return
    const h = l.historico || []
    const ultimas = h.slice(-6).reverse()
    const selo = s => typeof formatacaoTipoCorrecao === 'function' ? formatacaoTipoCorrecao(textoDash(s)) : `<b>${textoDash(s)}</b>`
    const correcoes = ultimas.map(c => `
        <div class="tooltip-chamado-linha dbf-dica-correcao">
            <div class="dbf-dica-topo">${selo(c.s)}<small>${textoDash(c.d)}${c.u ? ` · ${textoDash(c.u)}` : ''}</small></div>
            ${c.t ? `<span>${textoDash(c.t)}</span>` : ''}
        </div>`).join('')

    const tooltip = document.createElement('div')
    tooltip.className = 'tooltip-chamado dbf-dica'
    tooltip.innerHTML = `
        <div class="tooltip-chamado-titulo">Chamado ${textoDash(l.chamado)}</div>
        <div class="tooltip-chamado-bloco">
            <div class="tooltip-chamado-linha"><b>Local</b><span>${textoDash(l.loja || '—')}</span></div>
            ${l.cidade || l.uf ? `<div class="tooltip-chamado-linha"><b>Cidade</b><span>${textoDash([l.cidade, l.uf].filter(Boolean).join(' / '))}</span></div>` : ''}
        </div>
        <div class="tooltip-chamado-bloco">
            <div class="tooltip-chamado-linha"><b>${h.length ? `Últimas correções${h.length > ultimas.length ? ` (${ultimas.length} de ${h.length})` : ''}` : 'Correções'}</b></div>
            ${correcoes || '<div class="tooltip-chamado-vazio">Nenhuma correção de atendimento.</div>'}
        </div>`
    document.body.appendChild(tooltip)
    posicionarTooltipChamado(tooltip, celula)
    // A lista pode ser redesenhada com o mouse em cima: a dica some junto.
    tooltip.vigia = setInterval(() => { if (!celula.isConnected) removerTooltipChamadoTecnicos() }, 300)
}

// PDF (A4 deitado) pelo /pdf do servidor, com os filtros aplicados. Vai tudo, menos a lista de
// chamados, os botões e as tabelas escondidas em "Ver em tabela".
async function baixarPdfDashFluxo() {
    const conteudo = document.getElementById('dbfConteudo')
    if (!conteudo || !estadoDashFluxo.linhas) return popup({ mensagem: 'Espere o dashboard carregar.' })

    const copia = conteudo.cloneNode(true)
    copia.querySelector('#dbfLista')?.closest('.dash-card')?.remove()
    copia.querySelectorAll('details, button, select, input').forEach(e => e.remove())

    const filtros = [
        estadoDashFluxo.tipo ? `Só ${estadoDashFluxo.tipo.toLowerCase()}s` : 'Franqueadas e próprias',
        estadoDashFluxo.uf ? `Estado ${estadoDashFluxo.uf}` : '',
        estadoDashFluxo.ano ? `Abertos em ${estadoDashFluxo.ano}` : ''
    ].filter(Boolean).join(' · ')

    const html = `
        <div class="dash dbf-pdf">
            <div class="dash-topo">
                <div>
                    <h2 class="dash-titulo">Boticário · Contagem de fluxo</h2>
                    <p class="dash-subtitulo">${textoDash(document.getElementById('dbfSubtitulo')?.textContent || '')}</p>
                    <p class="dash-subtitulo">${textoDash(filtros)}</p>
                </div>
            </div>
            <div class="dash-conteudo">${copia.innerHTML}</div>
        </div>`

    const dia = new Date().toLocaleDateString('pt-BR').split('/').reverse().join('-')
    await pdf({ html, orientacao: 'landscape', estilos: ['dashboard_chamados', 'dashboards'], nome: `Dashboard Boticario Contagem de fluxo ${dia}` })
}
