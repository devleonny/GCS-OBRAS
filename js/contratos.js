// Contratos no layout financeiro (04/12/2026): janela branca com o título e as ações na barra do topo, uma
// linha por contrato (nada quebra linha), funil em cada coluna, paginação no rodapé. Clique na linha abre o contrato.
const POR_PAGINA_CONTRATOS = 50

async function telaContratos() {

    try {

        if (typeof recolherMenuPrincipalFin === 'function') recolherMenuPrincipalFin()

        const botoes = [
            pode('contratos.adicionar') ? `<button type="button" onclick="gerenciarContrato()" title="Cadastrar um contrato novo">${iconeFin('incluir')} Novo contrato</button>` : ''
        ].join('')

        tela.innerHTML = `
            <div class="fis-pagina fin-tela fin-uma-linha ctr-tela">
                <section class="fin-janela">
                    <header class="fin-janela-topo">
                        <h2>Contratos</h2>
                        <div class="fin-barra">${botoes}</div>
                    </header>
                    <div class="fin-tabela-area" data-tabela-contratos></div>
                </section>
            </div>`

        delete controles.contratos
        const area = tela.querySelector('[data-tabela-contratos]')
        area.innerHTML = await modTab({
            base: 'contratos',
            criarLinha: 'criarLinhaContrato',
            body: 'contratos',
            pag: 'contratos',
            caber: true,
            limite: POR_PAGINA_CONTRATOS,
            funcaoAdicional: ['aposCarregarContratos'],
            colunas: {
                'Contrato': { chave: 'contrato' },
                'Cliente': { chave: 'snapshots.nomeCliente', principal: true },
                'Estado': { chave: 'snapshots.estado' },
                'Cidade': { chave: 'snapshots.cidade' },
                'CNPJ': { chave: 'snapshots.cnpj' },
                'Endereço': { chave: 'snapshots.endereco' },
                'Valor': { chave: 'valor_total', tipoPesquisa: 'valor' },
                'Data vencimento': { chave: 'data_vencimento', tipoPesquisa: 'data' },
                'Anexos': {},
                'Usuário': { chave: 'usuario' },
                'Observação': { chave: 'observacao' }
            }
        })
        area.querySelector('.modtab')?.insertAdjacentHTML('beforeend', '<div class="fin-rodape" data-rodape-contratos></div>')

        await paginacao('contratos')

        removerOverlay()

    } catch (err) {
        console.error(err)
        removerOverlay()
        popup({ mensagem: 'Falha ao abrir a tabela de Contratos: Fale com o suporte.' })
    }

}

async function aposCarregarContratos() {
    if (typeof cabecalhoAvancadoTabela === 'function')
        await cabecalhoAvancadoTabela('contratos', { prefKey: 'contratos' })
    desenharRodapeContratos()
}

function desenharRodapeContratos() {
    const alvo = document.querySelector('[data-rodape-contratos]')
    const ctrl = controles.contratos
    if (!alvo || !ctrl) return
    const porPagina = Number(ctrl.limite) || POR_PAGINA_CONTRATOS
    const total = Number(document.getElementById('resultados_contratos')?.textContent) || 0
    const paginas = Math.max(1, Number(ctrl.total) || 1)
    const pagina = Math.min(ctrl.pagina || 1, paginas)
    const inicio = total ? (pagina - 1) * porPagina + 1 : 0
    const fim = Math.min(total, pagina * porPagina)
    const botao = (texto, destino, ativo, titulo = '') =>
        `<button type="button" ${ativo ? `onclick="irPaginaContratos(${destino})"` : 'disabled'} ${titulo ? `title="${titulo}"` : ''}>${texto}</button>`
    alvo.innerHTML = `
        <span class="fin-rodape-info"><span>${inicio} - ${fim} de ${total.toLocaleString('pt-BR')} contrato${total === 1 ? '' : 's'}</span>${typeof filtrosAtivosRodapeCab === 'function' ? filtrosAtivosRodapeCab(ctrl.pag) : ''}</span>
        <div class="fin-paginas">
            ${botao('|‹', 1, pagina > 1, 'Primeira página')}
            ${botao('‹ anterior', pagina - 1, pagina > 1)}
            <label>Página <input type="number" min="1" max="${paginas}" value="${pagina}" onchange="irPaginaContratos(this.value)"></label>
            <span>de ${paginas.toLocaleString('pt-BR')}</span>
            ${botao('próximo ›', pagina + 1, pagina < paginas)}
            ${botao('›|', paginas, pagina < paginas, 'Última página')}
        </div>`
}

async function irPaginaContratos(n) {
    const ctrl = controles.contratos
    if (!ctrl) return
    const pagina = Math.min(Math.max(1, parseInt(n) || 1), Math.max(1, Number(ctrl.total) || 1))
    if (pagina === ctrl.pagina) return desenharRodapeContratos()
    ctrl.pagina = pagina
    await paginacao('contratos')
}

