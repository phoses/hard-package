import * as T from 'three'
import { Vector3 as V } from 'three'
import { Gift, clamp } from './game'
import { Wrap, Sheet } from './paper'
import { prints } from './roll-art'
import { Worktop } from './worktop'
import { ribbonPath } from './rolls'
import { bandSurface, cardNormal, cardPosition, cardSize, triangles } from './surface'

const geoBox = new T.BoxGeometry(),
  geoBall = new T.SphereGeometry(1, 16, 12)
const materials = new Map<number, T.MeshStandardMaterial>()
function material(color: number) {
  if (!materials.has(color))
    materials.set(color, new T.MeshStandardMaterial({ color, roughness: 0.82, flatShading: true }))
  return materials.get(color)!
}
function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  parent.add(g)
  g.position.set(x, y, z)
  return g
}
function primitive(
  parent: T.Object3D,
  geo: T.BufferGeometry,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
) {
  const m = new T.Mesh(geo, material(color))
  m.position.set(x, y, z)
  m.scale.set(w, h, d)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}
function box(
  p: T.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
) {
  return primitive(p, geoBox, x, y, z, w, h, d, color)
}
function ball(p: T.Object3D, x: number, y: number, z: number, r: number, color: number) {
  return primitive(p, geoBall, x, y, z, r, r, r, color)
}
function link(p: T.Object3D, a: V, b: V, w: number, color: number) {
  const m = box(p, 0, 0, 0, w, a.distanceTo(b), w, color)
  m.position.lerpVectors(a, b, 0.5)
  m.quaternion.setFromUnitVectors(new V(0, 1, 0), b.clone().sub(a).normalize())
  return m
}
const red = 0xe63745,
  gold = 0xffb625,
  mint = 0x25b89b,
  cream = 0xffebc3
