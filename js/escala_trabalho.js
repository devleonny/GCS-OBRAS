// ---------------------------------------------------------------------------
// Agenda → Escala de trabalho dos técnicos (nova jornada de 42 h a partir de 15/12/2026).
// Segunda a sábado, 08h00–17h24; domingo sempre folga. Em cada estado as turmas revezam o sábado:
// quem trabalha o sábado folga também 1 dia útil da mesma semana (gira Seg → Sex a cada vez).
// O cálculo é do servidor (gcs/SCRIPTS/escala_rotas.js, POST /escala/ver); aqui só desenha.
// Turmas e trocas de folga: chave agenda.escala (POST /escala/turmas e /escala/ajuste).
// ---------------------------------------------------------------------------

const escalaTrabalho = { ano: 0, mes: 0, estado: 'TODOS', dados: null }
const MESES_ESCALA_TRABALHO = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const LETRAS_DIA_ESCALA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']
const NOMES_DIA_ESCALA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const LETRAS_TURMA_ESCALA = 'ABCDEF'

// Rótulo e explicação de cada situação do dia.
const SITUACOES_ESCALA = {
    trabalho: { rotulo: '', titulo: 'Trabalho · 08h00 às 17h24' },
    sabado: { rotulo: 'SÁB', titulo: 'Sábado trabalhado · 08h00 às 17h24' },
    folga: { rotulo: 'F', titulo: 'Folga da semana (sábado trabalhado)' },
    sabado_folga: { rotulo: '', titulo: 'Sábado de folga' },
    domingo: { rotulo: '', titulo: 'Domingo · descanso semanal' },
    feriado: { rotulo: 'FER', titulo: 'Feriado' },
    antes: { rotulo: '', titulo: 'Antes da nova jornada (15/12/2026)' }
}
const TRABALHA_ESCALA = s => s === 'trabalho' || s === 'sabado'

const escEscala = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const isoEscala = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dowEscala = iso => new Date(`${iso}T12:00:00`).getDay()
const brEscala = iso => iso.split('-').reverse().join('/')
const nomeCurtoEscala = nome => {
    const partes = String(nome || '').trim().split(/\s+/)
    return partes.length > 1 ? `${partes[0]} ${partes[partes.length - 1]}` : partes[0] || ''
}

// Moldura da tela Agenda (layout financeiro): título + seletor Agenda / Escala de trabalho no topo,
// conteúdo à esquerda e bandeja recolhível à direita (filtros, legenda e ações).
// Começa recolhida (pedido 03/12/2026); a setinha abre e o estado vale ao trocar Chamados / Escala.
let painelAgendaAberto = false

function molduraAgendaEscala(ativa, { painel, area }) {
    const opcao = (id, texto) => `<button type="button" class="${ativa === id ? 'ativo' : ''}"
        onclick="trocarAbaAgenda('${id}')"${ativa === id ? ' aria-pressed="true"' : ''}>${texto}</button>`
    return `
        <div class="fis-pagina fin-tela agd-tela">
            <section class="fin-janela">
                <header class="fin-janela-topo">
                    <h2>Agenda</h2>
                    <div class="fluxo-chave-empresa" role="group" aria-label="O que ver">
                        ${opcao('agenda', 'Chamados')}${opcao('escala', 'Escala de trabalho')}${typeof PODE_PRODUTIVIDADE === 'function' && PODE_PRODUTIVIDADE() ? opcao('produtividade', 'Produtividade') : ''}
                    </div>
                </header>
                <div class="fin-corpo${painelAgendaAberto ? '' : ' recolhido'}" data-corpo-agenda>
                    <div class="fin-tabela-area agd-area">${area}</div>
                    <div class="fin-lateral">
                        <button type="button" class="fin-recolher" onclick="alternarPainelAgenda()" aria-expanded="${painelAgendaAberto}"
                            title="${painelAgendaAberto ? 'Recolher' : 'Mostrar'} a bandeja">${iconeFin('seta')}</button>
                        <aside class="fin-painel agd-painel">${painel}</aside>
                    </div>
                </div>
            </section>
        </div>`
}

