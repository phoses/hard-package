export const el = (id: string) => document.getElementById(id)!
const icons = {
  Paper:
    '<path fill="#50cfad" d="M5 10 29 4l7 22-24 8Z"/><path fill="#faebbe" d="M7 6q6-2 8 6l6 19-9 3L5 12q-1-5 2-6Z"/><circle fill="#e69f60" cx="16" cy="31" r="5"/><path stroke="#fff4cc" d="m22 13 3 8m-5-3 7-2"/>',
  Scissors:
    '<path fill="#e3edf4" d="m13 26 9-13L34 4l-3 9-15 16Z"/><path fill="#f3f5e6" d="M25 29 7 11 5 4l9 5 15 17Z"/><g fill="#fa5760"><circle cx="11" cy="30" r="7"/><circle cx="29" cy="30" r="7"/></g><g fill="#fff1d2"><circle cx="11" cy="30" r="3"/><circle cx="29" cy="30" r="3"/><circle cx="20" cy="20" r="2"/></g>',
  Hands:
    '<path fill="#ffd29a" d="m12 30-8-12q-1-6 4-4l4 4-2-11q2-5 6-1l2 9V5q3-6 6 0v10l2-8q5-4 6 1l-2 11 3-4q6-2 4 5l-7 12Z"/><path fill="#ef4453" d="M11 29h20v8H11z"/>',
  Tape: '<path fill="#f7bd4c" d="M5 19a14 14 0 0 1 28 0v6l5 8H18Z"/><circle cx="17" cy="20" r="14" fill="#ffefbc"/><circle fill="#ed995a" cx="17" cy="20" r="7"/><path d="M28 29h7"/>',
  Ribbon:
    '<path fill="#dc3747" d="m17 18-9 18 7-3 3 4 3-15 5 15 3-5 6 2-11-18Z"/><path fill="#ff6570" d="M19 15Q3-5 3 15q0 11 16 6Q38 27 37 13q-2-16-18 2Z"/><rect x="15" y="12" width="10" height="12" rx="4" fill="#ffb747"/>',
  Card: '<path fill="#fff4d6" d="M4 13 18 3l18 20-16 14L4 21Z"/><circle cx="12" cy="14" r="3" fill="#ff585b"/><path d="M12 14Q6 1 3 6t9 8"/><path stroke="#dd4354" d="m17 23 7-6m-3 10 7-6"/>',
  star: '<path fill="#ffcf4c" d="m20 1 6 12 13 2-10 10 2 13-11-6-12 6 3-14L1 15l13-2Z"/>',
  clock: '<circle cx="20" cy="22" r="16" fill="#fff3d4"/><path d="M20 11v11l7 4M15 2h10" stroke-width="4"/>',
}
export const tools = ['Paper', 'Scissors', 'Hands', 'Tape', 'Ribbon', 'Card'] as const
export type Tool = (typeof tools)[number]
export const icon = (name: keyof typeof icons) =>
  '<svg viewBox="0 0 40 40" stroke="#1b2837" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round" fill="none">' +
  icons[name] +
  '</svg>'
export function initUI() {
  el('tools').innerHTML = tools
    .map((name) => '<button id="' + name + '" class="tool">' + icon(name) + name + '</button>')
    .join('')
  let bulbs = '',
    wire = 'M -5 5'
  for (let i = 0; i < 24; i++) {
    const x = (i * 1000) / 23,
      y = 5 + 44 * Math.sin((i * Math.PI) / 11.5) ** 2
    const color = ['#ff5a59', '#ffda4b', '#4aebbd', '#ff964a', '#69d9ff'][i % 5]
    wire += ' L' + x + ' ' + y
    bulbs +=
      '<g transform="translate(' +
      x +
      ' ' +
      y +
      ') rotate(' +
      Math.cos(i * 2) * 18 +
      ')"><rect x="-4" y="-3" width="8" height="10" rx="2" fill="#141e2e"/><ellipse cy="14" rx="6" ry="9" fill="' +
      color +
      '" style="filter:drop-shadow(0 1px 5px ' +
      color +
      ')"/><ellipse cx="-2" cy="11" rx="1.5" ry="3" fill="#fff9cd"/></g>'
  }
  el('lights').innerHTML =
    '<svg viewBox="0 0 1000 80" preserveAspectRatio="none"><path fill="none" stroke="#151b29" stroke-width="4" d="' +
    wire +
    '"/>' +
    bulbs +
    '</svg>'
}
let timer = 0
export function toast(text: string) {
  el('toast').textContent = text
  el('toast').hidden = !text
  clearTimeout(timer)
  timer = window.setTimeout(() => (el('toast').hidden = true), 2400)
}
export function modal(
  title: string,
  body: string,
  label: string,
  confirm: () => void,
  minor?: [string, () => void],
) {
  el('modal').hidden = false
  el('dialog').innerHTML =
    '<h2>' +
    title +
    '</h2>' +
    body +
    '<button class="action" id="confirm">' +
    label +
    '</button>' +
    (minor ? '<button class="minor" id="minor">' + minor[0] + '</button>' : '')
  el('confirm').onclick = () => {
    el('modal').hidden = true
    confirm()
  }
  if (minor)
    el('minor').onclick = () => {
      el('modal').hidden = true
      minor[1]()
    }
}
export const tips = `<div class="tips">
<p><b>1 · Rolls</b> Check for a ★ request. Drag out paper and release. Select Scissors. On touchscreens, tap a roll then drag on the bench. Swipe across the full width with Scissors. With a mouse, place the open blades across an edge and click to snip. Release, advance the blades and repeat until the sheet separates.</p>
<p><b>2 · Hands</b> After each cut, drag the gift onto the new sheet or select Paper to patch a gap in an existing layer. Right drag to turn and middle drag to slide. Pull a side toward the gift for a straight fold or grab a corner for a 45° crease. Release, then drag the folded flap again to make another crease.</p>
<p><b>3 · Tape</b> Drag short strips across the gold dots. Click a strip to peel it off. Red spots show gaps after a failed check.</p>
<p><b>4 · Ribbon</b> Pull and cut ribbon like paper. Select Hands and drag the strip across the gift. Cross it with a second strip for a bow.</p>
<p><b>5 · Card</b> Pick a design and write the name. Move the card over the wrapping, then click to attach it. Pick Card again to reposition it.</p>
<p>Twist or drag with two fingers to turn the gift with any tool selected. For one-finger controls, tap Turn or Move, drag, then tap the same button again. Use − and + to zoom and Cancel to release a tool or discard material.</p>
<p>After the first fold, right drag rotates the whole package and middle drag moves it. Scroll to zoom, right-click to cancel and press Esc to pause. Keys 1–6 switch tools.</p></div>`
