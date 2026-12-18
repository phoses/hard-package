import { Vector3 as V } from 'three'
import { options, type Request } from './options'

export const config = {
  seconds: 90,
  count: 4,
  requiredCoverage: 0.97,
  stretch: 1.1,
  compliance: 0.00001,
  shear: 0.00012,
  bend: 0.0008,
  tapeReach: 1.85,
  weights: { delivery: 400, paper: 200, economy: 100, tape: 100, ribbon: 100, card: 40, writing: 60 },
}
export const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n))
export type Part = { center: V; half: V; color: number; ball: boolean }
function block(x: number, y: number, z: number, w: number, h: number, d: number, color: number): Part {
  return { center: new V(x, y, z), half: new V(w, h, d).multiplyScalar(0.5), color, ball: false }
}
const ball = (x: number, y: number, z: number, r: number, color: number) => ({
  ...block(x, y, z, r * 2, r * 2, r * 2, color),
  ball: true,
})
const red = 0xeb4247,
  gold = 0xffbb27,
  blue = 0x2882df,
  white = 0xfff3d9,
  dark = 0x26314d,
  green = 0x24af91
export class Gift {
  half = new V()
  area = 0
  samples: V[] = []
  planes: { n: V; d: number }[] = []
  constructor(
    public name: string,
    public level: number,
    public parts: Part[],
  ) {
    for (const p of parts) {
      this.half.max(new V(Math.abs(p.center.x), Math.abs(p.center.y), Math.abs(p.center.z)).add(p.half))
    }
    // A tight support envelope bridges the spaces between wheels or arms.
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++)
        for (let k = -2; k <= 2; k++) {
          if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== 2) continue
          const n = new V(i, j, k).normalize()
          const d = Math.max(
            ...parts.map(
              (p) =>
                p.center.dot(n) +
                (p.ball
                  ? p.half.x
                  : Math.abs(p.half.x * n.x) + Math.abs(p.half.y * n.y) + Math.abs(p.half.z * n.z)),
            ),
          )
          this.planes.push({ n, d })
        }
    for (const p of parts) {
      const { x, y, z } = p.half
      if (p.ball) {
        for (let i = 0; i < 180; i++) {
          const a = i * 2.399963,
            b = (i + 0.5) / 90 - 1,
            r = Math.sqrt(1 - b * b)
          this.sample(
            p,
            new V(Math.cos(a) * r, b, Math.sin(a) * r).multiplyScalar(x),
            (4 * Math.PI * x * x) / 180,
          )
        }
      } else {
        for (let a = 0; a < 3; a++)
          for (const sign of [-1, 1]) {
            const b = (a + 1) % 3,
              c = (a + 2) % 3,
              h = [x, y, z],
              w = Math.ceil(h[b] * 12),
              l = Math.ceil(h[c] * 12)
            for (let i = 0; i < w; i++)
              for (let j = 0; j < l; j++) {
                const v = new V()
                  .setComponent(a, h[a] * sign)
                  .setComponent(b, h[b] * ((2 * i + 1) / w - 1))
                  .setComponent(c, h[c] * ((2 * j + 1) / l - 1))
                this.sample(p, v, (4 * h[b] * h[c]) / (w * l))
              }
          }
      }
    }
  }
  private sample(p: Part, local: V, area: number) {
    const v = p.center.clone().add(local)
    if (this.parts.some((b) => b !== p && inside(b, v, -0.00001))) return
    this.samples.push(v)
    this.area += area
  }
  surface(direction: V, pad = 0.07) {
    const v = direction.clone().normalize()
    let length = Infinity
    for (const { n, d } of this.planes) {
      const t = n.dot(v)
      if (t > 0) length = Math.min(length, (d + pad) / t)
    }
    return v.multiplyScalar(length)
  }
  get size() {
    const { x, y, z } = this.half
    return [2 * (x + Math.min(y, z) + 0.36), 4 * (z + y) + 1.08]
  }
}
function inside(p: Part, v: V, pad: number) {
  const a = v.clone().sub(p.center),
    h = p.half
  return p.ball
    ? a.length() < h.x + pad
    : Math.abs(a.x) < h.x + pad && Math.abs(a.y) < h.y + pad && Math.abs(a.z) < h.z + pad
}
export const gifts = [
  new Gift('Book', 1, [
    block(0, 0, 0, 2.4, 0.34, 1.56, white),
    block(-1.18, 0, 0, 0.15, 0.46, 1.7, red),
    ...[-1, 1].map((s) => block(0, 0.2 * s, 0, 2.5, 0.07, 1.7, red)),
    block(0, 0.24, 0, 1.4, 0.02, 0.72, gold),
    block(0, 0.26, 0, 1.31, 0.02, 0.63, red),
    ...[-1, 0, 1].map((i) => block(0, 0.28, i * 0.14, 0.8 - Math.abs(i) * 0.24, 0.02, 0.05, white)),
  ]),
  new Gift('Game console', 1, [
    block(0, 0, 0, 1.92, 0.43, 1.32, dark),
    block(0, 0.22, 0, 1.65, 0.03, 1.12, 0x6ed1d7),
    ...[-1, 1].flatMap((s) => [
      block(1.16 * s, 0, 0, 0.43, 0.45, 1.32, s < 0 ? blue : red),
      ball(1.16 * s, 0.23, -0.27 * s, 0.14, dark),
      block(1.16 * s, 0.24, 0.25 * s, 0.23, 0.05, 0.08, dark),
      block(1.16 * s, 0.24, 0.25 * s, 0.08, 0.05, 0.23, dark),
    ]),
  ]),
  new Gift('Building blocks', 2, [
    block(-0.49, -0.48, 0, 0.96, 0.96, 0.98, red),
    block(0.49, -0.48, 0, 0.96, 0.96, 0.98, blue),
    block(0, 0.49, 0, 0.96, 0.96, 0.98, gold),
  ]),
  new Gift('Football', 2, [
    ball(0, 0, 0, 0.96, white),
    ...Array.from({ length: 12 }, (_, i) => {
      const t = i * 2.399963,
        b = (i + 0.5) / 6 - 1,
        r = Math.sqrt(1 - b * b)
      return ball(Math.cos(t) * r * 0.77, b * 0.77, Math.sin(t) * r * 0.77, 0.29, dark)
    }),
  ]),
  new Gift('Toy car', 3, [
    block(0, -0.12, 0, 2.5, 0.62, 1.18, red),
    block(-0.15, 0.42, 0, 1.34, 0.54, 1.04, 0x58bee6),
    block(-0.15, 0.7, 0, 1.46, 0.11, 1.12, red),
    ...[-1, 1].flatMap((s) => [
      ball(0.79, -0.43, s * 0.57, 0.34, dark),
      ball(-0.79, -0.43, s * 0.57, 0.34, dark),
      block(1.24, -0.05, s * 0.37, 0.08, 0.17, 0.22, gold),
    ]),
  ]),
  new Gift('Toy robot', 3, [
    block(0, -0.02, 0, 1.02, 1.01, 0.75, green),
    block(0, 0.87, 0, 1.22, 0.71, 0.83, gold),
    block(0, 0.85, 0.42, 0.94, 0.33, 0.06, dark),
    ball(0, 0.04, 0.39, 0.19, red),
    ...[-1, 1].flatMap((s) => [
      block(0.76 * s, 0, 0, 0.4, 0.92, 0.6, blue),
      ball(0.76 * s, -0.5, 0, 0.23, gold),
      block(0.29 * s, -0.88, 0, 0.47, 0.73, 0.68, dark),
      ball(0.24 * s, 0.88, 0.44, 0.1, white),
    ]),
  ]),
  new Gift('Chocolate box', 1, [
    block(0, 0, 0, 2, 0.46, 1.4, dark),
    block(0, 0.16, 0, 2.02, 0.16, 1.42, red),
    block(0, 0.25, 0, 1.1, 0.02, 0.62, gold),
    ...[-1, 0, 1].map((i) => block(i * 0.32, 0.27, 0, 0.26, 0.03, 0.32, dark)),
  ]),
  new Gift('Toy cube', 1, [
    block(0, 0, 0, 1.4, 1.4, 1.4, blue),
    ...[-1, 1].flatMap((s) => [
      block(0, s * 0.7, 0, 1.12, 0.02, 1.12, gold),
      block(0, 0, s * 0.7, 1.12, 1.12, 0.02, red),
      block(s * 0.7, 0, 0, 0.02, 1.12, 1.12, green),
    ]),
  ]),
  new Gift('Pencil case', 1, [
    block(0, 0, 0, 2.5, 0.58, 0.9, green),
    block(0, 0.29, 0, 2.5, 0.02, 0.09, white),
    block(0.98, 0.32, 0, 0.34, 0.05, 0.15, gold),
  ]),
  new Gift('Toy plane', 4, [
    block(0, 0, 0, 2.6, 0.46, 0.45, red),
    block(0.22, 0, 0, 0.62, 0.15, 3, gold),
    block(-1.07, 0.13, 0, 0.38, 0.12, 1.34, gold),
    block(-1.07, 0.4, 0, 0.38, 0.58, 0.12, red),
    ball(0.15, 0.2, 0, 0.32, blue),
    ball(1.3, 0, 0, 0.23, dark),
  ]),
  new Gift('Barbell', 4, [
    block(0, 0, 0, 3.2, 0.2, 0.2, gold),
    ...[-1, 1].flatMap((s) => [ball(1.13 * s, 0, 0, 0.64, dark), ball(1.57 * s, 0, 0, 0.3, red)]),
  ]),
  new Gift('Space satellite', 4, [
    block(0, 0, 0, 0.86, 1, 0.88, gold),
    block(0, 0, 0, 2.8, 0.12, 0.12, white),
    ball(0, 0.56, 0, 0.37, white),
    ball(0, 0, 0.45, 0.26, dark),
    ...[-1, 1].flatMap((s) => [0.83, 1.19, 1.55].map((x) => block(s * x, 0, 0, 0.34, 0.1, 1.45, blue))),
  ]),
  new Gift('Toy octopus', 4, [
    ball(0, 0.36, 0, 0.81, green),
    ...[-1, 1].flatMap((s) => [ball(s * 0.3, 0.42, 0.71, 0.2, white), ball(s * 0.3, 0.42, 0.85, 0.1, dark)]),
    ...Array.from({ length: 8 }, (_, i) => {
      const t = (i * Math.PI) / 4
      return [0.57, 0.97, 1.34].map((r, j) =>
        ball(Math.cos(t) * r, j === 2 ? -0.31 : -0.43, Math.sin(t) * r, 0.36 - j * 0.06, green),
      )
    }).flat(),
  ]),
]
const pools = {
  sandbox: gifts,
  easy: gifts.filter((gift) => gift.level === 1),
  extreme: gifts.filter((gift) => gift.level > 1),
}
export const names = ['Mia', 'Leo', 'Aino', 'Noah', 'Emil', 'Lily', 'Olli', 'Uma']
function shuffle<T>(a: T[]) {
  const out = a.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
export type Quality = {
  missing?: string
  coverage: number
  wrinkle: number
  areaRatio: number
  tapeLengths: number[]
  loops: V[]
  bow: boolean
  card: number | null
  /** How clearly the card spells the recipient's name, from 0 to 1. */
  writing: number
  loose: V[]
}
export function issues(q: Quality) {
  return [
    q.coverage < config.requiredCoverage && 'Cover the exposed spots',
    (!q.tapeLengths.length || q.loose.length > 0) && 'Tape the loose edges',
    !q.loops.length && 'Add a ribbon loop',
    q.card === null && 'Attach the name card',
    q.missing,
  ].filter(Boolean) as string[]
}
export function score(q: Quality) {
  const w = config.weights
  const cross = q.loops.length > 1 ? 1 - Math.abs(q.loops[0].dot(q.loops[1])) : 0
  return Math.round(
    w.delivery +
      w.paper * clamp(q.coverage - q.wrinkle) +
      w.economy * clamp(1.65 - 0.45 * q.areaRatio) +
      w.tape *
        clamp(
          1 -
            q.tapeLengths.reduce((s, n) => s + Math.abs(n - 0.55) * 0.12, 0) -
            Math.max(0, q.tapeLengths.length - 4) * 0.08,
        ) +
      w.ribbon * (0.45 + 0.35 * cross + (q.bow ? 0.2 : 0)) +
      w.card * (q.card ?? 0) +
      w.writing * q.writing,
  )
}
export type Phase = 'start' | 'playing' | 'checking' | 'delivery' | 'paused' | 'results'
export type Mode = keyof typeof pools

function newBatch(mode: Mode) {
  const order = shuffle(pools[mode])
    .slice(0, config.count)
    .sort((a, b) => a.level - b.level)
  const recipients = shuffle(names)
  const pick = (kind: Request['kind']): Request => ({
    kind,
    index: Math.floor(Math.random() * options[kind].length),
  })
  const requests: Request[][] = mode === 'extreme'
    ? order.map(() => [pick('Paper'), pick('Ribbon')])
    : [[], ...shuffle(['Paper', 'Ribbon', 'Card'] as const).map((kind) => [pick(kind)])]
  return { order, recipients, requests }
}

export class Round {
  phase: Phase = 'start'
  remaining: number
  delivered = 0
  total = 0
  private batch: ReturnType<typeof newBatch>
  constructor(readonly mode: Mode = 'sandbox') {
    this.batch = newBatch(mode)
    this.remaining = mode === 'sandbox' ? Infinity : config.seconds
  }
  get order() {
    return this.batch.order
  }
  private get index() {
    return this.delivered % this.order.length
  }
  get requests() {
    return this.batch.requests[this.index]
  }
  get gift() {
    return this.order[this.index]
  }
  get recipient() {
    return this.batch.recipients[this.index]
  }
  tick(dt: number, pending?: Quality) {
    if (this.mode === 'sandbox' || !['playing', 'checking', 'delivery'].includes(this.phase)) return
    this.remaining = Math.max(0, this.remaining - dt)
    if (this.remaining === 0) {
      // A valid submission counts even if its animation hasn't finished.
      if (pending && this.phase !== 'playing') this.deliver(pending)
      this.phase = 'results'
    }
  }
  deliver(q: Quality) {
    if ((this.phase !== 'delivery' && this.phase !== 'checking') || issues(q).length) return
    this.total += score(q)
    this.delivered++
    if (this.index === 0) this.batch = newBatch(this.mode)
    this.phase = 'playing'
  }
}