function alternarPainelAgenda() {
    const corpo = document.querySelector('[data-corpo-agenda]')
    if (!corpo) return
    painelAgendaAberto = corpo.classList.contains('recolhido')
    corpo.classList.toggle('recolhido', !painelAgendaAberto)
    const botao = corpo.querySelector('.fin-recolher')
    botao?.setAttribute('aria-expanded', String(painelAgendaAberto))
    if (botao) botao.title = `${painelAgendaAberto ? 'Recolher' : 'Mostrar'} a bandeja`
}

function trocarAbaAgenda(aba) {
    return aba === 'escala' ? telaEscalaTrabalho() : aba === 'produtividade' ? telaProdutividade() : telaAgenda()
}

async function telaEscalaTrabalho() {
    if (!escalaTrabalho.ano) {
        // Antes da nova jornada, abre direto em dezembro/2026.
        const hoje = dataServidor()
        const base = hoje < new Date(2026, 11, 1) ? new Date(2026, 11, 1) : hoje
        escalaTrabalho.ano = base.getFullYear()
        escalaTrabalho.mes = base.getMonth()
    }

    tela.innerHTML = molduraAgendaEscala('escala', {
        area: '<div class="agenda-box escala-box"><div class="agenda-table-wrap" id="escala-tabela"></div></div>',
        painel: `
            <div class="escala-mes">
                <button type="button" onclick="mudarMesEscala(-1)" aria-label="Mês anterior">‹</button>
                <strong id="escala-mes-nome"></strong>
                <button type="button" onclick="mudarMesEscala(1)" aria-label="Próximo mês">›</button>
            </div>
            <small class="agd-rotulo">Estado</small>
            <div class="escala-estados" id="escala-estados"></div>
            <hr>
            <div id="escala-acoes"></div>
            <hr>
            <small class="agd-rotulo">Legenda</small>
            <div class="escala-legenda">
                <span><i class="escala-celula s-trabalho"></i>Trabalho</span>
                <span><i class="escala-celula s-sabado">SÁB</i>Sábado trabalhado</span>
                <span><i class="escala-celula s-folga">F</i>Folga da semana</span>
                <span><i class="escala-celula s-domingo"></i>Fim de semana livre</span>
                <span><i class="escala-celula s-feriado">FER</i>Feriado</span>
                <span><i class="escala-celula s-ausencia">FÉR</i>Férias / ausência</span>
                <span><i class="escala-celula s-trabalho ajustada"></i>Trocado pelo supervisor</span>
            </div>
            <hr>
            <div class="escala-regra">
                <b>Jornada:</b> seg a sáb, 08h00 às 17h24 (1 h de almoço), 42 h semanais. Domingo sempre folga.<br>
                <b>Sábado trabalhado:</b> folga no domingo + 1 dia na semana.<br>
                <b>Sábado não trabalhado:</b> folga sábado e domingo.
            </div>`
    })

    await carregarEscalaTrabalho()
}

function mudarMesEscala(passo) {
    const d = new Date(escalaTrabalho.ano, escalaTrabalho.mes + passo, 1)
    escalaTrabalho.ano = d.getFullYear()
    escalaTrabalho.mes = d.getMonth()
    carregarEscalaTrabalho()
}

function filtrarEstadoEscala(estado) {
    escalaTrabalho.estado = estado
    desenharEscalaTrabalho()
}

async function carregarEscalaTrabalho() {
    const local = document.getElementById('escala-tabela')
    if (!local) return
    const { ano, mes } = escalaTrabalho
    document.getElementById('escala-mes-nome').textContent = `${MESES_ESCALA_TRABALHO[mes]} ${ano}`
    local.innerHTML = '<div class="agenda-loading" role="status" aria-label="Carregando escala"><img src="gifs/loading-gcs.png" alt="" style="width: 5rem;"></div>'

    try {
        escalaTrabalho.dados = await chamarApiTecnicos('/escala/ver', {
            de: isoEscala(new Date(ano, mes, 1)),
            ate: isoEscala(new Date(ano, mes + 1, 0))
        })
    } catch (erro) {
        local.innerHTML = `<div class="agenda-vazia">Não foi possível carregar a escala: ${escEscala(erro.message)}</div>`
        return
    }
    // Trocou de mês enquanto carregava: a resposta antiga não vale mais.
    if (escalaTrabalho.ano !== ano || escalaTrabalho.mes !== mes) return
    desenharEscalaTrabalho()
}

