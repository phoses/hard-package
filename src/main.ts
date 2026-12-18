import './style.css'
import { Vector2 as P, Vector3 as V, Quaternion } from 'three'
import { config, type Mode, Round, clamp, issues, score } from './game'
import { Sheet, Wrap, type FoldLine } from './paper'
import { Stage } from './scene'
import { rack } from './roll-art'
import {
  type Roll,
  type Loose,
  type Piece,
  type CutPaper,
  CutTrace,
  placement,
  measure,
  ribbonSize,
} from './rolls'
import { describe, ribbonColor } from './options'
import { cardList, writeCard, type WrittenCard } from './cards'
import { el, initUI, tips, tools, toast, icon, modal, type Tool } from './ui'
import { addResults, highscoresEnabled, showHighscores } from './highscores'

initUI()
const mobile = matchMedia('(any-pointer: coarse), (max-width: 900px), (max-height: 600px)')
let viewMode = 0
function setViewMode(mode: number) {
  viewMode = mode
  el('turn').setAttribute('aria-pressed', String(mode === 2))
  el('slide').setAttribute('aria-pressed', String(mode === 1))
}
for (const [id, mode] of [
  ['turn', 2],
  ['slide', 1],
] as const) {
  el(id).onclick = () => {
    if (!canPlay() || drag || viewDrag) return
    setViewMode(viewMode === mode ? 0 : mode)
    update(false)
  }
}
function zoomBy(factor: number) {
  if (!canPlay()) return
  stage.zoom = clamp(stage.zoom * factor, 0.6, 1.65)
  stage.dirty = true
}
el('in').onclick = () => zoomBy(1.2)
el('out').onclick = () => zoomBy(1 / 1.2)
el('release').onclick = () => {
  if (!canPlay()) return
  if (viewMode) {
    setViewMode(0)
    update(false)
  } else releaseTool()
}
mobile.onchange = () => {
  setViewMode(0)
  if (canPlay()) update(false)
}
const music = el('music') as HTMLAudioElement
music.volume = 0.35
function playMusic() {
  if (music.muted || round.phase === 'start') return
  music.play().catch((error) => {
    if (error.name !== 'AbortError') toast('Music unavailable')
  })
}
const sound = el('sound')
sound.onclick = () => {
  music.muted = !music.muted
  sound.title = music.muted ? 'Unmute music' : 'Mute music'
  sound.setAttribute('aria-label', sound.title)
  sound.classList.toggle('muted', music.muted)
  if (music.muted) music.pause()
  else playMusic()
}
const stage = new Stage(),
  canvas = stage.renderer.domElement
let round = new Round(),
  wrap = new Wrap(round.gift),
  quality = wrap.inspect()
let tool: Tool = 'Paper',
  card: V | undefined,
  checking = 0,
  repair = false
let lastTime = performance.now(),
  beforePause = round.phase,
  baseRotation = new Quaternion()
const keys = new Set<string>()
type Drag = {
  start: P
  end: P
  path: P[]
  origin?: V
  sheet?: Sheet
  index?: number
  snapshot?: ReturnType<Sheet['snapshot']>
  line?: FoldLine
  flapNormal?: V
  refoldDirection?: V
  progress?: number
  benchStart?: P
  movingGift?: boolean
}
let drag: Drag | undefined
const fingers = new Map<number, P>()
let pendingTouch: PointerEvent | undefined
let rotating = false
// The first clear movement decides whether two fingers drag or twist the gift.
let gesture: { from: [P, P]; angle: number; mode?: 'drag' | 'twist' } | undefined
let viewDrag: { button: number; start: P; last: P; moved: boolean } | undefined
const giftOffset = new P()
let written: WrittenCard | undefined, attached: WrittenCard | undefined
const center = () => stage.project(new V())
let cutStock: CutPaper | undefined, snips: CutTrace | undefined
let giftAngle = 0,
  adjusting: Sheet | undefined,
  alignmentChanged = false
