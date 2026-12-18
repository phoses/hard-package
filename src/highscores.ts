/// <reference types="vite/client" />
import type { Mode } from './game'
import { el, modal } from './ui'

// The REST API covers one query and one write without bundling the Firebase SDK.
const project = import.meta.env.VITE_FIREBASE_PROJECT_ID
const origin = import.meta.env.VITE_FIRESTORE_ORIGIN || 'https://firestore.googleapis.com'
const root = 'projects/' + project + '/databases/(default)/documents'
export const highscoresEnabled = !!project

export type RankedMode = Exclude<Mode, 'sandbox'>
type Entry = { id: string; name: string; score: number; delivered: number }
const labels: Record<RankedMode, string> = { easy: 'Easy Survival', extreme: 'Extreme Survival' }

function post(path: string, body: unknown) {
  return fetch(origin + '/v1/' + root + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  })
}
async function topScores(mode: RankedMode): Promise<Entry[]> {
  const response = await post('/highscores/' + mode + ':runQuery', {
    structuredQuery: {
      from: [{ collectionId: 'scores' }],
      orderBy: [{ field: { fieldPath: 'score' }, direction: 'DESCENDING' }],
      limit: 10,
    },
  })
  if (!response.ok) throw new Error('Could not load highscores: ' + response.status)
  const rows: { document?: { name: string; fields: Record<string, any> } }[] = await response.json()
  return rows.flatMap(({ document }) =>
    document
      ? {
          id: document.name.split('/').pop()!,
          name: document.fields.name.stringValue,
          score: Number(document.fields.score.integerValue),
          delivered: Number(document.fields.delivered.integerValue),
        }
      : [],
  )
}
async function saveScore(mode: RankedMode, { id, name, score, delivered }: Entry) {
  const response = await post(':commit', {
    writes: [
      {
        update: {
          name: root + '/highscores/' + mode + '/scores/' + id,
          fields: {
            name: { stringValue: name },
            score: { integerValue: String(score) },
            delivered: { integerValue: String(delivered) },
          },
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: false },
      },
    ],
  })
  // A conflict means an earlier attempt was saved but its reply got lost.
  if (!response.ok && response.status !== 409)
    throw new Error('Could not save highscore: ' + response.status)
}

function board() {
  const root = document.createElement('div')
  root.className = 'board'
  let latest = 0
  const load = async (mode: RankedMode, own?: string) => {
    const request = ++latest
    root.textContent = 'Loading highscores…'
    try {
      const entries = await topScores(mode)
      if (request !== latest) return
      root.textContent = entries.length ? '' : 'No scores yet. Be the first!'
      const list = document.createElement('ol')
      for (const entry of entries) {
        const row = document.createElement('li')
        row.classList.toggle('own', entry.id === own)
        for (const text of [entry.name, entry.score.toLocaleString('en')]) {
          const cell = document.createElement('span')
          cell.textContent = text
          row.append(cell)
        }
        list.append(row)
      }
      if (entries.length) root.append(list)
      if (own && !entries.some((entry) => entry.id === own)) root.append('Score saved, outside the top 10.')
    } catch (error) {
      console.warn(error)
      if (request === latest) root.textContent = 'Highscores unavailable. Try again later.'
    }
  }
  return { root, load }
}

export function showHighscores() {
  modal('Highscores', '<div id="modes"></div>', 'Close', () => {})
  const { root, load } = board()
  const buttons = (Object.keys(labels) as RankedMode[]).map((mode) => {
    const button = document.createElement('button')
    button.textContent = labels[mode]
    button.onclick = () => {
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button))
      void load(mode)
    }
    return button
  })
  el('modes').append(...buttons)
  el('confirm').before(root)
  buttons[0].click()
}

const nameKey = 'hard-package-name'
function savedName() {
  try {
    return localStorage.getItem(nameKey) ?? ''
  } catch {
    return ''
  }
}

/** Adds the score form and the mode's top 10 to the open results dialog. */
export function addResults(mode: RankedMode, score: number, delivered: number) {
  const { root, load } = board()
  el('confirm').before(root)
  void load(mode)
  if (!delivered) return
  const form = document.createElement('form')
  form.id = 'saveScore'
  form.innerHTML =
    '<input id="player" aria-label="Your name" placeholder="Your name" maxlength="16" autocomplete="nickname" required /><button>Save score</button><div role="status"></div>'
  root.before(form)
  const input = form.querySelector('input')!,
    button = form.querySelector('button')!,
    status = form.querySelector('div')!
  input.value = savedName()
  // Retries reuse the id, so one shift can't be listed twice.
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  form.onsubmit = async (event) => {
    event.preventDefault()
    const name = input.value.trim()
    if (!name || button.disabled) return
    button.disabled = input.disabled = true
    status.textContent = 'Saving…'
    try {
      await saveScore(mode, { id, name, score, delivered })
    } catch (error) {
      console.warn(error)
      status.textContent = 'Could not save your score. Try again.'
      button.disabled = input.disabled = false
      return
    }
    try {
      localStorage.setItem(nameKey, name)
    } catch {
      // Storage can be blocked. The name is only a convenience.
    }
    form.remove()
    void load(mode, id)
  }
}
