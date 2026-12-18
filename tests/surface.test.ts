import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Mesh, Vector3 as V } from 'three'
import { bandSurface, cardNormal, cardPosition, cardSize, triangles } from '../src/surface'
import { gifts } from '../src/game'
import { ribbonPath } from '../src/rolls'

const top = new V(0, 1, 0)
const right = new V(1, 0, 0)
const axis = new V(0, 0, 1)

test('ribbon hugs both faces of thin wrapping and follows a raised fold only under the strip', () => {
  const paper = new Mesh(new BoxGeometry(2.6, 0.6, 1.8))
  const fold = new Mesh(new BoxGeometry(0.2, 0.1, 0.16))
  fold.position.set(0, 0.35, 0.5)
  const fit = () => bandSurface(triangles(paper, fold), axis, 0.1)
  const surface = fit()
  for (const sign of [-1, 1]) {
    for (const p of surface(new V(0, sign, 0))) {
      assert(p.y * sign > 0.3 && p.y * sign < 0.312)
    }
  }
  const flat = ribbonPath(gifts[0], axis, surface)
  fold.position.z = 0
  const raised = ribbonPath(gifts[0], axis, fit())
  assert(raised.length > flat.length)
  assert(raised.path.some((p) => p.y > 0.4 && p.y < 0.412))
  assert(raised.path[0].distanceTo(raised.path.at(-1)!) < 1e-6)
})

test('card back contacts the wrap, clearing a ribbon under one edge even at oblique angles', () => {
  const paper = new Mesh(new BoxGeometry(2, 0.6, 1))
  const ribbon = new Mesh(new BoxGeometry(0.1, 0.02, 1))
  ribbon.position.set(0.4, 0.31, 0)
  const hit = new V(0, 0.3, 0)
  const view = new V(0, 1, 1).normalize()
  const placed = cardPosition(triangles(paper, ribbon), hit, top, right, view)
  const back = placed.y - cardSize.z / 2
  assert(back >= 0.32 && back < 0.325)
  assert(placed.clone().sub(hit).cross(view).length() < 1e-6)
  const repaired = cardPosition(triangles(paper), placed, top, right, top)
  assert(Math.abs(repaired.y - cardSize.z / 2 - 0.3) < 0.005)
})

test('a card tilts to rest on sloping wrapping', () => {
  const mesh = [new V(-0.45, -0.045, 0.2), new V(0.45, 0.045, 0.2), new V(0, 0, -0.2)]
  const normal = cardNormal(mesh, new V(), top, top, axis)
  assert(Math.abs(normal.dot(mesh[1])) < 0.006)
  const placed = cardPosition(mesh, new V(), normal, new V().crossVectors(axis, normal).normalize(), top)
  assert(placed.y < cardSize.z / 2 + 0.01)
})