function desenharEscalaTrabalho() {
    const local = document.getElementById('escala-tabela')
    const dados = escalaTrabalho.dados
    if (!local || !dados) return

    const { dias, tecnicos, escala, feriados, regioes, podeEditar, inicio } = dados
    const estados = [...new Set(tecnicos.map(t => t.estado))].sort()
    if (escalaTrabalho.estado !== 'TODOS' && !estados.includes(escalaTrabalho.estado)) escalaTrabalho.estado = 'TODOS'

    document.getElementById('escala-estados').innerHTML = ['TODOS', ...estados].map(e => `
        <button type="button" class="escala-chip${escalaTrabalho.estado === e ? ' ativo' : ''}" onclick="filtrarEstadoEscala('${e}')">
            ${e === 'TODOS' ? 'Todos' : e}</button>`).join('')
    document.getElementById('escala-acoes').innerHTML = `
        ${podeEditar ? `<button type="button" class="fin-acao" onclick="abrirTurmasEscala()">${iconeFin('pessoa')}<span>Turmas</span></button>` : ''}
        <button type="button" class="fin-acao" onclick="baixarExcelEscala()">${iconeFin('excel')}<span>Baixar Excel</span></button>`

    const hoje = isoEscala(dataServidor())
    const cabecalho = dias.map(d => {
        const dow = dowEscala(d)
        const classes = ['escala-dia', dow === 0 ? 'domingo' : '', dow === 6 ? 'sabado' : '', feriados[d] ? 'feriado' : '', d === hoje ? 'hoje' : '']
        return `<th class="${classes.join(' ')}" title="${escEscala(`${NOMES_DIA_ESCALA[dow]}, ${brEscala(d)}${feriados[d] ? ` · ${feriados[d]}` : ''}`)}">
            <span>${LETRAS_DIA_ESCALA[dow]}</span><b>${d.slice(8)}</b></th>`
    }).join('')

    const visiveis = estados.filter(e => escalaTrabalho.estado === 'TODOS' || e === escalaTrabalho.estado)
    const corpo = visiveis.map(estado => {
        const doEstado = tecnicos.filter(t => t.estado === estado && !t.fora)
            .sort((a, b) => a.turma - b.turma || a.nome.localeCompare(b.nome))
        if (!doEstado.length) return ''
        const n = regioes[estado] || 2

        const linhas = doEstado.map(t => {
            const linha = escala[t.usuario] || []
            const folgas = linha.filter(c => c.s === 'folga').length
            const sabados = linha.filter(c => c.s === 'sabado').length
            const celulas = linha.map((c, i) => celulaEscala(t, dias[i], c, podeEditar, hoje)).join('')
            return `<tr>
                <th class="escala-nome" scope="row" title="${escEscala(`${t.nome} · ${t.cargo || ''}`)}">
                    <span class="escala-turma t${t.turma}">${LETRAS_TURMA_ESCALA[t.turma]}</span>
                    <span class="escala-nome-texto">${escEscala(nomeCurtoEscala(t.nome))}</span>
                    <small>${sabados} sáb</small>
                </th>${celulas}</tr>`
        }).join('')

        // Em campo por dia (sem ausências): o que o supervisor confere antes de agendar.
        const totais = dias.map((d, i) => {
            const qtd = doEstado.filter(t => {
                const c = (escala[t.usuario] || [])[i]
                return c && TRABALHA_ESCALA(c.s) && !c.au
            }).length
            const vazio = d >= inicio && dowEscala(d) !== 0 && !feriados[d] && qtd === 0
            return `<td class="escala-total${vazio ? ' alerta' : ''}">${d < inicio || dowEscala(d) === 0 || feriados[d] ? '' : qtd}</td>`
        }).join('')

        return `
            <tr class="escala-grupo"><th class="escala-nome" scope="rowgroup">${estado} · ${doEstado.length} técnicos · ${n} turma${n > 1 ? 's' : ''} no sábado</th>
                <td colspan="${dias.length}"></td></tr>
            ${linhas}
            <tr class="escala-rodape"><th class="escala-nome">Em campo</th>${totais}</tr>`
    }).join('')

    const fora = tecnicos.filter(t => t.fora && visiveis.includes(t.estado))
    local.innerHTML = `
        <table class="agenda-table escala-tabela">
            <thead><tr><th class="escala-nome">Técnico</th>${cabecalho}</tr></thead>
            <tbody>${corpo}</tbody>
        </table>
        ${fora.length ? `<div class="escala-fora">Fora da escala: ${fora.map(t => escEscala(nomeCurtoEscala(t.nome))).join(', ')}</div>` : ''}`
}

