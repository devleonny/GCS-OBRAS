// Conteúdo do Almanaque CFTV (tela e desenhos em js/almanaque_cftv.js; 05/12/2026).
// Cada capítulo: { id, titulo, resumo, html() }. O html() é chamado ao abrir e na busca.
// Este arquivo é público como o resto do site: nada de cliente, preço ou dado interno aqui. Os capítulos
// "Nos orçamentos da GCS" e "Onde entra a IA" (restrito: true) vêm do servidor, só para os usuários liberados.

function almTabela(cabecalho, linhas) {
    return `<div class="alm-tabela-rolagem"><table class="alm-tabela">
        <thead><tr>${cabecalho.map(c => `<th>${c}</th>`).join('')}</tr></thead>
        <tbody>${linhas.map(l => `<tr>${l.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`
}

function almNota(titulo, texto, tipo = '') {
    return `<div class="alm-caixa ${tipo}"><span class="alm-caixa-titulo">${titulo}</span>${texto}</div>`
}

function almCartoes(itens) {
    return `<div class="alm-grade">${itens.map(([desenho, titulo, texto]) => `
        <div class="alm-cartao">${desenho}<h4>${titulo}</h4><p>${texto}</p></div>`).join('')}</div>`
}

const ALM_CAPITULOS = [
    {
        id: 'comeco',
        titulo: 'O mapa do CFTV',
        resumo: 'O que é um sistema de CFTV, de que partes ele é feito e como ler este almanaque.',
        html: () => `
            <p><b>CFTV</b> quer dizer <b>Circuito Fechado de TV</b>: câmeras cujas imagens vão para um lugar
            controlado (um gravador, um monitor, um app), e não para a TV aberta. Em inglês, o nome é <b>CCTV</b>.
            Hoje quase tudo é digital e em rede, mas o nome antigo ficou.</p>

            ${almFigCadeia()}

            <h3>As cinco perguntas de qualquer projeto</h3>
            <ol>
                <li><b>O que eu preciso ver, e com quanto detalhe?</b> Ver que tem alguém no estoque é diferente de reconhecer o rosto de quem entrou. Isso define câmera, lente e posição (capítulos 3 e 4).</li>
                <li><b>Como a imagem chega até o gravador?</b> Cabo coaxial, cabo de rede, fibra ou sem fio. Isso define a infraestrutura (capítulos 6, 8 e 9).</li>
                <li><b>De onde vem a energia?</b> Fonte, PoE pelo próprio cabo de rede, nobreak (capítulo 7).</li>
                <li><b>Onde e por quanto tempo grava?</b> DVR ou NVR, quantidade de HD, quantos dias guardados (capítulo 5).</li>
                <li><b>Quem vê, e de onde?</b> Monitor na loja, app no celular, central de monitoramento (capítulo 10).</li>
            </ol>

            ${almNota('Como usar', `<p>Os capítulos seguem a ordem da cadeia acima e terminam no que o setor de orçamentos faz:
                transformar uma planta de loja em lista de materiais e mão de obra (capítulo 12). A busca, à esquerda,
                procura em todos os capítulos, e o glossário (capítulo 15) explica as siglas.</p>`, 'dica')}

            <h3>Os dois mundos: analógico e IP</h3>
            <p>Existem duas famílias de sistema, e quase todo o resto depende de qual delas está em uso:</p>
            ${almTabela(['', 'Analógico (HD)', 'IP (rede)'], [
                ['Câmera', 'manda vídeo "puro" pelo cabo', 'é um pequeno computador: comprime o vídeo e manda pela rede'],
                ['Cabo', 'coaxial (ou cabo de rede com balun)', 'cabo de rede UTP (ou fibra, ou Wi-Fi)'],
                ['Gravador', '<b>DVR</b>', '<b>NVR</b>'],
                ['Energia', 'fonte separada (ou power balun)', 'PoE: pelo próprio cabo de rede'],
                ['Onde aparece hoje', 'manutenção e ampliação de sistemas antigos, obras de baixo custo', 'praticamente todo projeto novo']
            ])}
            <p>O capítulo 2 explica os dois em detalhe.</p>`
    },

    {
        id: 'sistemas',
        titulo: 'Analógico, IP e híbrido',
        resumo: 'Como cada tipo de sistema é ligado, por que o IP domina os projetos novos e onde o analógico ainda aparece.',
        html: () => `
            <h3>Sistema analógico (HD analógico)</h3>
            <p>A câmera analógica captura a imagem e manda o sinal de vídeo direto pelo cabo, sem comprimir.
            Quem digitaliza, comprime e grava é o <b>DVR</b> (Digital Video Recorder). As câmeras analógicas antigas eram de baixa
            resolução; desde ~2015, as tecnologias <b>HD analógicas</b> chegam a 2, 4 e até 8 MP no mesmo cabo coaxial:</p>
            ${almTabela(['Tecnologia', 'De quem', 'Observação'], [
                ['HD-CVI', 'Dahua (e Intelbras)', 'base do "Multi HD" da Intelbras'],
                ['HD-TVI', 'Hikvision (Turbo HD)', 'câmeras DS-2CE…'],
                ['AHD', 'padrão aberto, vários fabricantes', 'comum em linhas mais baratas'],
                ['Multi HD', 'Intelbras (câmeras VHD, DVRs MHDX)', 'câmera e DVR aceitam vários padrões: escolhe-se no menu ou por chave']
            ])}
            ${almFigAnalogico()}
            <p>Cada câmera tem <b>o seu cabo</b> até o DVR (ligação em estrela) e precisa de energia separada:
            uma fonte 12 V perto da câmera, uma fonte central com cabo de energia junto, ou um <b>power balun</b>,
            que manda vídeo e energia pelo cabo de rede.</p>

            <h4>Balun</h4>
            <p>"Balun" vem de <i>balanced/unbalanced</i>. Ele converte o sinal do coaxial (desbalanceado) para um par do cabo de rede
            (balanceado), e vice-versa. Vai sempre <b>em par</b>: um junto da câmera e outro junto do DVR. Assim, dá para usar cabo
            de rede, mais barato e fácil de passar, num sistema analógico.</p>
            <ul>
                <li><b>Passivo</b>: não usa energia; distâncias menores.</li>
                <li><b>Ativo</b>: amplifica o sinal; alcança mais longe (ex.: Intelbras VB 1001 WP).</li>
                <li><b>Power balun</b>: leva também a energia das câmeras por outros pares do mesmo cabo (ex.: VB 1016 WP, 16 canais, no rack).</li>
            </ul>

            <h3>Sistema IP</h3>
            <p>A câmera IP é um pequeno computador: ela mesma comprime o vídeo (H.264/H.265) e o envia pela rede, como
            qualquer equipamento de informática. O <b>NVR</b> (Network Video Recorder) recebe esse vídeo já pronto e grava.</p>
            ${almFigIpPequeno()}
            ${almFigIpRack()}

            <h3>Comparando</h3>
            ${almTabela(['Critério', 'Analógico HD', 'IP'], [
                ['Resolução', 'até 8 MP, na prática 2–5 MP', 'de 2 a 12 MP ou mais'],
                ['Distância de cabo', 'coaxial: centenas de metros', 'UTP: 100 m (mais com extensor ou fibra)'],
                ['Energia', 'fonte separada ou power balun', 'PoE, um cabo só'],
                ['Recursos inteligentes', 'poucos (alguns no DVR)', 'muitos: linha virtual, face, contagem, placa…'],
                ['Áudio, alarme, microSD', 'limitado', 'comum'],
                ['Cabeamento existente', 'aproveita coaxial antigo', 'pede cabo de rede (ou adaptadores)'],
                ['Custo', 'câmera e DVR mais baratos', 'um pouco mais caro, caindo a cada ano'],
                ['Projeto novo', 'raro', 'padrão']
            ])}

            <h3>Híbrido: XVR e DVR com canais IP</h3>
            <p>Muitos DVRs atuais aceitam também algumas câmeras IP (são chamados de <b>XVR</b> ou "híbridos").
            Isso permite <b>migrar aos poucos</b>: mantém as analógicas que funcionam e acrescenta IP onde precisa de mais recurso.</p>

            ${almNota('Na prática da GCS', `<p>Nos orçamentos, câmera IP é a regra. Câmera analógica Multi HD (ex.: Intelbras VHD 1230 B G8),
                balun e power balun ainda aparecem, quase sempre em manutenção, troca ou ampliação de sistemas que já existiam.</p>`, 'dica')}`
    },

    {
        id: 'cameras',
        titulo: 'Tipos de câmeras e especificações',
        resumo: 'Formatos de câmera, para que serve cada um e como ler um datasheet sem se perder.',
        html: () => `
            <h3>Formatos</h3>
            ${almCartoes([
                [almCamCartao('dome'), 'Dome', 'A mais usada em ambiente interno. Discreta, difícil de ver para onde aponta, resiste a vandalismo (com IK10). Fica no teto.'],
                [almCamCartao('bullet'), 'Bullet', 'Tubo com "aba". Comum em área externa e corredores longos. Visível, o que também inibe. Fácil de apontar.'],
                [almCamCartao('turret'), 'Turret / eyeball', 'Esfera em um anel. Sem a cúpula, não reflete o IR, e a imagem noturna fica melhor. Muito usada hoje.'],
                [almCamCartao('ptz'), 'Speed dome (PTZ)', 'Gira (pan), inclina (tilt) e aproxima (zoom). Para pátios, estacionamentos e áreas grandes com operador. Comandada por mesa controladora ou app.'],
                [almCamCartao('fisheye'), 'Fisheye (360°)', 'Uma câmera vê o ambiente inteiro de cima. Boa para panorama; ruim para detalhe nas bordas.'],
                [almCamCartao('contador'), 'Contador de fluxo (3D)', 'Duas lentes, instalada no teto sobre a porta, olhando para baixo. Conta entrada e saída com alta precisão.'],
                [almCamCartao('corporal'), 'Corporal (body cam)', 'Usada pelo vigilante ou fiscal. Grava e descarrega numa base. Ex.: Hikvision DS-MH2311, presente nos orçamentos.'],
                [almCamCartao('cubo'), 'Cubo / Wi-Fi', 'Câmera doméstica, de mesa. Raramente entra em projeto comercial: depende de Wi-Fi e da nuvem do fabricante.']
            ])}

            <h3>Como ler um datasheet</h3>
            ${almTabela(['Especificação', 'O que significa', 'Valor típico em loja'], [
                ['Resolução (MP)', 'quantos pixels a imagem tem. Mais pixels = mais detalhe, mais HD e mais banda', '2 MP (1080p); 4 MP em pontos críticos'],
                ['Sensor', 'tamanho do "chip" que capta a luz (1/2,7", 1/2,8", 1/1,8"…). Maior = melhor à noite', '1/2,7" ou 1/2,8"'],
                ['Lente (mm)', 'distância focal: define o ângulo de visão (capítulo 4)', '2,8 mm (ângulo aberto)'],
                ['Varifocal / motorizada', 'lente com zoom ajustável à mão ou pelo software', 'em corredores longos e áreas externas'],
                ['IR (m)', 'alcance do infravermelho no escuro total (imagem em preto e branco)', '20–30 m'],
                ['Full Color / Starlight', 'colorido à noite, com pouca luz ou com luz branca própria', 'fachadas, estacionamentos'],
                ['WDR (dB)', 'faixa dinâmica: lida com claro e escuro ao mesmo tempo (porta, vitrine). "WDR real" (120 dB) é melhor que o digital (DWDR)', '120 dB quando há contraluz'],
                ['IP66 / IP67', 'proteção contra poeira e água', 'externo: IP66 ou IP67'],
                ['IK10', 'resistência a impacto (vandalismo)', 'locais ao alcance da mão'],
                ['Compressão', 'H.264, H.265, H.265+ / Smart Codec. H.265 usa ~metade da banda e do HD', 'H.265'],
                ['Alimentação', 'PoE (802.3af) e/ou 12 V', 'PoE'],
                ['Consumo (W)', 'quanto a câmera gasta (sobe à noite com IR)', '4–8 W'],
                ['Recursos inteligentes', 'linha virtual, intrusão, detecção de pessoa/veículo, face, contagem', 'cada vez mais comum mesmo nas de entrada'],
                ['Microfone, áudio, alarme, microSD', 'extras: escuta, entrada de sensor, gravação local de reserva', 'conforme a necessidade']
            ])}

            <h3>Entendendo os códigos dos modelos</h3>
            <p><b>Intelbras</b> (em geral): <code>VIP 1230 D G5</code> = <b>VIP</b> câmera IP (as analógicas são <b>VHD</b>),
            <b>1</b>000 = série, <b>2</b> = 2 MP, <b>30</b> = 30 m de IR, <b>D</b> = dome (<b>B</b> = bullet), <b>G5</b> = 5ª geração.</p>
            <p><b>Hikvision</b>: <code>DS-2CD…</code> = câmera IP; <code>DS-2CE…</code> = analógica Turbo HD; <code>DS-7…NI</code> = NVR.
            As letras no fim costumam indicar recursos (I = infravermelho, U = microfone, L = luz híbrida). Confira sempre no datasheet.</p>

            ${almNota('Resolução não é tudo', `<p>Uma câmera de 4 MP mal posicionada, contra a luz, entrega menos que uma de 2 MP bem colocada.
                Antes de subir a resolução, verifique posição, lente e iluminação (capítulo 4).</p>`, 'atencao')}`
    },

    {
        id: 'cobertura',
        titulo: 'Alcance, cobertura e posicionamento',
        resumo: 'Por que "alcance" depende do que se quer ver, como a lente muda tudo e onde colocar cada câmera.',
        html: () => `
            <p>Uma câmera não tem "um" alcance. Ela vê longe, mas com <b>cada vez menos detalhe</b>. A pergunta certa é
            <b>"a que distância ela ainda me entrega o detalhe que eu preciso?"</b>. Para isso existe a medida de
            <b>pixels por metro (px/m)</b>: quantos pixels da imagem cobrem 1 metro da cena naquela distância.</p>

            ${almFigDori()}
            ${almCalcDori()}

            <h3>A lente define o ângulo</h3>
            ${almFigLentes()}
            <p>É por isso que, em área grande, se escolhe entre <b>várias câmeras de lente aberta</b> (cada uma cobre um pedaço com
            bom detalhe) ou <b>poucas câmeras com mais resolução e/ou lente mais fechada</b> (ou uma PTZ, com operador). A conta
            é sempre: <i>quantos px/m eu tenho no ponto que importa?</i></p>

            <h3>Altura, ângulo e luz</h3>
            ${almFigAltura()}
            <ul>
                <li><b>Rosto</b>: câmera baixa (2,2 a 3 m), de frente para quem entra e de costas para a luz da rua.</li>
                <li><b>Caixa (PDV)</b>: em cima do caixa, para ver as mãos, o produto e a gaveta. Para conferir o produto, o detalhe precisa ser alto.</li>
                <li><b>Corredores e gôndolas</b>: ao longo do corredor, não atravessado. Bullet ou varifocal em corredores longos.</li>
                <li><b>Estoque, docas e áreas restritas</b>: cobrir as portas é mais importante que cobrir o espaço todo.</li>
                <li><b>Externo</b>: cuidado com sol nascente/poente direto na lente, faróis e falta de luz à noite (IR ou Full Color).</li>
                <li><b>Contagem de pessoas</b>: no teto, sobre a porta, olhando para baixo (capítulo 14).</li>
            </ul>

            ${almNota('Erros mais comuns', `<ul>
                <li>Câmera apontada para porta de vidro ou vitrine sem WDR: só silhueta.</li>
                <li>Câmera muito alta em pé-direito alto: só se vê o topo das cabeças.</li>
                <li>IR refletindo na parede ou no teto bem ao lado: imagem "lavada" à noite.</li>
                <li>Cobrir área demais com uma lente aberta: vê-se tudo, mas não se reconhece ninguém.</li>
                <li>Esquecer que vegetação cresce e que layout de loja muda.</li>
            </ul>`, 'atencao')}`
    },

    {
        id: 'gravacao',
        titulo: 'Gravadores e armazenamento',
        resumo: 'DVR, NVR e XVR; como escolher canais, HD e quantos dias de gravação cabem.',
        html: () => `
            ${almTabela(['Gravador', 'Recebe', 'Observação'], [
                ['<b>DVR</b>', 'câmeras analógicas (coaxial/balun)', 'Intelbras: linha MHDX (Multi HD). Hikvision: DS-7xxx Turbo HD'],
                ['<b>XVR</b> (híbrido)', 'analógicas + algumas IP', 'bom para migração gradual'],
                ['<b>NVR</b>', 'câmeras IP', 'com ou sem portas PoE. Ex.: Intelbras NVD 1404 / 1408-P / 3032; Hikvision DS-7104NI, DS-7616NI, DS-7632NXI'],
                ['<b>VMS / servidor</b>', 'muitas câmeras IP, várias lojas', 'software em computador/servidor (HikCentral, Defense IA, Digifort…)']
            ])}

            <h3>O que olhar no gravador</h3>
            <ul>
                <li><b>Canais</b>: quantas câmeras ele grava (4, 8, 16, 32, 64…). Deixe folga para crescer.</li>
                <li><b>Banda de entrada (Mbps)</b>: a soma do vídeo de todas as câmeras tem de caber (a calculadora abaixo mostra quanto chega).</li>
                <li><b>Resolução máxima por canal</b>: um NVR "Full HD" não grava câmera de 4 MP.</li>
                <li><b>Portas PoE</b> e o orçamento de potência delas (capítulo 7).</li>
                <li><b>Baias de HD</b>: 1, 2, 4, 8… e o tamanho máximo de cada HD. Gravadores maiores fazem <b>RAID</b> (um HD espelha ou protege o outro).</li>
                <li><b>Saídas de vídeo</b> (HDMI/VGA) e <b>decodificação</b>: quantas câmeras ele consegue mostrar ao vivo ao mesmo tempo.</li>
                <li><b>Recursos inteligentes</b>: alguns analisam o vídeo no próprio gravador (pessoa/veículo, face, linha).</li>
            </ul>

            <h3>HD: o item que mais gera chamado quando é mal escolhido</h3>
            <p>Use <b>HD próprio para vigilância</b> (WD Purple, Seagate SkyHawk e equivalentes). Ele é feito para gravar 24 horas por dia,
            com várias câmeras ao mesmo tempo. HD de computador comum funciona no começo e costuma falhar cedo.</p>
            ${almCalcArmazenamento()}

            <h3>Fluxo principal e extra (substream)</h3>
            <p>Cada câmera manda <b>dois vídeos</b>: o <b>principal</b> (alta resolução, para gravar) e o <b>extra / substream</b>
            (baixa resolução, para mosaico e celular). Quando o app abre leve no 4G, ele está mostrando o substream.
            A inteligência artificial também costuma analisar o substream (capítulo 14).</p>

            <h3>Visualização: monitor, mesa e videowall</h3>
            <p>Na loja, o gravador vai direto a um <b>monitor</b> por HDMI. Em centrais de monitoramento entram <b>mesa controladora</b>
            (joystick para PTZ), <b>KVM</b> (um teclado/mouse para vários equipamentos) e <b>videowall</b> (vários monitores formando uma tela).</p>

            ${almNota('Retenção e LGPD', `<p>"Retenção" é quantos dias ficam gravados. 30 dias é um padrão comum em comércio, mas o certo é o que o
                contrato ou a política do cliente define. Imagem de pessoa é dado pessoal: guardar mais do que o necessário também é risco.</p>`)}`
    },

    {
        id: 'cabeamento',
        titulo: 'Cabos e conectores (RJ45 e companhia)',
        resumo: 'Cabos de rede, coaxial, energia e vídeo; os conectores RJ e os outros; como montar e testar.',
        html: () => `
            <h3>Cabos</h3>
            ${almTabela(['Cabo', 'Uso no CFTV', 'Pontos de atenção'], [
                ['<b>UTP Cat5e</b>', 'câmeras IP, PoE, balun. O mais usado (nos orçamentos aparece como "UTP CAT.5")', 'até 100 m por lance; caixas de 305 m'],
                ['<b>UTP Cat6</b>', 'redes de maior velocidade, backbone, projetos que exigem certificação', 'mais grosso e mais caro; conector próprio (RJ45 Cat6)'],
                ['<b>FTP / blindado</b>', 'perto de motores, inversores, rede elétrica forte', 'a blindagem precisa ser aterrada'],
                ['<b>Cabo externo (outdoor)</b>', 'lances expostos ao sol e à chuva', 'capa com proteção UV; o comum resseca e racha'],
                ['<b>Coaxial (RG59 / bipolar)</b>', 'câmeras analógicas. O "bipolar" traz junto 2 fios de energia', 'conector BNC; malha de cobre bem presa'],
                ['<b>Cabo PP / paralelo</b>', 'energia 12 V das câmeras analógicas e das fontes', 'bitola conforme distância e corrente'],
                ['<b>Fibra óptica</b>', 'distâncias acima de 100 m, entre prédios', 'capítulo 8'],
                ['<b>HDMI / VGA</b>', 'do gravador ao monitor', 'HDMI longo (&gt;15 m) precisa de extensor']
            ])}
            ${almNota('Cobre de verdade', `<p>Existe cabo de rede "CCA" (alumínio cobreado), bem mais barato. Ele aquece e derruba a tensão com PoE,
                e as câmeras reiniciam sozinhas ou não ligam. Para CFTV com PoE, use cabo <b>100% cobre</b>.</p>`, 'atencao')}

            <h3>Conectores</h3>
            <p>"RJ" vem de <i>Registered Jack</i>, um padrão de tomadas de telefonia e dados. O número indica o formato e a ligação.</p>
            ${almCartoes([
                [almConector('rj45'), 'RJ45 (8P8C)', '8 posições, 8 contatos. O conector do cabo de rede: câmeras IP, NVR, switch. É o conector mais usado nos orçamentos.'],
                [almConector('rj11'), 'RJ11 (6P2C / 6P4C)', 'Menor, de telefone. No CFTV aparece em linha telefônica de central de alarme e interfones.'],
                [almConector('rj12'), 'RJ12 (6P6C)', 'Mesmo tamanho do RJ11, com 6 contatos. Usado em alguns teclados, módulos e interfaces.'],
                [almConector('bnc'), 'BNC', 'Conector de vídeo do cabo coaxial (câmeras e DVR analógicos). Engate de baioneta: empurra e gira.'],
                [almConector('p4'), 'P4 (plug de energia)', 'Leva 12 V da fonte à câmera. Tem polaridade: invertido, pode queimar a câmera.'],
                [almConector('keystone'), 'Keystone (RJ45 fêmea)', 'A "tomada" de rede: vai na caixa de parede ou no patch panel. O cabo é cravado atrás com a ferramenta punch down.'],
                [almConector('sc'), 'SC (fibra)', 'Conector de fibra quadrado, de encaixe. Comum em DIO e em conversores de mídia.'],
                [almConector('lc'), 'LC (fibra)', 'Conector de fibra pequeno, com trava. Usado nos módulos SFP.']
            ])}

            <h3>Montando o RJ45</h3>
            ${almFigRj45()}
            <ol>
                <li>Descasque ~3 cm da capa, sem cortar os fios.</li>
                <li>Desenrole os pares e alinhe na ordem do padrão escolhido (A ou B).</li>
                <li>Corte reto, deixando ~1,3 cm de fios. A capa tem de entrar no conector, para a trava segurar o cabo.</li>
                <li>Empurre até os 8 fios tocarem o fundo e crimpe com o alicate.</li>
                <li><b>Teste</b> com o testador de cabos (as 8 luzes acendem em ordem nas duas pontas).</li>
            </ol>
            ${almNota('Defina um padrão', `<p>A e B funcionam igual. O importante é usar o <b>mesmo padrão nas duas pontas</b> e em toda a obra.
                A norma brasileira (NBR 14565) recomenda o T568A; muitos instaladores usam o T568B por hábito.</p>`, 'dica')}

            <h3>Ponto de rede bem feito</h3>
            <p>Em instalação organizada, o cabo da câmera não termina num conector solto: termina num <b>keystone</b> no <b>patch panel</b> do rack,
            e um <b>patch cord</b> curto liga o patch panel ao switch. Assim, trocar um equipamento não mexe no cabo da parede.</p>
            <ul>
                <li>Não dobre o cabo em ângulo vivo nem esmague com abraçadeira apertada.</li>
                <li>Deixe uma sobra (laço) nas duas pontas para manutenção.</li>
                <li>Identifique as duas pontas com o mesmo número (ex.: C01).</li>
                <li>Cabo de dados longe de cabo de energia, ou em eletrodutos separados.</li>
            </ul>`
    },

    {
        id: 'energia',
        titulo: 'Energia: PoE, fontes e nobreak',
        resumo: 'Como as câmeras são alimentadas, quanto cabe num switch e como manter tudo ligado quando falta luz.',
        html: () => `
            <h3>PoE: energia pelo cabo de rede</h3>
            ${almFigPoe()}
            ${almTabela(['Padrão', 'Nome', 'Potência na porta', 'Chega no aparelho', 'Uso'], [
                ['802.3af', 'PoE', '15,4 W', '12,95 W', 'a maioria das câmeras fixas'],
                ['802.3at', 'PoE+', '30 W', '25,5 W', 'câmeras com aquecedor, PTZ pequenas, access points'],
                ['802.3bt tipo 3', 'PoE++', '60 W', '51 W', 'PTZ, câmeras com luz forte'],
                ['802.3bt tipo 4', 'PoE++', '90 W', '71 W', 'PTZ grandes, painéis']
            ])}
            <p>O PoE "de verdade" (ativo) <b>negocia</b> antes de mandar energia: se do outro lado não tiver um aparelho PoE, não sai energia.
            Existe também o <b>PoE passivo</b> (24 V ou 48 V direto no cabo, sem conversa), comum em rádios de internet: ele pode queimar o que não for feito para ele.</p>

            <h4>Injetor PoE</h4>
            <p>Leva energia a uma câmera quando o switch ou o NVR não tem PoE, quando a porta não tem potência suficiente ou numa troca pontual.
            É o item que aparece em mais orçamentos da GCS (Injetor PoE 200 AT, Intelbras).</p>

            <h4>Orçamento de PoE do switch</h4>
            <p>Um switch "24 portas PoE" não alimenta, necessariamente, 24 câmeras no consumo máximo: ele tem um <b>orçamento total</b> de potência (ex.: 230 W, 370 W) dividido entre as portas.</p>
            ${almCalcPoe()}

            <h3>Fontes 12 V (câmeras analógicas e algumas IP)</h3>
            <ul>
                <li><b>Fonte individual</b> (ex.: 12 V 1 A) ao lado da câmera: simples, mas precisa de tomada em cada ponto.</li>
                <li><b>Fonte central / colmeia</b> no rack, com cabo de energia até as câmeras: centraliza e permite ligar no nobreak.</li>
                <li>Corrente da fonte ≥ soma das câmeras + 20%. Em cabo longo e fino a tensão cai: a câmera reinicia à noite (o IR consome mais).</li>
            </ul>

            <h3>Nobreak</h3>
            <p>Mantém gravador, switch e câmeras ligados quando falta energia e filtra picos. Dois números confundem:</p>
            <ul>
                <li><b>VA</b> (potência aparente) e <b>W</b> (potência real). Um nobreak de 1200 VA entrega algo como 600–720 W. Dimensione pelo <b>W</b>.</li>
                <li><b>Autonomia</b>: quanto tempo segura. Depende das baterias e da carga; o fabricante tem tabela.</li>
            </ul>
            <p>Conta rápida: some o consumo (gravador + switch com PoE + câmeras) e escolha um nobreak com pelo menos <b>30% de folga</b> em W.
            Lojas costumam usar 700 VA a 1200 VA; racks maiores, nobreak de rack senoidal.</p>

            <h3>Proteção: aterramento e DPS</h3>
            <p>Câmera em área externa, em poste ou fachada, está exposta a surtos de raio. Use <b>DPS</b> (dispositivo de proteção contra surtos)
            na rede elétrica e protetores de surto para cabo de rede/PoE, com <b>aterramento</b> de verdade. Sem aterramento, o DPS não tem para onde escoar o surto.</p>`
    },

    {
        id: 'fibra',
        titulo: 'Fibra óptica',
        resumo: 'Quando a fibra entra, os tipos, os conectores e o par de SFP que aparece nos orçamentos.',
        html: () => `
            <p>A fibra leva dados por luz, dentro de um fio de vidro. Ela é usada quando o cabo de rede não chega (<b>mais de 100 m</b>),
            entre prédios (não conduz raio nem interferência) e para levar muito tráfego (backbone entre racks).</p>
            ${almFigFibra()}

            <h3>Peças de uma ligação por fibra</h3>
            ${almTabela(['Peça', 'Função'], [
                ['<b>Cabo óptico</b> (ex.: monomodo 6 FO)', 'o cabo com várias fibras (FO = fibras ópticas). Sobra fibra para reserva e crescimento'],
                ['<b>DIO</b> / terminador óptico', 'caixa no rack onde o cabo óptico chega e as fibras são emendadas e organizadas'],
                ['<b>Fusão</b>', 'emenda da fibra com máquina de fusão (aparece nos orçamentos como mão de obra de fusão)'],
                ['<b>Cordão óptico</b> (patch cord)', 'liga o DIO ao equipamento (ex.: LC-UPC × LC-UPC)'],
                ['<b>Módulo SFP</b>', 'transceptor que entra na porta SFP do switch e converte luz ↔ sinal elétrico'],
                ['<b>Conversor de mídia</b>', 'faz o papel do SFP quando o equipamento não tem porta SFP (fibra de um lado, RJ45 do outro)']
            ])}

            <h3>Detalhes que evitam dor de cabeça</h3>
            <ul>
                <li><b>Monomodo com monomodo, multimodo com multimodo</b>: SFP, cordão e cabo têm de ser do mesmo tipo.</li>
                <li><b>UPC (azul) × APC (verde)</b>: o polimento da ponta é diferente. Nunca encaixe um no outro: perde sinal e risca a fibra.</li>
                <li>SFP WDM (uma fibra só) vai sempre em <b>par A + B</b>.</li>
                <li>Velocidade igual nas duas pontas (1 G com 1 G).</li>
                <li>Não olhe para a ponta de uma fibra ligada: o laser é invisível e pode ferir o olho.</li>
                <li>Perda de sinal se mede em dB; em obras maiores, a fibra é testada com power meter ou OTDR e o resultado vai para a documentação.</li>
            </ul>`
    },

    {
        id: 'infra',
        titulo: 'Infraestrutura física e equipamentos de suporte',
        resumo: 'Rack, eletroduto, eletrocalha, caixas, fixação e segurança na obra: o que não aparece na imagem, mas aparece no orçamento.',
        html: () => `
            <h3>Rack</h3>
            ${almFigRack()}
            <p>Acessórios comuns: <b>bandeja</b> (para equipamentos que não são de rack, como NVR pequeno e roteador), <b>organizador de cabos</b>,
            <b>régua de tomadas</b>, <b>tampa cega</b> (fecha os espaços vazios), <b>porca gaiola</b> (fixação) e ventilação.</p>

            <h3>Caminho dos cabos</h3>
            ${almTabela(['Infraestrutura', 'Onde se usa'], [
                ['<b>Eletroduto galvanizado</b> (ex.: leve 3/4")', 'o "cano" metálico aparente, em parede e teto. O mais comum nos orçamentos'],
                ['<b>Sealtubo</b> (flexível metálico)', 'trecho final até a câmera, curvas, onde o rígido não chega'],
                ['<b>Eletroduto corrugado / PEAD</b>', 'embutido ou enterrado'],
                ['<b>Eletrocalha / perfilado</b>', 'muitos cabos juntos sobre o forro ou em áreas técnicas'],
                ['<b>Canaleta</b>', 'acabamento em parede, ambientes de escritório'],
                ['<b>Caixa de passagem / proteção</b>', 'junto da câmera ou nas emendas: abriga conector, balun, sobra de cabo (ex.: caixa Brum 150 × 110 × 70)'],
                ['<b>Condulete</b>', 'caixa de derivação no eletroduto aparente'],
                ['<b>Poste / suporte</b>', 'câmera externa, estacionamento; suporte de parede ou de canto para câmera']
            ])}
            <ul>
                <li>Não encha o eletroduto: a NBR 5410 limita a ocupação a 40% da área interna (com 3 ou mais cabos).</li>
                <li>Dados e energia em caminhos separados.</li>
                <li>Em área externa, vede as entradas (a água corre pelo eletroduto até a câmera).</li>
            </ul>

            <h3>Segurança na obra</h3>
            <p>Instalar câmera é trabalho em altura quase sempre. Acima de 2 m vale a <b>NR-35</b> (treinamento, cinto, ancoragem), e
            em pé-direito alto entra <b>plataforma elevatória ou andaime</b>, muitas vezes alugados: por isso aparecem itens de locação
            e de EPI nos orçamentos. Mexeu com quadro elétrico, vale a <b>NR-10</b>.</p>`
    },

    {
        id: 'rede',
        titulo: 'Rede, internet e acesso remoto',
        resumo: 'O mínimo de rede para entender um sistema IP e como o cliente vê as câmeras no celular.',
        html: () => `
            <h3>Conceitos de rede em 2 minutos</h3>
            ${almTabela(['Termo', 'Para que serve', 'Exemplo'], [
                ['<b>Endereço IP</b>', 'o "número de telefone" de cada equipamento na rede', '192.168.1.108'],
                ['<b>Máscara</b>', 'diz quais endereços estão na mesma rede', '255.255.255.0'],
                ['<b>Gateway</b>', 'a saída para a internet (o roteador)', '192.168.1.1'],
                ['<b>DHCP</b>', 'o roteador distribui IPs automaticamente', 'bom para celulares; câmeras e NVR devem ter IP fixo'],
                ['<b>Switch</b>', 'liga vários equipamentos na mesma rede', 'switch PoE no rack'],
                ['<b>Roteador / ONT</b>', 'liga a rede da loja à internet', 'equipamento da operadora'],
                ['<b>VLAN</b>', 'separa redes no mesmo switch (gerenciável)', 'câmeras numa rede, caixas da loja em outra']
            ])}
            <p>Um NVR com portas PoE cria, por conta própria, uma <b>rede interna</b> para as câmeras ligadas atrás dele.
            Por isso, num sistema pequeno, quase não é preciso configurar rede.</p>

            <h3>Acesso remoto</h3>
            ${almFigRemoto()}
            ${almTabela(['Fabricante', 'App de celular', 'Software no computador'], [
                ['Intelbras', 'ISIC Lite / Intelbras ISIC', 'SIM Next / Defense IA'],
                ['Hikvision', 'Hik-Connect', 'iVMS-4200 / HikCentral'],
                ['Dahua', 'DMSS', 'SmartPSS / DSS']
            ])}
            <p><b>Banda de internet</b>: quem assiste de fora consome o <b>upload</b> da loja. No celular, cada câmera em substream usa por volta de 0,5 a 1 Mbps;
            ver gravação em alta resolução, bem mais. Internet de loja com upload baixo é a causa nº 1 de "a imagem não carrega no app".</p>

            <h3>Portas mais vistas</h3>
            ${almTabela(['Porta', 'Uso'], [
                ['80 / 443', 'página web do equipamento (HTTP / HTTPS)'],
                ['554', 'RTSP: o vídeo em si (usado por softwares e pela IA)'],
                ['8000', 'SDK da Hikvision (iVMS)'],
                ['37777', 'SDK da Dahua / Intelbras']
            ])}

            ${almNota('Segurança', `<ul>
                <li>Senha forte e diferente em cada cliente; nunca a senha de fábrica.</li>
                <li>Usuário <b>só de visualização</b> para app de terceiros, integrações e IA.</li>
                <li>Prefira P2P a abrir portas no roteador. Desative UPnP.</li>
                <li>Atualize o firmware dos gravadores: as falhas antigas são conhecidas e exploradas.</li>
            </ul>`, 'atencao')}`
    },

    {
        id: 'marcas',
        titulo: 'Marcas e compatibilidade',
        resumo: 'Intelbras, Hikvision, Dahua e Positivo: o que conversa com o quê, via ONVIF e RTSP.',
        html: () => `
            ${almTabela(['Marca', 'Perfil', 'Observações'], [
                ['<b>Intelbras</b>', 'brasileira, a mais usada nos orçamentos da GCS', 'boa parte da linha de CFTV vem de parceria com a Dahua: protocolos, apps e endereços RTSP muito parecidos'],
                ['<b>Hikvision</b>', 'maior fabricante mundial de CFTV', 'NVRs de 4 a 32 canais e switches PoE frequentes nos orçamentos; segunda linha: HiLook'],
                ['<b>Dahua</b>', 'chinesa, segunda maior', 'também fornece pedestais antifurto (EAS) que aparecem nos orçamentos'],
                ['<b>Positivo</b>', 'brasileira', 'câmera dome IP (D1312-M) usada em projetos de rede de lojas']
            ])}

            <h3>Misturar marcas: ONVIF</h3>
            <p><b>ONVIF</b> é o padrão aberto que permite que câmera de uma marca funcione em gravador de outra. Os "perfis" dizem o que é suportado:</p>
            ${almTabela(['Perfil', 'O que garante'], [
                ['S', 'vídeo ao vivo, PTZ básico (o essencial)'],
                ['T', 'H.265 e recursos de vídeo mais novos'],
                ['G', 'gravação e busca de gravações no equipamento'],
                ['M', 'metadados e análises (inteligência)']
            ])}
            <ul>
                <li><b>Vídeo ao vivo e gravação</b>: costumam funcionar via ONVIF.</li>
                <li><b>Recursos inteligentes, áudio, PTZ avançado, P2P</b>: normalmente só com câmera e gravador da mesma marca.</li>
                <li>Nas versões mais novas de firmware da Hikvision, o ONVIF vem desligado: é preciso habilitar e criar um usuário ONVIF na câmera.</li>
                <li>Firmware desatualizado é a causa mais comum de "não reconhece".</li>
            </ul>

            <h3>RTSP: o "link" do vídeo</h3>
            <p>Qualquer software, inclusive a IA do CFTV Monitor, pode puxar o vídeo direto da câmera ou do gravador por RTSP:</p>
            ${almTabela(['Marca', 'Endereço (canal 1, substream)'], [
                ['Intelbras / Dahua', '<code>rtsp://usuario:senha@IP:554/cam/realmonitor?channel=1&amp;subtype=1</code>'],
                ['Hikvision', '<code>rtsp://usuario:senha@IP:554/Streaming/Channels/102</code>']
            ])}
            <p>Troque <code>channel=1</code> (Intelbras/Dahua) ou o <code>1</code> de <code>102</code> (Hikvision) pelo canal desejado.
            <code>subtype=0</code> / <code>101</code> é o fluxo principal.</p>`
    },

    {
        id: 'projeto',
        titulo: 'Do levantamento ao orçamento',
        resumo: 'Como uma loja vira planta, a planta vira lista de materiais e a lista vira orçamento: o caminho do setor de orçamentos.',
        html: () => `
            ${almFigFluxoProjeto()}

            <h3>1. Levantamento (visita técnica)</h3>
            <p>Tudo o que não for visto aqui vira surpresa (e custo) na obra. Checklist de levantamento:</p>
            <ul>
                <li>Planta da loja (DWG/PDF) ou croqui com medidas; <b>pé-direito</b> e tipo de forro (gesso, PVC, laje, telha).</li>
                <li>Objetivo de cada área: entrada, caixas, salão, estoque, cofre, docas, fachada, estacionamento.</li>
                <li>Iluminação de dia e à noite, contraluz em portas e vitrines.</li>
                <li>Onde fica o <b>rack</b>: local seguro, ventilado, perto do roteador e com tomada (de preferência no nobreak).</li>
                <li>Internet: operadora, velocidade de <b>upload</b>.</li>
                <li>O que já existe e pode ser reaproveitado (cabos, eletrodutos, câmeras, gravador).</li>
                <li>Altura de trabalho (precisa de plataforma? andaime?), horário permitido para obra, regras do shopping/condomínio.</li>
                <li>Fotos de cada ponto de câmera e do caminho dos cabos.</li>
            </ul>

            <h3>2. Projeto na planta (AutoCAD)</h3>
            ${almFigPlanta()}
            <p>No AutoCAD, o projetista trabalha em <b>camadas (layers)</b>: arquitetura do cliente, câmeras (blocos com o cone de visão),
            rotas de infraestrutura, rack e textos. O cone mostra se cada objetivo está coberto. As rotas, desenhadas como polilinhas,
            dão a <b>metragem</b> de cabo e de eletroduto. No fim da obra, a planta é atualizada com o que foi feito de verdade:
            é o <b>as built</b>.</p>
            <ul>
                <li>Numere as câmeras (C01, C02…) igual na planta, na etiqueta do cabo e no gravador.</li>
                <li>Use a calculadora DORI (capítulo 4) para confirmar a lente de cada ponto crítico.</li>
                <li>Redes de lojas costumam ter <b>layout padrão</b>: o projeto vira modelo e se repete.</li>
            </ul>

            <h3>3. Lista de materiais (BOQ)</h3>
            <p><b>Cabo</b>: para cada câmera, some a rota horizontal + descida/subida (pé-direito) + sobras nas pontas, e acrescente
            10 a 20% de perda. Compra-se em caixas de 305 m. <b>Eletroduto</b>: metragem das rotas aparentes, com conexões.
            <b>Conectores</b>: 2 por cabo, mais sobra para erro.</p>
            <p>Exemplo de loja com 8 câmeras IP (referência didática, não é tabela de preço):</p>
            ${almTabela(['Item', 'Quantidade', 'Por quê'], [
                ['Câmera dome IP 2 MP, lente 2,8 mm', '8', 'uma por objetivo da planta'],
                ['NVR 8 canais com PoE', '1', 'grava e alimenta as câmeras'],
                ['HD de vigilância 6 TB', '1', 'calculadora: 8 câm. × 2 MP H.265 × 30 dias contínuos ≈ 5,2 TB'],
                ['Cabo UTP Cat5e 100% cobre (caixa 305 m)', '1', '8 lances de ~30 m + 15%'],
                ['Conector RJ45', '20', '16 + sobra'],
                ['Caixa de passagem/proteção', '8', 'conexão junto de cada câmera'],
                ['Eletroduto galvanizado 3/4" + conexões', 'm das rotas aparentes', 'conforme planta'],
                ['Sealtubo 3/4"', '~1,5 m por câmera', 'trecho final'],
                ['Rack de parede + bandeja + régua', '1', 'organiza NVR, roteador, nobreak'],
                ['Patch cords', '2–4', 'NVR ↔ roteador e ligações no rack'],
                ['Nobreak 700–1200 VA', '1', 'mantém gravando se faltar energia'],
                ['Instalação de câmera (ponto novo)', '8', 'mão de obra por ponto'],
                ['Configuração de câmera', '8', 'imagem, IP, gravação, recursos'],
                ['Instalação de NVR e de HD', '1 + 1', ''],
                ['Instalação/organização de rack', '1', ''],
                ['Configuração de acesso remoto / treinamento', '1', 'app no celular do cliente']
            ])}

            ${almNota('Onde os orçamentos costumam errar', `<ul>
                <li>Esquecer a altura: plataforma, andaime ou equipe a mais.</li>
                <li>Subestimar metragem de cabo (pé-direito e desvios não aparecem numa planta baixa).</li>
                <li>NVR sem portas ou sem potência PoE suficiente → injetores ou switch de última hora.</li>
                <li>HD pequeno para a retenção pedida.</li>
                <li>Esquecer nobreak, rack ou o local físico do gravador.</li>
                <li>Infraestrutura em área externa sem vedação e sem DPS.</li>
            </ul>`, 'atencao')}`
    },

    // Os dois capítulos abaixo têm informação interna: o texto vem do servidor (gcs SCRIPTS/almanaque_cftv.js),
    // só para os usuários liberados. Aqui ficam só o título e o resumo, para a numeração não mudar.
    {
        id: 'gcs',
        titulo: 'Nos orçamentos da GCS',
        resumo: 'O que mais aparece nos orçamentos de vocês, para ligar a teoria ao dia a dia.',
        restrito: true,
        html: () => almRestrito('gcs')
    },

    {
        id: 'ia',
        titulo: 'Onde entra a inteligência artificial',
        resumo: 'Como a análise de vídeo (o projeto CFTV Monitor) se encaixa na infraestrutura que vocês já instalam.',
        restrito: true,
        html: () => almRestrito('ia')
    },

    {
        id: 'glossario',
        titulo: 'Glossário',
        resumo: 'Siglas e termos de CFTV, rede e infraestrutura, em ordem alfabética.',
        html: () => `
            <input type="search" class="alm-busca" placeholder="Filtrar o glossário…" oninput="almFiltrarGlossario(this.value)" style="max-width:360px">
            <div class="alm-glossario" id="almGlossario">
                ${[...ALM_GLOSSARIO].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')).map(([t, d]) => `
                    <div class="alm-termo" data-termo="${almAttr(almNormalizar(t + ' ' + d))}"><b>${t}</b><span>${d}</span></div>`).join('')}
            </div>`
    }
]

function almFiltrarGlossario(texto) {
    const t = almNormalizar(texto.trim())
    document.querySelectorAll('#almGlossario .alm-termo').forEach(el => {
        el.hidden = !!t && !el.dataset.termo.includes(t)
    })
}

const ALM_GLOSSARIO = [
    ['AHD', 'Analog High Definition: padrão aberto de vídeo HD analógico pelo coaxial.'],
    ['Appliance', 'Equipamento dedicado, pronto para uma função. No CFTV Monitor, o PC que roda a análise de vídeo na loja.'],
    ['APC / UPC', 'Tipos de polimento do conector de fibra: APC (verde, ângulo) e UPC (azul, reto). Não se misturam.'],
    ['As built', 'Planta atualizada com o que foi realmente executado na obra.'],
    ['Balun', 'Conversor que permite levar vídeo analógico por cabo de rede. Vai em par.'],
    ['Bandeja', 'Prateleira de rack para equipamentos que não têm fixação de rack.'],
    ['Bitrate', 'Quantidade de dados por segundo do vídeo (Mbps). Define banda e espaço em HD.'],
    ['BLC / HLC', 'Compensação de contraluz / de luz forte (faróis). Versões mais simples do WDR.'],
    ['BNC', 'Conector de baioneta do cabo coaxial.'],
    ['BOQ', 'Bill of Quantities: lista de materiais e serviços com quantidades.'],
    ['Bullet', 'Câmera em formato de tubo, comum em área externa.'],
    ['CCA', 'Cabo de alumínio revestido de cobre. Mais barato e ruim para PoE.'],
    ['CFTV / CCTV', 'Circuito Fechado de TV.'],
    ['Codec', 'Forma de comprimir o vídeo (H.264, H.265).'],
    ['Condulete', 'Caixa de derivação do eletroduto aparente.'],
    ['Cordão óptico', 'Patch cord de fibra.'],
    ['DDNS', 'Serviço que dá um nome fixo a uma internet de IP variável. Usado no acesso remoto "antigo".'],
    ['DHCP', 'Distribuição automática de endereços IP na rede.'],
    ['DIO', 'Distribuidor Interno Óptico: onde a fibra chega e é emendada no rack.'],
    ['Dome', 'Câmera em cúpula, de teto.'],
    ['DORI', 'Detectar, Observar, Reconhecer, Identificar: níveis de detalhe por px/m.'],
    ['DPS', 'Dispositivo de Proteção contra Surtos (raios e picos).'],
    ['DVR', 'Gravador de câmeras analógicas.'],
    ['DWG', 'Formato de arquivo do AutoCAD.'],
    ['EAS', 'Sistema antifurto de etiquetas (pedestais na porta).'],
    ['Eletrocalha', 'Calha metálica para muitos cabos, normalmente sobre o forro.'],
    ['Extensor PoE', 'Repetidor que estende um cabo PoE além dos 100 m.'],
    ['Fisheye', 'Câmera de 360°, com lente "olho de peixe".'],
    ['FO', 'Fibra óptica; "6 FO" = cabo com 6 fibras.'],
    ['FPS', 'Quadros por segundo. CFTV grava normalmente entre 10 e 15 fps.'],
    ['Full Color', 'Câmera que fica colorida à noite (luz branca ou sensor muito sensível).'],
    ['Gateway', 'Endereço da saída da rede para a internet (o roteador).'],
    ['H.264 / H.265', 'Padrões de compressão de vídeo. O H.265 gasta cerca de metade.'],
    ['HD-CVI / HD-TVI', 'Padrões de HD analógico da Dahua e da Hikvision.'],
    ['Injetor PoE', 'Aparelho que coloca energia no cabo de rede de uma câmera.'],
    ['IK10', 'Grau máximo de resistência a impacto.'],
    ['IP (endereço)', 'Número que identifica um equipamento na rede.'],
    ['IP66 / IP67', 'Graus de proteção contra poeira e água.'],
    ['IR', 'Infravermelho: iluminação invisível para gravar no escuro (imagem P&B).'],
    ['Keystone', 'Conector RJ45 fêmea, de parede ou de patch panel.'],
    ['KVM', 'Comutador: um teclado, vídeo e mouse para vários equipamentos.'],
    ['Layer', 'Camada do AutoCAD (câmeras, rotas, arquitetura…).'],
    ['LGPD', 'Lei Geral de Proteção de Dados. Imagem de pessoa é dado pessoal.'],
    ['Linha virtual', 'Linha desenhada na imagem que gera evento quando alguém a cruza.'],
    ['LPR', 'Leitura de placas de veículos.'],
    ['Mainstream / substream', 'Fluxo principal (alta resolução) e extra (baixa resolução) da câmera.'],
    ['Mesa controladora', 'Joystick para comandar câmeras PTZ.'],
    ['Monomodo / multimodo', 'Tipos de fibra: longa distância (SM) e curta distância (MM).'],
    ['MP', 'Megapixel: milhões de pixels da imagem (2 MP ≈ 1920 × 1080).'],
    ['Multi HD', 'Linha Intelbras que aceita vários padrões analógicos (HDCVI, HDTVI, AHD).'],
    ['NBR 14565', 'Norma brasileira de cabeamento estruturado.'],
    ['NBR 5410', 'Norma brasileira de instalações elétricas de baixa tensão.'],
    ['Nobreak (UPS)', 'Mantém os equipamentos ligados quando falta energia.'],
    ['NR-10 / NR-35', 'Normas de segurança: eletricidade e trabalho em altura.'],
    ['NVR', 'Gravador de câmeras IP.'],
    ['ONT', 'Equipamento da operadora de fibra que entrega a internet.'],
    ['ONVIF', 'Padrão aberto de compatibilidade entre marcas de câmera e gravador.'],
    ['P2P', 'Acesso remoto pela nuvem do fabricante, sem abrir portas.'],
    ['P4', 'Plug de energia 12 V das câmeras.'],
    ['Patch cord', 'Cabo curto com conectores, para ligações no rack.'],
    ['Patch panel', 'Painel do rack onde terminam os cabos que vêm das câmeras.'],
    ['PoE / PoE+ / PoE++', 'Energia pelo cabo de rede (802.3af / at / bt).'],
    ['Porca gaiola', 'Porca que encaixa no trilho do rack para fixar equipamentos.'],
    ['Power balun', 'Balun que leva vídeo e energia para várias câmeras analógicas.'],
    ['PTZ / speed dome', 'Câmera motorizada: gira, inclina e dá zoom.'],
    ['px/m', 'Pixels por metro: medida do detalhe que a câmera entrega numa distância.'],
    ['Rack', 'Gabinete padrão 19" para equipamentos de rede e CFTV.'],
    ['RAID', 'Combinação de HDs para proteger as gravações ou somar espaço.'],
    ['Retenção', 'Quantos dias de gravação ficam guardados.'],
    ['RJ11 / RJ12 / RJ45', 'Conectores modulares: telefone (4/6 vias) e rede (8 vias).'],
    ['RTSP', 'Protocolo para puxar o vídeo ao vivo de uma câmera ou gravador.'],
    ['Sealtubo', 'Eletroduto flexível metálico revestido.'],
    ['SFP', 'Módulo que liga a fibra à porta do switch.'],
    ['Starlight', 'Câmera de alta sensibilidade, com imagem colorida em pouca luz.'],
    ['Switch PoE', 'Switch que alimenta os aparelhos pelas portas de rede.'],
    ['T568A / T568B', 'Sequências de cores para montar o RJ45.'],
    ['U (rack)', 'Unidade de altura do rack: 44,45 mm.'],
    ['UTP', 'Cabo de pares trançados sem blindagem (cabo de rede comum).'],
    ['Varifocal', 'Lente de zoom ajustável, à mão ou motorizada.'],
    ['VA / W', 'Potência aparente e real do nobreak. Dimensione pelo W.'],
    ['Videowall', 'Vários monitores formando uma tela única.'],
    ['VLAN', 'Rede virtual separada dentro do mesmo switch.'],
    ['VMS', 'Software de gerenciamento de vídeo para muitas câmeras e locais.'],
    ['WDM', 'Técnica que usa duas cores de luz numa fibra só (SFP em par A/B).'],
    ['WDR', 'Wide Dynamic Range: imagem boa com claro e escuro na mesma cena.'],
    ['XVR', 'Gravador híbrido: câmeras analógicas e IP.']
]
