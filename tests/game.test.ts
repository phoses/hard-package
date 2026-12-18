import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 as V, Vector2 as P } from 'three'
import { CutTrace, measure, placement, ribbonPath, ribbonSize } from '../src/rolls'
import { Round, gifts, score, issues, config, type Quality } from '../src/game'
import { Sheet, Wrap } from '../src/paper'
import { ribbonColor } from '../src/options'
test('one free choice, one of each request and only matching materials count', () => {
  const round = new Round()
  assert.deepEqual(round.requests, [])
  const kinds = []
  for (let i = 0; i < 3; i++) {
    round.phase = 'delivery'
    round.deliver(perfect)
    kinds.push(round.requests[0].kind)
  }
  assert.deepEqual(kinds.sort(), ['Card', 'Paper', 'Ribbon'])
  const w = new Wrap(gifts[0])
  w.sheets.push(new Sheet(gifts[0], 2, 2))
  w.loopColors = [ribbonColor(0)]
  w.cardDesign = 0
  for (const kind of ['Paper', 'Ribbon', 'Card'] as const) {
    w.requests = [{ kind, index: 1 }]
    assert(w.missing())
    assert(issues({ ...perfect, missing: w.missing() }).length)
    w.requests = [{ kind, index: 0 }]
    assert.equal(w.missing(), undefined)
  }
})