function celulaEscala(t, dia, c, podeEditar, hoje) {
    const info = SITUACOES_ESCALA[c.s] || SITUACOES_ESCALA.trabalho
    const classes = ['escala-celula', `s-${c.s === 'sabado_folga' ? 'domingo' : c.s}`]
    let rotulo = info.rotulo
    let titulo = `${nomeCurtoEscala(t.nome)} · ${brEscala(dia)} · ${info.titulo}`
    if (c.au) {
        classes.push('s-ausencia', /f[ée]rias/i.test(c.au) ? 'ferias' : '')
        rotulo = c.au.slice(0, 3).toUpperCase()
        titulo += ` · ${c.au}`
    }
    if (c.aj) {
        classes.push('ajustada')
        titulo += ` · troca: ${c.aj.motivo || ''} (${c.aj.por || ''})`
    }
    if (dia === hoje) classes.push('hoje')
    const clicavel = podeEditar && c.s !== 'antes'
    return `<td class="${classes.join(' ')}${clicavel ? ' editavel' : ''}" title="${escEscala(titulo)}"
        ${clicavel ? `onclick="abrirAjusteEscala('${escEscala(t.usuario)}', '${dia}')"` : ''}>${rotulo}</td>`
}

// Troca de um dia: Folga / Trabalho com motivo, ou volta ao cálculo automático.
function abrirAjusteEscala(usuario, dia) {
    const { tecnicos, dias, escala } = escalaTrabalho.dados || {}
    const t = (tecnicos || []).find(x => x.usuario === usuario)
    const c = (escala?.[usuario] || [])[dias.indexOf(dia)]
    if (!t || !c) return
    const atual = SITUACOES_ESCALA[c.s]?.titulo || c.s
    const u = escEscala(usuario)

    popup({
        titulo: 'Trocar dia da escala',
        linhas: [
            { texto: 'Técnico', elemento: `<b>${escEscala(t.nome)}</b>` },
            { texto: 'Dia', elemento: `<b>${NOMES_DIA_ESCALA[dowEscala(dia)]}, ${brEscala(dia)}</b>` },
            { texto: 'Situação', elemento: `<span>${escEscala(atual)}${c.aj ? ` <i>(trocado: ${escEscala(c.aj.motivo)})</i>` : ''}</span>` },
            { texto: 'Motivo', elemento: `<textarea id="escala-motivo" rows="3" maxlength="200" placeholder="Ex.: troca com Fulano, atendimento no sábado...">${escEscala(c.aj?.motivo || '')}</textarea>` }
        ],
        botoes: [
            { texto: 'Folga neste dia', img: 'cancel', funcao: `salvarAjusteEscala('${u}', '${dia}', 'FOLGA')` },
            { texto: 'Trabalho neste dia', img: 'concluido', funcao: `salvarAjusteEscala('${u}', '${dia}', 'TRABALHO')` },
            ...(c.aj ? [{ texto: 'Voltar ao automático', img: 'atualizar', funcao: `salvarAjusteEscala('${u}', '${dia}', null)` }] : [])
        ]
    })
}

async function salvarAjusteEscala(usuario, dia, situacao) {
    const motivo = document.getElementById('escala-motivo')?.value || ''
    if (situacao && motivo.trim().length < 3)
        return popup({ mensagem: 'Informe o motivo da troca.' })
    overlayAguarde()
    try {
        await chamarApiTecnicos('/escala/ajuste', { usuario, dia, situacao, motivo })
        removerPopup()
        removerOverlay()
        popup({ mensagem: situacao ? 'Escala alterada.' : 'Dia voltou ao automático.', imagem: 'imagens/concluido.png', tempo: 3 })
        await carregarEscalaTrabalho()
    } catch (erro) {
        removerOverlay()
        popup({ mensagem: erro.message })
    }
}

