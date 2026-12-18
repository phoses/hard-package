import * as T from 'three'
import { Vector2 as P, Vector3 as V } from 'three'
import { ribbonColor, ribbons } from './options'
import { edgeAt, rollPoint, type CutTrace, type Loose, type Piece, type Roll } from './rolls'
import { clamp } from './game'

const benchY = -1.43
const axisY = new V(0, 1, 0)
const radius = (r: Roll) => (r.kind === 'Paper' ? 0.22 : 0.32)
const stockWidth = (r: Roll) => (r.kind === 'Paper' ? 2.72 * 1.04 : 2.72 * 0.095)

function mesh(parent: T.Group, geometry: T.BufferGeometry, material: T.Material) {
  const m = new T.Mesh(geometry, material)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}

function scissors() {
  const carrier = new T.Group()
  const pair = new T.Group()
  carrier.add(pair)
  const steel = new T.MeshStandardMaterial({ color: 0xc9e1eb, metalness: 0.24, roughness: 0.36 })
  const red = new T.MeshStandardMaterial({ color: 0xe52442 })
  const blades: T.Mesh[] = []
  const arms = [-1, 1].map((sign) => {
    const arm = new T.Group()
    pair.add(arm)
    const blade = mesh(arm, new T.ConeGeometry(0.065, 0.58, 4), steel)
    blade.rotation.z = -Math.PI / 2 - sign * Math.asin(0.028 / 0.29)
    blade.scale.z = 0.28
    // Local Z is height above the worktop. Leave room for the sheet between the blades.
    blade.position.set(0.255, sign * 0.028, sign < 0 ? -0.035 : 0.083)
    blades.push(blade)
    // Raised grips clear the roll and the raised lip at the back of the bench.
    const rise = new V(-0.24, -sign * 0.107, 0.55)
    const shank = mesh(arm, new T.CylinderGeometry(0.03, 0.03, rise.length(), 8), steel)
    shank.position.copy(rise).multiplyScalar(0.5)
    shank.position.z += 0.09
    shank.quaternion.setFromUnitVectors(axisY, rise.normalize())
    const handle = mesh(arm, new T.TorusGeometry(0.122, 0.04, 8, 24), red)
    handle.position.set(-0.355, -sign * 0.157, 0.64)
    handle.scale.x = 1.28
    return arm
  })
  const pin = mesh(pair, new T.CylinderGeometry(0.044, 0.044, 0.13, 12), steel)
  pin.rotation.x = Math.PI / 2
  pin.position.z = 0.03
  mesh(
    pair,
    new T.SphereGeometry(0.062, 12, 8),
    new T.MeshStandardMaterial({ color: 0x26374c }),
  ).position.z = 0.095
  return { carrier, pair, arms, blades }
}

function cylinder(parent: T.Group, r: number, width: number, mat: T.Material, z = 0) {
  const geo = new T.CylinderGeometry(r, r, width, 32)
  const uv = geo.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 2 * Math.PI, uv.getY(i) * width)
  const m = mesh(parent, geo, mat)
  m.rotation.x = Math.PI / 2
  m.position.z = z
  return m
}
function spool(roll: Roll, mat: T.Material) {
  const g = new T.Group(),
    r = radius(roll),
    width = stockWidth(roll)
  cylinder(g, r, width, mat)
  const rim = new T.MeshStandardMaterial({ color: 0xffe2a8 })
  const core = new T.MeshStandardMaterial({ color: 0x754533 })
  const hole = new T.MeshStandardMaterial({ color: 0x301f1e })
  for (const sign of [-1, 1]) {
    const z = (sign * width) / 2
    cylinder(g, r * (roll.kind === 'Paper' ? 1 : 1.13), 0.04, rim, z)
    cylinder(g, r * 0.55, 0.08, core, z)
    cylinder(g, r * 0.36, 0.084, hole, z)
    const peg = mesh(g, new T.BoxGeometry(0.046, 0.046, 0.048), core)
    peg.position.set(r * 0.75, 0, z)
  }
  return g
}

