import { Vector2 as P, Vector3 as V } from 'three'
import { clamp, type Gift } from './game'

export type Stock = 'Paper' | 'Ribbon'
export type Roll = { kind: Stock; index: number }
export type Piece = Roll & { ratio: number }
// Positions in the workbench X/Z plane, independent of screen size.
export type Loose = Roll & { start: P; end: P; unit: number; width: number }

export function rollPoint(l: Loose, point: P) {
  const dir = l.end.clone().sub(l.start).normalize()
  const offset = point.clone().sub(l.start)
  return new P(dir.dot(offset), dir.cross(offset))
}

export type CutPaper = { stock: Loose; profile: number[] }
export type Layout = { profile: number[]; across: number; along: number; unit: number }

export function edgeAt(profile: number[], t: number) {
  const pos = clamp(t) * (profile.length - 1)
  const i = Math.floor(pos)
  return profile[i] + ((profile[i + 1] ?? profile[i]) - profile[i]) * (pos - i)
}

type Snip = { left: number; right: number }
// Cut a narrow opening out of the actual sheet. Keep the outside of each
// blade half-plane, passing the remaining polygon to the next half-plane.
function slit(poly: P[], a: P, b: P): P[][] {
  const axis = b.clone().sub(a).normalize(),
    side = new P(-axis.y, axis.x)
  const half = 0.029
  const planes: [P, number, number][] = [
    [axis, axis.dot(a) - 0.01, axis.dot(b) + 0.01],
    [side, side.dot(a) - half, side.dot(a) + half],
  ]
  for (const [n, lo, hi] of planes) {
    if (poly.every((p) => n.dot(p) <= lo) || poly.every((p) => n.dot(p) >= hi)) return [poly]
  }
  const pieces: P[][] = []
  for (const [n, lo, hi] of planes) {
    for (const edge of [lo, hi]) {
      const inside: P[] = [],
        outside: P[] = []
      const sign = edge === lo ? 1 : -1
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i],
          q = poly[(i + 1) % poly.length]
        const x = (n.dot(p) - edge) * sign,
          y = (n.dot(q) - edge) * sign
        if (x >= 0) inside.push(p)
        if (x <= 0) outside.push(p)
        if (x * y < 0) {
          const intersection = p.clone().lerp(q, x / (x - y))
          inside.push(intersection)
          outside.push(intersection)
        }
      }
      if (outside.length >= 3) pieces.push(outside)
      poly = inside
    }
  }
  return pieces
}
// Each narrow band across the roll records the intervals crossed by the blades.
// Adjacent bands must connect, even when a player cuts at a shallow angle.
export class CutTrace {
  private readonly rows: Snip[][]
  readonly segments: P[] = []
  constructor(public stock: Loose) {
    this.rows = Array.from({ length: stock.kind === 'Paper' ? 61 : 13 }, () => [])
  }
  panels() {
    const half = this.stock.width / 2,
      len = this.stock.start.distanceTo(this.stock.end)
    let polys = Array.from({ length: 36 }, (_, i) => {
      const left = (i * len) / 36,
        right = ((i + 1) * len) / 36
      return [new P(left, -half), new P(left, half), new P(right, half), new P(right, -half)]
    })
    for (let i = 0; i < this.segments.length; i += 2) {
      polys = polys.flatMap((p) => slit(p, this.segments[i], this.segments[i + 1]))
    }
    return polys
  }
  advance(from: P, to: P) {
    const l = this.stock,
      a = rollPoint(l, from),
      b = rollPoint(l, to)
    // Let a slightly misaligned closing blade meet the previous cut within
    // its width. Never join separate strokes across an uncut span.
    const last = this.segments.at(-1)
    if (last) {
      const direction = b.clone().sub(a)
      const t = clamp(last.clone().sub(a).dot(direction) / (direction.lengthSq() || 1))
      if (t < 0.93 && a.clone().lerp(b, t).distanceTo(last) < 0.085) a.copy(last)
    }
    const len = l.start.distanceTo(l.end),
      half = l.width / 2
    const dx = b.x - a.x,
      dy = b.y - a.y
    if (a.distanceToSquared(b) < 1e-8) return
    // Clip this blade movement to the unrolled rectangle.
    let start = 0,
      end = 1
    for (const [p, d, min, max] of [
      [a.x, dx, 0.05, len],
      [a.y, dy, -half, half],
    ]) {
      if (Math.abs(d) < 1e-8) {
        if (p < min || p > max) return
      } else {
        const u = (min - p) / d,
          v = (max - p) / d
        start = Math.max(start, Math.min(u, v))
        end = Math.min(end, Math.max(u, v))
      }
    }
    if (start >= end) return
    const entry = a.clone().lerp(b, start),
      exit = a.clone().lerp(b, end)
    for (let i = 0; i < this.segments.length; i += 2) {
      if (entry.distanceTo(this.segments[i]) < 0.005 && exit.distanceTo(this.segments[i + 1]) < 0.005)
        return
    }
    this.segments.push(entry, exit)
    const step = l.width / (this.rows.length - 1)
    for (let i = 0; i < this.rows.length; i++) {
      const mid = i * step - half
      let first = start,
        last = end
      if (Math.abs(dy) < 1e-8) {
        if (Math.abs(mid - a.y) > step / 2) continue
      } else {
        const t = (mid - a.y) / dy,
          span = step / 2 / Math.abs(dy)
        first = Math.max(first, t - span)
        last = Math.min(last, t + span)
        if (first > last) continue
      }
      const u = a.x + first * dx,
        v = a.x + last * dx
      const snip = { left: Math.min(u, v), right: Math.max(u, v) }
      const row = this.rows[i]
      for (let j = row.length - 1; j >= 0; j--) {
        const other = row[j]
        if (other.left > snip.right + 0.035 || other.right < snip.left - 0.035) continue
        snip.left = Math.min(other.left, snip.left)
        snip.right = Math.max(other.right, snip.right)
        row.splice(j, 1)
      }
      row.push(snip)
    }
  }
  profile() {
    if (this.rows.some((r) => !r.length)) return
    let prev = this.rows[0].map((snip) => [snip])
    for (const row of this.rows.slice(1)) {
      const next: Snip[][] = []
      for (const snip of row) {
        const match = prev.find((p) => {
          const last = p[p.length - 1]
          return last.left <= snip.right + 0.035 && last.right >= snip.left - 0.035
        })
        if (match) next.push([...match, snip])
      }
      if (!next.length) return
      prev = next
    }
    return prev[0].map(({ left, right }, i, path) => {
      if (i === 0) return path[1].left >= right - 1e-6 ? left : right
      if (i === path.length - 1) return path[i - 1].left >= right - 1e-6 ? left : right
      return (left + right) / 2
    })
  }
}
export function placement(cut: CutPaper, point: P): Layout | undefined {
  const { stock, profile } = cut
  const p = rollPoint(stock, point)
  const across = 0.5 - p.y / stock.width
  if (across < 0 || across > 1 || p.x < 0 || p.x > edgeAt(profile, 1 - across)) return
  return {
    across,
    along: p.x / stock.unit,
    profile: profile.map((x) => x / stock.unit).reverse(),
    unit: stock.unit,
  }
}

