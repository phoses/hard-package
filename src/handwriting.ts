export type Point = { x: number; y: number }

// Single-stroke letter shapes as x,y percentages of the letter's height. Spaces join points, | lifts the pen.
const shapes: Record<string, string[]> = {
  a: [
    '62,0 40,0 15,12 0,40 2,72 20,97 42,95 60,70 68,35 70,0 70,80 80,100',
    '5,20 20,3 40,0 58,10 64,30 64,100|64,42 35,42 8,55 0,75 10,95 32,100 52,90 64,72',
    '0,100 35,0 70,100|14,62 56,62',
  ],
  e: [
    '4,48 78,48 74,20 55,3 35,0 12,15 0,45 5,78 25,97 48,100 75,85',
    '60,0 0,0 0,100 60,100|0,50 50,50',
  ],
  h: ['0,0 0,100|0,62 14,45 32,40 46,50 50,65 50,100', '0,0 0,100|65,0 65,100|0,50 65,50'],
  i: ['0,35 0,100|0,0 0,3', '0,0 0,100', '0,0 50,0|25,0 25,100|0,100 50,100'],
  l: ['0,0 0,100', '0,0 0,85 8,97 20,100', '0,0 0,100 55,100'],
  m: [
    '0,0 0,100|0,35 15,8 35,0 52,10 58,35 58,100|58,35 75,8 95,0 112,10 118,35 118,100',
    '0,100 0,0 45,70 90,0 90,100',
    '0,100 18,0 50,85 82,0 100,100',
  ],
  n: ['0,0 0,100|0,40 18,10 42,0 62,10 70,35 70,100', '0,100 0,0 65,100 65,0'],
  o: ['45,0 20,7 4,27 0,50 4,73 20,93 45,100 70,93 86,73 90,50 86,27 70,7 45,0'],
  u: [
    '0,0 0,60 8,85 28,100 50,92 66,70 70,40 70,0 70,100',
    '0,0 0,60 8,85 35,100 60,87 70,60 70,0',
  ],
  y: [
    '0,0 28,62|60,0 28,62 10,100',
    '0,0 2,35 15,58 35,60 52,42 55,0 55,70 45,93 25,100 5,90',
    '0,0 33,48 66,0|33,48 33,100',
  ],
}
export const canRead = (name: string) => [...name.toLowerCase()].every((letter) => letter in shapes)

/** Spaces points evenly along each stroke, so slow drawing doesn't count more. */
function resample(strokes: Point[][], step: number) {
  return strokes.map((line) => {
    const out = line.slice(0, 1)
    let left = step
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        length = Math.hypot(b.x - a.x, b.y - a.y)
      if (!length) continue
      let at = left
      for (; at <= length; at += step)
        out.push({ x: a.x + ((b.x - a.x) * at) / length, y: a.y + ((b.y - a.y) * at) / length })
      left = at - length
    }
    return out
  })
}
function bounds(points: Point[]) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const { x, y } of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return { left, top, width: right - left, height: bottom - top }
}
const templates = Object.fromEntries(
  Object.entries(shapes).map(([letter, variants]) => [
    letter,
    variants.map((shape) => {
      const strokes = shape.split('|').map((line) =>
        line.split(' ').map((pair) => {
          const [x, y] = pair.split(',').map((n) => Number(n) / 100)
          return { x, y }
        }),
      )
      const points = resample(strokes, 0.08).flat(),
        { width } = bounds(points)
      return { width, points: points.map(({ x, y }) => ({ x: x - width / 2, y })) }
    }),
  ]),
)
/** Mean distance from each point to the nearest point in the other shape. */
function stray(from: Point[], to: Point[]) {
  let sum = 0
  for (const p of from) {
    let best = Infinity
    for (const q of to) best = Math.min(best, (p.x - q.x) ** 2 + (p.y - q.y) ** 2)
    sum += Math.sqrt(best)
  }
  return sum / from.length
}
// Letter heights of average error that still count as perfect, and that count as unreadable.
const neat = 0.045,
  unreadable = 0.14
function rateLetter(points: Point[], letter: string, minHeight: number) {
  if (points.length < 4) return 0
  const { left, top, width, height } = bounds(points)
  if (height < minHeight || width > height * 2.5) return 0
  const aspect = width / height
  let best = Infinity
  for (const template of templates[letter]) {
    // Wide or narrow handwriting is fine up to a point.
    const stretch = template.width ? aspect / template.width : 1
    const scale = Math.min(1.6, Math.max(0.6, stretch))
    const ink = points.map(({ x, y }) => ({
      x: (x - left - width / 2) / height / scale,
      y: (y - top) / height,
    }))
    best = Math.min(best, Math.max(stray(ink, template.points), stray(template.points, ink)))
  }
  return Math.min(1, Math.max(0, (unreadable - best) / (unreadable - neat)))
}
/**
 * Returns a reader that splits the units, in order, into one group per letter and finds the best rating.
 * Ratings multiply, so one wrong letter spoils the name.
 */
function reader(units: Point[][], minHeight: number) {
  const ratings = new Map<string, number>()
  const rate = (from: number, to: number, letter: string) => {
    const key = from + ',' + to + letter
    let rating = ratings.get(key)
    if (rating === undefined)
      ratings.set(key, (rating = rateLetter(units.slice(from, to).flat(), letter, minHeight)))
    return rating
  }
  return (name: string) => {
    let totals: number[] = [1, ...units.map(() => 0)]
    for (const [k, letter] of [...name].entries()) {
      const next = totals.map(() => 0),
        after = name.length - k - 1
      for (let from = k; from < units.length; from++) {
        if (!totals[from]) continue
        // The last letter takes everything that's left.
        for (let to = after ? from + 1 : units.length; to <= units.length - after; to++)
          next[to] = Math.max(next[to], totals[from] * rate(from, to, letter))
      }
      totals = next
    }
    return totals[units.length] ** (1 / name.length)
  }
}
/**
 * Rates from 0 to 1 how clearly the strokes spell the name, in upper or lower case.
 * Writing that looks more like one of the other names loses points.
 */
export function rateWriting(strokes: Point[][], name: string, others: string[] = []) {
  const all = strokes.flat()
  if (!all.length || !canRead(name)) return 0
  const { left, width, height } = bounds(all)
  let length = 0
  for (const line of strokes)
    for (let i = 1; i < line.length; i++)
      length += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y)
  const lines = resample(strokes, Math.max(height / 16, length / 220, 1))
  // Columns separate joined letters. Whole strokes separate letters that overlap.
  const columns: Point[][] = Array.from({ length: 24 }, () => [])
  for (const p of lines.flat())
    columns[Math.min(23, Math.max(0, Math.floor(((p.x - left) / (width || 1)) * 24)))].push(p)
  const middle = (line: Point[]) => {
    const b = bounds(line)
    return b.left + b.width / 2
  }
  const byStroke = lines.length <= 24 ? lines.sort((a, b) => middle(a) - middle(b)) : []
  const minHeight = Math.max(1, height * 0.3)
  const readers = [reader(columns, minHeight), reader(byStroke, minHeight)]
  const read = (text: string) => Math.max(...readers.map((rate) => rate(text.toLowerCase())))
  // Scribbles use far more ink than letters do.
  const ink = length / Math.max(1, height) / name.length
  const rating = read(name) * Math.min(1, Math.max(0, (8 - ink) / 3))
  if (!rating) return 0
  const rival = Math.max(0, ...others.filter((other) => other !== name).map(read))
  return rating * Math.min(1, Math.max(0, 1 - (rival - rating) / 0.1))
}
