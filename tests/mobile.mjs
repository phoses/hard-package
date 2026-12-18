import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'msedge',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(4000)
  const client = await page.context().newCDPSession(page)
  async function swipe(x, y, u, v) {
    for (let i = 0; i <= 6; i++)
      await client.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x: x + ((u - x) * i) / 6, y: y + ((v - y) * i) / 6 }],
      })
    await page.waitForTimeout(160)
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(500)
  }
  const shot = async (name) => {
    await page.waitForTimeout(200)
    await page.screenshot({ path: 'test-results/mobile-' + name + '.png' })
  }
  await page.goto(pathToFileURL('dist/Hard Package.html').href)
  await shot('start')
  // Keep the first Extreme gift fixed for the projected drag coordinates.
  await page.evaluate(() => {
    window.originalRandom = Math.random
    Math.random = () => 0.99
  })
  await page.tap('#extreme')
  await page.evaluate(() => {
    Math.random = window.originalRandom
  })
  await shot('portrait')
  await page.tap('#roll2')
  await swipe(36, 454, 265, 454)
  await page.tap('#Scissors')
  await shot('cut')
  await swipe(210, 315, 210, 595)
  await shot('after')
  assert.match(await page.textContent('#guide'), /Drag the gift/)
  await swipe(195, 360, 122, 454)
  assert.match(await page.textContent('#guide'), /Two fingers to turn/)
  const giftView = () => page.screenshot({ clip: { x: 105, y: 330, width: 180, height: 195 } })
  // Play a two-finger gesture. Each finger maps progress from 0 to 1 to a point.
  async function twoFingers(first, second) {
    for (let step = 0; step <= 8; step++) {
      await client.send('Input.dispatchTouchEvent', {
        type: step ? 'touchMove' : 'touchStart',
        touchPoints: [first, second].map((at, id) => {
          const [x, y] = at(step / 8)
          return { id, x, y }
        }),
      })
      await page.waitForTimeout(30)
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(300)
  }
  const orbit = (x, y, radius, from, turn) => (t) => [
    x + radius * Math.cos(from + turn * t),
    y + radius * Math.sin(from + turn * t),
  ]
  async function checkRotation(when) {
    const start = await giftView()
    await twoFingers(
      (t) => [140 + 60 * t, 410],
      (t) => [230 + 60 * t, 430],
    )
    const dragged = await giftView()
    assert.ok(!start.equals(dragged), 'A two-finger drag should rotate the gift ' + when)
    // Twisting about a fixed midpoint
    await twoFingers(orbit(195, 430, 60, 0, 0.9), orbit(195, 430, 60, Math.PI, 0.9))
    const twisted = await giftView()
    assert.ok(!dragged.equals(twisted), 'A twist should rotate the gift ' + when)
    await shot('twist-' + when.replaceAll(' ', '-'))
    // Crossing the half-turn angle must not spin the gift the long way around.
    await twoFingers(orbit(195, 430, 60, 0.9, -0.9), orbit(195, 430, 60, Math.PI + 0.9, -0.9))
    // Pivoting one finger around a resting finger
    const untwisted = await giftView()
    await twoFingers(() => [140, 470], orbit(140, 470, 120, -1, 0.8))
    assert.ok(!untwisted.equals(await giftView()), 'A pivot should rotate the gift ' + when)
  }
  await checkRotation('before folding')
  assert.match(await page.textContent('#guide'), /Two fingers to turn/)
  assert.equal(await page.getAttribute('#turn', 'aria-pressed'), 'false')
  await page.tap('#turn')
  assert.equal(await page.getAttribute('#turn', 'aria-pressed'), 'true')
  await swipe(120, 400, 200, 400)
  await page.tap('#turn')
  // A ribbon roll in hand switches from flat alignment to free rotation.
  await page.tap('#Ribbon')
  await page.locator('#rack button').first().tap()
  await checkRotation('with a roll')
  await page.tap('#release')
  await page.tap('#in')
  await page.tap('#out')
  await shot('sheet')
  await page.setViewportSize({ width: 667, height: 375 })
  await shot('landscape')
  await page.tap('#slide')
  await page.tap('#release')
  assert.equal(await page.getAttribute('#slide', 'aria-pressed'), 'false')
  await page.tap('#Paper')
  await shot('rack')
  for (const [width, height] of [
    [568, 320],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await shot(String(width))
    for (const id of [
      'Paper',
      'Scissors',
      'Hands',
      'Tape',
      'Ribbon',
      'Card',
      'turn',
      'slide',
      'release',
      'send',
      'roll2',
      'pause',
    ]) {
      assert.ok(
        await page.locator('#' + id).evaluate((button) => {
          const r = button.getBoundingClientRect()
          return (
            r.left >= 0 &&
            r.right <= innerWidth &&
            r.top >= 0 &&
            r.bottom <= innerHeight &&
            button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          )
        }),
        id + ' at ' + width,
      )
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
