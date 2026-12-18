import test from 'node:test'
import assert from 'node:assert/strict'
import { names } from '../src/game'
import { canRead, rateWriting } from '../src/handwriting'

const draw = (...strokes: number[][][]) => strokes.map((line) => line.map(([x, y]) => ({ x, y })))
// Slightly uneven hand-drawn letters, not copies of the templates.
const mia = draw(
  [[120, 200], [124, 82], [165, 160], [204, 80], [210, 203]],
  [[262, 130], [260, 201]],
  [[262, 84], [263, 88]],
  [[378, 136], [350, 124], [322, 140], [314, 168], [326, 196], [352, 200], [374, 176], [380, 134], [382, 188], [394, 202]],
)
const leo = draw(
  [[110, 70], [106, 205], [172, 201]],
  [[215, 165], [282, 160], [274, 132], [248, 122], [222, 138], [213, 168], [226, 196], [252, 206], [282, 192]],
  [[362, 122], [334, 134], [322, 164], [334, 194], [364, 204], [392, 190], [402, 160], [388, 132], [360, 122]],
)
test('every recipient name has letter shapes', () => {
  for (const name of names) assert(canRead(name), name)
})
test('readable names earn points and wrong names do not', () => {
  for (const [strokes, name] of [[mia, 'Mia'], [leo, 'Leo']] as const) {
    assert(rateWriting(strokes, name, names) > 0.7, name)
    for (const other of names)
      if (other !== name) assert(rateWriting(strokes, other, names) < 0.25, name + ' as ' + other)
  }
})
test('size, position and drawing speed do not matter', () => {
  const small = mia.map((line) => line.map(({ x, y }) => ({ x: x / 2 + 200, y: y / 2 + 60 })))
  const slow = mia.map((line) =>
    line.flatMap((p, i) => {
      const q = line[i + 1] ?? p
      return [0, 0.25, 0.5, 0.75].map((t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }))
    }),
  )
  const rating = rateWriting(mia, 'Mia', names)
  for (const strokes of [small, slow])
    assert(Math.abs(rateWriting(strokes, 'Mia', names) - rating) < 0.1)
})
test('blank cards, dots, lines and scribbles earn little', () => {
  const zigzag = draw(Array.from({ length: 40 }, (_, i) => [60 + i * 13, i % 2 ? 230 : 60]))
  for (const strokes of [[], draw([[90, 90]]), draw([[50, 140], [590, 150]]), zigzag])
    for (const name of names) assert(rateWriting(strokes, name, names) < 0.1, name)
})
