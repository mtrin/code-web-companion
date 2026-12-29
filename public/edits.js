import { diffArrays, diffWordsWithSpace } from '/vendor/diff.js'

// Your edits to a reply, as Claude reads them: in git's word-diff style, [-its words-] and {+yours+}, each change shown
// in the sentence it sits in. The page draws a ```word-diff block with the words struck out and added.

const SENTENCE_END = /[.!?][)"'`*_]*(?=\s|$)/g
const SENTENCE_NEXT = /[.!?][)"'`*_]*(?=\s|$)/
const MARK = /\[-|\{\+/

const mark = (kind, text) => (text ? (kind === '-' ? `[-${text}-]` : `{+${text}+}`) : '')

// The sentence or sentences of a line that hold its marks, with … where the line goes on.
function crop(line) {
  const first = line.search(MARK)
  if (first < 0) return null
  const last = Math.max(line.lastIndexOf('-]'), line.lastIndexOf('+}')) + 2
  let start = 0
  for (const end of line.slice(0, first).matchAll(SENTENCE_END)) start = end.index + end[0].length
  while (line[start] === ' ') start++
  const after = line.slice(last).match(SENTENCE_NEXT)
  const end = after ? last + after.index + after[0].length : line.length
  return `${start > 0 ? '… ' : ''}${line.slice(start, end)}${end < line.length ? ' …' : ''}`
}

// The last sentence of a line before a change, or the first after it, to show where a whole new line goes.
function context(line, before) {
  const ends = [...line.matchAll(SENTENCE_END)].map((match) => match.index + match[0].length).filter((at) => at < line.length)
  if (!ends.length) return line
  return before ? `… ${line.slice(ends.at(-1)).trim()}` : `${line.slice(0, ends[0])} …`
}

const filled = (lines) => lines.filter((line) => line.trim())
const squeeze = (lines) => lines.join(' ').replace(/\s+/g, ' ').trim()

// Changes in spacing alone, such as a table cell's padding, mean nothing to Claude and are left out.
function changed(removed, added) {
  if (squeeze(removed) === squeeze(added)) return []
  if (!filled(removed).length || !filled(added).length) {
    const kind = filled(removed).length ? '-' : '+'
    return filled(kind === '-' ? removed : added).map((line) => mark(kind, line))
  }
  let text = ''
  for (const part of diffWordsWithSpace(removed.join('\n'), added.join('\n'))) {
    const kind = part.added ? '+' : part.removed ? '-' : ''
    if (kind && !part.value.trim()) text += kind === '+' ? part.value : ''
    else text += kind ? part.value.split('\n').map((piece) => mark(kind, piece)).join('\n') : part.value
  }
  return text.split('\n').map(crop).filter(Boolean)
}

// How much of a's text b keeps, from 0 to 1.
function kept(a, b) {
  const total = a.replace(/\s/g, '').length
  if (!total) return 0
  const same = diffWordsWithSpace(a, b)
    .filter((part) => !part.added && !part.removed)
    .reduce((sum, part) => sum + part.value.replace(/\s/g, '').length, 0)
  return same / total
}

// Where your edit of Claude's last lines stops and your own words after it begin (or, at the start, where your words
// stop and the edit begins): the lines that keep none of what Claude wrote are yours. Only when the rest is an edit,
// keeping at least half of Claude's text.
function splitWords(removed, added, atEnd) {
  const text = removed.join('\n')
  const part = (k) => (atEnd ? added.slice(0, k) : added.slice(added.length - k))
  const whole = kept(text, added.join('\n'))
  if (whole < 0.5) return null
  for (let k = 1; k < added.length; k++) {
    if (kept(text, part(k).join('\n')) < whole - 0.01) continue
    const words = atEnd ? added.slice(k) : added.slice(0, added.length - k)
    return { edit: part(k), words: words.join('\n\n') }
  }
  return null
}

function fenced(lines) {
  const ticks = Math.max(2, ...lines.flatMap((line) => (line.match(/`+/g) ?? []).map((run) => run.length)))
  const fence = '`'.repeat(ticks + 1)
  return `${fence}word-diff\n${lines.join('\n')}\n${fence}`
}

// Lines added before Claude's first kept line, or after its last, are your own words when they replace nothing.
export function editsOf(text, draft) {
  // Blank lines only separate Markdown blocks, so they are left out of the comparison.
  const ops = diffArrays(filled(text.split('\n')), filled(draft.split('\n'))).flatMap((part) =>
    part.value.map((line) => [part.added ? '+' : part.removed ? '-' : ' ', line]),
  )
  const firstKept = ops.findIndex(([kind]) => kind === ' ')
  const lastKept = ops.findLastIndex(([kind]) => kind === ' ')
  const words = (list) => list.map(([, line]) => line).join('\n\n')
  const lines = (list, sign) => list.filter(([kind]) => kind === sign).map(([, line]) => line)
  let lead = ''
  let trail = ''
  // The changes after Claude's last kept line: your words alone, or an edit of its last lines with your words after.
  const tailAt = lastKept + 1
  const tail = ops.slice(tailAt)
  if (tail.length && lastKept >= 0 && tail.every(([kind]) => kind === '+')) {
    trail = words(tail)
    ops.splice(tailAt)
  } else if (tail.some(([kind]) => kind === '-')) {
    const split = splitWords(lines(tail, '-'), lines(tail, '+'), true)
    if (split) {
      trail = split.words
      ops.splice(tailAt, tail.length, ...lines(tail, '-').map((line) => ['-', line]), ...split.edit.map((line) => ['+', line]))
    }
  }
  // The same before Claude's first kept line.
  const headEnd = firstKept < 0 ? ops.length : firstKept
  const head = ops.slice(0, headEnd)
  let first = 0
  if (head.length && firstKept > 0 && head.every(([kind]) => kind === '+')) {
    lead = words(head)
    first = headEnd
  } else if (firstKept > 0 && head.some(([kind]) => kind === '-')) {
    const split = splitWords(lines(head, '-'), lines(head, '+'), false)
    if (split) {
      lead = split.words
      ops.splice(0, head.length, ...lines(head, '-').map((line) => ['-', line]), ...split.edit.map((line) => ['+', line]))
    }
  }
  const last = ops.length
  const hunks = []
  for (let at = first; at < last; ) {
    if (ops[at][0] === ' ') {
      at++
      continue
    }
    const start = at
    while (at < last && ops[at][0] !== ' ') at++
    const run = ops.slice(start, at)
    const removed = run.filter(([kind]) => kind === '-').map(([, line]) => line)
    const added = run.filter(([kind]) => kind === '+').map(([, line]) => line)
    const lines = changed(removed, added)
    if (!lines.length) continue
    // A whole line added or removed gets the text around it, to show where it goes.
    if (!filled(removed).length || !filled(added).length) {
      const before = ops.slice(0, start).findLast(([kind, line]) => kind === ' ' && line.trim())
      const after = ops.slice(at).find(([kind, line]) => kind === ' ' && line.trim())
      if (before) lines.unshift(context(before[1], true))
      if (after) lines.push(context(after[1], false))
    }
    hunks.push(lines.join('\n'))
  }
  return { lead, block: hunks.length ? fenced(hunks.join('\n\n').split('\n')) : '', trail }
}
