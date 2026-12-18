import { chromium } from 'playwright-core'
import { createServer } from 'vite'
const server = await createServer({
  server: { host: '127.0.0.1', port: 5192 },
  plugins: [
    {
      name: 'inspect-playtest',
      transform(code, id) {
        if (id.endsWith('/src/main.ts'))
          return (
            code +
            '\nwindow.inspectGame=()=>({stage,wrap,quality,round,held,loose,piece,cutStock,drag,snips,giftOffset})'
          )
      },
    },
  ],
})
await server.listen()
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'msedge',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text())
  })
  const capture = async (name) => page.screenshot({ path: 'test-results/' + name + '.png' })
  const musicPlaying = () =>
    page.waitForFunction(
      () => {
        const audio = document.getElementById('music')
        return audio.loop && !audio.paused && !audio.muted && audio.currentTime > 0
      },
      undefined,
      { timeout: 5000 },
    )
  const checkBlades = async () => {
    const depths = await page.evaluate(() => {
      const { stage } = window.inspectGame()
      const { shears, strip } = stage.worktop
      shears.carrier.updateMatrixWorld(true)
      strip.updateWorldMatrix(true, false)
      return shears.blades.map((blade) => {
        const center = blade.localToWorld(blade.position.clone().set(0, 0.14, 0))
        stage.ray.setFromCamera(center.clone().project(stage.camera), stage.camera)
        const paper = stage.ray.intersectObject(strip)[0]
        const steel = stage.ray.intersectObject(blade)[0]
        return steel.distance - paper.distance
      })
    })
    assert(depths[0] > 0 && depths[1] < 0, 'paper should hide only the lower blade')
  }
  const click = (selector) => page.locator('#' + selector).click({ timeout: 4000 })
  const drag = async (x, y, u, v, button = 'left') => {
    await page.mouse.move(x, y)
    await page.mouse.down({ button })
    await page.mouse.move(u, v, { steps: 5 })
    await page.mouse.up({ button })
    await page.waitForTimeout(140)
  }
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForTimeout(1200)
  await capture('home')
  await click('sandbox')
  await musicPlaying()
  await click('sound')
  assert(await page.evaluate(() => document.getElementById('music').muted))
  await click('sound')
  await musicPlaying()
  await page.waitForTimeout(400)
  await capture('game')
  assert.equal(await page.locator('#gesture,#stock').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('#confirm').waitFor()
  assert(await page.evaluate(() => document.getElementById('music').paused))
  await page.keyboard.press('Escape')
  await musicPlaying()
  await page.keyboard.down('d')
  await page.waitForTimeout(300)
  await page.keyboard.up('d')
  assert(await page.evaluate(() => window.inspectGame().stage.root.rotation.y > -0.22))
  await page.mouse.wheel(0, 100)
  await click('reset')
  await click('minor')
  await click('send')
  await page.waitForTimeout(900)
  assert.equal(await page.evaluate(() => window.inspectGame().round.delivered), 0)
  for (let gift = 0; gift < 4; gift++) {
    console.log(await page.locator('#gift').innerText())
    await click('Paper')
    const request = await page.evaluate(() => window.inspectGame().round.requests[0])
    const paper = request?.kind === 'Paper' ? request.index : gift % 3
    await click('roll' + paper)
    await page.mouse.move(370, 420)
    assert(await page.evaluate(() => !!window.inspectGame().held))
    assert(await page.evaluate(() => window.inspectGame().stage.worktop.group.visible))
    await drag(310, 420, 660, 420)
    await page.mouse.move(582, 420)
    await capture('unroll' + gift)
    assert(await page.evaluate(() => window.inspectGame().stage.worktop.strip.visible))
    assert.equal(await page.evaluate(() => window.inspectGame().wrap.sheets.length), 0)
    assert(await page.locator('#Paper.selected').count())
    await click('Scissors')
    await page.mouse.move(630, 310)
    await page.mouse.move(630, 388)
    await capture('open')
    await page.mouse.down()
    const cutCount = () => page.evaluate(() => window.inspectGame().snips?.segments.length)
    const first = await cutCount()
    assert.equal(first, 2)
    await page.mouse.move(630, 520, { steps: 10 })
    assert.equal(await cutCount(), first)
    if (!gift) await capture('single-snip')
    await page.mouse.move(630, 390)
    await page.mouse.move(630, 420)
    await checkBlades()
    assert(await page.evaluate(() => window.inspectGame().stage.worktop.shears.arms[0].rotation.z === 0))
    await capture('closed')
    await page.mouse.up()
    assert(await page.evaluate(() => window.inspectGame().stage.worktop.shears.arms[0].rotation.z !== 0))
    await checkBlades()
    if (!gift) await capture('scissors-in-paper')
    assert(await page.evaluate(() => !!window.inspectGame().loose))
    await page.mouse.move(630, 375)
    for (const y of [428, 468, 508]) {
      await page.mouse.click(630, y)
      if (await page.evaluate(() => !!window.inspectGame().cutStock)) break
    }
    assert(await page.evaluate(() => !!window.inspectGame().cutStock))
    assert(await page.locator('#Hands.selected').count())
    assert.equal(await page.evaluate(() => window.inspectGame().wrap.sheets.length), 0)
    await capture('placing')
    if (!gift) {
      await page.mouse.move(640, 250)
      await page.mouse.down()
      await page.mouse.move(640, 218)
      await capture('lifted')
      assert(
        await page.evaluate(() => {
          const { stage, wrap } = window.inspectGame()
          const { rotation, position, scale } = stage.root,
            h = wrap.gift.half
          return (
            position.z -
              scale.x * (Math.abs(Math.sin(rotation.y)) * h.x + Math.abs(Math.cos(rotation.y)) * h.z) >
            -3.05
          )
        }),
      )
      await page.mouse.up()
      await page.waitForTimeout(140)
      assert(
        await page.evaluate(
          () => !!window.inspectGame().cutStock && !window.inspectGame().wrap.sheets.length,
        ),
      )
    }
    if (!gift) {
      await page.mouse.move(640, 250)
      await page.mouse.down()
      await page.mouse.move(470, 420, { steps: 5 })
      const direction = () =>
        page.evaluate(() => {
          const q = window.inspectGame().stage.root.quaternion
          return 2 * Math.atan2(q.y, q.w)
        })
      const original = await direction()
      await page.keyboard.down('a')
      await page.waitForTimeout(200)
      await page.keyboard.up('a')
      const angle = (await direction()) - original
      assert(angle > 0.05)
      await capture('rotating')
      await page.mouse.up()
      await page.waitForTimeout(150)
      assert(Math.abs((await direction()) + 0.22 - angle) < 1e-5)
      const corner = () =>
        page.evaluate(() => {
          const { stage, wrap } = window.inspectGame()
          return stage.project(wrap.sheets[0].nodes[0].p).toArray()
        })
      const startCorner = await corner()
      await page.keyboard.down('e')
      await page.waitForTimeout(200)
      await page.keyboard.up('e')
      await page.waitForTimeout(150)
      assert((await direction()) + 0.22 < angle - 0.05)
      const endCorner = await corner()
      assert(Math.hypot(startCorner[0] - endCorner[0], startCorner[1] - endCorner[1]) < 0.01)
      const beforeTurn = await direction()
      await drag(640, 390, 680, 390, 'right')
      assert(Math.abs((await direction()) - beforeTurn + 0.48) < 1e-5)
      await drag(680, 390, 640, 390, 'right')
      await drag(640, 390, 684, 413, 'middle')
      const shifted = await corner()
      assert(await page.evaluate(() => window.inspectGame().giftOffset.length() > 0.1))
      assert(Math.hypot(shifted[0] - endCorner[0], shifted[1] - endCorner[1]) < 0.1)
      await capture('moved')
      await drag(684, 413, 640, 390, 'middle')
    } else await drag(640, 250, 470, 420, gift === 1 ? 'middle' : 'left')
    const sheet = await page.evaluate(() => {
      const { wrap } = window.inspectGame()
      return [wrap.sheets[0]?.print, wrap.sheets[0]?.height / wrap.gift.size[1]]
    })
    assert.equal(sheet[0], paper)
    assert(Math.abs(sheet[1] - 1) < 0.001)
    await capture('paper')
    assert(await page.locator('#Hands.selected').count())
    if (!gift) {
      const [x, y] = await page.evaluate(() => {
        const { wrap, stage } = window.inspectGame()
        const s = wrap.sheets[0]
        return stage.project(s.nodes[Math.floor(s.ny / 2) * (s.nx + 1)].p).toArray()
      })
      await page.mouse.move(x + 4, y)
      await page.mouse.down()
      await page.mouse.move(x + 42, y - 20, { steps: 4 })
      assert(
        await page.evaluate(() => {
          const { drag } = window.inspectGame()
          return (
            drag?.line?.corner === false &&
            drag?.index % (drag.sheet.nx + 1) === 0 &&
            drag.sheet.nodes[drag.index].p.distanceTo(drag.snapshot[drag.index].p) > 0.02
          )
        }),
      )
      await capture('side')
      await page.keyboard.press('3')
      await page.mouse.up()
    }
    const status = () =>
      page.evaluate(() => {
        const { stage, wrap, quality: q } = window.inspectGame()
        const sheet = wrap.sheets[0]
        const corners = [0, sheet.nx, sheet.nodes.length - 1, sheet.nodes.length - 1 - sheet.nx]
        const left = Math.floor(sheet.ny / 2) * (sheet.nx + 1),
          top = Math.floor(sheet.nx / 2)
        const sides = [left, left + sheet.nx, top, sheet.nodes.length - 1 - top]
        return {
          coverage: q.coverage,
          marks: q.loose.map((p) => stage.project(p).toArray()),
          sides: sides.map((i) => stage.project(sheet.nodes[i].p).toArray()),
          corners: corners.map((i) => {
            const point = stage.project(sheet.nodes[i].p)
            point.lerp(new point.constructor(640, 390), 0.065)
            return point.toArray()
          }),
          folds: corners.map((i) => sheet.nodes[i].fold),
        }
      })
    if (!gift) {
      const s = await status()
      await page.mouse.move(...s.corners[0])
      await page.mouse.down()
      assert(await page.evaluate(() => window.inspectGame().drag?.line?.corner))
      await page.mouse.move(640, 380, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(140)
      const after = await status()
      assert(after.folds[0] > 0.9 && after.folds.slice(1).every((n) => n === 0))
      await capture('one-corner' + gift)
    }
    for (const i of [0, 1, 2, 3]) {
      const { sides } = await status()
      await page.mouse.move(...sides[i])
      await page.mouse.down()
      assert(await page.evaluate(() => window.inspectGame().drag?.line?.corner === false), 'side ' + i)
      await page.mouse.move(640, 390, { steps: 5 })
      await page.mouse.up()
      await page.waitForTimeout(140)
      if (!gift) await capture('side-fold-' + i)
      if (!gift && i === 2) {
        const [x, y] = (await status()).sides[i]
        await page.mouse.move(x, y - 5)
        await page.mouse.down()
        const grip = await page.evaluate(() => {
          const { drag } = window.inspectGame()
          if (!drag?.flapNormal || drag.line) return
          return { index: drag.index, start: drag.snapshot[drag.index].p.toArray() }
        })
        assert(grip, 'The closed flap should be available for a new crease')
        await page.mouse.move(x, y + 65, { steps: 4 })
        assert(
          await page.evaluate(() => {
            const { wrap } = window.inspectGame()
            const sheet = wrap.sheets[0]
            return sheet.triangles.every((tri) =>
              wrap.gift.planes.some(({ n, d }) => tri.every((i) => sheet.nodes[i].p.dot(n) > d)),
            )
          }),
          'Pulling the flap forward should keep it outside the gift',
        )
        await capture('adjust-flap')
        await page.mouse.move(x, y - 32, { steps: 4 })
        await page.mouse.up()
        assert(
          await page.evaluate(({ index, start }) => {
            const p = window.inspectGame().wrap.sheets[0].nodes[index].p
            return p.distanceTo(p.clone().fromArray(start)) > 0.1
          }, grip),
          'The new crease should hold after release',
        )
        await capture('refold')
      }
    }
    assert((await status()).coverage >= 0.97)
    if (!gift) {
      const pose = () =>
        page.evaluate(() => {
          const { stage } = window.inspectGame()
          return [stage.root.quaternion.toArray(), stage.project(stage.item.position).toArray()]
        })
      const [initial, center] = await pose()
      await drag(640, 380, 700, 380, 'right')
      assert.notDeepEqual((await pose())[0], initial)
      await drag(700, 380, 640, 380, 'right')
      await drag(640, 380, 680, 403, 'middle')
      const [, shifted] = await pose()
      assert(Math.abs(shifted[0] - center[0] - 40) < 0.1 && Math.abs(shifted[1] - center[1] - 23) < 0.1)
      await drag(680, 403, 640, 380, 'middle')
    }
    if (!gift) {
      await click('send')
      await page.waitForTimeout(850)
      assert.equal(await page.evaluate(() => window.inspectGame().round.delivered), 0)
      assert((await status()).marks.length)
    }
    await click('Tape')
    await capture('folded' + gift)
    for (let i = 0; i < 6; i++) {
      const { marks } = await status()
      if (!marks.length) break
      const [x, y] = marks[0]
      await page.mouse.move(x - 23, y)
      await page.mouse.down()
      await page.mouse.move(x + 23, y, { steps: 5 })
      assert(await page.evaluate(() => window.inspectGame().stage.preview.children.length === 1))
      if (!i) await capture('taping' + gift)
      await page.mouse.up()
      if (!gift && !i) {
        await page.mouse.click(x, y)
        assert.equal(await page.evaluate(() => window.inspectGame().wrap.strips.length), 0)
      }
    }
    await click('Ribbon')
    if (!gift) {
      await click('roll0')
      await drag(380, 555, 460, 555)
      await click('Scissors')
      await page.mouse.move(455, 510)
      await page.mouse.click(455, 577)
      await click('Hands')
      await drag(500, 390, 780, 390)
      assert.equal(await page.evaluate(() => window.inspectGame().wrap.loops.length), 0)
      await click('Ribbon')
    }
    await click('roll' + (request?.kind === 'Ribbon' ? request.index : 0))
    await drag(380, 555, 740, 555)
    await capture('unspool')
    assert.equal(await page.evaluate(() => window.inspectGame().wrap.loops.length), 0)
    await click('Scissors')
    await page.mouse.move(700, 510)
    await page.mouse.click(700, 577)
    await click('Hands')
    assert(await page.locator('#Hands.selected').count())
    assert(await page.evaluate(() => window.inspectGame().piece?.kind === 'Ribbon'))
    await page.mouse.move(500, 390)
    await page.mouse.down()
    await page.mouse.move(780, 390, { steps: 5 })
    assert(await page.evaluate(() => window.inspectGame().stage.preview.children.length === 1))
    await page.mouse.up()
    assert.equal(await page.evaluate(() => window.inspectGame().wrap.loops.length), 1)
    await click('roll1')
    await drag(380, 555, 740, 555)
    await click('Scissors')
    await page.mouse.move(700, 610)
    await page.mouse.click(700, 535)
    await click('Ribbon')
    await drag(640, 300, 640, 490)
    assert(await page.evaluate(() => window.inspectGame().wrap.bow))
    if (!gift) {
      const signature = () =>
        page.evaluate(() => {
          const { wrap } = window.inspectGame()
          return [wrap.loops, wrap.loopColors, wrap.strips.length, wrap.sheets[0].nodes.map((n) => n.p)]
        })
      const before = await signature()
      await click('Scissors')
      await drag(400, 390, 900, 390)
      assert.deepEqual(await signature(), before)
    }
    await click('Card')
    const style = request?.kind === 'Card' ? request.index : gift % 3
    await capture('cards')
    const firstStyle = request?.kind === 'Card' ? (style + 1) % 3 : style
    await click('design' + firstStyle)
    assert(await page.locator('#confirm').isDisabled())
    const box = await page.locator('#ink').boundingBox()
    const stroke = async (points) => {
      for (const [i, [x, y]] of points.entries()) {
        await page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: i ? 4 : 1 })
        if (!i) await page.mouse.down()
      }
      await page.mouse.up()
    }
    const letter = [
      [0.22, 0.7],
      [0.22, 0.28],
      [0.35, 0.55],
      [0.46, 0.28],
      [0.46, 0.7],
    ]
    await stroke(letter)
    await click('undo')
    assert(await page.locator('#confirm').isDisabled())
    await stroke(letter)
    await stroke([
      [0.55, 0.47],
      [0.55, 0.71],
    ])
    await stroke([
      [0.55, 0.29],
      [0.55, 0.31],
    ])
    await stroke([
      [0.77, 0.5],
      [0.69, 0.45],
      [0.64, 0.58],
      [0.65, 0.7],
      [0.71, 0.69],
      [0.77, 0.5],
      [0.78, 0.7],
      [0.81, 0.68],
    ])
    await page.waitForFunction(() => document.getElementById('rating').textContent)
    await capture('handwriting')
    await click('confirm')
    await page.mouse.move(578, 378, { steps: 6 })
    const pose = async (key) =>
      page.evaluate((key) => {
        const { stage } = window.inspectGame()
        const obj = stage[key]
        return {
          id: obj.id,
          visible: obj.visible,
          position: obj.position.toArray(),
          quaternion: obj.quaternion.toArray(),
          screen: stage.project(obj.position).toArray(),
        }
      }, key)
    const hover = await pose('floatingCard')
    assert(hover.visible)
    assert(Math.hypot(hover.screen[0] - 578, hover.screen[1] - 378) < 0.01)
    await capture('hover' + gift)
    await page.mouse.click(578, 378)
    assert.deepEqual(await pose('fixedCard'), hover)
    if (!gift) {
      await page.mouse.move(700, 390)
      assert.deepEqual(await pose('fixedCard'), hover)
      await click('Card')
      await page.mouse.move(675, 380)
      await page.mouse.click(675, 380, { button: 'right' })
      assert.deepEqual(await pose('fixedCard'), hover)
      await click('Card')
      await page.mouse.move(578, 364)
      await page.keyboard.down('d')
      await page.waitForTimeout(140)
      await page.keyboard.up('d')
      await page.waitForTimeout(150)
      const again = await pose('floatingCard')
      assert(Math.hypot(again.screen[0] - 578, again.screen[1] - 364) < 0.01)
      await page.mouse.click(578, 364)
      assert.deepEqual(await pose('fixedCard'), again)
    }
    assert.equal(await page.evaluate(() => window.inspectGame().wrap.cardDesign), firstStyle)
    if (firstStyle !== style) {
      await click('send')
      await page.waitForTimeout(900)
      assert.equal(await page.evaluate(() => window.inspectGame().round.delivered), gift)
      assert(await page.evaluate(() => !!window.inspectGame().quality.missing))
      await click('design' + style)
      assert(await page.locator('#confirm').isEnabled())
      await click('confirm')
      await page.mouse.click(545, 355)
      assert.equal(await page.evaluate(() => window.inspectGame().wrap.cardDesign), style)
    }
    await capture('done' + gift)
    const rotation = await page.evaluate(() => {
      const { stage } = window.inspectGame()
      const saved = stage.root.quaternion.toArray()
      stage.root.quaternion.copy(stage.camera.quaternion)
      stage.dirty = true
      return saved
    })
    await capture('decorations-side' + gift)
    await page.evaluate((saved) => {
      const { stage } = window.inspectGame()
      stage.root.quaternion.set(...saved)
      stage.dirty = true
    }, rotation)
    console.log('Coverage', (await status()).coverage)
    await click('send')
    await page.waitForTimeout(1800)
    assert.equal(await page.evaluate(() => window.inspectGame().round.delivered), gift + 1)
  }
  assert.equal(await page.locator('#number').textContent(), '4 DELIVERED')
  assert(await page.locator('#time').isHidden())
  await click('pause')
  await click('minor')
  for (const mode of ['easy', 'extreme']) {
    await click(mode)
    assert.equal(await page.evaluate(() => window.inspectGame().round.mode), mode)
    if (mode === 'extreme') {
      assert.equal(await page.locator('#request > div').count(), 2)
      for (const kind of ['Paper', 'Ribbon']) {
        await click(kind)
        const index = await page.evaluate((k) => window.inspectGame().round.requests.find(r => r.kind === k).index, kind)
        assert.equal(await page.locator('#rack .wanted').getAttribute('id'), 'roll' + index)
      }
    }
    const level = await page.evaluate(() => window.inspectGame().round.gift.level)
    assert(mode === 'easy' ? level === 1 : level > 1)
    await click('pause')
    await click('minor')
  }
  await click('easy')
  assert.equal(await page.locator('#time').textContent(), '01:30')
  assert.equal(await page.evaluate(() => window.inspectGame().round.delivered), 0)
  for (let layer = 1; layer <= 2; layer++) {
    await click('Paper')
    await click('roll' + (layer - 1))
    await drag(310, 420, 660, 420)
    await click('Scissors')
    await page.mouse.move(630, 310)
    for (const y of [388, 428, 468, 508]) {
      await page.mouse.click(630, y)
      if (await page.evaluate(() => !!window.inspectGame().cutStock)) break
    }
    assert(await page.locator('#Hands.selected').count())
    await drag(640, 250, 470, 420)
    assert.equal(await page.evaluate(() => window.inspectGame().wrap.sheets.length), layer)
  }
  const corners = () =>
    page.evaluate(() => window.inspectGame().wrap.sheets.map((sheet) => sheet.nodes[0].p.toArray()))
  const before = await corners()
  await drag(640, 390, 680, 390, 'right')
  const after = await corners()
  assert.deepEqual(after[0], before[0])
  assert.notDeepEqual(after[1], before[1])
  await capture('overlapping-paper')
  const overlap = await page.evaluate(() => {
    const { stage, wrap } = window.inspectGame()
    const [old, fresh] = stage.sheets.children
    // Force the old paper slightly closer, as happens with uneven folds.
    old.position.y += 0.03
    old.material.color.set(0)
    old.material.emissive.set(0xff0000)
    fresh.material.color.set(0)
    fresh.material.emissive.set(0x00ff00)
    stage.dirty = true
    stage.render()
    const gl = stage.renderer.getContext()
    const pixel = new Uint8Array(4)
    let samples = 0
    for (let y = 200; y < 650; y += 20) {
      for (let x = 300; x < 980; x += 20) {
        const hit = stage.pointer(x + 0.5, y + 0.5)
        const hits = stage.ray.intersectObjects([old, fresh, ...stage.item.children], false)
        if (hits[0]?.object !== old || hits[1]?.object !== fresh) continue
        if (hit?.sheet !== wrap.sheets[1]) throw Error('Picked the older sheet')
        gl.readPixels(x, gl.drawingBufferHeight - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        if (pixel[0] > pixel[1]) throw Error('Older paper showing through at ' + [x, y])
        samples++
      }
    }
    old.position.y -= 0.03
    stage.dirty = true
    return samples
  })
  assert(overlap > 10)
  const newestEdge = () => page.evaluate(() => {
    const { stage, wrap } = window.inspectGame()
    const sheet = wrap.sheets[1]
    const edge = Math.floor(sheet.ny / 2) * (sheet.nx + 1)
    return stage.project(sheet.nodes[edge].p.clone().lerp(sheet.nodes[edge + 1].p, 0.4)).toArray()
  })
  const [ex, ey] = await newestEdge()
  await drag(ex, ey, ex + (640 - ex) * 0.3, ey + (390 - ey) * 0.3)
  const [px, py] = await newestEdge()
  await page.mouse.move(px, py)
  await page.mouse.down()
  await page.mouse.move(px - (390 - py) * 0.4, py + (640 - px) * 0.4)
  assert(await page.evaluate(() => {
    const { drag, wrap } = window.inspectGame()
    return drag?.sheet === wrap.sheets[1] && drag.line?.start > 0 && !drag.flapNormal
  }), 'Sideways motion must keep the partially folded top sheet on its guide')
  await page.mouse.up()
  await page.evaluate(() => (window.inspectGame().round.remaining = 0.01))
  await page.getByText('Time’s up!').waitFor({ timeout: 3000 })
  await musicPlaying()
  assert.deepEqual(errors, [])
  await capture('results')
  await click('confirm')
  assert(await page.locator('#time').isVisible())
  console.log('Sandbox, survival, timeout and replay passed')
  await page.setViewportSize({ width: 1536, height: 864 })
  await page.context().setOffline(true)
  await page.goto(new URL('../dist/Hard Package.html', import.meta.url).href)
  await click('sandbox')
  await musicPlaying()
  await page.locator('#gift').waitFor({ state: 'visible', timeout: 3000 })
  await capture('standalone')
  assert.deepEqual(errors, [])
  console.log('Standalone offline start passed')
} finally {
  await browser.close()
  await server.close()
}