export function measure(roll: Roll, start: P, mouse: P, unit: number): Loose {
  const delta = mouse
    .clone()
    .sub(start)
    .clampLength(0, unit * 1.5)
  return {
    ...roll,
    start,
    end: delta.add(start),
    unit,
    width: unit * (roll.kind === 'Paper' ? 1.04 : 0.095),
  }
}

// The bench scale uses a nominal wrapping allowance. Measure the actual
// strip against the folded mesh when the player drags it onto the gift.
export function ribbonPath(gift: Gift, norm: V, surface = (d: V) => [gift.surface(d, 0.236)]) {
  const u = new V()
    .crossVectors(norm, Math.abs(norm.y) > 0.9 ? new V(0, 0, 1) : new V(0, 1, 0))
    .normalize()
  const v = new V().crossVectors(norm, u)
  const path: V[] = []
  const rows: V[][] = []
  let length = 0
  for (let i = 0; i <= 288; i++) {
    const a = (i * Math.PI) / 144
    const row = surface(u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)))
    rows.push(row)
    const p = row[Math.floor(row.length / 2)]
    if (i) length += path[i - 1].distanceTo(p)
    path.push(p)
  }
  return { path, length, rows }
}
// Convert a length on the bench to a length around this gift, including diagonal wraps.
const lengths = new WeakMap<Gift, number>()
export function ribbonSize(gift: Gift) {
  if (!lengths.has(gift)) {
    const directions = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
      [1, 0, 1],
      [0, 1, 1],
      [1, -1, 0],
      [1, 0, -1],
      [0, 1, -1],
    ]
    const max = Math.max(...directions.map((n) => ribbonPath(gift, new V(...n).normalize()).length))
    lengths.set(gift, max * 1.1)
  }
  return lengths.get(gift)!
}
