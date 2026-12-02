// saoJoao()

function saoJoao() {
    const imgs = Array(10).fill('band4')
    // ['band1', 'band2', 'band3', 'band1', 'band2', 'band3', 'band1', 'band2', 'band3', 'band1']
    const largura = 74
    const altura = 112
    const gap = 8
    const margem = 30
    const larguraTotal = 860
    const alturaArea = 190

    const especial = `
        <div class="topo-saojoao" style="width:${larguraTotal}px; height:${alturaArea}px;">
            <svg class="corda-svg" viewBox="0 0 ${larguraTotal} 120" preserveAspectRatio="none">
                <path
                    id="cordaSJ"
                    d="M ${margem} 0 Q ${larguraTotal / 2} 74 ${larguraTotal - margem} 0"
                    fill="none"
                    stroke="#8b5a2b"
                    stroke-width="2"
                    stroke-linecap="round"
                />
            </svg>
        </div>
    `

    document.body.insertAdjacentHTML('beforeend', especial)

    const topo = document.querySelector('.topo-saojoao')
    const path = document.getElementById('cordaSJ')
    const total = path.getTotalLength()

    const trechoUtil = total - 60
    const passo = largura + gap
    const inicio = 30

    imgs.forEach((img, i) => {
        const dist = inicio + i * passo
        const p = path.getPointAtLength(dist)
        const p2 = path.getPointAtLength(Math.min(dist + 1, total))
        const angulo = Math.atan2(p2.y - p.y, p2.x - p.x) * (180 / Math.PI)

        const el = document.createElement('div')
        el.className = 'bandeirola'
        el.setAttribute('onclick', 'ocultarTemp(this)')
        el.style.cssText = `
            left:${p.x}px;
            top:${p.y}px;
            width:${largura}px;
            height:${altura}px;
            --rot:${angulo}deg;
        `
        el.innerHTML = `<img src="imagens/${img}.png" alt="">`
        topo.appendChild(el)
    })

    document.querySelectorAll('.bandeirola').forEach(el => {
        let timer

        el.addEventListener('mouseenter', () => {
            clearTimeout(timer)
            el.classList.add('balancando-saojoao')
        })

        el.addEventListener('mouseleave', () => {
            timer = setTimeout(() => {
                el.classList.remove('balancando-saojoao')
            }, 15000)
        })
    })
}

// natal() 

function ocultarTemp(balao) {
    balao.style.display = 'none'
    setTimeout(() => {
        balao.style.display = ''
    }, 15000);
}

function natal() {

    const imgs = ['b1', 'b2', 'b3', 'b4', 'b5']
    const especial = `
    <div class="topo-natal">
        ${imgs.map(img => `
            <div class="pendurada" onclick="ocultarTemp(this)">
                <span class="fio"></span>
                <img src="imagens/${img}.png">
            </div>
            `).join('')
        }
        </div>
    `

    document.body.insertAdjacentHTML('beforeend', especial)

    document.querySelectorAll('.pendurada').forEach(el => {
        let timer

        el.addEventListener('mouseenter', () => {
            clearTimeout(timer)
            el.classList.add('balancando')
        })

        el.addEventListener('mouseleave', () => {
            timer = setTimeout(() => {
                el.classList.remove('balancando')
            }, 15000) //15s
        })
    })
}

// PÁSCOA
const framesCoelho = [
    { x: 60, y: 50 },
    { x: 250, y: 50 },
    { x: 450, y: 50 },
    { x: 620, y: 50 },
    { x: 800, y: 50 },

    { x: 70, y: 245 },
    { x: 245, y: 245 },
    { x: 420, y: 245 },
    { x: 620, y: 245 },
    { x: 790, y: 245 },

    { x: 70, y: 450 },
    { x: 255, y: 450 },
    { x: 420, y: 450 },
    { x: 620, y: 450 },
    { x: 810, y: 450 },

    { x: 70, y: 640 },
    { x: 250, y: 640 },
    { x: 420, y: 640 },
    { x: 620, y: 640 },
    { x: 810, y: 660 },

    { x: 80, y: 835 },
    { x: 292, y: 796 }
]

const FRAME_W = 170
const FRAME_H = 170
const SPRITE_W = 1024
const SPRITE_H = 1024

function criarCoelhoSprite({
    x = 0,
    y = -3,
    src,
    largura = 48,
    altura = 48,
    container = document.querySelector('.toolbar-interno')
} = {}) {
    const el = document.createElement('div')

    el.addEventListener('click', () => {
        acaoAleatoriaCoelho()
    })

    el.style.marginLeft = '10rem'
    el.style.cursor = 'pointer'
    el.style.position = 'absolute'
    el.style.left = x + 'px'
    el.style.top = y + 'px'
    el.style.width = largura + 'px'
    el.style.height = altura + 'px'
    el.style.backgroundImage = `url(${src})`
    el.style.backgroundRepeat = 'no-repeat'
    el.style.imageRendering = 'pixelated'
    el.style.zIndex = '9999'

    el.coelhoEstado = {
        raf: null,
        x,
        y,
        direcao: 1,
        largura,
        altura,
        container
    }

    container.appendChild(el)
    return el
}

