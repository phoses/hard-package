// Needs the Firestore emulator. Run with npm run test:highscores.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

assert(process.env.FIRESTORE_EMULATOR_HOST, 'Run this test with npm run test:highscores')
const project = 'demo-hard-package'
const firestore = 'http://' + process.env.FIRESTORE_EMULATOR_HOST
process.env.VITE_FIREBASE_PROJECT_ID = project
process.env.VITE_FIRESTORE_ORIGIN = firestore
const root = 'projects/' + project + '/databases/(default)/documents'
const api = firestore + '/v1/' + root

const send = async (url, body, method = 'POST') =>
  (await fetch(url, { method, body: body && JSON.stringify(body) })).status
const value = (v) =>
  typeof v === 'string'
    ? { stringValue: v }
    : Number.isInteger(v)
      ? { integerValue: String(v) }
      : { doubleValue: v }
let count = 0
const write = (data, { mode = 'easy', id = 'seed' + count++, stamp = true } = {}) =>
  send(api + ':commit', {
    writes: [
      {
        update: {
          name: root + '/highscores/' + mode + '/scores/' + id,
          fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)])),
        },
        ...(stamp && { updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] }),
      },
    ],
  })
const query = (limit) =>
  send(api + '/highscores/easy:runQuery', {
    structuredQuery: { from: [{ collectionId: 'scores' }], ...(limit && { limit }) },
  })

const good = { name: 'Mia', score: 900, delivered: 1 }
assert.equal(await write(good, { id: 'first' }), 200)
for (const [data, options] of [
  [{ ...good, score: 1001 }],
  [{ ...good, score: 399 }],
  [{ ...good, score: 900.5 }],
  [{ ...good, score: 0, delivered: 0 }],
  [{ ...good, score: 61000, delivered: 61 }],
  [{ ...good, name: '' }],
  [{ ...good, name: '   ' }],
  [{ ...good, name: 'x'.repeat(17) }],
  [{ ...good, extra: 1 }],
  [{ name: 'Mia', score: 900 }],
  [good, { stamp: false }],
  [good, { mode: 'sandbox' }],
  [{ ...good, score: 950 }, { id: 'first' }],
])
  assert.equal(await write(data, options), 403, JSON.stringify([data, options]))
assert.equal(await send(api + '/highscores/easy/scores/first', undefined, 'DELETE'), 403)
assert.equal(await query(10), 200)
assert.equal(await query(11), 403)
assert.equal(await query(), 403)
for (let i = 1; i <= 10; i++) assert.equal(await write({ name: 'P' + i, score: 400 + i, delivered: 1 }), 200)

const server = await createServer({
  server: { host: '127.0.0.1', port: 5193 },
  plugins: [
    {
      name: 'inspect-round',
      transform: (code, id) =>
        id.endsWith('/src/main.ts') ? code + '\nwindow.inspectRound=()=>round' : undefined,
    },
  ],
})
await server.listen()
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'msedge',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const rows = page.locator('.board li')
  const capture = (name) => page.screenshot({ path: 'test-results/highscores-' + name + '.png' })
  const finish = async (mode, total, delivered) => {
    await page.click('#' + mode)
    await page.evaluate(
      ([total, delivered]) => Object.assign(window.inspectRound(), { total, delivered, remaining: 0.01 }),
      [total, delivered],
    )
    await page.getByText('Time’s up!').waitFor()
  }
  await page.goto(server.resolvedUrls.local[0])
  await page.click('#scores')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 10)
  assert.match(await rows.first().innerText(), /Mia\s*900/)
  await capture('home')
  await page.getByRole('button', { name: 'Extreme Survival' }).last().click()
  await page.getByText('No scores yet').waitFor()
  await page.keyboard.press('Escape')
  assert(await page.locator('#modal').isHidden())

  await finish('easy', 1800, 2)
  await rows.first().waitFor()
  await capture('results')
  // The name must stay plain text, and a lost reply must not duplicate the score.
  await page.fill('#player', '<b>Wasd 1</b>')
  await page.route('**/*:commit', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await page.getByRole('button', { name: 'Save score' }).click()
  await page.getByText('Could not save your score').waitFor()
  await page.unroute('**/*:commit')
  await page.press('#player', 'Enter')
  await page.locator('.board .own').waitFor()
  assert.match(await rows.first().innerText(), /<b>Wasd 1<\/b>\s*1,800/)
  assert.equal(await page.getByText('1,800').count(), 1)
  assert.equal(await page.locator('#saveScore').count(), 0)
  await capture('saved')
  await page.click('#minor')

  await finish('easy', 400, 1)
  assert.equal(await page.inputValue('#player'), '<b>Wasd 1</b>')
  await page.getByRole('button', { name: 'Save score' }).click()
  await page.getByText('outside the top 10').waitFor()
  await page.click('#minor')

  await finish('extreme', 0, 0)
  await page.getByText('No scores yet').waitFor()
  assert.equal(await page.locator('#saveScore').count(), 0)
  await page.click('#minor')

  await page.route('**/*:runQuery', (route) => route.abort())
  await page.click('#scores')
  await page.getByText('Highscores unavailable').waitFor()
  await page.click('#confirm')
  await page.unroute('**/*:runQuery')

  await page.setViewportSize({ width: 390, height: 664 })
  await capture('phone-home')
  await finish('easy', 1700, 2)
  await rows.first().waitFor()
  await capture('phone-results')
  assert.deepEqual(errors, [])
  console.log('Highscore rules, saving and lists passed')
} finally {
  await browser.close()
  await server.close()
}
