// ---------------------------------------------------------------------------
// Agenda → Produtividade dos técnicos (03/12/2026). Só adm, diretoria, fin e gerência.
// Índice = valor dos itens de SERVIÇO dos chamados concluídos em que a pessoa trabalhou ÷ custo direto dela
// (o que foi pago para ela: salário na competência, benefícios, alimentação, reembolsos, LPU de parceiro).
// O servidor (gcs SCRIPTS/produtividade.js, rota financeiro/produtividade) nunca manda valores em R$: só o índice,
// chamados e dias. Marco zero 01/06/2026 (antes os chamados quase não registravam o técnico).
// ---------------------------------------------------------------------------

const prodTec = { dados: null, tipo: 'TODOS', ordem: 'indice_3m', busca: '' }
const PODE_PRODUTIVIDADE = () => ['adm', 'diretoria', 'fin', 'gerente'].includes(acesso?.permissao)
const MESES_CURTOS_PROD = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const mesProd = ym => `${MESES_CURTOS_PROD[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`
const numProd = v => v == null ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: v < 10 ? 1 : 0, maximumFractionDigits: v < 10 ? 1 : 0 })

async function telaProdutividade() {
    if (!PODE_PRODUTIVIDADE()) return telaAgenda()
    tela.innerHTML = molduraAgendaEscala('produtividade', {
        area: '<div class="agenda-box prod-box"><div class="agenda-table-wrap" id="prod-tabela"><div class="prod-carregando">Calculando a produtividade… (a primeira vez do dia pode levar meio minuto)</div></div></div>',
        painel: `
            <small class="agd-rotulo">Quem</small>
            <div class="escala-estados" id="prod-tipos"></div>
            <small class="agd-rotulo">Ordenar por</small>
            <div class="escala-estados" id="prod-ordem"></div>
            <div class="campo-pesquisa"><span>Pesquisar</span><input type="search" placeholder="Nome" oninput="prodTec.busca = this.value; desenharProdutividade()"></div>
            <hr>
            <small class="agd-rotulo">Como ler</small>
            <div class="escala-regra prod-regra">
                <b>Índice</b> = quanto de serviço a pessoa gerou para cada R$ 1 que custou.<br>
                <b>Gerado:</b> itens de serviço dos orçamentos dos chamados <u>concluídos</u> em que ela trabalhou, divididos entre os técnicos pelo número de registros de cada um.<br>
                <b>Custo:</b> o que foi pago para ela (salário no mês de competência, benefícios, alimentação, reembolsos, LPU). Encargos e veículos ficam fora.<br>
                <b>Cores:</b> comparadas à mediana do grupo nos 3 últimos meses.<br>
                Por mês o índice oscila (uma obra grande concluída cai num mês só): olhe os 3 meses e o período.<br>
                <b>Desde 01/06/2026</b>, quando os chamados passaram a registrar o técnico. Nenhum valor em R$ aparece aqui.
            </div>
            <div id="prod-atualizado" class="prod-atualizado"></div>`
    })
    try {
        prodTec.dados = await apiFin('produtividade')
        desenharProdutividade()
    } catch (err) {
        const el = document.getElementById('prod-tabela')
        if (el) el.innerHTML = `<div class="prod-carregando">Não deu para calcular: ${escEscala(err?.message || '')}</div>`
    }
}

function desenharProdutividade() {
    const d = prodTec.dados
    const el = document.getElementById('prod-tabela')
    if (!d || !el) return
    const chip = (grupo, id, texto) => `<button type="button" class="escala-chip ${prodTec[grupo] === id ? 'ativo' : ''}" onclick="prodTec['${grupo}'] = '${id}'; desenharProdutividade()">${texto}</button>`
    document.getElementById('prod-tipos').innerHTML = chip('tipo', 'TODOS', 'Todos') + chip('tipo', 'EQUIPE', 'Equipe') + chip('tipo', 'PARCEIRO', 'Parceiros')
    document.getElementById('prod-ordem').innerHTML = chip('ordem', 'indice_3m', 'Índice 3 meses') + chip('ordem', 'indice', 'Índice período') + chip('ordem', 'dias', 'Dias') + chip('ordem', 'chamados', 'Chamados')
    const at = document.getElementById('prod-atualizado')
    if (at) at.textContent = `Calculado em ${new Date(d.calculado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · recalcula a cada 2 h`

    const busca = String(prodTec.busca || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    const lista = d.tecnicos
        .filter(t => prodTec.tipo === 'TODOS' || t.tipo === prodTec.tipo || (prodTec.tipo === 'EQUIPE' && t.tipo === 'OUTRO'))
        .filter(t => !busca || t.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(busca))
        .sort((a, b) => (b[prodTec.ordem] ?? -1) - (a[prodTec.ordem] ?? -1))
    const med = d.mediana
    const faixa = v => v == null || med == null ? 'sem' : v >= med * 1.5 ? 'alto' : v >= med * 0.75 ? 'medio' : v >= med * 0.4 ? 'baixo' : 'critico'
    const celula = (v, extra = '') => `<td class="prod-ind prod-${faixa(v)}" ${extra}>${numProd(v)}</td>`
    const pouca = t => t.dias < 10

    el.innerHTML = `
        <table class="prod-tabela">
            <thead><tr>
                <th>Técnico</th><th title="Últimos 3 meses fechados: ${d.ultimos_3.map(mesProd).join(', ')}">3 meses</th><th>Período</th>
                ${d.meses.map(m => `<th class="prod-mes">${mesProd(m)}</th>`).join('')}
                <th title="Dias com registro em chamado">Dias</th><th title="Chamados em que trabalhou">Chamados</th>
            </tr></thead>
            <tbody>${lista.map(t => `
                <tr class="${pouca(t) ? 'prod-pouca' : ''}" title="${pouca(t) ? 'Pouca base (menos de 10 dias com registro): o índice ainda não diz muito.' : ''}">
                    <td class="prod-nome"><b>${escEscala(nomeCurtoEscala(t.nome))}</b><small>${t.tipo === 'PARCEIRO' ? 'Parceiro' : t.tipo === 'EQUIPE' ? 'Equipe' : ''}${t.sem_custo ? ' · sem custo ligado ao CPF' : ''}</small></td>
                    ${celula(t.indice_3m)}${celula(t.indice)}
                    ${d.meses.map(m => {
                        const x = t.meses[m]
                        return x ? celula(x.indice, `title="${mesProd(m)}: ${x.chamados} chamado(s), ${x.concluidos} concluído(s), ${x.dias} dia(s)"`) : '<td class="prod-ind prod-vazio">·</td>'
                    }).join('')}
                    <td class="prod-num">${t.dias}</td><td class="prod-num">${t.chamados}</td>
                </tr>`).join('') || `<tr><td colspan="${d.meses.length + 5}" class="prod-carregando">Ninguém com esse filtro.</td></tr>`}
            </tbody>
        </table>
        <div class="prod-legenda">
            <span><i class="prod-alto"></i>Acima de 1,5× a mediana (${numProd(med)})</span>
            <span><i class="prod-medio"></i>Perto da mediana</span>
            <span><i class="prod-baixo"></i>Abaixo</span>
            <span><i class="prod-critico"></i>Muito abaixo (menos de 40%)</span>
            <span><i class="prod-sem"></i>Sem custo no mês (índice não calculado)</span>
        </div>`
}