function definirFrame(el, frame, largura = 48, altura = 48) {
    const escalaX = largura / FRAME_W
    const escalaY = altura / FRAME_H

    el.style.width = largura + 'px'
    el.style.height = altura + 'px'
    el.style.backgroundSize = `${SPRITE_W * escalaX}px ${SPRITE_H * escalaY}px`
    el.style.backgroundPosition = `-${frame.x * escalaX}px -${frame.y * escalaY}px`
}

function acaoAleatoriaCoelho() {
    const acoes = [
        correr,
        parar,
        vergonha,
        dormir,
        exclamar
    ]

    const acao = acoes[Math.floor(Math.random() * acoes.length)]
    acao()
}

function aplicarDirecao(el) {
    el.style.transform = el.coelhoEstado.direcao === -1 ? 'scaleX(-1)' : 'scaleX(1)'
}

function pararCoelho(el) {
    if (el.coelhoEstado?.raf) {
        cancelAnimationFrame(el.coelhoEstado.raf)
        el.coelhoEstado.raf = null
    }
}

function animarCoelho(el, {
    container = el.coelhoEstado.container,
    frames = [],
    largura = el.coelhoEstado.largura,
    altura = el.coelhoEstado.altura,
    velocidade = 140,
    velocidadeMovimento = 2,
    loop = true
} = {}) {
    if (!frames.length) return

    pararCoelho(el)

    let indice = 0
    let ultimoFrame = 0

    function tick(agora) {
        const estado = el.coelhoEstado

        if (velocidadeMovimento) {
            const limite = container.clientWidth - largura

            estado.x += velocidadeMovimento * estado.direcao

            if (estado.x >= limite) {
                estado.x = limite
                estado.direcao = -1
                aplicarDirecao(el)
            }

            if (estado.x <= 0) {
                estado.x = 0
                estado.direcao = 1
                aplicarDirecao(el)
            }

            el.style.left = estado.x + 'px'
        }

        if (velocidade > 0 && agora - ultimoFrame >= velocidade) {
            definirFrame(el, frames[indice], largura, altura)
            ultimoFrame = agora
            indice = indice < frames.length - 1 ? indice + 1 : loop ? 0 : indice
        }

        if (loop || velocidadeMovimento > 0) {
            estado.raf = requestAnimationFrame(tick)
        } else {
            estado.raf = null
        }
    }

    definirFrame(el, frames[0], largura, altura)
    aplicarDirecao(el)
    el.coelhoEstado.raf = requestAnimationFrame(tick)
}

/*
const coelho = criarCoelhoSprite({
    src: 'imagens/coelho.png',
    largura: 48,
    altura: 48,
    container: document.querySelector('.toolbar-interno')
})
*/

function correr() {
    animarCoelho(coelho, {
        frames: [
            framesCoelho[5],
            framesCoelho[6],
            framesCoelho[0],

            framesCoelho[10],
            framesCoelho[11],
            framesCoelho[1]
        ],
        largura: 48,
        altura: 48,
        velocidade: 140,
        velocidadeMovimento: 2,
        loop: true
    })
}

function dormir() {
    animarCoelho(coelho, {
        frames: [framesCoelho[21]],
        largura: 48,
        altura: 48,
        velocidade: 0,
        velocidadeMovimento: 0,
        loop: false
    })
}

function exclamar() {
    animarCoelho(coelho, {
        frames: [framesCoelho[19]],
        largura: 48,
        altura: 48,
        velocidade: 0,
        velocidadeMovimento: 0,
        loop: false
    })
}

function vergonha() {
    animarCoelho(coelho, {
        frames: [
            framesCoelho[9],
            framesCoelho[7],
            framesCoelho[12],
            framesCoelho[13]
        ],
        largura: 48,
        altura: 48,
        velocidade: 350,
        velocidadeMovimento: 0,
        loop: true
    })
}

function parar() {
    animarCoelho(coelho, {
        frames: [framesCoelho[2]],
        largura: 48,
        altura: 48,
        velocidade: 0,
        velocidadeMovimento: 0,
        loop: false
    })
}

// ===== NATAL (01/12 a 06/01, Dia de Reis): pisca-pisca na toolbar, gorro na logo e no favicon; o gorro e o
// "Ho ho ho" do Gecê ficam em js/assistente_gcs.js. Liga e desliga sozinho pela data, sem precisar publicar.
function epocaNatalGCS(d = new Date()) {
    return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6)
}

