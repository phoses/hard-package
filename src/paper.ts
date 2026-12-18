import { BufferGeometry, Float32BufferAttribute, Vector3 as V, Ray, Line3 } from 'three'
import { Gift, clamp, config, type Quality } from './game'
import { edgeAt, type Layout } from './rolls'
import { describe, ribbonColor, type Request } from './options'

type Node = { p: V; flat: V; fit: V; goal: V; u: number; v: number; fold: number }
export type FoldLine = { normal: V; offset: number; corner: boolean; start: number; overhang?: Map<number, V> }
type Constraint = {
  a: Node
  b: Node
  rest: number
  compliance: number
  lambda: number
  bend: boolean
}
export type Strip = { a: V; b: V; joins: Constraint[] }
const tmp = new V()
const clearance = 0.027
function solve(c: Constraint) {
  const delta = tmp.subVectors(c.b.p, c.a.p)
  const d = delta.length()
  if (d < 1e-6) return
  const alpha = c.compliance * 3600
  let dl = (c.rest - d - alpha * c.lambda) / (2 + alpha)
  if (!c.bend && d > c.rest * config.stretch) dl = Math.min(dl, (c.rest * config.stretch - d) * 0.5)
  c.lambda += dl
  c.a.p.addScaledVector(delta, -dl / d)
  c.b.p.addScaledVector(delta, dl / d)
}
// Cap large strains after positional goals, contact and crease constraints.
function limitStretch(sheets: Sheet[], particles: Node[], passes: number) {
  // Friction holds untouched paper on the bench while the player works a flap.
  const resting = particles.filter((n) => !n.fold && n.goal.distanceToSquared(n.flat) < 0.0025)
  for (let pass = 0; pass < passes; pass++) {
    let worst = 0
    for (const s of sheets)
      for (const c of s.constraints) {
        if (c.bend) continue
        const d = tmp.subVectors(c.b.p, c.a.p)
        const max = c.rest * config.stretch
        if (d.lengthSq() <= max * max) continue
        const length = d.length(),
          error = length - max
        worst = Math.max(worst, error)
        d.multiplyScalar((0.56 * error) / length)
        c.a.p.add(d)
        c.b.p.sub(d)
      }
    for (const n of resting) n.p.lerp(n.flat, 0.09)
    for (const n of particles) collision(n.p, sheets[0].gift)
    for (const s of sheets) s.resolveContacts()
    if (worst < 0.003) break
  }
}
function collision(p: V, g: Gift) {
  for (const part of g.parts) {
    const d = tmp.subVectors(p, part.center),
      h = part.half
    if (part.ball) {
      if (d.lengthSq() < (h.x + clearance) ** 2)
        p.copy(part.center).addScaledVector(d.normalize(), h.x + clearance)
    } else {
      const a = h.x + clearance - Math.abs(d.x),
        b = h.y + clearance - Math.abs(d.y),
        c = h.z + clearance - Math.abs(d.z)
      if (Math.min(a, b, c) <= 0) continue
      if (a <= b && a <= c) p.x += Math.sign(d.x || 1) * a
      else if (b <= c) p.y += Math.sign(d.y || 1) * b
      else p.z += Math.sign(d.z || 1) * c
    }
  }
}
// Inter-layer repulsion for non-neighbouring particles in adjacent grid cells.
function separate(nodes: Node[]) {
  const bins = new Map<number, Node[]>()
  for (const n of nodes) {
    const key =
      Math.floor(n.p.x * 10) + Math.floor(n.p.y * 10) * 512 + Math.floor(n.p.z * 10) * 262144
    for (let i = -1; i <= 1; i++)
      for (let j = -512; j <= 512; j += 512)
        for (let k = -262144; k <= 262144; k += 262144) {
          const bucket = bins.get(key + i + j + k)
          if (!bucket) continue
          for (const m of bucket) {
            if (m.flat.distanceToSquared(n.flat) < 0.05) continue
            const d = tmp.subVectors(m.p, n.p),
              len = d.length()
            if (len >= 0.065 || len < 1e-6) continue
            d.multiplyScalar(((0.065 - len) * 0.5) / len)
            m.p.add(d)
            n.p.sub(d)
          }
        }
    const bucket = bins.get(key)
    if (bucket) bucket.push(n)
    else bins.set(key, [n])
  }
}
export class Sheet {
  private guides = new Map<number, FoldLine>()
  hasCrease = false
  private folds: { normal: V; progress: number }[] = []
  private contacts: { p: V; normal: V; offset: number }[] = []
  geometry = new BufferGeometry()
  nodes: Node[] = []
  constraints: Constraint[] = []
  triangles: number[][] = []
  edges: Node[] = []
  active = new Set<number>()
  nx: number
  ny: number
  readonly area: number
  private readonly isPatch: boolean
  constructor(
    public gift: Gift,
    public width: number,
    public height: number,
    patch?: V,
    public print = 0,
    layout?: Layout,
  ) {
    this.isPatch = !!patch
    this.nx = Math.ceil(width / 0.15)
    this.ny = Math.ceil(height / 0.15)
    this.area = layout
      ? (width * gift.size[1] * layout.profile.reduce((s, n) => s + n, 0)) / layout.profile.length
      : width * height
    const normal = patch?.clone().normalize()
    const right =
      normal &&
      new V()
        .crossVectors(normal, Math.abs(normal.y) > 0.9 ? new V(0, 0, 1) : new V(0, 1, 0))
        .normalize()
    const up = right && new V().crossVectors(right, normal!)
    const uv: number[] = []
    for (let j = 0; j <= this.ny; j++)
      for (let i = 0; i <= this.nx; i++) {
        const u = (i / this.nx - (layout?.across ?? 0.5)) * width,
          v = layout
            ? ((j / this.ny) * edgeAt(layout.profile, i / this.nx) - layout.along) * gift.size[1]
            : (j / this.ny - 0.5) * height
        let flat = new V(u, -gift.half.y - 0.09, v),
          fit = this.drape(u, v)
        if (patch) {
          flat = gift.surface(patch, 0.16).addScaledVector(right!, u).addScaledVector(up!, v)
          fit = gift.surface(flat, 0.135)
        }
        this.nodes.push({ flat, fit, p: flat.clone(), goal: flat.clone(), u, v, fold: 0 })
        if (layout)
          uv.push(
            ((v + layout.along * gift.size[1]) * layout.unit) / gift.size[1],
            ((i / this.nx - 0.5) * width * layout.unit) / gift.size[1],
          )
        else uv.push(u, v)
        const a = j * (this.nx + 1) + i,
          b = a + this.nx + 1
        if (i < this.nx && j < this.ny) this.triangles.push([a, b, a + 1], [a + 1, b, b + 1])
      }
    this.geometry.setAttribute(
      'position',
      new Float32BufferAttribute(new Float32Array(this.nodes.length * 3), 3),
    )
    this.geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
    this.rebuild()
    this.update()
  }
  // The mesh lives in gift coordinates. Counter-rotate the flat sheet so it stays
  // on the bench as the gift turns, retaining the actual cut edge and drop point.
  alignGift(angle: number, offsetX = 0, offsetZ = 0) {
    const c = Math.cos(angle),
      s = Math.sin(angle)
    for (const n of this.nodes) {
      const u = n.u - offsetX,
        v = n.v - offsetZ
      const x = c * u - s * v,
        z = s * u + c * v
      n.flat.set(x, n.flat.y, z)
      n.p.copy(n.flat)
      n.goal.copy(n.flat)
      n.fit.copy(this.drape(x, z))
    }
    this.update()
  }
  // Keep the drop point within the actual cut edge, including slanted cuts.
  contains(x: number, z: number) {
    const column = ((x - this.nodes[0].u) * this.nx) / this.width
    if (column < 0 || column > this.nx || z < this.nodes[0].v) return false
    const left = Math.min(this.nx - 1, Math.floor(column))
    const end = this.ny * (this.nx + 1) + left
    return z <= this.nodes[end].v + (this.nodes[end + 1].v - this.nodes[end].v) * (column - left)
  }
  // Develop the sheet around the cross-section, then gather excess around the ends.
  private drape(u: number, v: number) {
    const h = this.gift.half,
      x = h.x + 0.08,
      y = h.y + 0.08,
      z = h.z + 0.08,
      t = Math.abs(v)
    const end = Math.max(0, Math.abs(u) - x)
    const sy = clamp(t - z, 0, 2 * y) - y,
      sz = Math.sign(v) * Math.min(t, z, z - (t - z - 2 * y))
    const v3 = new V(clamp(u, -x, x), sy * (1 - end / y), sz * (1 - end / z))
    if (end > 0) {
      v3.y = sy * clamp(1 - end / y, -0.45, 1)
      v3.z = sz * clamp(1 - end / z, -0.45, 1)
    }
    return this.gift.surface(v3, 0.078 + Math.min(0.045, end * 0.08) + (v > 0 ? 0.015 : 0))
  }
  rebuild() {
    this.geometry.setIndex(this.triangles.flat())
    this.active = new Set(this.triangles.flat())
    const sides = new Map<number, number>(),
      N = this.nodes.length
    for (const tri of this.triangles)
      for (let k = 0; k < 3; k++) {
        const a = tri[k],
          b = tri[(k + 1) % 3],
          id = Math.min(a, b) * N + Math.max(a, b)
        sides.set(id, (sides.get(id) ?? 0) + 1)
      }
    const boundary = new Set<number>()
    this.constraints = []
    const add = (i: number, j: number, compliance: number, bend = false) => {
      const a = this.nodes[i],
        b = this.nodes[j]
      this.constraints.push({
        a,
        b,
        rest: bend ? a.p.distanceTo(b.p) : a.flat.distanceTo(b.flat),
        compliance,
        lambda: 0,
        bend,
      })
    }
    const stride = this.nx + 1
    for (const [id, count] of sides) {
      const i = Math.floor(id / N),
        j = id % N
      if (count === 1) {
        boundary.add(i)
        boundary.add(j)
      }
      const diagonal = j - i !== 1 && j - i !== stride
      add(i, j, diagonal ? config.shear : config.compliance)
      if (diagonal && count === 2) add(i - 1, j + 1, config.shear)
      if (!diagonal && sides.has(j * N + 2 * j - i) && 2 * j - i < N)
        add(i, 2 * j - i, config.bend, true)
    }
    this.edges = [...boundary].map((i) => this.nodes[i])
  }
  update() {
    const pos = this.geometry.getAttribute('position')
    this.nodes.forEach(({ p }, i) => pos.setXYZ(i, p.x, p.y, p.z))
    pos.needsUpdate = true
    this.geometry.computeVertexNormals()
    this.geometry.computeBoundingSphere()
  }
  // A flap lying over the lid can extend past a different edge from the
  // one it came from. Measure this crease in the current pose.
  private overhangLine(index: number, guide: FoldLine): FoldLine | undefined {
    const h = this.gift.half
    const p = this.nodes[index].p
    if (p.y < h.y - 0.06) return
    const x = Math.abs(p.x) - h.x
    const z = Math.abs(p.z) - h.z
    if (Math.max(x, z) < 0.13) return
    const normal = x > z ? new V(Math.sign(p.x), 0, 0) : new V(0, 0, Math.sign(p.z))
    const offset = (x > z ? h.x : h.z) + 0.07
    const overhang = new Map<number, V>()
    const stride = this.nx + 1
    // Follow only connected paper on this flap, leaving the bottom sheet alone.
    const pending = new Set([index])
    for (const i of pending) {
      const point = this.nodes[i].p
      if (this.guides.get(i) !== guide || point.y < h.y - 0.14 || normal.dot(point) <= offset) continue
      overhang.set(i, point.clone())
      if (i % stride) pending.add(i - 1)
      if (i % stride < this.nx) pending.add(i + 1)
      if (i >= stride) pending.add(i - stride)
      if (i + stride < this.nodes.length) pending.add(i + stride)
    }
    return { normal, offset, overhang, start: 0, corner: false }
  }
  // Classify the grip in material coordinates, then choose the crease in
  // gift coordinates. Both stay fixed for the duration of a drag.
  foldLine(index: number): FoldLine | undefined {
    const guide = this.guides.get(index)
    if (guide && guide.start < 0.99) return guide
    if (guide) {
      const overhang = this.overhangLine(index, guide)
      if (overhang) return overhang
    }
    if (this.isPatch) return
    const column = index % (this.nx + 1),
      row = Math.floor(index / (this.nx + 1))
    const xEdge = Math.min(column, this.nx - column) / this.nx
    const zEdge = Math.min(row, this.ny - row) / this.ny
    if (Math.min(xEdge, zEdge) > 0.115) return
    const corner = Math.max(xEdge, zEdge) <= 0.14
    const { x, z } = this.nodes[index].flat
    const h = this.gift.half
    // Choose the closest parallel gift edge, even when the grip is far
    // from the midpoint of a slanted or off-center sheet.
    const across = this.nodes[this.nx].flat.clone().sub(this.nodes[0].flat)
    const alongX = xEdge < zEdge === Math.abs(across.x) >= Math.abs(across.z)
    const normal = new V(
      corner || alongX ? Math.sign(x || 1) : 0,
      0,
      corner || !alongX ? Math.sign(z || 1) : 0,
    ).normalize()
    let offset = Math.abs(normal.x) * h.x + Math.abs(normal.z) * h.z + 0.055
    if (normal.dot(this.nodes[index].flat) <= offset + 0.025) {
      if (corner) return
      normal.set(alongX ? 0 : Math.sign(x), 0, alongX ? Math.sign(z) : 0)
      offset = (alongX ? h.z : h.x) + 0.055
      if (normal.dot(this.nodes[index].flat) <= offset + 0.025) return
    }
    // A corner tuck can cross an unused side, so track each guided crease
    // independently. Once closed, let the player crease the flap itself.
    const start = this.folds.find((f) => f.normal.equals(normal))?.progress ?? 0
    if (start >= 0.99 || (corner && !start && this.nodes[index].fold > 0)) return
    return { normal, offset, corner, start }
  }
  foldAlong(line: FoldLine, amount: number, original: Node[]) {
    this.contacts.length = 0
    const { normal, offset, corner } = line
    const h = this.gift.half
    const bottom = -h.y - 0.09
    const height = 2 * h.y + 0.17
    // Swing the flap up at the bottom edge. Only material long enough to
    // reach the top can bend a second time and lie across the lid.
    const progress = line.start + (1 - line.start) * clamp(amount)
    const angle = Math.PI * progress
    const wall = Math.min(angle, Math.PI / 2)
    const cos = Math.cos(wall),
      sin = Math.sin(wall)
    const topCos = Math.cos(angle),
      topSin = Math.sin(angle)
    if (line.overhang) {
      this.nodes.forEach((node, i) => {
        const point = line.overhang!.get(i)
        node.p.copy(original[i].p)
        if (point) {
          const distance = normal.dot(point) - offset
          const side = Math.min(distance, point.y - bottom)
          const extra = distance - side
          node.p.copy(point).addScaledVector(normal, side * cos + extra * topCos - distance)
          node.p.y -= side * sin + extra * topSin
          if (line.start) node.p.lerp(original[i].p, clamp(1 - amount * 8))
        }
        node.goal.copy(node.p)
      })
      // This motion follows the perimeter. A straight sweep from the lid
      // to the underside would incorrectly stop the paper at the side.
      this.supportFlap(this.nodes)
      return
    }
    this.nodes.forEach((n, i) => {
      const before = original[i]
      const distance = normal.dot(n.flat) - offset
      n.fold = before.fold
      n.goal.copy(before.p)
      if (distance > 0 && amount > 0) {
        const side = Math.min(height, distance),
          extra = distance - side
        n.goal.copy(n.flat).addScaledVector(normal, side * cos + extra * topCos - distance)
        n.goal.y = bottom + side * sin + extra * topSin
        if (before.fold > 0 && before.fold !== line.start) {
          n.goal.copy(before.p).lerp(n.fit, amount)
        } else if (!corner) {
          const across = Math.abs(normal.x * n.flat.z - normal.z * n.flat.x)
          const span = Math.abs(normal.x) * h.z + Math.abs(normal.z) * h.x
          if (across <= span + 0.055 && extra <= 2 * offset && progress > 0.5) {
            // Conform the finished flap to the actual toy without bending
            // the free ends that still need to be tucked.
            const contact = this.gift.surface(n.goal, 0.08 + (normal.z > 0 ? 0.02 : 0))
            n.goal.lerp(contact, clamp((progress - 0.5) * 2))
          }
        }
        if (line.start) n.goal.lerp(before.p, clamp(1 - amount * 8))
        n.fold = Math.max(progress, before.fold)
      }
      n.p.copy(n.goal)
    })
  }
  // Sweep each triangle from pickup to its goal. The minimum vertex gap
  // interpolated between poses is a lower bound on the gap during the drag.
  // If one face clears before another stops supporting the triangle, it can
  // round the edge without hitting the extension of the old face.
  private supportFlap(original: Node[]) {
    for (const [i, j, k] of this.triangles) {
      const a = original[i].p,
        b = original[j].p,
        c = original[k].p
      const u = this.nodes[i],
        v = this.nodes[j],
        w = this.nodes[k]
      let enter = 0,
        exit = 1
      let startGap = -Infinity,
        endGap = -Infinity
      let startFace = this.gift.planes[0],
        endFace = startFace,
        entryFace = startFace
      for (const face of this.gift.planes) {
        const { n, d } = face
        const from = Math.min(n.dot(a), n.dot(b), n.dot(c)) - d
        const to = Math.min(n.dot(u.goal), n.dot(v.goal), n.dot(w.goal)) - d
        if (from > startGap) {
          startGap = from
          startFace = face
        }
        if (to > endGap) {
          endGap = to
          endFace = face
        }
        if (from >= 0 && to >= 0) exit = 0
        else if (from >= 0 && from / (from - to) >= enter) {
          enter = from / (from - to)
          entryFace = face
        } else if (from < 0 && to > 0) exit = Math.min(exit, -from / (to - from))
      }
      // A previous crease may already sit slightly inside the envelope.
      const plane = startGap < 0 ? startFace : exit <= enter ? endFace : entryFace
      for (const node of [u, v, w]) {
        this.contacts.push({ p: node.p, normal: plane.n, offset: plane.d + clearance })
      }
    }
    this.resolveContacts()
    for (const node of this.nodes) node.goal.copy(node.p)
  }
  resolveContacts() {
    for (const { p, normal, offset } of this.contacts) {
      const depth = offset - p.dot(normal)
      if (depth > 0) p.addScaledVector(normal, depth)
    }
  }
  // Re-evaluate the inward axis at pickup after every release. Keep it
  // fixed for this drag, even if the pointer crosses the gift center.
  refoldDirection(index: number, face: V) {
    const inward = this.nodes[index].p.clone().negate().projectOnPlane(face)
    const direction = new V()
    let best = -1
    for (const axis of [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)]) {
      const along = inward.dot(axis)
      const score = Math.abs(along)
      if (score <= best || Math.abs(axis.dot(face)) > 0.85) continue
      best = score
      direction.copy(axis).projectOnPlane(face).normalize().multiplyScalar(along < 0 ? -1 : 1)
    }
    return direction
  }
  // Rotate the connected flap around one straight crease. The grip and its
  // target form a chord of the rotation, with the pivot in the picked face.
  private refold(index: number, drag: V, original: Node[], face?: V) {
    const source = original[index].p
    const reach = drag.length()
    this.nodes.forEach((node, i) => {
      node.goal.copy(original[i].p)
      node.p.copy(node.goal)
      node.fold = original[i].fold
    })
    if (reach < 0.025) return
    const stride = this.nx + 1
    const col = index % stride
    const row = Math.floor(index / stride)
    const across = original[col === this.nx ? index - 1 : index + 1].p.clone().sub(source)
    const along = original[row === this.ny ? index - stride : index + stride].p.clone().sub(source)
    const normal = (face?.clone() ?? across.clone().cross(along)).normalize()
    if (normal.dot(source) < 0) normal.negate()
    const lift = drag.dot(normal)
    const direction = drag.clone().addScaledVector(normal, -lift)
    const run = direction.length()
    if (run < 1e-6 || !normal.lengthSq()) return
    direction.normalize()
    let radius = (reach * reach) / (2 * run)
    let angle = 2 * Math.atan2(run, lift)
    // An outward pull has no paper beyond the grip to crease. Open the
    // edge instead of rotating the whole sheet around a point in midair.
    const inward =
      col === 0 || col === this.nx ? across : row === 0 || row === this.ny ? along : undefined
    if (inward && inward.normalize().dot(direction) < -0.5) {
      direction.negate()
      radius = reach
      angle = Math.PI / 3
    }
    const mid = source.clone().addScaledVector(direction, radius).addScaledVector(normal, 0.012)
    const axis = normal.clone().cross(direction).normalize()
    // Walk the material grid so overlapping layers across the crease stay put.
    const pending = new Set([index])
    for (const i of pending) {
      const before = original[i]
      if (
        !before.fold ||
        direction.dot(before.p) >= direction.dot(mid) ||
        normal.dot(before.p) < normal.dot(source) - 0.2
      )
        continue
      const node = this.nodes[i]
      node.goal.copy(before.p).sub(mid).applyAxisAngle(axis, angle).add(mid)
      node.p.copy(node.goal)
      node.fold = 1
      if (i % stride) pending.add(i - 1)
      if (i % stride < this.nx) pending.add(i + 1)
      if (i >= stride) pending.add(i - stride)
      if (i + stride < original.length) pending.add(i + stride)
    }
    this.supportFlap(original)
  }
  foldAt(index: number, target: V, original: Node[], face?: V) {
    this.contacts.length = 0
    const source = original[index].p,
      normal = target.clone().sub(source)
    // Keep an off-table drag from pulling an entire sheet into the air.
    normal.clampLength(0, Math.max(0.7, Math.min(this.width, this.height) * 0.48))
    const reach = normal.length()
    if (original[index].fold > 0) return this.refold(index, normal, original, face)
    normal.normalize()
    const mid = source.clone().addScaledVector(normal, reach * 0.5)
    this.nodes.forEach((n, i) => {
      const before = original[i],
        depth = mid.dot(normal) - before.p.dot(normal)
      n.goal.copy(before.p)
      n.fold = before.fold
      // Fall off along the crease so a small diagonal tug on a side cannot
      // flip the opposite corner or move the entire sheet out from under the gift.
      const falloff = clamp(1.35 - before.flat.distanceTo(original[index].flat) / (0.62 + reach))
      if (reach >= 0.025 && depth > 0 && falloff > 0) {
        const weight = falloff * falloff * (3 - 2 * falloff)
        const distance = Math.min(depth * 2, reach * 1.25) * weight
        n.goal.addScaledVector(normal, distance)
        if (distance > 0.025) n.fold = 1
        const lift = n.goal.clone().normalize()
        n.goal.addScaledVector(lift, 0.045 * clamp(depth * 5) * weight)
        n.goal.y = clamp(n.goal.y, -this.gift.half.y - 0.12, this.gift.half.y + 0.2)
      }
      n.p.copy(n.goal)
    })
  }
  // Work outward from the grip in material coordinates. Adjacent corner
  // pulls meet at the middle of an edge, regardless of sheet aspect ratio.
  tug(index: number, target: V, amount: number, original: Node[]) {
    this.contacts.length = 0
    const grabbed = this.nodes[index]
    const reach = 0.22 + 0.78 * amount
    const influence = (delta: number) => clamp((0.62 - Math.abs(delta) / reach) / 0.24)
    const shift = target.clone().sub(grabbed.fit).clampLength(0, 0.68)
    this.nodes.forEach((n, i) => {
      const d = n.flat.distanceTo(grabbed.flat)
      const w =
        influence((n.u - grabbed.u) / this.width) * influence((n.v - grabbed.v) / this.height)
      n.fold = clamp(original[i].fold + amount * w)
      n.goal.copy(original[i].p)
      // Resist tension pulling previously creased areas off the gift.
      if (original[i].fold > 0.98) n.goal.lerp(n.fit, 0.75 * amount)
      if (w > 0 && amount > 0) {
        const change = (n.fold - original[i].fold) / Math.max(0.001, 1 - original[i].fold)
        n.goal.lerp(n.fit, change)
        const local = Math.exp((-d * d) / 0.54) * amount
        n.goal.addScaledVector(shift, local * 0.46)
        if (n.fold > 0.98) n.goal.copy(this.gift.surface(n.goal, 0.086 + 0.022 * local))
      }
      n.p.copy(n.goal)
    })
    // Bound the grip by the same reach as its neighbors, including when
    // the cursor has gone well past the far side of the present.
    grabbed.goal.lerp(grabbed.fit.clone().add(shift), 0.65 * amount)
    grabbed.p.copy(grabbed.goal)
  }
  snapshot() {
    return this.nodes.map((n) => ({ ...n, p: n.p.clone() }))
  }
  restore(original: Node[]) {
    this.contacts.length = 0
    this.nodes.forEach((node, i) => {
      node.p.copy(original[i].p)
      node.fold = original[i].fold
      node.goal.copy(node.p)
    })
    this.update()
  }
  crease(line?: FoldLine, amount = 1) {
    this.contacts.length = 0
    this.hasCrease = true
    if (line) {
      const progress = line.start + (1 - line.start) * clamp(amount)
      const guide = { ...line, start: progress }
      if (line.overhang) {
        for (const i of line.overhang.keys()) this.guides.set(i, guide)
      } else {
        this.nodes.forEach((node, i) => {
          if (line.normal.dot(node.flat) > line.offset) this.guides.set(i, guide)
        })
        const fold = this.folds.find((f) => f.normal.equals(line.normal))
        if (fold) fold.progress = progress
        else this.folds.push({ normal: line.normal, progress })
      }
    }
    for (const c of this.constraints) if (c.bend) c.rest = c.a.p.distanceTo(c.b.p)
    for (const n of this.nodes) n.goal.copy(n.p)
  }
}
export class Wrap {
  sheets: Sheet[] = []
  strips: Strip[] = []
  loops: V[] = []
  loopColors: number[] = []
  bow = false
  card: number | null = null
  writing = 0
  gaps: V[] = []
  cardDesign?: number
  constructor(
    public gift: Gift,
    public requests: Request[] = [],
  ) {}
  missing() {
    for (const r of this.requests) {
      const problem = this.problem(r)
      if (problem) return problem
    }
  }
  problem(r: Request) {
    if (r.kind === 'Paper' && this.sheets[0]?.print !== r.index)
      return (this.sheets.length ? 'Rewrap with ' : 'Use ') + describe(r)
    if (r.kind === 'Ribbon' && !this.loopColors.includes(ribbonColor(r.index)))
      return 'Use ' + describe(r)
    if (r.kind === 'Card' && this.cardDesign !== r.index) return 'Use the ' + describe(r)
  }
  relax(steps = 5) {
    const sheets = this.sheets,
      particles = sheets.flatMap((s) => Array.from(s.active, (i) => s.nodes[i]))
    for (const s of sheets) for (const c of s.constraints) c.lambda = 0
    for (const strip of this.strips) for (const c of strip.joins) c.lambda = 0
    for (let i = 0; i < steps; i++) {
      for (const n of particles) n.p.lerp(n.goal, i < steps - 2 ? 0.32 : 0.08)
      for (const s of sheets) for (const c of s.constraints) solve(c)
      if (i === steps - 1) separate(particles)
      for (const strip of this.strips) for (const c of strip.joins) solve(c)
      for (const n of particles) collision(n.p, this.gift)
      for (const s of sheets) s.resolveContacts()
    }
    limitStretch(sheets, particles, steps <= 4 ? 14 : 72)
    for (const s of sheets) s.update()
  }
  tape(a: V, b: V) {
    const line = new Line3(a, b),
      joins: Constraint[] = []
    const particles = this.sheets.flatMap((s) =>
      Array.from(s.active, (i) => ({ n: s.nodes[i], s })),
    )
    for (const s of this.sheets)
      for (const edge of s.edges) {
        if (line.closestPointToPoint(edge.p, true, tmp).distanceTo(edge.p) > 0.32) continue
        let other: Node | undefined,
          dist = 0.29
        for (const item of particles) {
          const n = item.n
          if (item.s === s && n.flat.distanceTo(edge.flat) < 0.55) continue
          const d = n.p.distanceTo(edge.p)
          if (d < dist) {
            other = n
            dist = d
          }
        }
        if (other)
          joins.push({
            a: edge,
            b: other,
            lambda: 0,
            rest: Math.min(dist, 0.08),
            compliance: 0.000002,
            bend: false,
          })
      }
    if (!joins.length) return false
    this.strips.push({ a, b, joins })
    this.relax()
    return true
  }
  loose() {
    const marks: V[] = []
    for (const s of this.sheets) {
      const fixed = this.strips
        .flatMap((t) => t.joins.flatMap((c) => [c.a, c.b]))
        .filter((n) => s.nodes.includes(n))
      for (const edge of s.edges) {
        if (fixed.some((n) => n.p.distanceTo(edge.p) < config.tapeReach)) continue
        if (marks.every((p) => p.distanceTo(edge.p) > 0.8)) marks.push(edge.p.clone())
      }
    }
    return marks
  }
  open() {
    const loose = this.loose()
    for (const s of this.sheets) {
      for (const n of s.nodes) {
        if (loose.some((p) => n.p.distanceTo(p) < 0.44)) {
          n.goal.copy(n.p).addScaledVector(n.p.clone().normalize(), 0.21)
          n.fold *= 0.92
        }
      }
    }
    this.relax()
  }
  inspect(): Quality {
    const sheets = this.sheets
    const ray = new Ray(),
      hit = new V()
    // Test actual triangles outside each sample, including overhangs.
    this.gaps = this.gift.samples.filter((sample) => {
      ray.origin.copy(sample)
      ray.direction.copy(sample).normalize()
      ray.origin.addScaledVector(ray.direction, -0.015)
      for (const s of sheets)
        for (const [a, b, c] of s.triangles) {
          const n = s.nodes
          if (ray.intersectTriangle(n[a].p, n[b].p, n[c].p, false, hit)) return false
        }
      return true
    })
    let wrinkle = 0,
      count = 0
    for (const s of sheets)
      for (const c of s.constraints)
        if (c.bend) {
          const l = c.a.flat.distanceTo(c.b.flat)
          wrinkle += Math.max(0, 1 - c.a.p.distanceTo(c.b.p) / l - 0.035)
          count++
        }
    return {
      missing: this.missing(),
      coverage: 1 - this.gaps.length / this.gift.samples.length,
      wrinkle: clamp((wrinkle / Math.max(1, count)) * 1.6),
      areaRatio: sheets.reduce((a, s) => a + s.area, 0) / this.gift.area,
      tapeLengths: this.strips.map((s) => s.a.distanceTo(s.b)),
      loops: this.loops,
      bow: this.bow,
      card: this.card,
      writing: this.writing,
      loose: this.loose(),
    }
  }
}