// Turmas: quantas revezam o sábado em cada estado e em qual turma está cada técnico.
function abrirTurmasEscala() {
    const { tecnicos, regioes } = escalaTrabalho.dados || {}
    if (!tecnicos) return
    const estados = [...new Set(tecnicos.map(t => t.estado))].sort()

    const blocos = estados.map(estado => {
        const n = regioes[estado] || 2
        const doEstado = tecnicos.filter(t => t.estado === estado).sort((a, b) => a.nome.localeCompare(b.nome))
        const linhas = doEstado.map(t => `
            <tr data-usuario="${escEscala(t.usuario)}" data-estado="${estado}" data-cargo="${escEscala(t.cargo || '')}" data-nome="${escEscala(t.nome)}">
                <td>${escEscala(t.nome)}<small>${escEscala(t.cargo || '')}</small></td>
                <td><select class="escala-sel-turma">${Array.from({ length: n }, (_, i) =>
                    `<option value="${i}"${i === t.turma ? ' selected' : ''}>Turma ${LETRAS_TURMA_ESCALA[i]}</option>`).join('')}</select></td>
                <td><label class="escala-fora-check"><input type="checkbox" class="escala-sel-fora"${t.fora ? ' checked' : ''}> fora</label></td>
            </tr>`).join('')
        return `
            <div class="escala-turmas-estado" data-estado="${estado}">
                <div class="escala-turmas-topo">
                    <b>${estado}</b>
                    <label>Turmas no sábado
                        <select class="escala-sel-qtd" onchange="mudarQtdTurmasEscala('${estado}', this.value)">
                            ${[1, 2, 3, 4, 5, 6].map(i => `<option${i === n ? ' selected' : ''}>${i}</option>`).join('')}
                        </select>
                    </label>
                    <button type="button" onclick="distribuirTurmasEscala('${estado}')">Distribuir igualmente</button>
                    <span class="escala-turmas-resumo"></span>
                </div>
                <table class="escala-turmas-tabela"><tbody>${linhas}</tbody></table>
            </div>`
    }).join('')

    popup({
        titulo: 'Turmas da escala',
        elemento: `<div class="escala-turmas">
            <p>Cada turma trabalha um sábado e folga os seguintes (3 turmas = um sábado a cada 3 semanas).
            Na semana do sábado trabalhado o sistema dá a folga de um dia útil, girando de segunda a sexta.
            "Fora" = não entra na escala (ex.: pré-vendas).</p>
            ${blocos}</div>`,
        botoes: [{ texto: 'Salvar turmas', img: 'concluido', funcao: 'salvarTurmasEscala()' }]
    })
    estados.forEach(atualizarResumoTurmasEscala)
    document.querySelectorAll('.escala-turmas select, .escala-turmas input').forEach(el =>
        el.addEventListener('change', () => atualizarResumoTurmasEscala(el.closest('.escala-turmas-estado').dataset.estado)))
}

function blocoTurmasEscala(estado) {
    return [...document.querySelectorAll('.escala-turmas-estado')].find(b => b.dataset.estado === estado)
}

function atualizarResumoTurmasEscala(estado) {
    const bloco = blocoTurmasEscala(estado)
    if (!bloco) return
    const n = Number(bloco.querySelector('.escala-sel-qtd').value)
    const contagem = Array(n).fill(0)
    bloco.querySelectorAll('tr[data-usuario]').forEach(tr => {
        if (!tr.querySelector('.escala-sel-fora').checked) contagem[Number(tr.querySelector('.escala-sel-turma').value)]++
    })
    bloco.querySelector('.escala-turmas-resumo').textContent =
        contagem.map((q, i) => `${LETRAS_TURMA_ESCALA[i]}: ${q}`).join(' · ') + ' por sábado'
}

function mudarQtdTurmasEscala(estado, valor) {
    const n = Number(valor)
    const bloco = blocoTurmasEscala(estado)
    bloco.querySelectorAll('.escala-sel-turma').forEach(sel => {
        const atual = Math.min(Number(sel.value), n - 1)
        sel.innerHTML = Array.from({ length: n }, (_, i) =>
            `<option value="${i}"${i === atual ? ' selected' : ''}>Turma ${LETRAS_TURMA_ESCALA[i]}</option>`).join('')
    })
    distribuirTurmasEscala(estado)
}