function bow(parent: T.Object3D, r: number, color = gold) {
  for (const s of [-1, 1]) {
    const b = group(parent)
    b.rotation.y = s * 0.15
    const a = new V(),
      c = new V(r * s, r * 0.44, 0),
      d = new V(r * 0.76, r * 0.85, 0)
    for (const [p, q] of [
      [a, c],
      [c, d],
      [d, a],
    ])
      link(b, p, q, 0.18 * r, color).scale.z = 0.54 * r
  }
  ball(parent, 0, 0.1 * r, 0, 0.35 * r, color)
}
function band(parent: T.Object3D, rows: V[][], color: number) {
  const geometry = new T.BufferGeometry().setFromPoints(rows.flat())
  const indices: number[] = []
  const width = rows[0].length
  for (let i = width; i < rows.length * width; i++) {
    if (i % width === width - 1) continue
    indices.push(i - width, i - width + 1, i, i, i - width + 1, i + 1)
  }
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const mat = new T.MeshStandardMaterial({ color, side: T.DoubleSide, roughness: 0.7 })
  const m = new T.Mesh(geometry, mat)
  m.castShadow = true
  m.userData.own = true
  parent.add(m)
}
function present(
  p: T.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  c: number,
  r: number,
) {
  const g = group(p, x, y, z)
  box(g, 0, h * 0.5, 0, w, h, w * 0.85, c)
  box(g, 0, h * 0.91, 0, w * 1.04, h * 0.22, w * 0.89, c)
  box(g, 0, h * 0.52, 0, w * 0.17, h * 1.05, w * 0.9, r)
  box(g, 0, h * 0.52, 0, w * 1.05, h * 1.06, w * 0.16, r)
  bow(group(g, 0, h * 1.06, 0), w * 0.27)
  return g
}
function tree(p: T.Object3D, x: number, y: number, z: number, s: number) {
  const g = group(p, x, y, z)
  for (let i = 0; i < 3; i++) {
    const m = primitive(
      g,
      new T.ConeGeometry(1, 1, 5),
      0,
      0.72 + i * 0.55,
      0,
      1 - i * 0.17,
      1.56,
      1 - i * 0.17,
      [0x105459, 0x11716a, 0x16916c][i],
    )
    m.rotation.y = 0.4
  }
  for (let i = 0; i < 14; i++) {
    const t = i * 0.83,
      h = 0.32 + i * 0.13
    ball(
      g,
      Math.cos(t) * (0.96 - h * 0.34),
      h,
      Math.sin(t) * (0.96 - h * 0.34),
      0.091,
      [gold, red, cream][i % 3],
    )
  }
  const star = box(g, 0, 2.64, 0, 0.29, 0.29, 0.29, gold)
  star.rotation.z = 0.785
  g.scale.setScalar(s)
}
function sack(p: T.Object3D) {
  const g = group(p)
  ball(g, 0, 0.85, 0, 1.04, 0xc6203e).scale.set(1.12, 1.14, 1)
  for (let i = 0; i < 9; i++) {
    const t = (i * Math.PI * 2) / 9
    const m = box(g, 0.44 * Math.cos(t), 2.02, 0.44 * Math.sin(t), 0.4, 0.69, 0.36, red)
    m.rotation.order = 'YXZ'
    m.rotation.y = Math.PI / 2 - t
    m.rotation.x = 0.54
  }
  ball(g, 0, 1.78, 0, 0.52, gold).scale.set(0.56, 0.19, 0.56)
  const tag = group(g, -0.16, 1.34, 0.9)
  tag.rotation.z = -0.29
  tag.rotation.x = -0.44
  box(tag, 0, 0, 0, 0.57, 0.67, 0.06, cream)
  box(tag, 0, 0, 0.04, 0.26, 0.26, 0.02, red).rotation.z = 0.785
  link(g, new V(0, 1.79, 0.52), new V(-0.1, 1.62, 0.8), 0.05, gold)
  return g
}
const windowZ = -3.72
const sillFront = windowZ + 0.32 + 0.7 / 2
function workshop(scene: T.Scene) {
  const table = -1.52
  // Tall portrait screens see far past the front and above the window.
  for (let i = -5; i < 36; i++) {
    box(scene, 0, table - 0.18, i + 0.65, 32, 0.35, 0.988, [0xbc6536, 0xc7723f, 0xb96034][(i + 6) % 3])
    for (let j = 0; j < 7; j++) {
      box(
        scene,
        Math.sin(39 * j + i) * 9,
        table - 0.002,
        i + 0.22 + ((j * 0.217) % 0.82),
        0.35 + ((j * 0.67) % 1),
        0.007,
        0.018,
        0xa85532,
      )
    }
  }
  box(scene, 0, 10, -4.14, 32, 30, 0.3, 0x203345)
  for (let i = -14; i <= 14; i++) box(scene, i, 10, -3.95, 0.965, 29, 0.16, i % 2 ? 0x224554 : 0x264857)
  box(scene, 0, -0.96, -3.75, 32, 0.36, 0.33, 0x6a3730)
  const win = group(scene, 0, 1.56, windowZ)
  box(win, 0, 0, 0, 7.86, 5.05, 0.26, 0x121f39)
  for (const x of [-4, 0, 4]) box(win, x, 0, 0.12, 0.19, 5.36, 0.34, 0x754032)
  for (const y of [-2.57, 0.48, 2.57]) box(win, 0, y, 0.14, 8.2, 0.19, 0.36, 0x754032)
  box(win, 0, -2.62, 0.32, 8.6, 0.18, 0.7, 0xa9562e)
  const snow = Array.from({ length: 125 }, (_, i) => {
    const radius = 0.014 + (i % 4) * 0.006
    const flake = ball(win, 0, 0, 0.17, radius, 0xbfe9ff)
    flake.castShadow = false
    const x = ((i * 73) % 125 - 62) * 0.06
    const speed = radius * 19 + 0.07 * Math.sin(i * 13)
    return (seconds: number) => {
      flake.position.x = x + 0.15 * Math.sin(seconds * 1.2 + i)
      flake.position.y = 2.5 - ((i * 3.09 + seconds * speed) % 5)
    }
  })
  function snowfall(seconds: number) {
    for (const move of snow) move(seconds)
  }
  const left = group(scene, 0, table, -1.7)
  tree(left, -0.8, 0, -0.86, 1.52)
  present(left, 0.21, 0, -0.21, 1.47, 1.23, mint, cream).rotation.y = -0.23
  present(left, -0.91, 0, 0.84, 1.14, 0.91, red, gold).rotation.y = 0.3
  const right = group(scene, 0, table, -1.57)
  tree(right, 1.17, 0, -1.63, 1.66)
  const bag = sack(right)
  bag.rotation.y = -0.24
  const rolls = group(scene, 0, table, 1.25)
  rolls.rotation.y = 0.54
  for (let i = 0; i < 3; i++) {
    const y = i === 2 ? 0.56 : 0.19,
      z = i === 2 ? 0 : i * 0.41 - 0.2
    box(rolls, 0, y, z, 2.63, 0.37, 0.37, [mint, red, cream][i])
    for (const s of [-1, 1]) {
      box(rolls, s * 1.33, y, z, 0.04, 0.28, 0.28, 0xffd69a)
      box(rolls, s * 0.98, y, z, 0.16, 0.38, 0.38, gold)
    }
  }
  const extra = group(scene, 0, table, 1.64)
  present(extra, 0.68, 0, 0.15, 1.33, 1.13, 0x169e90, red).rotation.y = -0.36
  present(extra, -0.46, 0, 0.65, 0.95, 0.81, gold, red).rotation.y = 0.18
  return { left, right, rolls, extra, bag, snowfall }
}
function disposeGroup(g: T.Group) {
  g.traverse((o) => {
    if (o instanceof T.Mesh) {
      if (o.geometry !== geoBox && o.geometry !== geoBall) o.geometry.dispose()
      if (o.userData.own) {
        o.material.map?.dispose()
        o.material.dispose()
      }
    }
  })
  g.clear()
}
const paperMaterials = prints.map((tile) => {
  const map = new T.CanvasTexture(tile)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(1.05, 1.05)
  return new T.MeshStandardMaterial({ map, side: T.DoubleSide, roughness: 0.84, flatShading: true })
})