const pending = () => loose || piece || held || cutStock
function resetStock() {
  cutStock = undefined
  snips = undefined
  held = undefined
  piece = undefined
  loose = undefined
  worktop.clear()
}
function paperWidth() {
  const [w, h] = wrap.gift.size
  return (worktop.unit * w) / h
}
const canPlay = () => round.phase === 'playing' && el('modal').hidden
const worktop = stage.worktop
const pointer = new P(innerWidth / 2, innerHeight / 2)
window.addEventListener('pointermove', (event) => pointer.set(event.clientX, event.clientY), true)
let placing = false
let held: Roll | undefined, loose: Loose | undefined, piece: Piece | undefined
// Hands carrying a strip operate the ribbon instead of folding the paper underneath.
const action = () => piece?.kind ?? tool
function chooseRoll(r: Roll, e: PointerEvent) {
  if (!canPlay() || drag) return
  if (r.kind === 'Ribbon' && !wrap.sheets.length) return toast('Wrap the gift in paper first')
  setViewMode(0)
  held = r
  piece = undefined
  loose = undefined
  toast('')
  const request = round.requests.find((item) => item.kind === r.kind)
  if (request && request.index !== r.index && wrap.problem(request))
    toast('This order needs ' + describe(request))
  for (const b of el('rack').querySelectorAll('button'))
    b.classList.toggle('picked', b.id === 'roll' + r.index)
  canvas.style.cursor = 'grab'
  const p = new P(e.clientX, e.clientY)
  if (e.pointerType === 'touch') {
    // Tap to load a roll, then start the sheet anywhere on the bench.
    worktop.clear()
    el('rack').hidden = true
    update(false)
    return
  }
  worktop.hold(
    r,
    new P(el('rack').getBoundingClientRect().right + 62, p.y),
    r.kind === 'Paper' ? paperWidth() : undefined,
  )
  drag = { start: p, end: p, path: [p] }
  canvas.setPointerCapture(e.pointerId)
  update(false)
}
function attachPaper(piece: Piece, patch?: V) {
  adjusting = undefined
  const [width, height] = patch ? [1.35, 1.35] : wrap.gift.size
  const s = new Sheet(wrap.gift, width, height * piece.ratio, patch, piece.index)
  wrap.sheets.push(s)
  stage.sheet(s)
  decorate()
  select('Hands')
}
function cut() {
  if (!loose || !snips) return
  const profile = snips.profile()
  if (!profile) return
  cutStock = { stock: loose, profile }
  loose = undefined
  snips = undefined
  if (cutStock.stock.kind === 'Paper') {
    adjusting = undefined
    giftAngle = 0
    select('Hands')
  } else worktop.draw(cutStock.stock, profile)
  toast('')
}
function moveGift(mouse: P) {
  if (!cutStock) return
  const { start, end, unit } = cutStock.stock
  const p = worktop.point(mouse)
  const scale = unit / wrap.gift.size[1]
  stage.root.scale.setScalar(scale)
  stage.root.rotation.set(0, Math.atan2(end.x - start.x, end.y - start.y) + giftAngle, 0)
  stage.root.position.set(p.x, -1.43 + scale * (wrap.gift.half.y + 0.09), p.y)
  stage.keepInFrontOfSill(wrap.gift)
  stage.dirty = true
}
function dropGift(mouse: P) {
  if (!cutStock) return
  const fit = placement(cutStock, worktop.point(mouse))
  stage.root.rotation.set(0, -0.22, 0)
  if (!fit) {
    stage.scale(wrap, true)
    return toast('Drop the gift on the cut sheet')
  }
  keys.delete('KeyA')
  keys.delete('KeyD')
  const [w, h] = wrap.gift.size
  const sheet = new Sheet(wrap.gift, w, h * Math.max(...fit.profile), undefined, cutStock.stock.index, fit)
  sheet.alignGift(giftAngle)
  giftOffset.set(0, 0)
  stage.pan.set(0, 0, 0)
  stage.root.rotateY(giftAngle)
  adjusting = sheet
  wrap.sheets.push(sheet)
  stage.sheet(sheet)
  repair = false
  cutStock = undefined
  worktop.clear()
  toast('')
}
function decorate() {
  stage.decorate(wrap)
}
function hint() {
  if (round.phase === 'checking') return 'Checking the seams…'
  if (round.phase === 'delivery') return 'Off to Santa!'
  if (mobile.matches) {
    if (!pending() && !viewMode && (tool === 'Paper' || tool === 'Ribbon'))
      return 'Tap a roll, then drag across the bench'
    if (viewMode) return 'Drag to ' + (viewMode === 2 ? 'turn' : 'move') + ' · Tap again to resume wrapping'
    if (cutStock?.stock.kind === 'Paper' && !wrap.sheets.length)
      return 'Drag the gift onto the sheet · Use Turn to align it'
    if (loose && !held && tool === 'Scissors') return 'Swipe across the material from edge to edge to cut'
    if (adjusting && tool === 'Hands' && !pending())
      return 'Two fingers to turn · Move to align · Pull an edge to fold'
  }
  if (cutStock)
    return cutStock.stock.kind === 'Ribbon'
      ? 'Select Hands to pick up the cut ribbon'
      : wrap.sheets.length && tool === 'Hands'
        ? 'Drag the gift onto the sheet  ·  Select Paper to patch a gap'
        : tool === 'Hands'
          ? 'Drag the gift onto the paper  ·  A / D to turn'
          : 'Select Hands to move the gift onto the paper'
  if (loose && !held)
    return tool === 'Scissors'
      ? 'Click to snip  ·  Release, move forward and snip again'
      : 'Select Scissors when you’re ready to cut'
  if (piece)
    return piece.kind === 'Ribbon'
      ? 'Drag the cut ribbon across the gift  ·  Release to fasten'
      : 'Click a gap to place the cut patch'
  if (held) return 'Drag across the bench to unroll'
  switch (tool) {
    case 'Paper':
      return wrap.sheets.length ? 'Pick a roll for another sheet or a patch' : 'Pick a wrapping paper roll'
    case 'Scissors':
      return 'Pull paper or ribbon from a roll before cutting'
    case 'Hands':
      return adjusting
        ? 'Right drag to turn  ·  Middle drag to move  ·  Pull an edge or corner to fold'
        : quality.coverage >= config.requiredCoverage
          ? 'Covered! Select Tape to secure the loose edges'
          : 'Pull another side or corner  ·  Drag a folded flap to fold it again'
    case 'Tape':
      return quality.loose.length
        ? 'Tape the gold dots  ·  Rotate to find hidden seams  ·  Click tape to remove'
        : 'Seams secure  ·  Select Ribbon'
    case 'Ribbon':
      return wrap.bow
        ? 'Bow tied! Place the name card'
        : wrap.loops.length
          ? 'Cut a second ribbon for a bow, or place the card'
          : 'Pick a ribbon roll'
    case 'Card':
      return written
        ? !placing && written === attached
          ? 'Card attached  ·  Send to Santa when ready'
          : 'Move the card over the paper  ·  Click to attach'
        : 'Choose a name card'
  }
}
function clock() {
  el('time').hidden = round.mode === 'sandbox'
  if (round.mode === 'sandbox') return
  const seconds = Math.ceil(round.remaining)
  const time = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  if (el('time').textContent !== time) el('time').innerHTML = icon('clock') + time
  el('time').classList.toggle('low', seconds <= 30)
  const cardClock = document.getElementById('cardClock')
  if (cardClock && cardClock.textContent !== time) cardClock.textContent = time
}
function update(inspect = true) {
  stage.dirty = true
  if (inspect) quality = wrap.inspect()
  el('guide').textContent = hint()
  el('request').innerHTML =
    round.requests
      .map((request) => {
        const missing = wrap.problem(request)
        return (
          '<div class="' +
          (missing ? '' : 'met') +
          '">' +
          (missing ? '★ ' : '✓ ') +
          describe(request) +
          '</div>'
        )
      })
      .join('') || 'Any design'
  const list: [string, boolean][] = [
    ['Paper ' + Math.floor(quality.coverage * 100) + '%', quality.coverage >= config.requiredCoverage],
    ['Secure', !!wrap.strips.length && !quality.loose.length],
    ['Ribbon', !!wrap.loops.length],
    ['Name card', !!card],
  ]
  el('check').innerHTML = list
    .map(
      ([s, done]) =>
        '<div class="' + (done ? 'done' : '') + '"><b>' + (done ? '✓' : '') + '</b>' + s + '</div>',
    )
    .join('')
  el('send').classList.toggle('ready', !issues(quality).length && !pending())
  stage.markers.clear()
  if ((tool === 'Tape' || repair) && !pending()) stage.showMarks(wrap, repair)
  stage.markers.visible = round.phase !== 'delivery'
}
function select(t: Tool) {
  setViewMode(0)
  if (loose && !held && t !== 'Scissors' && t !== loose.kind)
    return toast('Cut the material first or cancel to discard')
  const takeRibbon = t === 'Hands' && cutStock?.stock.kind === 'Ribbon'
  if (cutStock && t !== 'Scissors' && t !== 'Hands') {
    const canPatch = t === 'Paper' && wrap.sheets.length
    if (t !== cutStock.stock.kind || (t === 'Paper' && !canPatch))
      return toast('Select Hands or cancel to discard')
  }
  cancel()
  stage.clearCardHover()
  placing = t === 'Card' && !!written
  held = undefined
  if (t !== 'Hands' || piece?.kind !== 'Ribbon') piece = undefined
  if (cutStock && (t === cutStock.stock.kind || takeRibbon)) {
    const { stock, profile } = cutStock
    piece = {
      kind: stock.kind,
      index: stock.index,
      ratio: profile.reduce((a, b) => a + b, 0) / profile.length / stock.unit,
    }
    cutStock = undefined
  }
  tool = t
  const picker = t === 'Paper' || t === 'Ribbon'
  el('rack').hidden = !!loose || !!piece || (!picker && t !== 'Card')
  if (picker) rack(t, chooseRoll)
  if (t === 'Card')
    cardList((index) => {
      if (!canPlay()) return
      setViewMode(0)
      keys.clear()
      writeCard(index, round.recipient, written, (newCard) => {
        written = newCard
        placing = true
        stage.hoverCard(pointer, written.art, wrap.gift)
        update(false)
      })
    })
  const request = round.requests.find((item) => item.kind === t)
  if (request) el('rack').querySelectorAll('button')[request.index]?.classList.add('wanted')
  for (const name of tools) el(name).classList.toggle('selected', t === name)
  canvas.style.cursor = t === 'Hands' ? 'grab' : t === 'Scissors' ? 'none' : 'crosshair'
  worktop.clear()
  if (loose) {
    worktop.draw(loose)
    if (snips) worktop.showCuts(snips)
  }
  if (cutStock) worktop.draw(cutStock.stock, cutStock.profile)
  if (piece) worktop.piece(piece, pointer)
  if (t === 'Scissors') worktop.moveScissors(pointer, false)
  else worktop.hideScissors()
  if (t === 'Tape') worktop.dispenser(pointer)
  if (placing && written) stage.hoverCard(pointer, written.art, wrap.gift)
  update(false)
}
function clean() {
  cancel()
  giftAngle = 0
  adjusting = undefined
  alignmentChanged = false
  resetStock()
  for (const s of wrap.sheets) s.geometry.dispose()
  wrap = new Wrap(round.gift, round.requests)
  card = undefined
  written = attached = undefined
  repair = false
  stage.load(round.gift)
  quality = wrap.inspect()
  select('Paper')
}
function nextGift() {
  clean()
  el('number').textContent = round.delivered + ' DELIVERED'
  el('gift').textContent = round.gift.name
  el('recipient').textContent = 'For ' + round.recipient
  el('score').innerHTML = icon('star') + round.total
  clock()
}
function start(mode: Mode) {
  toast('')
  round = new Round(mode)
  round.phase = 'playing'
  music.currentTime = 0
  playMusic()
  el('home').hidden = true
  el('hud').hidden = false
  el('pause').hidden = false
  el('scores').hidden = true
  lastTime = performance.now()
  nextGift()
}
function results() {
  cancel()
  worktop.hideScissors()
  stage.clearCardHover()
  worktop.clear()
  toast('')
  el('hud').hidden = true
  el('pause').hidden = true
  modal(
    'Time’s up!',
    '<strong>' + deliveryCount() + '</strong><p>' + round.total + ' points</p>',
    'Play again',
    () => start(round.mode),
    ['Change mode', home],
  )
  if (highscoresEnabled && round.mode !== 'sandbox')
    addResults(round.mode, round.total, round.delivered)
}
function deliveryCount() {
  return round.delivered + (round.delivered === 1 ? ' present delivered' : ' presents delivered')
}
function home() {
  music.pause()
  round = new Round()
  clean()
  el('home').hidden = false
  el('hud').hidden = true
  el('pause').hidden = true
  el('scores').hidden = !highscoresEnabled
}
function pause(help = false, reset = false) {
  if (!el('modal').hidden || round.phase === 'results') return
  cancel()
  keys.clear()
  beforePause = round.phase
  round.phase = 'paused'
  music.pause()
  const resume = () => {
    round.phase = beforePause
    playMusic()
    lastTime = performance.now()
  }
  if (reset)
    modal(
      'Rewrap this gift?',
      '<p>Remove all paper and decorations from this gift. You keep your previous deliveries.</p>',
      'Keep wrapping',
      resume,
      [
        'Discard wrapping',
        () => {
          resume()
          clean()
        },
      ],
    )
  else if (help) modal('How to play', tips, beforePause === 'start' ? 'Got it' : 'Resume', resume)
  else
    modal(
      round.mode === 'sandbox' ? 'Sandbox paused' : 'Survival paused',
      '<p>' + deliveryCount() + ' · ' + round.total + ' points</p>',
      'Resume',
      resume,
      ['End shift & change mode', home],
    )
}
el('sandbox').onclick = () => start('sandbox')
el('easy').onclick = () => start('easy')
el('extreme').onclick = () => start('extreme')
el('pause').onclick = () => pause()
el('scores').hidden = !highscoresEnabled
el('scores').onclick = showHighscores
el('help').onclick = () => pause(true)
el('reset').onclick = () => {
  if (canPlay()) pause(false, true)
}
for (const t of tools)
  el(t).onclick = () => {
    if (canPlay()) select(t)
  }