const perfect: Quality = {
  coverage: 1,
  wrinkle: 0,
  areaRatio: 1.21,
  tapeLengths: [0.55, 0.55],
  loops: [new V(1, 0, 0), new V(0, 0, 1)],
  bow: true,
  card: 1,
  writing: 1,
  loose: [],
}
test('randomized rounds contain four unique gifts of increasing difficulty', () => {
  const seen = new Set()
  for (let i = 0; i < 100; i++) {
    const r = new Round()
    assert.equal(new Set(r.order).size, 4)
    seen.add(r.order.map((g) => g.name).join())
    assert(r.order.every((g, j) => !j || g.level >= r.order[j - 1].level))
  }
  assert(seen.size > 2)
})
test('quality scoring and minimum requirements', () => {
  assert.equal(score(perfect), 1000)
  assert.equal(issues({ ...perfect, coverage: 0.97 }).length, 0)
  assert.equal(
    issues({ ...perfect, coverage: 0.969, loops: [], card: null, loose: [new V()] }).length,
    4,
  )
  assert.equal(issues({ ...perfect, tapeLengths: [] }).length, 1)
  for (const change of [
    { wrinkle: 0.1 },
    { areaRatio: 3 },
    { card: 0.66 },
    { writing: 0.5 },
    { bow: false },
    { tapeLengths: [1.2] },
  ])
    assert(score({ ...perfect, ...change }) < score(perfect))
})
test('sandbox continues across batches without a deadline', () => {
  const r = new Round('sandbox')
  r.phase = 'playing'
  r.tick(86400)
  for (let i = 0; i < 12; i++) {
    assert.equal(r.phase, 'playing')
    assert(r.gift && r.recipient)
    assert.equal(r.requests.length, i % 4 ? 1 : 0)
    r.phase = 'delivery'
    r.deliver(perfect)
  }
  assert.equal(r.delivered, 12)
  assert.equal(r.total, 12000)
})
test('survival counts only valid submissions during 90 seconds of active play', () => {
  const r = new Round('easy')
  r.phase = 'paused'
  r.tick(120)
  assert.equal(r.remaining, 90)
  r.phase = 'playing'
  r.tick(89)
  for (let i = 0; i < 5; i++) {
    r.phase = 'delivery'
    r.deliver(perfect)
  }
  r.phase = 'checking'
  r.tick(1, perfect)
  assert.equal(r.phase, 'results')
  r.deliver(perfect)
  assert.equal(r.delivered, 6)
  assert.equal(r.total, 6000)
  const lost = new Round('extreme')
  lost.phase = 'checking'
  lost.tick(91, { ...perfect, coverage: 0.5 })
  assert.equal(lost.phase, 'results')
  assert.equal(lost.delivered, 0)
})
for (const mode of ['easy', 'extreme'] as const) {
  test(mode + ' survival keeps its shapes and timer across batches', () => {
    const r = new Round(mode)
    for (let i = 0; i < 12; i++) {
      assert.equal(new Set(r.order).size, 4)
      assert(mode === 'easy' ? r.gift.level === 1 : r.gift.level > 1)
      if (mode === 'extreme') {
        assert.deepEqual(r.requests.map((item) => item.kind), ['Paper', 'Ribbon'])
        const [paper, ribbon] = r.requests
        const wrap = new Wrap(r.gift, r.requests)
        const sheet = new Sheet(r.gift, 2, 2)
        wrap.sheets.push(sheet)
        sheet.print = (paper.index + 1) % 3
        wrap.loopColors = [ribbonColor(ribbon.index)]
        assert.match(wrap.missing()!, /paper/)
        sheet.print = paper.index
        wrap.loopColors = [ribbonColor((ribbon.index + 1) % 3)]
        assert.match(wrap.missing()!, /ribbon/)
        wrap.loopColors = [ribbonColor(ribbon.index)]
        assert.equal(wrap.missing(), undefined)
      } else assert.equal(r.requests.length, i % 4 ? 1 : 0)
      r.phase = 'delivery'
      r.deliver(perfect)
    }
    r.tick(89)
    assert.equal(r.remaining, 1)
    r.tick(1)
    assert.equal(r.phase, 'results')
  })
}
function pullCorners(w: Wrap, s: Sheet) {
  for (const i of [0, s.nx, s.nodes.length - 1, s.nodes.length - s.nx - 1]) {
    s.tug(i, s.nodes[i].fit, 1, s.snapshot())
    w.relax()
    s.crease()
  }
}
function seal(w: Wrap) {
  for (let i = 0; i < 8; i++) {
    const [p] = w.loose()
    if (!p) break
    assert(w.tape(p.clone().add(new V(-0.23, 0, 0)), p.clone().add(new V(0.23, 0, 0))))
  }
  assert.equal(w.loose().length, 0)
}
for (const gift of gifts)
  test(gift.name + ' can be wrapped, secured, reopened and repaired', () => {
    const w = new Wrap(gift),
      s = new Sheet(gift, gift.size[0], gift.size[1])
    assert.equal(w.inspect().coverage, 0)
    w.sheets.push(s)
    assert(w.inspect().coverage < 0.97)
    assert(!w.tape(s.nodes[0].p, s.nodes[1].p))
    pullCorners(w, s)
    assert(w.inspect().coverage >= config.requiredCoverage)
    assert(w.loose().length)
    w.open()
    seal(w)
    w.loops.push(new V(1, 0, 0))
    w.card = 1
    assert.deepEqual(issues(w.inspect()), [])
    w.strips.length = 0
    assert(w.loose().length)
    seal(w)
    assert.deepEqual(issues(w.inspect()), [])
    assert(s.nodes.every((n) => Number.isFinite(n.p.length())))
  })