// Gorro desenhado (vetor, no estilo da logo). Usado na logo (css/festas.css, .logo-gcs-natal) e no favicon.
const GORRO_NATAL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100">
<path fill="#d42a2a" d="M16 76 C22 42 44 16 74 13 C93 11 106 22 110 41 L101 46 C97 33 89 29 81 35 C87 50 95 62 99 75 Z"/>
<path fill="#a51d24" d="M81 35 C87 50 95 62 99 75 L88 76 C84 60 79 47 81 35 Z"/>
<path fill="#ef5350" opacity=".55" d="M28 66 C33 44 48 27 68 22 C52 32 40 48 35 68 Z"/>
<rect x="8" y="67" width="102" height="23" rx="11.5" fill="#fff"/>
<path fill="#dde4ea" d="M14 84 h92 a11.5 11.5 0 0 1 -6 6 H20 a11.5 11.5 0 0 1 -6 -6 Z"/>
<circle cx="106" cy="45" r="11" fill="#fff"/><circle cx="109" cy="49" r="6" fill="#dde4ea"/><circle cx="104" cy="43" r="6" fill="#fff"/>
</svg>`

function piscaPiscaNatal() {
    const barra = document.querySelector('.toolbar-top')
    if (!barra || barra.querySelector('.pisca-natal')) return
    const cores = ['#ff3b3b', '#ffd23f', '#3ddc84', '#4da3ff', '#ff7ae0']
    const fio = document.createElement('div')
    fio.className = 'pisca-natal'
    fio.setAttribute('aria-hidden', 'true')
    barra.appendChild(fio)
    // Uma lâmpada a cada ~56 px, na largura que a barra tiver; o fio cai um pouco entre os ganchos.
    const montar = () => {
        const largura = barra.clientWidth
        const passo = largura < 600 ? 44 : 56
        const n = Math.max(4, Math.round(largura / passo))
        const p = largura / n
        let caminho = 'M0 1'
        let lampadas = ''
        for (let i = 0; i < n; i++) {
            const x0 = i * p, meio = x0 + p / 2
            caminho += ` Q${meio.toFixed(1)} 9 ${(x0 + p).toFixed(1)} 1`
            const cor = cores[i % cores.length]
            const giro = (i % 2 ? 1 : -1) * (6 + (i * 7) % 9)
            lampadas += `<g class="pisca-lampada pisca-g${i % 3}" transform="translate(${meio.toFixed(1)} 5) rotate(${giro})">
                <circle class="pisca-brilho" cx="0" cy="11" r="14" fill="url(#pisca-luz-${i % cores.length})"/>
                <rect x="-2.6" y="0" width="5.2" height="4.4" rx="1" fill="#2d3a33"/>
                <path class="pisca-vidro" d="M0 3.6 C4.6 5 5.6 10.4 4.2 14 C3 17 1.6 18.4 0 18.4 C-1.6 18.4 -3 17 -4.2 14 C-5.6 10.4 -4.6 5 0 3.6 Z" fill="${cor}"/>
                <path d="M-1.8 7 C-2.6 9 -2.6 11 -2 12.6" stroke="#fff" stroke-width="1.1" stroke-linecap="round" fill="none" opacity=".75"/>
            </g>`
        }
        const luzes = cores.map((c, i) => `<radialGradient id="pisca-luz-${i}"><stop offset="0" stop-color="${c}" stop-opacity=".9"/><stop offset=".45" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')
        fio.innerHTML = `<svg width="${largura}" height="34" viewBox="0 0 ${largura} 34"><defs>${luzes}</defs>
            <path d="${caminho}" fill="none" stroke="#1f2a24" stroke-width="1.6"/>${lampadas}</svg>`
    }
    montar()
    let espera
    new ResizeObserver(() => { clearTimeout(espera); espera = setTimeout(montar, 150) }).observe(barra)
}

// Favicon: o S com o gorro por cima (desenhado num canvas; se falhar, fica o S de sempre).
function faviconNatal() {
    const s = new Image(), gorro = new Image()
    let prontos = 0
    const desenhar = () => {
        if (++prontos < 2) return
        try {
            const c = document.createElement('canvas')
            c.width = c.height = 64
            const ctx = c.getContext('2d')
            ctx.drawImage(s, 12, 14, 46, 51)
            ctx.save(); ctx.translate(50, 0); ctx.scale(-1, 1); ctx.rotate(-0.12); ctx.drawImage(gorro, 0, 4, 46, 38); ctx.restore()
            document.querySelectorAll('link[rel="icon"]').forEach(l => { l.href = c.toDataURL('image/png') })
        } catch { }
    }
    s.onload = gorro.onload = desenhar
    s.src = 'imagens/LG.png'
    gorro.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(GORRO_NATAL_SVG)
}

function iniciarNatalGCS() {
    if (!epocaNatalGCS()) return
    document.documentElement.classList.add('natal-gcs')
    document.documentElement.style.setProperty('--gorro-natal', `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(GORRO_NATAL_SVG)}")`)
    const comecar = () => { piscaPiscaNatal(); faviconNatal() }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', comecar)
    else comecar()
}
iniciarNatalGCS()