el('send').onclick = () => {
  if (!canPlay()) return
  if (pending()) return toast('Finish with the roll or cancel to put it away')
  cancel()
  stage.clearCardHover()
  worktop.clear()
  placing = false
  round.phase = 'checking'
  checking = 0
  keys.clear()
  baseRotation.copy(stage.root.quaternion)
  update()
}
function check(dt: number) {
  checking += dt
  if (round.phase === 'checking') {
    stage.root.quaternion.copy(baseRotation)
    stage.root.rotateZ(Math.sin(checking * 36) * 0.055)
    if (checking < 0.53) return
    stage.root.quaternion.copy(baseRotation)
    const problems = issues(quality)
    if (problems.length) {
      round.phase = 'playing'
      repair = true
      if (quality.loose.length) {
        adjusting = undefined
        wrap.open()
        decorate()
      }
      update()
      const current = issues(quality)
      toast(current[0] ?? problems[0])
      select(
        quality.coverage < config.requiredCoverage
          ? wrap.sheets.length
            ? 'Hands'
            : 'Paper'
          : quality.loose.length
            ? 'Tape'
            : !wrap.loops.length
              ? 'Ribbon'
              : (round.requests.find((item) => wrap.problem(item))?.kind ?? 'Card'),
      )
    } else {
      toast('+' + score(quality) + ' points! Handwriting ' + Math.round(quality.writing * 100) + '%')
      round.phase = 'delivery'
      checking = 0
      update(false)
    }
  } else if (round.phase === 'delivery') {
    stage.fly(clamp(checking / 0.78))
    if (checking >= 0.78) {
      round.deliver(quality)
      nextGift()
    }
  }
}

