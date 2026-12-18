import type { Roll } from './rolls'
import { papers, ribbons } from './options'
import { el } from './ui'

type Brush = CanvasRenderingContext2D
const tau = 2 * Math.PI
function disc(c: Brush, x: number, y: number, r: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.fill()
}
// Use the same seamless print on the rack, unrolled stock and deforming sheet.
export const prints = papers.map(({ color }, i) => {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 192
  const c = tile.getContext('2d')!
  c.fillStyle = color
  c.fillRect(0, 0, 192, 192)
  for (const x of [48, 144])
    for (const y of [48, 144]) {
      c.save()
      c.translate(x, y)
      if (i === 0) {
        c.fillStyle = '#ffcf54'
        c.fillRect(-5, 17, 10, 14)
        c.fillStyle = x === y ? '#fbf2cc' : '#87e2bc'
        for (let j = 0; j < 3; j++) {
          c.beginPath()
          c.moveTo(0, j * 15 - 32)
          c.lineTo(15 + j * 5, j * 15 - 3)
          c.lineTo(-15 - j * 5, j * 15 - 3)
          c.fill()
        }
        disc(c, 0, -31, 4, '#ffcb41')
      } else if (i === 1) {
        c.rotate(x === y ? 0.26 : -0.26)
        c.fillStyle = x === y ? '#ffcf49' : '#fff0c8'
        c.beginPath()
        for (let j = 0; j < 10; j++) {
          const r = j % 2 ? 14 : 32
          c.lineTo(Math.sin((j * tau) / 10) * r, -Math.cos((j * tau) / 10) * r)
        }
        c.fill()
      } else {
        c.strokeStyle = x === y ? '#b4eaff' : '#ffffff'
        c.lineWidth = 5
        c.lineCap = 'round'
        for (let j = 0; j < 6; j++) {
          c.rotate(tau / 6)
          c.beginPath()
          c.moveTo(0, 0)
          c.lineTo(0, 30)
          c.moveTo(-9, 23)
          c.lineTo(0, 15)
          c.lineTo(9, 23)
          c.stroke()
        }
      }
      c.restore()
      disc(c, x + 35, y + 37, 4, '#ffefb9')
      disc(c, x - 38, y + 24, 2.4, '#fff')
    }
  return tile
})

function stock(c: Brush, roll: Roll, size: number, scroll = 0) {
  if (roll.kind === 'Ribbon') {
    c.fillStyle = ribbons[roll.index].color
    return
  }
  const pattern = c.createPattern(prints[roll.index], 'repeat')!
  pattern.setTransform(new DOMMatrix().translate(scroll, 0).scale(size / 192))
  c.fillStyle = pattern
}
function spool(c: Brush, r: Roll, width: number, unit: number, distance: number) {
  const paper = r.kind === 'Paper',
    radius = unit * (paper ? 0.077 : 0.123)
  c.save()
  c.translate(distance + radius, 0)
  c.shadowColor = '#17203488'
  c.shadowBlur = 6
  c.shadowOffsetY = 5
  c.fillStyle = '#755036'
  c.fillRect(-radius, -width / 2, radius * 2, width)
  c.shadowColor = 'transparent'
  stock(c, r, unit * 0.31, -distance * 0.7)
  c.fillRect(-radius, -width / 2, radius * 2, width)
  const shade = c.createLinearGradient(-radius, 0, radius, 0)
  shade.addColorStop(0, '#0006')
  shade.addColorStop(0.38, '#fff5')
  shade.addColorStop(0.62, '#fff0')
  shade.addColorStop(1, '#0006')
  c.fillStyle = shade
  c.fillRect(-radius, -width / 2, radius * 2, width)
  for (const sign of [-1, 1]) {
    c.save()
    c.translate(0, (sign * width) / 2)
    c.scale(1, paper ? 0.36 : 0.52)
    const R = radius * (paper ? 1 : 1.16)
    disc(c, 0, 0, R, '#593828')
    disc(c, 0, 0, R * 0.91, paper ? '#ffebc5' : '#e9ad6a')
    disc(c, 0, 0, R * 0.56, '#b67a46')
    disc(c, 0, 0, R * 0.38, '#4d3023')
    c.rotate(distance / radius)
    disc(c, 0, 0.73 * R, R * 0.12, '#fff6d8')
    c.restore()
  }
  c.restore()
}

export function rack(kind: Roll['kind'], pick: (roll: Roll, event: PointerEvent) => void) {
  const target = el('rack')
  target.replaceChildren()
  const title = document.createElement('div')
  title.className = 'eyebrow'
  title.textContent = kind === 'Paper' ? 'PAPER ROLLS' : 'RIBBON ROLLS'
  target.append(title)
  ;(kind === 'Paper' ? papers : ribbons).forEach(({ name }, index) => {
    const roll = { kind, index },
      button = document.createElement('button')
    const c = document.createElement('canvas')
    c.width = 240
    c.height = 100
    const ctx = c.getContext('2d')!
    ctx.translate(120, 49)
    ctx.rotate(-Math.PI / 2)
    const paper = kind === 'Paper'
    spool(ctx, roll, paper ? 192 : 53, paper ? 350 : 300, paper ? -27 : -37)
    button.id = 'roll' + index
    button.append(c, name)
    button.onpointerdown = (e) => {
      if (e.button === 0) pick(roll, e)
    }
    target.append(button)
  })
}