// Rodízio com os encarregados primeiro: cada turma fica com um encarregado, se houver.
function distribuirTurmasEscala(estado) {
    const bloco = blocoTurmasEscala(estado)
    const n = Number(bloco.querySelector('.escala-sel-qtd').value)
    const linhas = [...bloco.querySelectorAll('tr[data-usuario]')]
        .filter(tr => !tr.querySelector('.escala-sel-fora').checked)
        .sort((a, b) => /ENCARREG/i.test(b.dataset.cargo) - /ENCARREG/i.test(a.dataset.cargo) || a.dataset.nome.localeCompare(b.dataset.nome))
    linhas.forEach((tr, i) => { tr.querySelector('.escala-sel-turma').value = String(i % n) })
    atualizarResumoTurmasEscala(estado)
}

async function salvarTurmasEscala() {
    const regioes = [...document.querySelectorAll('.escala-turmas-estado')].map(b => ({
        estado: b.dataset.estado, turmas: Number(b.querySelector('.escala-sel-qtd').value)
    }))
    const tecnicos = [...document.querySelectorAll('.escala-turmas tr[data-usuario]')].map(tr => ({
        usuario: tr.dataset.usuario,
        turma: Number(tr.querySelector('.escala-sel-turma').value),
        fora: tr.querySelector('.escala-sel-fora').checked
    }))
    overlayAguarde()
    try {
        await chamarApiTecnicos('/escala/turmas', { regioes, tecnicos })
        removerPopup()
        removerOverlay()
        popup({ mensagem: 'Turmas salvas.', imagem: 'imagens/concluido.png', tempo: 3 })
        await carregarEscalaTrabalho()
    } catch (erro) {
        removerOverlay()
        popup({ mensagem: erro.message })
    }
}

// Excel do mês (para imprimir e divulgar à equipe), com as mesmas cores da tela.
async function baixarExcelEscala() {
    const dados = escalaTrabalho.dados
    if (!dados) return
    const { dias, tecnicos, escala } = dados
    const cores = { sabado: 'FFBFDBFE', folga: 'FFFDE68A', domingo: 'FFE5E7EB', sabado_folga: 'FFE5E7EB', feriado: 'FFDDD6FE' }
    const rotulos = { trabalho: 'T', sabado: 'SÁB', folga: 'F', domingo: '', sabado_folga: '', feriado: 'FER', antes: '' }

    const livro = new ExcelJS.Workbook()
    const titulo = `Escala ${MESES_ESCALA_TRABALHO[escalaTrabalho.mes]} ${escalaTrabalho.ano}`
    const aba = livro.addWorksheet(titulo.slice(0, 31))
    aba.addRow([`${titulo} · segunda a sábado 08h00–17h24 · domingo folga · T trabalho · SÁB sábado trabalhado · F folga da semana · FER feriado`])
    aba.addRow(['Estado', 'Turma', 'Técnico', ...dias.map(d => `${LETRAS_DIA_ESCALA[dowEscala(d)]} ${d.slice(8)}`)])
    aba.getRow(2).font = { bold: true }

    const visiveis = tecnicos.filter(t => !t.fora && (escalaTrabalho.estado === 'TODOS' || t.estado === escalaTrabalho.estado))
        .sort((a, b) => a.estado.localeCompare(b.estado) || a.turma - b.turma || a.nome.localeCompare(b.nome))
    for (const t of visiveis) {
        const linha = escala[t.usuario] || []
        const row = aba.addRow([t.estado, LETRAS_TURMA_ESCALA[t.turma], t.nome,
            ...linha.map(c => c.au ? c.au.slice(0, 3).toUpperCase() : rotulos[c.s] ?? '')])
        linha.forEach((c, i) => {
            const cor = c.au ? 'FFFECACA' : cores[c.s]
            const cel = row.getCell(4 + i)
            cel.alignment = { horizontal: 'center' }
            if (cor) cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cor } }
        })
    }
    aba.getColumn(3).width = 40
    dias.forEach((_, i) => { aba.getColumn(4 + i).width = 5 })

    const buffer = await livro.xlsx.writeBuffer()
    saveAs(new Blob([buffer]), `${titulo}.xlsx`)
}