function tapeBand(parent: T.Group, mesh: V[], a: V, b: V) {
  const side = new V().crossVectors(a, b)
  if (side.lengthSq() < 1e-10) return
  const surface = bandSurface(mesh, side.normalize(), 0.073)
  band(parent, Array.from({ length: 49 }, (_, i) => surface(a.clone().lerp(b, i / 48))), cream)
}
function drawLoop(parent: T.Group, gift: Gift, mesh: V[], norm: V, color: number, available = Infinity) {
  const surface = bandSurface(mesh, norm, 0.1)
  const { path, length, rows } = ribbonPath(gift, norm, surface)
  let used = 0
  for (let i = 0; i < path.length; i++) {
    if (i) used += path[i].distanceTo(path[i - 1])
    if (used > available) {
      rows.length = i
      break
    }
  }
  if (rows.length >= 2) band(parent, rows, color)
  return { length, surface }
}
export class Stage {
  scene = new T.Scene()
  camera = new T.OrthographicCamera(-7, 7, 4, -4, -30, 80)
  renderer = new T.WebGLRenderer({ antialias: true, stencil: true, canvas: document.querySelector('canvas')! })
  sceneProps = workshop(this.scene)
  root = group(this.scene)
  item = group(this.root)
  sheets = group(this.root)
  addons = group(this.root)
  preview = group(this.root)
  markers = group(this.root)
  hero = group(this.scene, 0, -1.52, 0.68)
  ray = new T.Raycaster()
  zoom = 1
  pan = new V()
  height = 8
  dirty = true
  worktop = new Worktop(this.scene, this.camera, paperMaterials, () => {
    this.dirty = true
  })
  constructor() {
    const r = this.renderer
    // Let the gift and decorations establish depth before drawing paper.
    this.sheets.renderOrder = 1
    r.shadowMap.enabled = true
    r.shadowMap.type = T.PCFSoftShadowMap
    r.setPixelRatio(Math.min(devicePixelRatio, 1.75))
    this.scene.background = new T.Color(0x1d3445)
    this.scene.add(new T.HemisphereLight(0xfff4e3, 0xffceb7, 1.78))
    const sun = new T.DirectionalLight(0xffedd2, 2.13)
    sun.position.set(-4, 9, 5)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -10, right: 10, bottom: -9, top: 9, near: 0.1, far: 28 })
    sun.shadow.normalBias = 0.018
    sun.shadow.bias = -0.00015
    this.scene.add(sun)
    this.camera.position.set(0, 8.3, 12)
    this.camera.lookAt(0, 0, 0)
    const gift = present(this.hero, 0, 0, 0, 1.85, 1.29, red, gold)
    gift.rotation.y = -0.34
    this.resize()
  }
  resize() {
    this.dirty = true
    const aspect = innerWidth / innerHeight
    this.height = Math.max(8, 9.3 / aspect)
    const w = (aspect * this.height) / 2,
      h = this.height / 2
    Object.assign(this.camera, { left: -w, right: w, top: h, bottom: -h })
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(innerWidth, innerHeight)
    const { left, right, rolls, extra } = this.sceneProps
    left.position.x = -w + 0.96
    right.position.x = w - 1.42
    rolls.position.x = -w + 1.01
    extra.position.x = w - 0.94
  }
  private lastRender = -Infinity
  render(now: number) {
    // Keep snow moving at up to 30 fps while the workshop is idle.
    if (!this.dirty && now - this.lastRender < 1000 / 30 - 1) return
    this.lastRender = now
    this.sceneProps.snowfall(now / 1000)
    this.renderer.render(this.scene, this.camera)
    this.dirty = false
  }
  load(gift: Gift) {
    this.pan.set(0, 0, 0)
    this.resetCards()
    this.hero.visible = false
    this.root.visible = true
    disposeGroup(this.item)
    for (const mesh of this.sheets.children) (mesh as T.Mesh<T.BufferGeometry, T.Material>).material.dispose()
    this.sheets.clear()
    disposeGroup(this.addons)
    this.markers.clear()
    this.root.position.set(0, 0.1, 0)
    this.root.rotation.set(0, -0.22, 0)
    this.zoom = 1
    this.root.scale.setScalar(1.4)
    for (const p of gift.parts)
      primitive(
        this.item,
        p.ball ? geoBall : geoBox,
        p.center.x,
        p.center.y,
        p.center.z,
        p.half.x * (p.ball ? 1 : 2),
        p.half.y * (p.ball ? 1 : 2),
        p.half.z * (p.ball ? 1 : 2),
        p.color,
      )
  }
  clearPreview() {
    disposeGroup(this.preview)
    this.dirty = true
  }
  showTape(a: V, b: V) {
    this.clearPreview()
    tapeBand(this.preview, triangles(this.item, this.sheets), a, b)
  }
  previewLoop(w: Wrap, index: number, norm: V, color: number, length: number) {
    this.clearPreview()
    const below = this.addons.children.slice(0, w.strips.length + index)
    return drawLoop(this.preview, w.gift, triangles(this.item, this.sheets, ...below), norm, color, length).length
  }
  sheet(s: Sheet) {
    // Draw newest first. Keep depth testing within a sheet, but prevent older
    // folds from overwriting pixels already covered by a newer layer.
    const layer = this.sheets.children.length + 1
    const material = paperMaterials[s.print].clone()
    material.stencilWrite = true
    material.stencilRef = layer
    material.stencilFunc = T.GreaterEqualStencilFunc
    material.stencilZPass = T.ReplaceStencilOp
    const m = new T.Mesh(s.geometry, material)
    m.renderOrder = -layer
    m.userData.sheet = s
    m.castShadow = true
    m.receiveShadow = true
    this.sheets.add(m)
    return m
  }
  pointer(x: number, y: number) {
    this.root.updateMatrixWorld(true)
    this.ray.setFromCamera(
      new T.Vector2((x * 2) / innerWidth - 1, 1 - (y * 2) / innerHeight),
      this.camera,
    )
    // Match the visible layer, stopping at the first solid gift surface.
    let hit = this.ray.intersectObjects(this.item.children, false)[0]
    for (let i = this.sheets.children.length - 1; i >= 0; i--) {
      const paper = this.ray.intersectObject(this.sheets.children[i], false)[0]
      if (paper && (!hit || paper.distance <= hit.distance)) {
        hit = paper
        break
      }
    }
    if (!hit) return
    return {
      point: this.root.worldToLocal(hit.point),
      sheet: hit.object.userData.sheet as Sheet | undefined,
      face: hit.face,
    }
  }
  project(p: V) {
    const v = this.root.localToWorld(p.clone()).project(this.camera)
    return new T.Vector2(((v.x + 1) * innerWidth) / 2, ((1 - v.y) * innerHeight) / 2)
  }
  onPlane(x: number, y: number, origin: V) {
    this.ray.setFromCamera(
      new T.Vector2((x * 2) / innerWidth - 1, 1 - (y * 2) / innerHeight),
      this.camera,
    )
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(
      this.camera.getWorldDirection(new V()),
      this.root.localToWorld(origin.clone()),
    )
    return this.root.worldToLocal(this.ray.ray.intersectPlane(plane, new V())!)
  }
  sheetPoint(p: T.Vector2, localY: number) {
    this.ray.setFromCamera(
      new T.Vector2((p.x * 2) / innerWidth - 1, 1 - (p.y * 2) / innerHeight),
      this.camera,
    )
    const normal = new V(0, 1, 0).applyQuaternion(this.root.quaternion)
    if (Math.abs(this.ray.ray.direction.dot(normal)) < 0.12) return
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(
      normal,
      this.root.localToWorld(new V(0, localY, 0)),
    )
    const hit = this.ray.ray.intersectPlane(plane, new V())
    return hit ? this.root.worldToLocal(hit) : undefined
  }
  moveView(dx: number, dy: number) {
    const scale = this.height / innerHeight
    const offset = this.pan.clone().applyQuaternion(this.camera.quaternion.clone().invert())
    offset.x = clamp(offset.x + dx * scale, -this.camera.right * 0.65, this.camera.right * 0.65)
    offset.y = clamp(offset.y - dy * scale, -this.height * 0.28, this.height * 0.28)
    this.pan.copy(offset).applyQuaternion(this.camera.quaternion)
    if (this.pan.y < 0) {
      const direction = this.camera.getWorldDirection(new V())
      this.pan.addScaledVector(direction, -this.pan.y / direction.y)
    }
    this.dirty = true
  }
  keepInFrontOfSill(gift: Gift) {
    // Measure the back of the rotated gift, then lift along the camera ray.
    // Its position under the mouse stays fixed, even above the rear of the table.
    const n = new V(0, 0, 1).applyQuaternion(this.root.quaternion.clone().invert())
    const h = gift.half
    const depth = this.root.scale.x * (Math.abs(n.x) * h.x + Math.abs(n.y) * h.y + Math.abs(n.z) * h.z)
    const correction = sillFront + 0.04 + depth - this.root.position.z
    if (correction > 0) {
      const direction = this.camera.getWorldDirection(new V())
      this.root.position.addScaledVector(direction, correction / direction.z)
    }
  }
  scale(w: Wrap, sizing = false, sheetOffset?: V) {
    if (sizing) {
      this.root.position.set(0, 0.35, -2.14)
      this.root.scale.setScalar(0.78)
      this.keepInFrontOfSill(w.gift)
      return
    }
    this.root.position.set(0, 0.1, 0).add(this.pan)
    this.keepInFrontOfSill(w.gift)
    let r = 1.6
    for (const sheet of w.sheets)
      for (const i of sheet.active) {
        const p = sheet.nodes[i].p.clone()
        if (sheetOffset) p.add(sheetOffset)
        p.applyQuaternion(this.root.quaternion)
        r = Math.max(r, Math.abs(p.x) * 0.68, Math.abs(0.82 * p.y - 0.57 * p.z), -p.y * 1.45)
      }
    this.root.scale.setScalar(Math.min(1.5, 2.28 / r) * this.zoom)
  }
  showMarks(w: Wrap, gaps = false) {
    this.markers.clear()
    for (const p of w.loose()) ball(this.markers, p.x, p.y, p.z, 0.074, gold)
    if (gaps)
      for (const p of w.gaps.filter((_, i) => i % 5 === 0))
        ball(this.markers, p.x, p.y, p.z, 0.066, 0xff394a)
  }
  private bowDirection?: V
  decorate(w: Wrap, tying = false) {
    disposeGroup(this.addons)
    if (!w.strips.length && !w.loops.length && !this.fixedCard.children.length) return
    const mesh = triangles(this.item, this.sheets)
    for (const { a, b } of w.strips) tapeBand(this.addons, mesh, a, b)
    const loops = w.loops.map((normal, i) =>
      drawLoop(this.addons, w.gift, mesh.concat(triangles(this.addons)), normal, w.loopColors[i]),
    )
    if (w.bow) {
      const d = new V().crossVectors(w.loops[0], w.loops[1]).normalize()
      const facing = tying || !this.bowDirection
        ? this.camera.position.clone().applyQuaternion(this.root.quaternion.clone().invert())
        : this.bowDirection
      if (d.dot(facing) < 0) d.negate()
      this.bowDirection = d
      const crossing = loops[1].surface(d)
      const pos = crossing[Math.floor(crossing.length / 2)],
        g = group(this.addons, pos.x, pos.y, pos.z)
      const x = w.loops[1],
        z = new V().crossVectors(x, d).normalize()
      g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x, d, z))
      g.rotateX(0.72)
      bow(g, 0.44, w.loopColors[1])
    }
    // A repair can raise or lower the paper beneath an attached card.
    const tag = this.fixedCard
    if (tag.children.length) {
      const normal = new V(0, 0, 1).applyQuaternion(tag.quaternion)
      const right = new V(1, 0, 0).applyQuaternion(tag.quaternion)
      tag.position.copy(cardPosition(mesh.concat(triangles(this.addons)), tag.position, normal, right, normal))
    }
  }

  private fixedCard = group(this.root)
  private floatingCard = group(this.root)
  private cardArt?: HTMLCanvasElement

  clearCardHover() {
    this.floatingCard.visible = false
    this.fixedCard.visible = true
    this.dirty = true
  }
  resetCards() {
    disposeGroup(this.fixedCard)
    disposeGroup(this.floatingCard)
    this.cardArt = undefined
  }
  hoverCard(mouse: T.Vector2, art: HTMLCanvasElement, gift: Gift) {
    const tag = this.floatingCard
    if (this.cardArt !== art) {
      disposeGroup(tag)
      this.cardArt = art
      box(tag, 0, 0, 0, cardSize.x, cardSize.y, cardSize.z, cream)
      const map = new T.CanvasTexture(art)
      map.colorSpace = T.SRGBColorSpace
      const label = new T.Mesh(new T.PlaneGeometry(cardSize.x, cardSize.y), new T.MeshBasicMaterial({ map }))
      label.userData.own = true
      label.position.z = cardSize.z / 2 + 0.0035
      tag.add(label)
    }
    this.fixedCard.visible = false
    tag.visible = true
    this.dirty = true
    const hit = this.pointer(mouse.x, mouse.y)
    const inverse = this.root.quaternion.clone().invert()
    const view = this.camera.getWorldDirection(new V()).negate().applyQuaternion(inverse)
    const up = new V(0, 1, 0).applyQuaternion(this.camera.quaternion).applyQuaternion(inverse)
    if (!hit?.sheet) {
      tag.position.copy(this.onPlane(mouse.x, mouse.y, view.clone().multiplyScalar(2.4)))
      tag.quaternion.copy(inverse).multiply(this.camera.quaternion)
      return
    }
    // Move along the pick ray only. The center stays under the cursor on oblique faces.
    const point = hit.point
    const plane = gift.planes.reduce((a, b) => (a.n.dot(point) - a.d > b.n.dot(point) - b.d ? a : b))
    const face = plane.n.clone()
    if (face.dot(view) < 0.38) face.lerp(view, 0.58).normalize()
    const mesh = triangles(this.item, this.sheets, this.addons)
    const normal = cardNormal(mesh, point, face, view, up)
    const right = new V().crossVectors(up, normal).normalize()
    tag.quaternion.setFromRotationMatrix(
      new T.Matrix4().makeBasis(right, new V().crossVectors(normal, right), normal),
    )
    tag.position.copy(cardPosition(mesh, point, normal, right, view))
    return point
  }
  attachCard() {
    // Commit the very same mesh that the player positioned.
    disposeGroup(this.fixedCard)
    this.fixedCard.removeFromParent()
    this.fixedCard = this.floatingCard
    this.floatingCard = group(this.root)
    this.cardArt = undefined
  }
  fly(t: number) {
    const end = this.sceneProps.bag.getWorldPosition(new V()).add(new V(0, 2.12, 0))
    this.root.position.lerpVectors(new V(0, 0.1, 0).add(this.pan), end, t)
    this.root.position.y += Math.sin(t * Math.PI) * 1.48
    this.root.scale.setScalar((1 - clamp(t)) * 1.28)
    this.root.rotateY(0.1)
  }
}