test('free crease persists, undersized wrapping leaves gaps', () => {
  const g = gifts[0],
    w = new Wrap(g),
    s = new Sheet(g, 2, 2)
  w.sheets.push(s)
  const p = s.nodes[0].p.clone()
  s.foldAt(0, p.clone().add(new V(1, 0, 1)), s.snapshot())
  w.relax()
  s.crease()
  assert(s.nodes[0].p.distanceTo(p) > 0.7)
  pullCorners(w, s)
  assert(w.inspect().coverage < 0.97)
})
test('all four corner grips crease at 45 degrees in the gift frame', () => {
  const gift = gifts[0],
    s = new Sheet(gift, ...gift.size)
  s.alignGift(0.18, 0.12, -0.1)
  const original = s.snapshot()
  for (const index of [0, s.nx, s.nodes.length - 1, s.nodes.length - 1 - s.nx]) {
    const line = s.foldLine(index)
    assert(line?.corner)
    const { normal, offset } = line
    assert(Math.abs(Math.abs(normal.x) - Math.SQRT1_2) < 1e-6)
    assert(Math.abs(Math.abs(normal.z) - Math.SQRT1_2) < 1e-6)
    const corner = new V(Math.sign(normal.x) * gift.half.x, 0, Math.sign(normal.z) * gift.half.z)
    assert(Math.abs(normal.dot(corner) - offset) < 0.06)
    s.foldAlong(line, 0.5, original)
    for (const n of s.nodes) {
      if (normal.dot(n.flat) <= offset) assert(n.p.equals(n.flat))
      else assert(Math.abs(normal.dot(n.p) - offset) < 1e-6)
    }
    assert(s.nodes[index].fold === 0.5)
  }
})
test('edge grips use one straight crease and can continue a partial fold', () => {
  const gift = gifts[0],
    s = new Sheet(gift, ...gift.size)
  const left = Math.floor(s.ny / 2) * (s.nx + 1)
  const line = s.foldLine(left)
  assert(line && !line.corner && line.normal.x === -1)
  const original = s.snapshot()
  s.foldAlong(line, 0.25, original)
  assert(s.nodes[0].p.x === s.nodes[left].p.x)
  assert(s.nodes[s.nx].p.equals(original[s.nx].p))
  s.crease(line, 0.25)
  const next = s.foldLine(left)
  assert(next && next.start === 0.25)
  s.foldAlong(next, 1 / 3, s.snapshot())
  assert(Math.abs(s.nodes[left].p.x + line.offset) < 1e-6)
  assert.equal(s.foldLine(left + Math.floor(s.nx / 2)), undefined)
})
test('grabbing inside a folded flap keeps its original guide', () => {
  const gift = gifts[0]
  const s = new Sheet(gift, ...gift.size)
  const edge = Math.floor(s.ny / 2) * (s.nx + 1)
  const inside = edge + Math.ceil(s.nx * 0.13)
  const line = s.foldLine(edge)!
  assert.equal(s.foldLine(inside), undefined)
  s.foldAlong(line, 0.4, s.snapshot())
  s.crease(line, 0.4)
  const resumed = s.foldLine(inside)!
  assert.equal(resumed.start, 0.4)
  s.foldAlong(resumed, 1, s.snapshot())
  s.crease(resumed)
  assert.equal(s.foldLine(inside), undefined)
  const direction = s.refoldDirection(inside, new V(0, 1, 0))!
  assert.equal(Math.abs(direction.x), 1)
  assert.equal(direction.dot(new V(0, 0, 1)), 0)
})

