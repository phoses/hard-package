import { cards } from './options'
import { config, names } from './game'
import { rateWriting, type Point } from './handwriting'
import { el, modal } from './ui'

export type WrittenCard = { design: number; art: HTMLCanvasElement; strokes: Point[][]; writing: number }
function blank() {
  const c = document.createElement('canvas')
  c.width = 640
  c.height = 288
  return c
}
function paint(card: Omit<WrittenCard, 'writing'>) {
  const { design, art, strokes } = card
  const ctx = art.getContext('2d')!,
    { color, base } = cards[design]
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 640, 288)
  ctx.save()
  ctx.strokeStyle = base
  ctx.lineWidth = 11
  if (design === 1)
    for (let i = -300; i < 700; i += 32) {
      ctx.beginPath()
      ctx.moveTo(i, 288)
      ctx.lineTo(i + 196, 0)
      ctx.stroke()
    }
  ctx.fillStyle = base
  ctx.beginPath()
  ctx.roundRect(16, 16, 608, 256, 12)
  ctx.fill()
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.strokeRect(26, 26, 588, 236)
  for (const [x, y] of [
    [48, 48],
    [592, 240],
  ]) {
    ctx.save()
    ctx.translate(x, y)
    if (x > 320) ctx.rotate(Math.PI)
    ctx.fillStyle = color
    if (design === 0) {
      for (const a of [-0.35, 1.9]) {
        ctx.beginPath()
        ctx.ellipse(17 * Math.cos(a), 17 * Math.sin(a), 20, 9, a, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = '#dd2d3f'
      for (const [u, v] of [
        [0, 0],
        [12, 7],
        [0, 14],
      ]) {
        ctx.beginPath()
        ctx.arc(u, v, 7, 0, Math.PI * 2)
        ctx.fill()
      }
    } else if (design === 1) {
      ctx.beginPath()
      ctx.arc(0, 0, 17, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = base
      for (let j = 0; j < 5; j++) {
        ctx.rotate(Math.PI * 0.4)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(15, 1)
        ctx.lineTo(11, 10)
        ctx.fill()
      }
    } else {
      ctx.fillStyle = '#efa322'
      ctx.beginPath()
      for (let j = 0; j < 10; j++) {
        const r = j % 2 ? 10 : 25
        ctx.lineTo(Math.sin(j * 0.6283) * r, -Math.cos(j * 0.6283) * r)
      }
      ctx.fill()
    }
    ctx.restore()
  }
  ctx.restore()
  ctx.strokeStyle = '#1c253e'
  ctx.lineWidth = 10
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const line of strokes) {
    ctx.beginPath()
    for (const p of line) ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }
}
export function cardList(pick: (index: number) => void) {
  const rack = el('rack')
  rack.innerHTML = '<div class="eyebrow">NAME CARDS</div>'
  cards.forEach(({ name }, design) => {
    const button = document.createElement('button'),
      art = blank()
    paint({ design, art, strokes: [] })
    button.id = 'design' + design
    button.append(art, name)
    button.onclick = () => pick(design)
    rack.append(button)
  })
}
export function writeCard(
  design: number,
  name: string,
  previous: WrittenCard | undefined,
  done: (card: WrittenCard) => void,
) {
  const card: WrittenCard = { design, art: blank(), strokes: previous?.strokes.slice() ?? [], writing: 0 }
  const { art, strokes } = card
  modal(
    'Write ' + name + '’s name',
    '<div id="cardClock"></div><div id="pad"></div><div id="edits"><button id="undo">↶ Undo</button><span id="rating" role="status"></span><button id="erase">Clear</button></div><p>Write on the card with your finger or mouse. Neat, correct letters earn more points.</p>',
    'Place card',
    () => {
      rate()
      done(card)
    },
    ['Cancel', () => {}],
  )
  art.id = 'ink'
  art.setAttribute('aria-label', 'Write the name here')
  el('pad').append(art)
  let timer = 0
  const rate = () => {
    clearTimeout(timer)
    card.writing = rateWriting(strokes, name, names)
    const rating = document.getElementById('rating')
    if (!rating) return
    const stars = [0.25, 0.55, 0.8].filter((level) => card.writing >= level).length
    rating.textContent = strokes.length
      ? '★'.repeat(stars) +
        '☆'.repeat(3 - stars) +
        ' +' +
        Math.round(config.weights.writing * card.writing)
      : ''
    rating.title = ['Not readable yet', 'Readable', 'Neat', 'Beautiful'][stars]
  }
  // Rating takes a moment, so wait for a pause between strokes.
  const rateSoon = () => {
    clearTimeout(timer)
    timer = window.setTimeout(rate, 200)
  }
  const update = () => {
    paint(card)
    let length = 0,
      left = art.width,
      right = 0,
      top = art.height,
      bottom = 0
    for (const line of strokes)
      line.forEach(({ x, y }, i) => {
        if (i) length += Math.hypot(x - line[i - 1].x, y - line[i - 1].y)
        left = Math.min(x, left)
        right = Math.max(x, right)
        top = Math.min(y, top)
        bottom = Math.max(y, bottom)
      })
    ;(el('confirm') as HTMLButtonElement).disabled =
      length < 100 || right - left < 42 || bottom - top < 22
  }
  el('undo').onclick = () => {
    strokes.pop()
    update()
    rateSoon()
  }
  el('erase').onclick = () => {
    strokes.length = 0
    update()
    rateSoon()
  }
  let drawing: number | undefined
  const draw = (e: PointerEvent) => {
    if (e.pointerId !== drawing) return
    const box = art.getBoundingClientRect()
    const x = ((e.clientX - box.left) * art.width) / box.width,
      y = ((e.clientY - box.top) * art.height) / box.height
    strokes.at(-1)!.push({ x: Math.min(606, Math.max(34, x)), y: Math.min(255, Math.max(33, y)) })
    update()
  }
  art.onpointerdown = (e) => {
    if (e.button !== 0 || drawing !== undefined) return
    clearTimeout(timer)
    drawing = e.pointerId
    art.setPointerCapture(drawing)
    strokes.push([])
    draw(e)
  }
  art.onpointermove = draw
  art.onpointerup = (e) => {
    if (e.pointerId !== drawing) return
    draw(e)
    drawing = undefined
    rateSoon()
  }
  art.onpointercancel = () => {
    drawing = undefined
    rateSoon()
  }
  update()
  rate()
}