function criarLinhaContrato(dados) {

    const {
        id,
        usuario,
        contrato,
        anexos,
        observacao,
        valor_total,
        data_vencimento,
        snapshots
    } = dados || {}

    const { cidade, estado, cnpj, endereco, nomeCliente } = snapshots || {}
    const esc = v => typeof escFin === 'function' ? escFin(v ?? '') : (v ?? '')
    const textoObs = String(observacao || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

    const listaAnexos = Object.values(anexos || {}).filter(a => a?.link)
    const divAnexos = listaAnexos.length
        ? `<span class="fin-uma-celula ctr-anexos">${listaAnexos.map(a => `
            <a href="#" title="${esc(a.nome)}" onclick="event.preventDefault(); event.stopPropagation(); abrirArquivo('${esc(a.link)}')">${iconeFin('anexo')}<span>${esc(a.nome)}</span></a>`).join('')}</span>`
        : '<span class="ctr-sem-anexo" title="Contrato sem anexo">Sem anexo</span>'

    return `
        <tr class="ctr-linha" onclick="gerenciarContrato('${id}')" title="Abrir o contrato">
            <td><span class="tag-pendencias">${esc(contrato)}</span></td>
            <td class="fin-obs"><span class="fin-uma-celula"><span class="fin-obs-txt" title="${esc(nomeCliente)}">${esc(nomeCliente)}</span></span></td>
            <td>${esc(estado)}</td>
            <td>${esc(cidade)}</td>
            <td>${esc(cnpj)}</td>
            <td class="fin-obs"><span class="fin-uma-celula"><span class="fin-obs-txt" title="${esc(endereco)}">${esc(endereco)}</span></span></td>
            <td>${dinheiro(valor_total)}</td>
            <td>${conversorDt(data_vencimento)}</td>
            <td class="fin-obs">${divAnexos}</td>
            <td>${esc(usuario)}</td>
            <td class="fin-obs"><span class="fin-uma-celula"><span class="fin-obs-txt" title="${esc(textoObs)}">${esc(textoObs)}</span></span></td>
        </tr>
    `

}

async function gerenciarContrato(id) {

    try {

        overlayAguarde()

        const {
            anexos,
            cliente,
            observacao,
            valor_total,
            data_vencimento
        } = id ? await recuperarDado('contratos', id) || {} : {}

        const { nome } = id ? await recuperarDado('clientes', cliente) || {} : {}

        const divAnexos = Object
            .entries(anexos || {})
            .map(([idAnexo, anexo]) => criarAnexoVisual(anexo.nome, anexo.link))
            .join('')

        controlesCxOpcoes.cliente = {
            base: 'clientes',
            retornar: ['nome'],
            colunas: {
                'Nome': { chave: 'nome' },
                'CNPJ / CPF': { chave: 'cnpj' },
                'Endereço': { chave: 'endereco' },
                'Estado': { chave: 'estado' },
                'Cidade': { chave: 'cidade' }
            }
        }

        const linhas = [
            {
                texto: 'Cliente',
                elemento: `
                <span ${cliente ? `id="${cliente}"` : ''}
                    class="opcoes"
                    name="cliente"
                    onclick="cxOpcoes('cliente')">
                        ${nome || 'Selecionar'}
                </span>
            `
            },
            {
                texto: 'Data de Vencimento',
                elemento: `<input type="date" name="data_vencimento" value="${data_vencimento || ''}">`
            },
            {
                texto: 'Valor',
                elemento: `<div style="${horizontal}; gap: 3px;">R$ <input name="valor_total" type="Number" value="${valor_total || ''}"></div>`
            },
            {
                texto: 'Anexos',
                elemento: `
                <div style="${vertical}; gap: 1rem;">
                    <input id="anexos" type="file">
                    <div class="local-anexos">${divAnexos || ''}</div>
                </div>
                `
            },
            {
                texto: 'Observação',
                editor: observacao || ''
            }

        ]

        const botoes = [
            {
                texto: 'Salvar',
                img: 'concluido',
                funcao: id ? `salvarContrato('${id}')` : `salvarContrato()`
            }
        ]

        popup({
            titulo: 'Gerenciar Contrato',
            linhas,
            botoes
        })

    } catch (err) {

        console.error(err)
        popup({ mensagem: 'Falha ao abrir o contrato: Fale com o suporte.' })

    }

}

async function salvarContrato(id = null) {

    try {

        overlayAguarde()

        const cliente = document.querySelector('[name="cliente"]')?.id

        if (!cliente)
            return popup({ mensagem: 'Não deixe o campo cliente em branco' })

        const { anexos, usuario } = id
            ? await recuperarDado('contratos', id) || {}
            : {}

        id = id || crypto.randomUUID()

        const input = document.getElementById('anexos')
        const novosAnexos = await anexosOcorrencias(input)

        const contrato = {
            anexos: {
                ...anexos,
                ...novosAnexos
            },
            usuario: usuario || acesso.usuario,
            cliente: obVal('cliente'),
            data_vencimento: obVal('data_vencimento'),
            valor_total: Number(obVal('valor_total')),
            observacao: document.querySelector('.editor-conteudo')?.innerHTML || null
        }

        // Padrão de resposta do GCS;
        const { mensagem } = await enviar(`contratos/${id}`, contrato)
        if (mensagem)
            return popup({ mensagem })

        removerTodosPopups()
        if (document.querySelector('.ctr-tela')) await telaContratos()

    } catch (err) {
        console.error(err)
        popup({ mensagem: 'Falha ao salvar o contrato: Fale com o suporte.' })
    }


}