// The rollers, leader, cut edge and carried stock share the workshop's lights and depth buffer.
export class Worktop {
  readonly group = new T.Group()
  readonly unit = 3.2
  private bench = new T.Plane(axisY, -benchY)
  private ray = new T.Raycaster()
  private mat: T.Material[]
  private reels: T.Group[]
  private fabricGrid = new T.PlaneGeometry(1, 1, 36, 60)
  private strip: T.Mesh<T.BufferGeometry, T.Material>
  private lastAim?: P
  private shears = scissors()
  private uncut?: Loose
  private tape = new T.Group()
  private leader = new T.Mesh(
    new T.PlaneGeometry(1, 1, 16, 1),
    new T.MeshStandardMaterial({ color: 0xffe6af, side: T.DoubleSide }),
  )
  private carry = new T.Group()
  private tapeMat = new T.MeshStandardMaterial({ color: 0xffe3af, roughness: 0.36 })
  constructor(
    scene: T.Scene,
    private camera: T.OrthographicCamera,
    paper: T.Material[],
    private dirty: () => void,
  ) {
    this.mat = [
      ...paper,
      ...ribbons.map(
        (_, i) =>
          new T.MeshStandardMaterial({ color: ribbonColor(i), side: T.DoubleSide, roughness: 0.34 }),
      ),
    ]
    this.reels = this.mat.map((m, i) =>
      spool({ kind: i < paper.length ? 'Paper' : 'Ribbon', index: i % paper.length }, m),
    )
    this.group.add(...this.reels)
    this.strip = new T.Mesh(this.fabricGrid, this.mat[0])
    this.strip.castShadow = this.strip.receiveShadow = true
    this.group.add(this.strip)
    mesh(this.tape, new T.TorusGeometry(0.159, 0.06, 8, 24), this.tapeMat)
    const tip = mesh(this.tape, new T.BoxGeometry(0.29, 0.035, 0.109), this.tapeMat)
    tip.position.set(-0.14, -0.18, 0)
    this.tape.rotation.set(-0.45, -0.45, 0.2)
    this.carry.add(this.tape)
    this.carry.add(this.leader)
    scene.add(this.group, this.carry)
    scene.add(this.shears.carrier)
    this.shears.carrier.matrixAutoUpdate = false
    this.shears.pair.rotation.z = Math.PI * 0.7
    this.hideScissors()
    this.clear()
  }
  clear() {
    this.uncut = undefined
    this.group.visible = this.carry.visible = false
    this.strip.visible = false
    if (this.strip.geometry !== this.fabricGrid) {
      this.strip.geometry.dispose()
      this.strip.geometry = this.fabricGrid
    }
    for (const reel of this.reels) reel.visible = false
    this.dirty()
  }
  private cast(p: P) {
    this.ray.setFromCamera(new P((p.x * 2) / innerWidth - 1, 1 - (p.y * 2) / innerHeight), this.camera)
    return this.ray.ray
  }
  point(p: P, constrain = false) {
    const v = this.cast(p).intersectPlane(this.bench, new V())!
    return new P(v.x, constrain ? clamp(v.z, -2.05, 3.55) : v.z)
  }
  private index(r: Roll) {
    return r.index + (r.kind === 'Paper' ? 0 : 3)
  }
  private position(r: Roll, p: P, angle: number, distance: number) {
    this.clear()
    this.group.visible = true
    this.group.position.set(p.x, benchY, p.y)
    this.group.rotation.set(0, -angle, 0)
    const reel = this.reels[this.index(r)]
    reel.visible = true
    reel.position.set(distance + radius(r), radius(r), 0)
    reel.rotation.z = -distance / radius(r)
    this.strip.material = this.mat[this.index(r)]
  }
  hold(r: Roll, p: P, width = stockWidth(r)) {
    this.position(r, this.point(p, true), -0.25, -radius(r))
    this.reels[this.index(r)].scale.z = width / stockWidth(r)
    this.group.position.y += 0.18
  }
  private fabric(len: number, width: number, carrying = false, profile?: number[]) {
    const geo = this.strip.geometry,
      pos = geo.getAttribute('position'),
      uv = geo.getAttribute('uv')
    for (let j = 0; j <= 60; j++)
      for (let i = 0; i <= 36; i++) {
        const ix = i + j * 37,
          t = i / 36,
          side = j / 60 - 0.5
        const x = (profile ? edgeAt(profile, j / 60) : len) * t,
          z = width * side
        // The leading edge lifts off the bench and a loose strip sags under its grip.
        const y = carrying
          ? -0.22 * Math.sin(t * Math.PI) + z * 0.26
          : 0.056 * Math.exp(-x * 7) + 0.02 * side * side
        pos.setXYZ(ix, x, y, z)
        uv.setXY(ix, x, -z)
      }
    pos.needsUpdate = uv.needsUpdate = true
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    this.strip.visible = true
  }
  draw(l: Loose, profile?: number[]) {
    const axis = l.end.clone().sub(l.start)
    this.position(l, l.start, axis.angle(), axis.length())
    if (!profile) this.uncut = l
    const reel = this.reels[this.index(l)]
    reel.scale.z = l.width / stockWidth(l)
    reel.visible = !profile
    this.fabric(axis.length(), l.width, false, profile)
  }
  showCuts(trace: CutTrace) {
    if (!trace.segments.length) return
    const positions: number[] = [],
      uv: number[] = [],
      indices: number[] = []
    for (const panel of trace.panels()) {
      const base = positions.length / 3
      for (const { x, y: z } of panel) {
        positions.push(x, 0.056 * Math.exp(-x * 7) + 0.02 * (z / trace.stock.width) ** 2, z)
        uv.push(x, -z)
      }
      for (let j = 2; j < panel.length; j++) indices.push(base, base + j - 1, base + j)
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    if (this.strip.geometry !== this.fabricGrid) this.strip.geometry.dispose()
    this.strip.geometry = geometry
    this.dirty()
  }
  // A single closure only cuts the material between the pivot and the tips.
  snip(trace: CutTrace, p: P) {
    const tip = this.point(p)
    const pivot = this.shears.pair.position
    const start = tip.clone().add(new P(pivot.x, pivot.y / this.ray.ray.direction.y))
    const count = trace.segments.length
    trace.advance(start, tip)
    if (trace.segments.length !== count) this.showCuts(trace)
  }
  moveScissors(p: P, closed: boolean) {
    const { carrier, pair, arms } = this.shears
    pair.visible = true
    if (!this.lastAim) this.lastAim = p.clone()
    const dir = p.clone().sub(this.lastAim)
    if (dir.length() > 4) {
      pair.rotation.z = Math.atan2(-dir.y, dir.x)
      this.lastAim.copy(p)
    }
    const gap = closed ? 0 : 0.32
    arms[0].rotation.z = -gap
    arms[1].rotation.z = gap
    // Keep the cutting plane parallel to the sheet. Offset the handles and
    // blades along the view ray so both closed tips project onto the cursor.
    const ray = this.cast(p)
    const origin = ray.at(this.camera.position.length() - 3.2, new V())
    if (this.uncut) {
      const stock = this.uncut
      const contact = ray.intersectPlane(this.bench, new V())!
      const local = rollPoint(stock, new P(contact.x, contact.z))
      const outside = Math.max(
        0,
        -local.x,
        local.x - stock.start.distanceTo(stock.end),
        Math.abs(local.y) - stock.width / 2,
      )
      // Lower along the cursor ray so the cut stays under the tips as they slide onto the sheet.
      origin.lerp(contact, clamp((1.45 - outside) / 0.45))
    }
    const slope = 1 / ray.direction.y
    carrier.matrix
      .makeBasis(new V(1, 0, 0), new V(0, 0, slope), ray.direction.clone().multiplyScalar(slope))
      .setPosition(origin)
    carrier.matrixWorldNeedsUpdate = true
    pair.position.set(-0.544, 0, 0).applyQuaternion(pair.quaternion)
    this.dirty()
  }
  hideScissors() {
    this.shears.pair.visible = false
    this.lastAim = undefined
    this.dirty()
  }
  // Suspend a cut piece or dispenser just in front of the work, using the pointer ray.
  private handPosition(p: P) {
    return this.cast(p).at(this.camera.position.length() - 3.2, new V())
  }
  piece(piece: Piece, p: P) {
    this.clear()
    this.group.visible = true
    this.group.position.copy(this.handPosition(p))
    this.group.rotation.set(0.18, -0.34, -0.16)
    this.strip.material = this.mat[this.index(piece)]
    this.fabric(
      (piece.kind === 'Ribbon' ? 1.76 : 1.1) * piece.ratio,
      piece.kind === 'Ribbon' ? 0.19 : 1.12,
      true,
    )
  }
  dispenser(p: P, start?: P) {
    this.clear()
    this.carry.visible = true
    this.carry.position.copy(this.handPosition(p)).add(new V(0.29, 0.22, 0))
    this.leader.visible = !!start
    if (!start) return
    const from = this.handPosition(start).sub(this.carry.position)
    const dir = from
      .clone()
      .sub(new V(-0.26, -0.18, 0))
      .normalize()
    const side = new V().crossVectors(this.camera.getWorldDirection(new V()), dir).normalize()
    const n = this.leader.geometry.getAttribute('position')
    const distance = Math.min(0.53, from.distanceTo(new V(-0.26, -0.18, 0)))
    for (let j = 0; j <= 1; j++)
      for (let i = 0; i <= 16; i++) {
        const t = i / 16
        const v = new V(-0.26, -0.18, 0)
          .addScaledVector(dir, t * distance)
          .addScaledVector(side, (j - 0.5) * 0.134)
        v.y -= 0.055 * Math.sin(t * Math.PI)
        n.setXYZ(j * 17 + i, v.x, v.y, v.z)
      }
    n.needsUpdate = true
    this.leader.geometry.computeVertexNormals()
    this.leader.geometry.computeBoundingSphere()
  }
}