test('a partial edge fold resumes after working on the opposite edge', () => {
  const gift = gifts[0],
    s = new Sheet(gift, ...gift.size)
  const top = Math.floor(s.nx / 2),
    bottom = s.nodes.length - 1 - top
  for (const [index, amount] of [[top, 0.4], [bottom, 1]]) {
    const line = s.foldLine(index)
    assert(line)
    s.foldAlong(line, amount, s.snapshot())
    s.crease(line, amount)
  }
  assert.equal(s.foldLine(top)?.start, 0.4)
  assert.equal(s.foldLine(bottom), undefined)
})
test('a closed flap can be folded back and forth from each saved crease', () => {
  const gift = gifts[0],
    s = new Sheet(gift, ...gift.size),
    w = new Wrap(gift)
  w.sheets.push(s)
  const grip = Math.floor(s.nx / 2)
  const line = s.foldLine(grip)
  assert(line)
  s.foldAlong(line, 1, s.snapshot())
  w.relax()
  s.crease(line)
  for (const dz of [-0.62, 0.42, -0.51]) {
    assert.equal(s.foldLine(grip), undefined)
    const before = s.snapshot()
    const target = before[grip].p.clone().add(new V(0, 0, dz))
    s.foldAt(grip, target, before)
    w.relax(4)
    w.relax()
    s.crease()
    assert(s.nodes[grip].p.distanceTo(target) < 0.1)
    assert(s.nodes.at(-1)!.p.distanceTo(before.at(-1)!.p) < 0.01)
  }
})
test('a repeat fold turns the full width of a bent flap around one straight crease', () => {
  const book = gifts[0]
  const s = new Sheet(book, 3, 1.2)
  // A raised lip on a previously folded flap must turn with the flap.
  for (const n of s.nodes) {
    n.p.set(n.u, book.half.y + 0.3 + Math.max(0, n.u - 1), n.v)
    n.fold = 1
  }
  s.crease()
  const grip = s.nx / 2
  const before = s.snapshot()
  const target = before[grip].p.clone().add(new V(0, 0, 0.6))
  s.foldAt(grip, target, before, new V(0, 1, 0))
  for (let i = 0; i <= s.nx; i++) {
    const tip = s.nodes[i].p
    assert(Math.abs(tip.z - target.z) < 1e-6)
    assert(Math.abs(tip.distanceTo(s.nodes[grip].p) - before[i].p.distanceTo(before[grip].p)) < 1e-6)
  }
  assert(s.nodes[s.nx].p.y < s.nodes[grip].p.y)
  assert(s.nodes.at(-1)!.p.equals(before.at(-1)!.p))
})
test('a folded tip can slide past the book edge and down its side', () => {
  const book = gifts[0]
  const s = new Sheet(book, 0.1, 0.1)
  const wrap = new Wrap(book)
  wrap.sheets.push(s)
  // A raised tip starts over the cover and clears the corner during the drag.
  for (const n of s.nodes) {
    n.p.set(book.half.x - 0.04 + n.u, book.half.y + 0.35, n.v)
    n.fold = 1
  }
  s.crease()
  const target = s.nodes[0].p.clone().add(new V(0.18, -0.66, 0))
  s.foldAt(0, target, s.snapshot())
  wrap.relax()
  assert(s.nodes[0].p.distanceTo(target) < 0.1)
})
test('pulling a closed flap across the book keeps full triangles outside the cover', () => {
  const book = gifts[0],
    s = new Sheet(book, ...book.size),
    wrap = new Wrap(book)
  wrap.sheets.push(s)
  const grip = Math.floor(s.nx / 2)
  const line = s.foldLine(grip)
  assert(line)
  s.foldAlong(line, 1, s.snapshot())
  wrap.relax(4)
  wrap.relax()
  s.crease(line)
  const checkCover = () => {
    for (const triangle of s.triangles) {
      assert(
        book.planes.some(({ n, d }) => triangle.every((i) => s.nodes[i].p.dot(n) > d)),
        'Paper crossed the book at triangle ' + triangle,
      )
    }
  }
  for (const delta of [new V(0, 0, 0.9), new V(0, -0.5, -0.4), new V(1, -0.4, 0.2)]) {
    const before = s.snapshot()
    s.foldAt(grip, before[grip].p.clone().add(delta), before)
    wrap.relax(4)
    checkCover()
    wrap.relax()
    s.crease()
    checkCover()
    assert(s.nodes[grip].p.distanceTo(before[grip].p) > 0.1)
  }
})
test('side folds close over every gift in either order, including after a corner tuck', () => {
  for (const gift of gifts) {
    for (const cornerFirst of [true, false]) {
      const wrap = new Wrap(gift),
        s = new Sheet(gift, ...gift.size)
      wrap.sheets.push(s)
      const left = Math.floor(s.ny / 2) * (s.nx + 1),
        top = Math.floor(s.nx / 2)
      const ends = [left, left + s.nx],
        sides = [top, s.nodes.length - 1 - top]
      for (const grip of cornerFirst ? [0, ...sides, ...ends] : [...ends, ...sides]) {
        const line = s.foldLine(grip)
        assert(line)
        s.foldAlong(line, 1, s.snapshot())
        wrap.relax(4)
        wrap.relax()
        s.crease(line)
      }
      assert(wrap.inspect().coverage >= config.requiredCoverage, gift.name)
      seal(wrap)
    }
  }
})
test('a short side pull moves the grip and leaves the other corners in place', () => {
  const g = gifts[0]
  const s = new Sheet(g, ...g.size)
  const i = Math.floor(s.ny / 2) * (s.nx + 1)
  const before = s.snapshot()
  s.foldAt(i, before[i].p.clone().add(new V(0.38, 0.12, -0.32)), before)
  assert(s.nodes[i].p.distanceTo(before[i].p) > 0.4)
  for (const j of [0, s.nx, s.nodes.length - 1, s.nodes.length - 1 - s.nx]) {
    assert(s.nodes[j].p.equals(before[j].p))
  }
})
test('one corner at a time, even when the mouse overshoots', () => {
  for (const g of gifts) {
    const w = new Wrap(g),
      s = new Sheet(g, ...g.size)
    w.sheets.push(s)
    const snapshot = s.snapshot()
    s.tug(0, new V(20, 40, -30), 0.22, snapshot)
    assert(s.nodes[0].fold <= 0.22)
    assert(s.nodes.filter((n) => n.fold > 0).length < s.nodes.length * 0.1)
    s.tug(0, new V(20, 40, -30), 1, snapshot)
    w.relax()
    for (const i of [s.nx, s.nodes.length - 1, s.nodes.length - s.nx - 1]) {
      assert.equal(s.nodes[i].fold, 0)
      assert(s.nodes[i].p.distanceTo(snapshot[i].p) < 0.16)
    }
    assert(s.nodes.every((n) => n.p.y < g.half.y + 0.5))
  }
})
test('a patch covers exposed samples and needs tape', () => {
  const g = gifts[0],
    w = new Wrap(g)
  const patch = new Sheet(g, 1, 1, new V(0, 1, 0))
  w.sheets.push(patch)
  assert(w.inspect().coverage > 0)
  assert(w.loose().length)
})
test('only connected blade travel across the roll separates a piece', () => {
  for (const kind of ['Paper', 'Ribbon'] as const) {
    const stock = measure({ kind, index: 0 }, new P(), new P(4, 0), 3.2)
    const trace = new CutTrace(stock)
    const half = stock.width / 2
    trace.advance(new P(2.49, 0), new P(2.49, 0))
    trace.advance(new P(5, -half), new P(5, half))
    assert.equal(trace.segments.length, 0)
    trace.advance(new P(2.49, -half - 1), new P(2.49, 0))
    assert.equal(trace.profile(), undefined)
    trace.advance(new P(3.1, 0), new P(3.1, half + 1))
    assert.equal(trace.profile(), undefined)
    trace.advance(new P(2.49, half + 1), new P(2.49, 0))
    const profile = trace.profile()
    assert(profile && profile.every((x) => Math.abs(x - 2.49) < 1e-6))
  }
})
test('snips physically separate the mesh and repeating the same snip does not advance it', () => {
  const stock = measure({ kind: 'Paper', index: 0 }, new P(), new P(4, 0), 3.2)
  const cuts = new CutTrace(stock)
  const area = () =>
    cuts
      .panels()
      .reduce(
        (a, poly) =>
          a + Math.abs(poly.reduce((sum, p, i) => sum + p.cross(poly[(i + 1) % poly.length]), 0)) / 2,
        0,
      )
  const before = area()
  cuts.advance(new P(2, -stock.width / 2), new P(2, -0.9))
  const partial = area()
  assert(partial < before && partial > before * 0.98)
  cuts.advance(new P(2, -stock.width / 2), new P(2, -0.9))
  assert.equal(area(), partial)
  assert.equal(cuts.profile(), undefined)
})
test('a continuous shallow cut through ribbon can turn and finish across the width', () => {
  const stock = measure({ kind: 'Ribbon', index: 0 }, new P(), new P(4, 0), 3.2)
  const trace = new CutTrace(stock)
  trace.advance(new P(0.3, -stock.width / 2), new P(3.2, 0))
  trace.advance(new P(3.2, 0), new P(3.2, stock.width / 2))
  const profile = trace.profile()
  assert(profile)
  assert(Math.abs(profile[0] - 0.3) < 1e-6)
  assert(Math.abs(profile.at(-1)! - 3.2) < 1e-6)
})
test('angled cuts and off-center placement determine the actual sheet geometry', () => {
  const g = gifts[0]
  const stock = measure({ kind: 'Paper', index: 0 }, new P(), new P(4, 0), 3.2)
  const [w, h] = g.size
  stock.width = (stock.unit * w) / h
  const trace = new CutTrace(stock)
  trace.advance(new P(2.9, -stock.width / 2), new P(3.3, stock.width / 2))
  const profile = trace.profile()
  assert(profile)
  const cut = { stock, profile }
  assert.equal(placement(cut, new P(3.2, -stock.width * 0.4)), undefined)
  assert.equal(placement(cut, new P(1, stock.width)), undefined)
  const layout = placement(cut, new P(1, 0.2))
  assert(layout)
  const s = new Sheet(g, w, (h * 3.3) / stock.unit, undefined, 0, layout)
  const near = s.nodes[0].flat
  assert(Math.abs(near.x + w / 2 - (0.2 * h) / stock.unit) < 1e-6)
  assert(Math.abs(near.z + h / stock.unit) < 1e-6)
  const farLeft = s.nodes[s.ny * (s.nx + 1)].flat
  assert(Math.abs(farLeft.z - s.nodes.at(-1)!.flat.z - (0.4 * h) / stock.unit) < 1e-6)
  const before = s.nodes.map((n) => n.flat.clone())
  const axis = new V(0, 1, 0)
  for (const angle of [0.36, -Math.PI / 2, 0]) {
    s.alignGift(angle)
    s.nodes.forEach((n, i) => {
      assert(n.p.clone().applyAxisAngle(axis, angle).distanceTo(before[i]) < 1e-6)
      assert(n.p.equals(n.flat) && n.p.equals(n.goal))
    })
  }
})
test('long ribbon fits across the gift and short strips leave gaps', () => {
  for (const g of gifts) {
    for (const axis of [new V(1, 0, 0), new V(0, 1, 1).normalize(), new V(0, 0, 1)]) {
      const { path, length } = ribbonPath(g, axis)
      assert(length <= ribbonSize(g))
      assert(length > 0.25 * ribbonSize(g))
      assert(path[0].distanceTo(path.at(-1)!) < 0.001)
    }
  }
})
test('book overhang turns down the current edge and resumes a partial tuck', () => {
  const book = gifts[0]
  for (const length of [book.size[1], 10]) {
    const sheet = new Sheet(book, book.size[0], length)
    const wrap = new Wrap(book)
    wrap.sheets.push(sheet)
    const mid = Math.floor(sheet.nx / 2)
    const grip = length === 10 ? mid : 0
    const fold = (index: number, amount: number) => {
      const line = sheet.foldLine(index)!
      sheet.foldAlong(line, amount, sheet.snapshot())
      wrap.relax()
      sheet.crease(line, amount)
    }
    fold(mid, 1)
    const edge = sheet.foldLine(grip)
    assert(edge?.overhang)
    assert.equal(length === 10 ? edge.normal.z : -edge.normal.x, 1)
    fold(grip, 0.4)
    assert.equal(sheet.foldLine(grip)?.start, 0.4)
    fold(grip, 1)
    const tip = sheet.nodes[grip].p
    if (length === 10) {
      assert(tip.y < -book.half.y && Math.abs(tip.z) < book.half.z)
      assert(sheet.refoldDirection(grip, new V(0, -1, 0)).z < 0)
    } else {
      assert(Math.abs(tip.x + book.half.x) < 0.1 && tip.y < 0)
      assert(sheet.refoldDirection(grip, new V(-1, 0, 0)).dot(tip) < 0)
    }
    assert(sheet.triangles.every(tri => book.planes.some(({ n, d }) =>
      tri.every(i => n.dot(sheet.nodes[i].p) > d))))
  }
})