function cancel() {
  pendingTouch = undefined
  viewDrag = undefined
  stage.clearPreview()
  if (tool === 'Hands') canvas.style.cursor = 'grab'
  if (tool === 'Scissors') worktop.moveScissors(pointer, false)
  if (drag?.movingGift) stage.root.rotation.set(0, -0.22, 0)
  if (held) loose = undefined
  stage.dirty = true
  if (drag) restoreFold(drag)
  drag = undefined
}
function restoreFold(d: Drag) {
  if (d.snapshot && d.sheet) {
    d.sheet.restore(d.snapshot)
    decorate()
    stage.dirty = true
  }
}
function previewRibbon(d: Drag) {
  if (!piece || piece.kind !== 'Ribbon') return
  const delta = d.end.clone().sub(d.start)
  if (delta.length() < 25 || distanceToPath(d, center()) > innerHeight * 0.16) {
    stage.clearPreview()
    return
  }
  const axis = new V(delta.y, delta.x, 0)
    .normalize()
    .applyQuaternion(stage.camera.quaternion)
    .applyQuaternion(stage.root.quaternion.clone().invert())
  const available = ribbonSize(wrap.gift) * piece.ratio
  const color = ribbonColor(piece.index)
  const index = wrap.loops.length && Math.abs(wrap.loops[0].dot(axis)) < 0.88 ? 1 : 0
  const required = stage.previewLoop(wrap, index, axis, color, available)
  worktop.clear()
  const fits = available >= required
  el('guide').textContent = fits
    ? 'Release to fasten the ribbon'
    : 'Too short  ·  Try a narrower loop or cut more ribbon'
  return { axis, index, color, fits }
}
function tapePosition(d: Drag) {
  const mark = quality.loose.find((p) => distanceToPath(d, stage.project(p)) < 24)
  const point = mark ?? d.origin ?? stage.pointer(d.end.x, d.end.y)?.point
  if (!point) return
  const vec = stage.onPlane(d.end.x, d.end.y, point).sub(stage.onPlane(d.start.x, d.start.y, point))
  if (vec.lengthSq() < 0.00001)
    vec.copy(stage.onPlane(d.end.x + 10, d.end.y, point)).sub(stage.onPlane(d.end.x, d.end.y, point))
  vec.clampLength(0.25, 1.35)
  const fraction = mark
    ? clamp(
        stage.project(mark).sub(d.start).dot(d.end.clone().sub(d.start)) /
          Math.max(1, d.end.distanceToSquared(d.start)),
      )
    : 0
  return {
    start: point.clone().addScaledVector(vec, -fraction),
    end: point.clone().addScaledVector(vec, 1 - fraction),
  }
}
function trace(d: Drag) {
  if (held) {
    const start = d.benchStart ?? worktop.point(d.start, true)
    loose = measure(held, start, worktop.point(d.end, true), worktop.unit)
    if (held.kind === 'Paper') loose.width = paperWidth()
    worktop.draw(loose)
  } else if (tool === 'Scissors') {
    worktop.moveScissors(d.end, true)
  } else if (piece) {
    worktop.piece(piece, d.end)
    previewRibbon(d)
  } else if (tool === 'Tape') {
    const strip = tapePosition(d)
    if (strip) stage.showTape(strip.start, strip.end)
    worktop.dispenser(d.end, d.start)
  } else if (placing && written) stage.hoverCard(d.end, written.art, wrap.gift)
}
function releaseTool() {
  if (drag?.movingGift) cancel()
  else if (pending()) {
    const kind = loose?.kind ?? held?.kind ?? piece?.kind ?? cutStock!.stock.kind
    resetStock()
    select(kind)
  } else if (drag) cancel()
  else select('Hands')
}
function turnGift(delta: number) {
  giftAngle += delta
  if (drag?.movingGift) moveGift(drag.end)
  else {
    if (adjusting) {
      adjusting.alignGift(giftAngle, giftOffset.x, giftOffset.y)
      alignmentChanged = true
    }
    stage.root.rotateY(delta)
    stage.dirty = true
  }
}
// Before the first fold the gift only turns on its sheet.
const turnsFlat = () => (!pending() && !drag && adjusting) || cutStock?.stock.kind === 'Paper'
function twistGift(angle: number) {
  if (turnsFlat()) turnGift(-angle)
  else {
    stage.root.rotateOnWorldAxis(stage.camera.getWorldDirection(new V()), angle)
    stage.dirty = true
  }
}
function moveView(p: P) {
  if (!viewDrag) return
  const d = viewDrag
  if (!d.moved && p.distanceTo(d.start) < 4) return
  d.moved = true
  const delta = p.clone().sub(d.last)
  const flat = !pending() && !drag && adjusting
  if (d.button === 2) {
    if (turnsFlat()) turnGift(-delta.x * 0.012)
    else {
      stage.root.rotateOnWorldAxis(new V(1, 0, 0), delta.y * 0.012)
      stage.root.rotateOnWorldAxis(new V(0, 1, 0), delta.x * 0.012)
      stage.dirty = true
    }
  } else if (flat) {
    const from = stage.sheetPoint(d.last, -wrap.gift.half.y - 0.09),
      to = stage.sheetPoint(p, -wrap.gift.half.y - 0.09)
    if (from && to) {
      const step = to.sub(from).applyAxisAngle(new V(0, 1, 0), giftAngle)
      const next = giftOffset.clone().add(new P(step.x, step.z))
      const sheet = flat
      if (sheet.contains(next.x, next.y)) {
        giftOffset.copy(next)
        sheet.alignGift(giftAngle, next.x, next.y)
        stage.moveView(delta.x, delta.y)
        alignmentChanged = true
      }
    }
  } else if (!cutStock && !loose && !held) stage.moveView(delta.x, delta.y)
  d.last = p
}
function down(e: PointerEvent) {
  if (!canPlay() || drag || viewDrag) return
  const a = new P(e.clientX, e.clientY)
  if (viewMode && e.button === 0) {
    viewDrag = { button: viewMode, start: a, last: a, moved: false }
    if (e.pointerType !== 'touch') canvas.setPointerCapture(e.pointerId)
    return
  }
  if (e.button === 1 || e.button === 2) {
    e.preventDefault()
    if (e.button !== 1 || !cutStock || tool !== 'Hands') {
      viewDrag = { button: e.button, start: a, last: a, moved: false }
      if (e.pointerType !== 'touch') canvas.setPointerCapture(e.pointerId)
      return
    }
  } else if (e.button !== 0) return
  let hit = stage.pointer(a.x, a.y)
  if (cutStock && tool === 'Hands') {
    if (!hit) return toast('Grab the gift first')
    toast('')
    drag = { start: a, end: a, path: [a], movingGift: true }
    if (e.pointerType !== 'touch') canvas.setPointerCapture(e.pointerId)
    canvas.style.cursor = 'grabbing'
    return
  }
  if (tool === 'Scissors') {
    worktop.moveScissors(a, true)
    if (snips && e.pointerType !== 'touch') worktop.snip(snips, a)
  } else if (loose && !held) {
    if (snips?.segments.length) return toast('Finish the cut or cancel to discard')
    const saved = loose
    held = { kind: saved.kind, index: saved.index }
    drag = { start: a, benchStart: saved.start, end: a, path: [a] }
    update(false)
    if (e.pointerType !== 'touch') canvas.setPointerCapture(e.pointerId)
    return
  } else if ((tool === 'Paper' || tool === 'Ribbon') && !held && !piece) {
    return toast('Choose a roll first')
  }
  if (tool !== 'Scissors' && tool !== 'Paper' && !wrap.sheets.length) {
    select('Paper')
    return toast('Start with a paper roll')
  }
  const d: Drag = {
    start: a,
    end: a,
    path: [a],
    origin: hit?.point,
    sheet: hit?.sheet,
  }
  if (action() === 'Hands') {
    if (!hit) {
      // Narrow folded edges can project to less than a pixel.
      for (const radius of [5, 12, 23]) {
        for (let i = 0; i < 8; i++) {
          const nearby = stage.pointer(
            a.x + radius * Math.cos(i * 0.7854),
            a.y + radius * Math.sin(i * 0.7854),
          )
          if (nearby?.sheet) {
            hit = nearby
            break
          }
        }
        if (hit) break
      }
    }
    if (!hit?.sheet || !hit.face) return toast('Grab a corner or side of the paper')
    const s = hit.sheet,
      point = hit.point
    d.sheet = s
    d.index = [hit.face.a, hit.face.b, hit.face.c].sort(
      (a, b) => s.nodes[a].p.distanceTo(point) - s.nodes[b].p.distanceTo(point),
    )[0]
    // Snap to the rim of the picked layer, even where two flaps overlap.
    const picked = s.nodes[d.index]
    let best = 15
    for (const edge of s.edges) {
      if (edge.p.distanceTo(point) > 0.4 || edge.flat.distanceTo(picked.flat) > 0.5) continue
      const distance = stage.project(edge.p).distanceTo(a)
      if (distance < best) {
        d.index = s.nodes.indexOf(edge)
        best = distance
      }
    }
    d.snapshot = s.snapshot()
    d.line = s.foldLine(d.index)
    if (!d.line && s.nodes[d.index].fold > 0) {
      d.flapNormal = hit.face.normal.clone()
      d.refoldDirection = s.refoldDirection(d.index, d.flapNormal)
    } else if (!d.line && s.hasCrease) {
      return toast('Grab an edge, corner or folded flap')
    }
    if (d.flapNormal && !d.line) el('guide').textContent = 'Drag the flap to make another crease'
    else if (d.line?.overhang) el('guide').textContent = 'Pull down or toward the gift to tuck the overhang'
    else if (d.line)
      el('guide').textContent = d.line.corner
        ? '45° corner fold  ·  Pull toward the gift'
        : 'Straight edge fold  ·  Pull toward the gift'
    canvas.style.cursor = 'grabbing'
  }
  drag = d
  if (e.pointerType !== 'touch') canvas.setPointerCapture(e.pointerId)
  if (tool === 'Tape') trace(d)
}
function pull(d: Drag) {
  if (!d.sheet || d.index === undefined || !d.snapshot) return
  if (d.start.distanceTo(d.end) < 2) {
    d.progress = 0
    restoreFold(d)
    return
  }
  stage.dirty = true
  const start = d.snapshot[d.index].p
  // Measure progress along the inward direction. Crossing the center must
  // not suddenly turn a tuck into a reflection of the entire flap.
  const inward = center().sub(d.start),
    motion = d.end.clone().sub(d.start)
  const radius = inward.length()
  const toward = motion.dot(inward.normalize())
  const amount = clamp(toward / Math.max(32, radius * 0.92))
  const inwardPull = toward > motion.length() * 0.55
  d.progress = undefined
  if (d.line) {
    d.progress = amount
    if (d.line.overhang) {
      const down = stage.project(start.clone().setY(-wrap.gift.half.y)).sub(stage.project(start))
      const travel = Math.max(32, down.length())
      d.progress = clamp(Math.max(toward, motion.dot(down.normalize())) / travel)
    }
    if (!d.progress) return restoreFold(d)
    d.sheet.foldAlong(d.line, d.progress, d.snapshot)
  } else if (d.flapNormal) {
    // Follow the picked face, including upright flaps. Use the screen plane
    // when the face is nearly edge-on to avoid amplifying tiny movements.
    const delta = stage.onPlane(d.end.x, d.end.y, start).sub(stage.onPlane(d.start.x, d.start.y, start))
    const view = stage.camera
      .getWorldDirection(new V())
      .applyQuaternion(stage.root.quaternion.clone().invert())
    const facing = view.dot(d.flapNormal)
    if (Math.abs(facing) > 0.35) delta.addScaledVector(view, -delta.dot(d.flapNormal) / facing)
    if (d.refoldDirection) {
      delta.projectOnVector(d.refoldDirection)
      if (delta.length() < 0.025) {
        d.progress = 0
        return restoreFold(d)
      }
    }
    d.sheet.foldAt(d.index, start.clone().add(delta), d.snapshot, d.flapNormal)
  } else if (inwardPull) {
    const target = stage.onPlane(d.end.x, d.end.y, start)
    const hit = stage.ray.intersectObjects(stage.item.children, false)[0]
    if (hit) target.copy(stage.root.worldToLocal(hit.point))
    d.sheet.tug(d.index, target, amount, d.snapshot)
  } else {
    const target = stage.sheetPoint(d.end, start.y) ?? stage.onPlane(d.end.x, d.end.y, start)
    d.sheet.foldAt(d.index, target, d.snapshot)
  }
  wrap.relax(4)
  decorate()
}
function move(e: PointerEvent) {
  if (!canPlay()) return
  if (viewDrag) return moveView(new P(e.clientX, e.clientY))
  if (!drag) {
    const p = new P(e.clientX, e.clientY)
    if (tool === 'Scissors') worktop.moveScissors(p, false)
    else if (held) worktop.hold(held, p, held.kind === 'Paper' ? paperWidth() : undefined)
    else if (piece) worktop.piece(piece, p)
    else if (tool === 'Tape') worktop.dispenser(p)
    else if (placing && written) stage.hoverCard(p, written.art, wrap.gift)
    return
  }
  drag.end = new P(e.clientX, e.clientY)
  if (tool === 'Scissors' && snips && e.pointerType === 'touch') {
    // Sample the blade path at finger-scale intervals, including the final tip.
    const last = drag.path.at(-1)!
    worktop.moveScissors(drag.end, true)
    if (last.distanceTo(drag.end) >= 10 || e.type === 'pointerup') {
      snips.advance(worktop.point(last), worktop.point(drag.end))
      worktop.showCuts(snips)
      drag.path.push(drag.end)
    }
    return
  }
  drag.path.push(drag.end)
  if (drag.movingGift) moveGift(drag.end)
  else if (action() === 'Hands') pull(drag)
  else trace(drag)
}
function distanceToPath(d: Drag, p: P) {
  let dist = Infinity
  for (let i = 1; i < d.path.length; i++) {
    const a = d.path[i - 1],
      line = d.path[i].clone().sub(a)
    const t = clamp(p.clone().sub(a).dot(line) / (line.lengthSq() || 1))
    dist = Math.min(dist, p.distanceTo(line.multiplyScalar(t).add(a)))
  }
  return dist
}
function finish(d: Drag) {
  const a = d.start,
    b = d.end,
    len = a.distanceTo(b),
    hit = stage.pointer(b.x, b.y)
  if (d.movingGift) {
    canvas.style.cursor = 'grab'
    dropGift(b)
  } else if (held) {
    if (!loose || loose.start.distanceTo(loose.end) < 0.2) {
      loose = undefined
      worktop.hold(
        held,
        new P(Math.max(b.x, el('rack').getBoundingClientRect().right + 62), b.y),
        held.kind === 'Paper' ? paperWidth() : undefined,
      )
      if (len > 10) toast('Pull farther to unroll the material')
      return
    }
    held = undefined
    snips = new CutTrace(loose)
    el('rack').hidden = true
  } else if (tool === 'Scissors') {
    worktop.moveScissors(b, false)
    if (loose) cut()
  } else if (tool === 'Paper') {
    if (!piece || !hit) return toast('Place the patch on the gift')
    attachPaper(piece, hit.point)
  } else if (action() === 'Hands') {
    canvas.style.cursor = 'grab'
    if (len < 2 || d.progress === 0) return
    adjusting = undefined
    wrap.relax()
    d.sheet!.crease(d.progress === undefined ? undefined : d.line, d.progress)
    decorate()
  } else if (tool === 'Tape') {
    stage.clearPreview()
    worktop.clear()
    if (len < 8) {
      const strip = wrap.strips.find((s) => stage.project(s.a.clone().lerp(s.b, 0.5)).distanceTo(a) < 26)
      if (strip) {
        wrap.strips.splice(wrap.strips.indexOf(strip), 1)
        decorate()
        return
      }
    }
    const pos = tapePosition(d)
    if (!pos || len < 8) return toast('Drag across a gold dot')
    const { start, end } = pos
    if (!wrap.tape(start, end)) return toast('No overlap here. Fold the paper closer or add a patch.')
    adjusting = undefined
    decorate()
  } else if (action() === 'Ribbon') {
    const preview = previewRibbon(d)
    stage.clearPreview()
    if (!preview || !d.path.some((p) => stage.pointer(p.x, p.y)?.sheet))
      return toast('Drag across the center of the wrapped gift')
    if (!preview.fits) return toast('Ribbon too short. Try another angle or pick a new roll.')
    const { axis, color, index } = preview
    adjusting = undefined
    // Replace a parallel band without losing the crossing band.
    wrap.loops[index] = axis
    wrap.loopColors[index] = color
    wrap.bow = wrap.loops.length === 2
    stage.decorate(wrap, true)
    select(wrap.bow ? 'Card' : 'Ribbon')
  } else {
    if (!written) return toast('Pick a card and write the name first')
    if (!placing) {
      placing = true
      stage.hoverCard(b, written.art, wrap.gift)
      return
    }
    const picked = stage.hoverCard(b, written.art, wrap.gift)
    if (!picked) return toast('Place the card on wrapping paper')
    stage.attachCard()
    adjusting = undefined
    placing = false
    attached = written
    wrap.cardDesign = attached.design
    wrap.writing = attached.writing
    card = picked.clone()
    const n = card.clone().normalize()
    wrap.card = clamp(0.4 + 0.6 * Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)) ** 4)
  }
}
function midpoint() {
  const [a, b] = fingers.values()
  return a.clone().lerp(b, 0.5)
}
function fingerAngle() {
  const [a, b] = fingers.values()
  return Math.atan2(b.y - a.y, b.x - a.x)
}
// Runs once per frame so both fingers' events are in before their motion is compared.
function rotateWithFingers() {
  if (!gesture || !viewDrag || fingers.size !== 2 || !canPlay()) return
  const [a, b] = fingers.values()
  if (!gesture.mode) {
    const [from, to] = gesture.from
    const moveA = a.clone().sub(from),
      moveB = b.clone().sub(to)
    if (Math.max(moveA.length(), moveB.length()) < 8) return
    // A pivot around a resting finger counts as a twist. Parallel fingers drag.
    const across = Math.abs(moveB.clone().sub(moveA).cross(to.clone().sub(from).normalize()))
    gesture.mode = across > moveA.add(moveB).length() * 0.7 ? 'twist' : 'drag'
  }
  if (gesture.mode === 'drag') return moveView(midpoint())
  const angle = fingerAngle()
  const turn = angle - gesture.angle
  gesture.angle = angle
  // Take the short way around when the angle wraps at half a turn.
  if (turn) twistGift(Math.atan2(Math.sin(turn), Math.cos(turn)))
}
canvas.onpointerdown = (e) => {
  if (e.pointerType !== 'touch') return down(e)
  if (!canPlay()) return
  canvas.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, new P(e.clientX, e.clientY))
  if (fingers.size === 1) {
    // Let a second finger land before the selected tool changes the bench.
    pendingTouch = e
  } else if (fingers.size === 2) {
    cancel()
    rotating = true
    const start = midpoint()
    viewDrag = { button: 2, start, last: start, moved: false }
    const [a, b] = fingers.values()
    gesture = { from: [a.clone(), b.clone()], angle: fingerAngle() }
    update(false)
  }
}
function beginSingleTouch() {
  const first = pendingTouch
  pendingTouch = undefined
  if (first) down(first)
}
canvas.onpointermove = (e) => {
  if (e.pointerType === 'touch') {
    const point = fingers.get(e.pointerId)
    if (!point) return
    point.set(e.clientX, e.clientY)
    if (rotating) return
    if (pendingTouch && Math.hypot(point.x - pendingTouch.clientX, point.y - pendingTouch.clientY) < 5) return
    beginSingleTouch()
  }
  move(e)
}
function endRotation(e: PointerEvent) {
  if (e.pointerType !== 'touch') return false
  // Apply motion that arrived since the last frame before the finger leaves.
  rotateWithFingers()
  if (!fingers.delete(e.pointerId)) return true
  if (!rotating) return false
  // The remaining finger must lift before it can start a new tool action.
  viewDrag = undefined
  gesture = undefined
  rotating = fingers.size > 0
  return true
}
canvas.onpointerup = (e) => {
  if (endRotation(e)) return
  if (e.pointerType === 'touch') beginSingleTouch()
  if (viewDrag) {
    moveView(new P(e.clientX, e.clientY))
    const release = !viewMode && viewDrag.button === 2 && !viewDrag.moved
    viewDrag = undefined
    if (release) releaseTool()
    return
  }
  if (!drag || (e.button !== 0 && !drag.movingGift)) return
  move(e)
  const d = drag
  drag = undefined
  finish(d)
  update()
}
canvas.onpointercancel = (e) => {
  if (!endRotation(e)) cancel()
}
canvas.onauxclick = (e) => e.preventDefault()
canvas.oncontextmenu = (e) => e.preventDefault()
canvas.onwheel = (e) => {
  zoomBy(Math.exp(-e.deltaY * 0.001))
}
window.onresize = () => stage.resize()
window.onblur = () => {
  keys.clear()
  if (canPlay()) pause()
}
window.onkeydown = (e) => {
  if (e.repeat) return
  if (e.code === 'Escape') {
    if (!el('modal').hidden && document.getElementById('ink')) el('minor').click()
    else if (!el('modal').hidden && ['paused', 'start'].includes(round.phase)) el('confirm').click()
    else if (round.phase !== 'start') pause()
  } else if (canPlay()) {
    keys.add(e.code)
    if (tools[Number(e.key) - 1]) select(tools[Number(e.key) - 1])
  }
}
window.onkeyup = (e) => keys.delete(e.code)
function frame(now: number) {
  const elapsed = Math.max(0, (now - lastTime) / 1000),
    dt = Math.min(0.05, elapsed)
  lastTime = now
  if (round.phase !== 'results') {
    round.tick(elapsed, quality)
    if (round.remaining <= 0) results()
    else if (round.phase === 'playing') {
      rotateWithFingers()
      const x = Number(keys.has('KeyW')) - Number(keys.has('KeyS')),
        y = Number(keys.has('KeyD')) - Number(keys.has('KeyA'))
      const turn = Number(keys.has('KeyQ')) - Number(keys.has('KeyE'))
      if (tool === 'Hands' && cutStock?.stock.kind === 'Paper' && (turn || y)) {
        turnGift((turn || -y) * dt * 1.65)
      } else if (turn && tool === 'Hands' && adjusting && !drag && !pending()) {
        turnGift(turn * dt * 1.65)
      } else if (alignmentChanged && !viewDrag) {
        // Recompute coverage once after a turn, not on every animation frame.
        alignmentChanged = false
        update()
      }
      if ((x || y) && !cutStock) {
        stage.dirty = true
        stage.root.rotateOnWorldAxis(new V(1, 0, 0), -x * dt * 2.35)
        stage.root.rotateOnWorldAxis(new V(0, 1, 0), y * dt * 2.35)
        if (drag && action() === 'Hands') pull(drag)
        if (drag && piece?.kind === 'Ribbon') previewRibbon(drag)
      }
      if (stage.dirty && (!drag || held)) {
        const offset = adjusting
          ? new V(giftOffset.x, 0, giftOffset.y).applyAxisAngle(new V(0, 1, 0), -giftAngle)
          : undefined
        stage.scale(wrap, !!(held || loose || cutStock), offset)
      }
      if (stage.dirty && placing && written) stage.hoverCard(pointer, written.art, wrap.gift)
      if ((x || y) && drag && tool === 'Tape') trace(drag)
    } else if (round.phase === 'checking' || round.phase === 'delivery') {
      stage.dirty = true
      check(elapsed)
    }
    clock()
  }
  stage.render(now)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
