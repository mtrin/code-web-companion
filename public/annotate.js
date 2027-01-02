import {
  Compartment,
  Decoration,
  EditorSelection,
  EditorState,
  EditorView,
  StateEffect,
  StateField,
  WidgetType,
  drawSelection,
  ensureSyntaxTree,
  history,
  historyKeymap,
  keymap,
  languages,
  markdown,
  markdownLanguage,
  showTooltip,
  standardKeymap,
  syntaxHighlighting,
  syntaxTree,
  tooltips,
} from '/vendor/codemirror.js'
import { heightIn, onlyIndex, textInView } from './align.js'
import { editsOf } from './edits.js'
import { MAC, hint } from './keys.js'
import { renderedMarkdown } from './preview.js'
import { HIGHLIGHT, createNoteEditor } from './prompt.js'

const COLORS = 5
const DRAG_PX = 4
const HOLD_MS = 400
const ARM_MS = 4000
const SETTLE_MS = 600
const PAGE_MIN = 240
const PAGE_GAP = 16
const STORE = 'code-web-companion:notes:'
const LOOK_STORE = 'code-web-companion:look'
const CODE = new Set(['FencedCode', 'CodeBlock', 'HTMLBlock'])
const HEADING = /^(ATX|Setext)Heading\d$/
const MARKERS = /^\s*(?:>\s*)*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?/
const FENCE = /^\s*(```|~~~)/
const STRAY_CLOSE = /^[*_~]+(?=\s)/
const STRAY_OPEN = /^[*_~]+(?=\s|$)/
const CLAUSE = /[,;:](?=\s)|\s[-–-]\s|\s(?:->|=>|<-)\s|\s?[→⇒←]\s?|[()]|\n/g
const EMPHASIS = ['**', '__', '~~', '*', '_']
const LITERAL = new Set(['InlineCode', 'Link', 'Image', 'Autolink', 'URL'])
const BLOCKS = new Set(['BulletList', 'OrderedList', 'Blockquote'])
const TABLE_ROWS = new Set(['TableRow', 'TableHeader'])
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })
const words = new Intl.Segmenter(undefined, { granularity: 'word' })

const DIFF_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 2.5v6M5 5.5h6M5 12.5h6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'

const CLEAR_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M9.5 2.5l4 4-6.5 6.5H4.5l-2-2zM6 6l4 4M7 13h6.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

const REMOVE_ICON =
  '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'

export const COLLAPSE_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M9.5 2.5v4h4M6.5 13.5v-4h-4M9.5 6.5l4.5-4.5M6.5 9.5L2 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'

const THEME = EditorView.theme(
  {
    '&': { color: '#a8a8a8', backgroundColor: 'transparent', fontSize: '13.5px' },
    '&.cm-focused': { outline: 'none' },
    '& > .cm-scroller': { fontFamily: 'var(--an-mono)', lineHeight: '1.7' },
    '& > .cm-scroller > .cm-content': { padding: '8px 0 16px', caretColor: '#9cc8f5' },
    '& > .cm-scroller > .cm-content > .cm-line': { padding: '0' },
    '.cm-cursor': { borderLeftColor: '#9cc8f5' },
    '& > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { background: '#2a3a4c' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { background: '#2f4f73' },
    '.cm-tooltip.note-pop': {
      width: '400px',
      maxWidth: 'calc(100vw - 24px)',
      padding: '8px',
      background: '#252a31',
      border: '1px solid #3b4757',
      borderRadius: '8px',
      boxShadow: '0 10px 28px rgb(0 0 0 / 50%)',
    },
  },
  { dark: true },
)

class Badge extends WidgetType {
  constructor(number, id, color) {
    super()
    this.number = number
    this.id = id
    this.color = color
  }

  eq(other) {
    return other.number === this.number && other.id === this.id && other.color === this.color
  }

  toDOM(view) {
    const badge = view.dom.ownerDocument.createElement('span')
    badge.className = `cm-badge ${this.color}`
    badge.dataset.note = this.id
    badge.title = 'Edit this note'
    badge.textContent = String(this.number)
    return badge
  }
}

function treeOf(state) {
  return ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state)
}

function trimmed(state, from, to) {
  const text = state.sliceDoc(from, to)
  const start = from + (text.length - text.trimStart().length)
  const end = to - (text.length - text.trimEnd().length)
  return start < end ? { from: start, to: end } : null
}

function lineUnit(state, pos) {
  const line = state.doc.lineAt(pos)
  return trimmed(state, line.from + line.text.match(MARKERS)[0].length, line.to)
}

function codeLevels(state, node, pos) {
  const line = state.doc.lineAt(pos)
  const body = node.getChild('CodeText') ?? node
  const block = trimmed(state, body.from, body.to)
  return FENCE.test(line.text) ? [block] : [trimmed(state, line.from, line.to), block]
}

// The part of a sentence between its commas, semicolons, colons, spaced dashes and hyphens, arrows, brackets and line
// breaks, or after a bold lead-in at the start of a line. Those inside inline code, links and URLs do not count.
function clauseUnit(state, sentence, pos) {
  if (!sentence) return null
  const tree = treeOf(state)
  const text = state.sliceDoc(sentence.from, sentence.to)
  const breaks = []
  for (const match of text.matchAll(CLAUSE)) {
    const at = sentence.from + match.index
    if (!literal(tree, at)) breaks.push([at, at + match[0].length])
  }
  tree.iterate({
    from: sentence.from,
    to: sentence.to,
    enter: (node) => {
      if (node.name === 'StrongEmphasis' && node.to < sentence.to && leads(state, node.from)) breaks.push([node.to, node.to])
    },
  })
  breaks.sort((a, b) => a[0] - b[0])
  let start = sentence.from
  let end = sentence.to
  for (const [from, to] of breaks) {
    if (to <= pos) start = Math.max(start, to)
    else if (from >= pos) {
      end = Math.min(end, from)
      break
    }
  }
  return balanced(state, start, end)
}

function leads(state, pos) {
  const line = state.doc.lineAt(pos)
  const before = state.sliceDoc(line.from, pos)
  return before.match(MARKERS)[0].length === before.length
}

function balanced(state, from, to) {
  let start = from
  let end = to
  for (const mark of EMPHASIS) {
    const text = state.sliceDoc(start, end)
    if ((text.split(mark).length - 1) % 2 === 0) continue
    if (text.startsWith(mark)) start += mark.length
    else if (text.endsWith(mark)) end -= mark.length
  }
  return trimmed(state, start, end)
}

function literal(tree, pos) {
  for (let node = tree.resolveInner(pos, 1); node; node = node.parent) if (LITERAL.has(node.name)) return true
  return false
}

function containers(state, node) {
  const units = []
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.name === 'ListItem') {
      const mark = parent.getChild('ListMark')
      units.push(trimmed(state, mark ? mark.to : parent.from, parent.to))
    } else if (BLOCKS.has(parent.name)) units.push(trimmed(state, parent.from, parent.to))
  }
  return units
}

function paragraphLevels(state, node, pos) {
  const sentence = sentenceUnit(state, node.from, node.to, pos)
  return [clauseUnit(state, sentence, pos), sentence, trimmed(state, node.from, node.to), ...containers(state, node)]
}

function nearestCell(row, pos) {
  let best = null
  let distance = Infinity
  for (let child = row.firstChild; child; child = child.nextSibling) {
    if (child.name !== 'TableCell') continue
    const away = pos < child.from ? child.from - pos : pos > child.to ? pos - child.to : 0
    if (away < distance) {
      best = child
      distance = away
    }
  }
  return best
}

function cellLevels(state, cell, pos) {
  const row = cell.parent ?? cell
  const table = row.parent ?? row
  const at = Math.min(Math.max(pos, cell.from), cell.to)
  const sentence = sentenceUnit(state, cell.from, cell.to, at)
  return [clauseUnit(state, sentence, at), sentence, trimmed(state, cell.from, cell.to), trimmed(state, row.from, row.to), trimmed(state, table.from, table.to)]
}

function rowOf(node) {
  if (TABLE_ROWS.has(node.name)) return node
  if (node.name === 'TableDelimiter' && TABLE_ROWS.has(node.parent?.name)) return node.parent
  return null
}

function headingUnit(state, node) {
  const line = state.doc.lineAt(node.from)
  const lead = line.text.match(/^\s*#*\s*/)[0].length
  return trimmed(state, line.from + lead, line.from + line.text.replace(/\s+#+\s*$/, '').length)
}

function sentenceUnit(state, from, to, pos) {
  const text = state.sliceDoc(from, to)
  if (!text) return null
  const segment = sentences.segment(text).containing(Math.max(0, Math.min(pos - from, text.length - 1)))
  if (!segment) return null
  const start = from + segment.index
  const end = start + segment.segment.length
  const lead = state.sliceDoc(start, end).match(STRAY_CLOSE)?.[0].length ?? 0
  const tail = state.sliceDoc(end, to).match(STRAY_OPEN)?.[0].length ?? 0
  return trimmed(state, start + lead, end + tail)
}

// The steps clicks go through at pos, smallest first: the clause, sentence and paragraph, then each list item, list
// and quote around it. A table cell goes clause, sentence, cell, row, table; code goes line, block. Holding the button
// selects the word instead.
function levelsAt(state, pos) {
  const tree = treeOf(state)
  for (const side of [1, -1]) {
    for (let node = tree.resolveInner(pos, side); node; node = node.parent) {
      if (CODE.has(node.name)) return codeLevels(state, node, pos)
      if (node.name === 'TableCell') return cellLevels(state, node, pos)
      const row = rowOf(node)
      const cell = row && nearestCell(row, pos)
      if (cell) return cellLevels(state, cell, pos)
      if (HEADING.test(node.name)) {
        const heading = headingUnit(state, node)
        return [clauseUnit(state, heading, pos), heading]
      }
      if (node.name === 'Paragraph') return paragraphLevels(state, node, pos)
      const first = node.name === 'ListItem' ? node.getChild('Paragraph') : null
      if (first) return paragraphLevels(state, first, Math.max(pos, first.from))
    }
  }
  return [lineUnit(state, pos)]
}

// Each step holds the one before it and is bigger; a step that is not, such as a clause that is the whole sentence, is
// left out.
function ladderAt(state, pos) {
  const steps = []
  for (const unit of levelsAt(state, pos)) {
    const last = steps.at(-1)
    if (!unit || (last && !(unit.from <= last.from && unit.to >= last.to && unit.to - unit.from > last.to - last.from))) continue
    steps.push(unit)
  }
  return steps
}

function wordAt(state, pos) {
  for (let node = treeOf(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name !== 'InlineCode') continue
    const marks = node.getChildren('CodeMark')
    if (marks.length === 2) return trimmed(state, marks[0].to, marks[1].from)
  }
  const line = state.doc.lineAt(pos)
  if (!line.length) return null
  const offset = Math.min(pos - line.from, line.length - 1)
  const segments = words.segment(line.text)
  const segment = [segments.containing(offset), segments.containing(Math.max(0, offset - 1))].find((item) => item?.isWordLike)
  return segment ? { from: line.from + segment.index, to: line.from + segment.index + segment.segment.length } : null
}

// A click on a step already selected moves to the next step, and after the last starts again at the first; any other
// click selects the first step.
function pickUnit(state, pos) {
  const steps = ladderAt(state, pos)
  const { from, to, empty } = state.selection.main
  const index = !empty && pos >= from && pos <= to ? steps.findIndex((unit) => unit.from === from && unit.to === to) : -1
  return steps[index < 0 ? 0 : (index + 1) % steps.length] ?? null
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']

export function ordinal(n) {
  return ORDINALS[n - 1] ?? `${n}th`
}

function wordsBetween(state, anchor, head) {
  const forward = head >= anchor
  const first = wordAt(state, anchor)
  const last = wordAt(state, head)
  const from = forward ? (first?.from ?? anchor) : (first?.to ?? anchor)
  const to = forward ? (last?.to ?? head) : (last?.from ?? head)
  return EditorSelection.single(from, to)
}

const clickRules = EditorView.mouseSelectionStyle.of((view, event) => {
  if (event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return null
  const start = view.posAtCoords({ x: event.clientX, y: event.clientY }, false)
  const unit = pickUnit(view.state, start)
  let dragged = false
  let released = false
  let held = null
  const timer = setTimeout(() => {
    if (dragged || released) return
    held = wordAt(view.state, start)
    if (held) view.dispatch({ selection: EditorSelection.single(held.from, held.to), userEvent: 'select.pointer' })
  }, HOLD_MS)
  view.dom.ownerDocument.addEventListener(
    'mouseup',
    () => {
      released = true
      clearTimeout(timer)
    },
    { once: true },
  )
  return {
    get(current) {
      dragged ||= Math.abs(current.clientX - event.clientX) + Math.abs(current.clientY - event.clientY) > DRAG_PX
      if (dragged) return wordsBetween(view.state, start, view.posAtCoords({ x: current.clientX, y: current.clientY }, false))
      if (held) return EditorSelection.single(held.from, held.to)
      return unit ? EditorSelection.single(unit.from, unit.to) : EditorSelection.single(start)
    },
    update: () => false,
  }
})

function element(tag, className, html) {
  const el = document.createElement(tag)
  el.className = className
  if (html) el.innerHTML = html
  return el
}

// Notes are kept per session, and in it per reply: the reply's text as it was when you noted it, the parts it was
// made of, and each note's range in that text. A reply is named by its first part, which stays the same as it grows.
function readStore(id) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE + id) ?? 'null')
    if (saved?.v === 2 && saved.replies && typeof saved.replies === 'object') return saved
    // Kept before notes on any reply: one record, for what was then the last reply.
    if (saved?.notes?.length && typeof saved.text === 'string' && saved.key) {
      return { v: 2, replies: { [saved.key.split(' ')[0]]: { key: saved.key, text: saved.text, ts: '', notes: saved.notes } } }
    }
  } catch {}
  return { v: 2, replies: {} }
}

function noteCount(store) {
  return Object.values(store.replies).reduce((sum, saved) => sum + (saved.notes?.length ?? 0), 0)
}

// Which time the quoted text appears between start and end, and how many times in all, when it appears more than once.
function repeats(text, note, start = 0, end = text.length) {
  const quoted = text.slice(note.from, note.to)
  const within = text.slice(start, end)
  let total = 0
  let before = 0
  for (let at = within.indexOf(quoted); at >= 0; at = within.indexOf(quoted, at + 1)) {
    total++
    if (start + at < note.from) before++
  }
  return total > 1 ? `the ${ordinal(before + 1)} of ${total} times` : ''
}

// The transcript record a note's quote comes from, from the entries the reply was made of when the note was saved.
function recordOf(saved, note) {
  const ids = saved.key ? saved.key.split(' ') : []
  const starts = saved.starts
  if (!Array.isArray(starts) || !ids.length || starts.length !== ids.length) return null
  let index = 0
  while (index + 1 < starts.length && starts[index + 1] <= note.from) index++
  return { id: ids[index].split(':')[0].slice(0, 8), start: starts[index], end: index + 1 < starts.length ? starts[index + 1] - 2 : saved.text.length }
}

// What Claude needs to find a quote that you can do without: its record for an older reply, and which copy of it you
// mean when it repeats.
function findNote(saved, note, number, older) {
  const record = older ? recordOf(saved, note) : null
  if (record) {
    const which = repeats(saved.text, note, record.start, record.end)
    return `[${number}] is in record ${record.id}${which ? `, ${which} in that record` : ''}.`
  }
  const which = repeats(saved.text, note)
  return which ? `[${number}] is ${which} in its reply.` : ''
}

function edited(saved) {
  return typeof saved?.draft === 'string' && saved.draft.trimEnd() !== saved.text.trimEnd()
}

function quoteItem(text, note, number) {
  const quote = text
    .slice(note.from, note.to)
    .replace(/\n+$/, '')
    .split('\n')
    .map((line) => `> ${line}`.trimEnd())
  quote[quote.length - 1] += ` [${number}]`
  return [quote.join('\n'), note.text.trim()].filter(Boolean).join('\n\n')
}

export function createAnnotator(host) {
  const panel = element(
    'section',
    'annotator',
    `<header class="an-bar">
      <span class="an-title">Last reply</span>
      <span class="an-status"></span>
      <button type="button" class="an-newer" data-act="newer" hidden></button>
      <span class="an-look an-mode" role="group" aria-label="What a click in the reply does">
        <button type="button" data-mode="annotate" title="Click to select text and take notes on it">Annotate</button>
        <button type="button" data-mode="edit" title="Type in the reply. Your changes go out as a diff">Edit</button>
      </span>
      <span class="an-edit-tools">
        <button type="button" class="an-icon" data-act="diff" aria-label="Diff" title="Diff on: your changes go out as a diff. Off: the page goes as it stands, as your message">${DIFF_ICON}</button>
        <button type="button" class="an-icon" data-act="clear" aria-label="Clear" title="Clear the page, to write a new message. Undo brings it back">${CLEAR_ICON}</button>
      </span>
      <span class="an-look" role="group" aria-label="How the reply is shown">
        <button type="button" data-look="rendered" title="Show the reply formatted. ${hint('Mod+M')} switches">Rendered</button>
        <button type="button" data-look="source" title="Show the reply as Markdown text. ${hint('Mod+M')} switches">Markdown</button>
      </span>
      <button type="button" data-act="copy" title="Copy your message and these notes as one Markdown message">Copy</button>
      <button type="button" class="an-icon" data-act="collapse" title="Back to reading. ${hint('Mod+G')}">${COLLAPSE_ICON}</button>
    </header>
    <div class="an-editor"></div>
    <ol class="an-notes" hidden></ol>`,
  )
  const pop = element(
    'div',
    'note-body',
    `<div class="note-editor"></div>
    <div class="pop-bar">
      <span class="pop-hint">${hint('Mod+Enter')} saves, Esc closes</span>
      <button type="button" data-act="remove">Remove</button>
      <button type="button" class="primary" data-act="save">Save</button>
    </div>`,
  )
  const part = (selector) => panel.querySelector(selector)
  const parts = {
    bar: part('.an-bar'),
    title: part('.an-title'),
    status: part('.an-status'),
    newer: part('.an-newer'),
    editor: part('.an-editor'),
    notes: part('.an-notes'),
  }
  const noteEditor = createNoteEditor(pop.querySelector('.note-editor'), { save: () => save(), cancel: () => cancel() })
  const diffButton = panel.querySelector('[data-act="diff"]')
  const removeButton = pop.querySelector('[data-act="remove"]')
  const saveButton = pop.querySelector('[data-act="save"]')

  let session = null
  let store = { v: 2, replies: {} }
  let replyId = ''
  let following = true
  let reply = null
  let base = 0
  let view = null
  let newer = null
  let message = null
  let armTimer = 0
  let pointer = null
  let previewFrame = 0
  let pressedLink = null
  let held = null
  let settling = false
  let rendered = localStorage.getItem(LOOK_STORE) !== 'source'
  let editing = false

  const look = new Compartment()
  const mode = new Compartment()
  // Annotate keeps the reply as Claude wrote it, and a click selects a clause; Edit lets you type in it.
  const modeFor = () => (editing ? [history(), keymap.of(historyKeymap)] : [EditorState.readOnly.of(true), clickRules])
  const formatted = renderedMarkdown({ tables: () => host.tables(), codes: () => host.codes(), breaks: () => host.breaks(reply?.starts ?? []) })
  const lookFor = () => (rendered ? formatted : syntaxHighlighting(HIGHLIGHT))
  const setNotes = StateEffect.define()
  const setTarget = StateEffect.define()
  const setPreview = StateEffect.define()

  // What the next click would select under the pointer, shown faintly before you click.
  const previewField = StateField.define({
    create: () => null,
    update(preview, tr) {
      for (const effect of tr.effects) if (effect.is(setPreview)) preview = effect.value
      return preview && tr.docChanged ? null : preview
    },
    provide: (field) =>
      EditorView.decorations.from(field, (preview) =>
        preview ? Decoration.set([Decoration.mark({ class: 'cm-next' }).range(preview.from, preview.to)]) : Decoration.none,
      ),
  })

  // Notes follow your edits: their ranges move with the text, and a note whose text is all deleted goes.
  const notesField = StateField.define({
    create: () => [],
    update(notes, tr) {
      if (tr.docChanged && notes.length) {
        notes = notes
          .map((note) => ({ ...note, from: tr.changes.mapPos(note.from, 1), to: tr.changes.mapPos(note.to, -1) }))
          .filter((note) => note.from < note.to)
      }
      for (const effect of tr.effects) if (effect.is(setNotes)) notes = effect.value
      return notes
    },
    provide: (field) => EditorView.decorations.from(field, noteMarks),
  })

  const targetField = StateField.define({
    create: () => null,
    update(target, tr) {
      if (target && tr.docChanged) target = null
      for (const effect of tr.effects) if (effect.is(setTarget)) target = effect.value
      return target
    },
    provide: (field) => [
      showTooltip.from(field, popTooltip),
      EditorView.decorations.from(field, (target) =>
        target ? Decoration.set([Decoration.mark({ class: 'cm-target' }).range(target.from, target.to)]) : Decoration.none,
      ),
    ],
  })

  const extensions = [
    markdown({ base: markdownLanguage, codeLanguages: languages }),
    EditorView.lineWrapping,
    drawSelection(),
    tooltips({ tooltipSpace: () => visibleArea() }),
    keymap.of([
      { key: 'Enter', run: () => aim() },
      { key: 'Escape', run: () => cancel() || collapse() },
      { key: 'Mod-Enter', run: () => (host.send(), true) },
      ...standardKeymap,
    ]),
    EditorView.domEventHandlers({
      dragstart(event) {
        event.preventDefault()
        return true
      },
      mousemove(event) {
        pointer = editing || event.buttons || event.target.closest('.cm-tooltip') ? null : { x: event.clientX, y: event.clientY }
        schedulePreview()
      },
      mouseleave() {
        pointer = null
        schedulePreview()
      },
    }),
    EditorView.updateListener.of(onUpdate),
    targetField,
    previewField,
    THEME,
  ]

  // Notes are numbered across every reply in the session, in the order the message sends them, so the badge you see
  // is the number Claude reads.
  function noteMarks(notes) {
    const ranges = []
    notes.forEach((note, index) => {
      const color = `c${(base + index) % COLORS}`
      ranges.push(Decoration.mark({ class: `cm-note ${color}` }).range(note.from, note.to))
      ranges.push(Decoration.widget({ widget: new Badge(base + index + 1, note.id, color), side: -1 }).range(note.to))
    })
    return Decoration.set(ranges, true)
  }

  function schedulePreview() {
    if (previewFrame) return
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0
      if (!view) return
      const pos = pointer ? view.posAtCoords(pointer) : null
      const unit = pos === null ? null : pickUnit(view.state, pos)
      const { from, to } = view.state.selection.main
      const next = unit && !(unit.from === from && unit.to === to) ? unit : null
      const shown = view.state.field(previewField)
      if (shown?.from === next?.from && shown?.to === next?.to) return
      view.dispatch({ effects: setPreview.of(next) })
    })
  }

  function popTooltip(target) {
    if (!target) return null
    return {
      pos: target.to,
      above: false,
      create: (editor) => {
        const dom = element('div', 'note-pop')
        dom.append(pop)
        const getCoords = (pos) =>
          editor.coordsAtPos(pos, -1) ?? editor.coordsAtPos(pos, 1) ?? editor.coordsAtPos(target.from, 1) ?? { left: 0, right: 0, top: -1e4, bottom: -1e4 }
        return { dom, offset: { x: 0, y: 6 }, resize: false, mount: () => noteEditor.focus(), getCoords }
      },
    }
  }

  function notes() {
    return view?.state.field(notesField) ?? []
  }

  function onUpdate(update) {
    if (update.heightChanged) settle()
    if (update.docChanged && reply) {
      reply.starts = reply.starts?.map((start) => update.changes.mapPos(start, 1))
      if (editing && !reply.text) host.setPrompt(update.state.doc.toString())
      message = null
      persist()
      paintStatus()
      host.changed()
    }
    if (update.startState.field(notesField) !== update.state.field(notesField)) {
      message = null
      persist()
      render()
      host.changed()
    }
    if (update.startState.field(targetField) !== update.state.field(targetField)) {
      if (message?.error) say(null)
      paintPop()
    }
    if (update.selectionSet) schedulePreview()
  }

  function writeStore() {
    try {
      if (Object.keys(store.replies).length) localStorage.setItem(STORE + session, JSON.stringify(store))
      else localStorage.removeItem(STORE + session)
    } catch {}
  }

  // A reply is kept while it has notes or edits: Claude's text, and your draft of it when you changed it. starts and
  // the notes' ranges are in the draft; base keeps where the parts start in Claude's text.
  function persist() {
    if (!replyId || !reply) return
    const list = notes()
    const draft = view.state.doc.toString()
    const saved = { key: reply.key, text: reply.text, starts: reply.base ?? null, ts: reply.ts ?? '', notes: list }
    if (edited({ text: reply.text, draft })) Object.assign(saved, { draft, draftStarts: reply.starts ?? null }, reply.whole ? { whole: true } : {})
    if (list.length || saved.draft !== undefined) store.replies[replyId] = saved
    else delete store.replies[replyId]
    writeStore()
  }

  function isEdited() {
    return Boolean(view && reply) && edited({ text: reply.text, draft: view.state.doc.toString() })
  }

  // Replies with notes in the order the message sends them: as they appear in the chat, then by time for any the page
  // no longer shows.
  function notedReplies() {
    const order = new Map(host.replies(session).map((item, index) => [item.id, index]))
    return Object.entries(store.replies)
      .filter(([, saved]) => saved.notes?.length || edited(saved))
      .sort(([a, x], [b, y]) => (order.get(a) ?? -1) - (order.get(b) ?? -1) || String(x.ts).localeCompare(String(y.ts)))
  }

  function offsetOf(id) {
    let total = 0
    for (const [other, saved] of notedReplies()) {
      if (other === id) return total
      total += saved.notes.length
    }
    return total
  }

  function load(data, saved = []) {
    replyId = data.id
    following = onLast()
    const draft = edited(data) ? data.draft : null
    reply = {
      key: data.key,
      text: data.text,
      base: data.starts,
      starts: draft === null ? data.starts : (data.draftStarts ?? data.starts),
      ts: data.ts,
      whole: draft !== null && Boolean(data.whole),
    }
    newer = null
    message = null
    noteEditor.set('')
    base = offsetOf(replyId)
    const create = () =>
      EditorState.create({ doc: draft ?? data.text, extensions: [extensions, look.of(lookFor()), mode.of(modeFor()), notesField.init(() => saved)] })
    let state
    try {
      state = create()
    } catch (error) {
      // Text the Rendered look cannot draw, such as a draft you broke mid-edit, still opens: as Markdown.
      if (!rendered) throw error
      console.error(error)
      rendered = false
      paintLook()
      state = create()
      message = { text: 'Could not show this reply formatted, so it is shown as Markdown', error: true }
    }
    if (view) view.setState(state)
    else view = new EditorView({ state, parent: parts.editor })
    // Style the whole reply now: bold text that arrives later would wrap the lines anew.
    if (treeOf(view.state) !== syntaxTree(view.state)) view.dispatch({})
    render()
  }

  // Shows one reply: its notes with the text they were made on, or the reply as it stands. A reply that got more text
  // since its notes were made offers the newer text, as before.
  function show(target) {
    const live = host.replies(session).find((item) => item.id === target) ?? null
    const saved = store.replies[target]
    if (saved?.notes?.length || edited(saved)) {
      load({ id: target, ...saved }, saved.notes ?? [])
      if (live && live.key !== saved.key) newer = live
    } else {
      load(live ?? { id: target, key: '', text: '', ts: '' })
    }
  }

  function prepare() {
    const id = host.currentId()
    if (!id) return false
    if (id !== session) {
      session = id
      store = readStore(id)
      replyId = ''
      reply = null
    }
    return true
  }

  function onLast() {
    const latest = host.replies(session).at(-1)
    return !latest || latest.id === replyId
  }

  function hasWork() {
    return notes().length > 0 || noteEditor.text().trim() !== '' || isEdited()
  }

  function aim() {
    if (!view || editing) return false
    const range = view.state.selection.main
    if (range.empty) return false
    const target = view.state.field(targetField)
    if (target && target.from === range.from && target.to === range.to) return true
    const existing = notes().find((note) => note.from === range.from && note.to === range.to)
    if (existing) noteEditor.set(existing.text)
    else if (target?.id) noteEditor.set('')
    view.dispatch({ effects: setTarget.of({ from: range.from, to: range.to, id: existing?.id ?? null }) })
    return true
  }

  function edit(id) {
    const note = notes().find((item) => item.id === id)
    if (!note || !view) return
    noteEditor.set(note.text)
    view.dispatch({
      selection: EditorSelection.single(note.from, note.to),
      effects: [setTarget.of({ from: note.from, to: note.to, id }), EditorView.scrollIntoView(note.from, { y: 'center' })],
    })
  }

  function save() {
    const target = view?.state.field(targetField)
    if (!target) return
    const text = noteEditor.text().trim()
    let list = notes()
    if (target.id) list = text ? list.map((note) => (note.id === target.id ? { ...note, text } : note)) : list.filter((note) => note.id !== target.id)
    else if (text) list = [...list, { id: crypto.randomUUID(), from: target.from, to: target.to, text }]
    noteEditor.set('')
    view.dispatch({ effects: [setNotes.of(list), setTarget.of(null)], selection: EditorSelection.cursor(target.to) })
    view.focus()
  }

  function removeNote() {
    const target = view?.state.field(targetField)
    if (!target?.id) return
    noteEditor.set('')
    view.dispatch({ effects: [setNotes.of(notes().filter((note) => note.id !== target.id)), setTarget.of(null)] })
    view.focus()
  }

  // The X on a note in the list removes it without opening it. A note box open on that note closes with it.
  function dropNote(id) {
    const open = view?.state.field(targetField)?.id === id
    if (open) noteEditor.set('')
    view.dispatch({ effects: [setNotes.of(notes().filter((note) => note.id !== id)), ...(open ? [setTarget.of(null)] : [])] })
  }

  function cancel() {
    if (!view?.state.field(targetField)) return false
    noteEditor.set('')
    view.dispatch({ effects: setTarget.of(null) })
    view.focus()
    return true
  }

  function collapse() {
    if (!view || view.state.selection.main.empty) return false
    view.dispatch({ selection: EditorSelection.cursor(view.state.selection.main.head) })
    return true
  }

  function paintPop() {
    const target = view?.state.field(targetField)
    removeButton.hidden = !target?.id
    saveButton.textContent = target?.id ? 'Update' : 'Save'
  }

  // Claude reads quotes: they match its own words while the reply is in its context, and still say what it wrote after
  // compaction. The header names an older reply by its time, for you, and by the prompt it answered. What only Claude
  // needs goes in a comment at the end of the notes, which your prompt on the page folds away: the record each quote of
  // an older reply comes from, the transcript to look it up in, and which copy of a repeated quote or prompt you mean.
  function heading(id, saved) {
    const about = host.describe(session, id)
    const { day, time } = about ?? host.when(saved.ts || new Date().toISOString())
    const answered = about?.to ? `, to ${about.to}` : about?.after ? `, after ${about.after}` : ''
    const line = `Your reply on ${day} at ${time}${answered}:`
    const which = about?.of ? `Your reply on ${day} at ${time} answers the ${ordinal(about.nth)} of ${about.of} times I wrote ${about.to}.` : ''
    return { line, which }
  }

  function forClaude(older, lines) {
    const where = host.transcript()
    const lookup = `Records are in ${where ? `your transcript, ${where}` : "this session's transcript"}. Read it only for a reply that is no longer in your context.`
    return ['<!-- For Claude:', ...(older ? [lookup] : []), ...lines, '-->'].join('\n')
  }

  function notesText() {
    if (!prepare()) return ''
    const groups = notedReplies()
    if (!groups.length) return ''
    const lastId = host.replies(session).at(-1)?.id
    const older = groups.filter(([id]) => id !== lastId).length
    const out = []
    const hidden = []
    let number = 0
    for (const [id, saved] of groups) {
      const last = id === lastId
      if (older && last) out.push('Your last reply:')
      else if (older) {
        const { line, which } = heading(id, saved)
        out.push(line)
        if (which) hidden.push(which)
      }
      // Notes on an edited reply quote your draft, and find their record in it.
      const shown = edited(saved) ? { ...saved, text: saved.draft, starts: saved.draftStarts ?? saved.starts } : saved
      // With Diff off the draft goes as it stands, as your own text; with it on, as the changes you made.
      if (edited(saved) && saved.whole && saved.draft.trim()) out.push(saved.draft.trim())
      const changes = edited(saved) && !saved.whole ? editsOf(saved.text, saved.draft) : null
      if (changes?.lead) out.push(changes.lead)
      if (changes?.block) out.push(`I edited ${older ? 'it' : 'your last reply'}. [-…-] is your wording and {+…+} is mine:`, changes.block)
      for (const note of saved.notes ?? []) {
        out.push(quoteItem(shown.text, note, ++number))
        const where = findNote(shown, note, number, !last)
        if (where) hidden.push(where)
      }
      if (changes?.trail) out.push(changes.trail)
    }
    if (older || hidden.length) out.push(forClaude(older, hidden))
    return out.join('\n\n')
  }

  function blocked() {
    prepare()
    if (!view?.state.field(targetField) || !noteEditor.text().trim()) return false
    say('Save or close the open note first', true)
    return true
  }

  // Sending clears the notes on every reply of the session.
  function clear() {
    if (!session || host.currentId() !== session) return
    store = { v: 2, replies: {} }
    writeStore()
    if (!view) return
    noteEditor.set('')
    base = 0
    // Back to Claude's text, so the next notes or edits start from what it wrote.
    if (reply && isEdited()) load({ id: replyId, key: reply.key, text: reply.text, starts: reply.base, ts: reply.ts })
    else view.dispatch({ effects: [setNotes.of([]), setTarget.of(null)] })
  }

  function edits(id) {
    return Object.values((id === session ? store : readStore(id)).replies).filter(edited).length
  }

  function count(id) {
    return noteCount(id === session ? store : readStore(id))
  }

  function say(text, error = false) {
    message = text ? { text, error } : null
    paintStatus()
  }

  async function copy() {
    const text = host.compose()
    if (!text) return say('Nothing to copy yet. Write a message or add a note')
    try {
      await navigator.clipboard.writeText(text)
      say('Copied your message and the notes as one Markdown message')
    } catch {
      say('Could not reach the clipboard', true)
    }
  }

  function takeNewer() {
    if (!newer) return
    const total = notes().length
    const lost = [total && `${total} note${total === 1 ? '' : 's'}`, isEdited() && 'your edits'].filter(Boolean).join(' and ')
    if (lost && !parts.newer.classList.contains('armed')) {
      parts.newer.classList.add('armed')
      parts.newer.textContent = `Drop ${lost}?`
      clearTimeout(armTimer)
      armTimer = setTimeout(() => paintNewer(), ARM_MS)
      return
    }
    delete store.replies[replyId]
    writeStore()
    load(newer)
    host.changed()
  }

  function render() {
    if (!session || !reply) return
    panel.classList.toggle('empty', !reply.text)
    paintPlace()
    paintNewer()
    paintNotes()
    paintStatus()
    paintPop()
    paintMode()
  }

  // Which reply this is, with what it answered on hover.
  function paintPlace() {
    const about = onLast() ? null : host.describe(session, replyId)
    parts.title.textContent = onLast() ? 'Last reply' : about ? `Reply on ${about.day} at ${about.time}` : 'Earlier reply'
    const which = about?.of ? ` (the ${ordinal(about.nth)} of ${about.of} times you wrote that)` : ''
    parts.title.title = about?.to ? `Claude's reply to ${about.to}${which}` : about?.after ? `Claude's reply after ${about.after}` : ''
  }

  function visibleArea() {
    const area = host.viewport()
    return { ...area, top: Math.max(area.top, parts.bar.getBoundingClientRect().bottom) }
  }

  // Scrolls until the text at pos stands at height y on the screen. Lines not drawn yet have estimated heights, so this
  // takes a few rounds, all before the browser paints.
  function align(pos, y) {
    const scroller = host.scroller()
    for (let round = 0; round < 6; round++) {
      view.requestMeasure()
      const drawn = view.coordsAtPos(pos, 1)
      const off = (drawn?.top ?? view.documentTop + view.lineBlockAt(pos).top) - y
      if (drawn && Math.abs(off) < 1) return
      scroller.scrollTop += off
    }
  }

  // Aligns, and does it again when the editor corrects those estimates just after, unless you scroll first.
  function keep(pos, y) {
    align(pos, y)
    held = { pos, y, top: host.scroller().scrollTop, until: performance.now() + SETTLE_MS }
  }

  function settle() {
    if (!held || settling) return
    if (performance.now() > held.until || Math.abs(host.scroller().scrollTop - held.top) > 1) return (held = null)
    settling = true
    align(held.pos, held.y)
    settling = false
    held.top = host.scroller().scrollTop
  }

  // Keeps the line you were reading where it was: spots are the texts that were in view, nearest the middle first.
  function hold(spots) {
    for (const spot of spots) {
      const pos = spotPos(spot)
      if (pos === null) continue
      keep(pos, spot.y)
      return true
    }
    return false
  }

  // The reply's own text in view, nearest the middle first, with where it is in the source.
  function textShown() {
    return textInView(view.contentDOM, visibleArea())
      .filter(({ node }) => !node.parentElement.closest('.cm-badge, .cm-md-bullet, .cm-md-task, .note-pop'))
      .map((spot) => ({ ...spot, pos: view.posAtDOM(spot.node, spot.offset) }))
  }

  // How far to scroll the reading view, once it is back, for the line in the middle of this one to stay where it is.
  function release() {
    if (!view || !reply) return () => 0
    const ids = reply.key.split(' ')
    const spots = textShown().map((spot) => ({ ...spot, id: ids[Math.max(0, (reply.starts ?? [0]).findLastIndex((start) => start <= spot.pos))] }))
    // Closing the notes view ends Edit, so the next Ctrl+G opens in Annotate. The edits themselves stay.
    setMode(false)
    return (bodyOf) => {
      for (const spot of spots) {
        const body = bodyOf(spot.id)
        const y = body ? heightIn(body, spot) : null
        if (y !== null) return y - spot.y
      }
      return null
    }
  }

  function setLook(next) {
    if (next !== rendered) {
      rendered = next
      localStorage.setItem(LOOK_STORE, rendered ? 'rendered' : 'source')
      if (view) {
        const [spot] = textShown()
        try {
          view.dispatch({ effects: look.reconfigure(lookFor()) })
        } catch (error) {
          console.error(error)
          rendered = false
          say('Could not show this reply formatted, so it stays as Markdown', true)
        }
        if (spot) keep(spot.pos, spot.y)
      }
    }
    paintLook()
  }

  // Switching to Edit takes what you had typed in the message box into the reply, after Claude's text, because in Edit
  // the text after the reply is your message and the box is hidden. With no reply yet, Edit is a blank page that stands
  // for the box: it opens with what the box holds and writes back to it, so Send and the saved draft see one message.
  function setMode(next) {
    if (next !== editing) {
      editing = next
      panel.classList.toggle('editing', editing)
      if (view) {
        view.dispatch({ effects: [mode.reconfigure(modeFor()), setTarget.of(null), setPreview.of(null)] })
        const words = editing && reply?.text ? host.takePrompt().trim() : ''
        if (reply && !reply.text) {
          const page = editing ? host.promptText() : ''
          view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: page }, selection: EditorSelection.cursor(page.length) })
        } else if (words) {
          const end = view.state.doc.length
          const gap = view.state.doc.toString().endsWith('\n\n') ? '' : view.state.doc.toString().endsWith('\n') ? '\n' : '\n\n'
          view.dispatch({ changes: { from: end, insert: gap + words }, selection: EditorSelection.cursor(end + gap.length + words.length) })
        }
        if (editing) view.focus()
      }
      noteEditor.set('')
      paintStatus()
    }
    paintMode()
  }

  // The blank page of Edit reaches down to the bottom of the screen, like a page in a word processor, with the bar and
  // what it needs above in view and the Send row under it.
  function fillPage() {
    if (!(editing && reply && !reply.text) || !panel.isConnected) return panel.style.removeProperty('--page-fill')
    const scroller = host.scroller()
    const box = scroller.getBoundingClientRect()
    const page = parts.editor.getBoundingClientRect()
    const above = Math.min(page.top - box.top + scroller.scrollTop, page.top - panel.getBoundingClientRect().top + PAGE_GAP)
    const below = scroller.scrollHeight - (page.bottom - box.top + scroller.scrollTop) + PAGE_GAP
    // Whole pixels, and no change under two: the browser rounds scrollHeight, so exact values chase each other every frame.
    const fill = Math.max(PAGE_MIN, Math.floor(scroller.clientHeight - above - below))
    if (Math.abs(fill - (parseFloat(panel.style.getPropertyValue('--page-fill')) || 0)) >= 2) panel.style.setProperty('--page-fill', `${fill}px`)
  }

  function paintMode() {
    fillPage()
    for (const button of panel.querySelectorAll('[data-mode]')) {
      button.setAttribute('aria-pressed', String((button.dataset.mode === 'edit') === editing))
    }
    diffButton.setAttribute('aria-pressed', String(!reply?.whole))
    // No reply, nothing to diff against.
    diffButton.disabled = !reply?.text
  }

  function toggleDiff() {
    if (!reply?.text) return
    reply.whole = !reply.whole
    persist()
    paintMode()
    paintStatus()
    host.changed()
  }

  // Clearing turns Diff off: a diff against an empty page would only say everything was removed.
  function clearPage() {
    if (!view || !reply || !view.state.doc.length) return
    reply.whole = true
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' }, selection: EditorSelection.cursor(0) })
    paintMode()
    view.focus()
  }

  function paintLook() {
    for (const button of panel.querySelectorAll('[data-look]')) {
      button.setAttribute('aria-pressed', String((button.dataset.look === 'rendered') === rendered))
    }
  }

  function paintNewer() {
    clearTimeout(armTimer)
    parts.newer.classList.remove('armed')
    parts.newer.hidden = !newer
    parts.newer.textContent = 'Newer reply'
    parts.newer.title = notes().length || isEdited()
      ? 'Load this reply with the text Claude added since. Two clicks, because it drops your notes and edits on it'
      : 'Load this reply with the text Claude added since'
  }

  function paintNotes() {
    const list = notes()
    parts.notes.hidden = !list.length
    parts.notes.replaceChildren(
      ...list.map((note, index) => {
        const item = element('li', `c${(base + index) % COLORS}`)
        item.dataset.note = note.id
        item.title = 'Edit this note'
        const quote = view.state.sliceDoc(note.from, note.to).replace(/\s+/g, ' ')
        const remove = element('button', 'x')
        remove.type = 'button'
        remove.dataset.remove = note.id
        remove.title = 'Remove this note'
        remove.setAttribute('aria-label', 'Remove this note')
        remove.innerHTML = REMOVE_ICON
        item.append(element('span', 'n'), element('span', 'q'), remove, element('span', 't'))
        item.children[0].textContent = String(base + index + 1)
        item.children[1].textContent = quote
        item.children[3].textContent = note.text
        return item
      }),
    )
  }

  function paintStatus() {
    const here = notes().length
    const elsewhere = count(session) - here
    const plural = (n) => `${n} note${n === 1 ? '' : 's'}`
    let idle = 'Click for a clause, again for its sentence, paragraph and block. Hold for a word, or drag. Then type a note'
    if (!reply?.text) idle = editing ? 'No reply from Claude yet, so this page is your message' : 'No reply from Claude yet'
    else if (editing && reply.whole) idle = 'Diff off: this page goes as it stands, as your message'
    else if (editing) {
      idle = isEdited()
        ? 'Edited. Your changes go out as a diff with your message; text before or after the reply goes as your own words'
        : 'Type anywhere in the reply. Text you add after it is your message'
    } else if (here) {
      const others = elsewhere ? `, ${elsewhere} on other replies` : ''
      idle = `${plural(here)} here${others}. They go out with your message, each with its quote`
    } else if (elsewhere) idle = `${plural(elsewhere)} on other replies. Click for a clause, again for more, hold for a word`
    parts.status.textContent = message?.text ?? idle
    parts.status.classList.toggle('error', Boolean(message?.error))
  }

  // Opens the notes view on a reply, the last one unless another is named. The same reply picks up text Claude added
  // since, unless notes or a note being written would be lost, as before.
  function open(target) {
    if (!prepare()) return
    const wanted = target ?? host.replies(session).at(-1)?.id ?? ''
    if (!reply || wanted !== replyId) show(wanted)
    else refresh()
    if (!message?.error) message = null
    // With no reply yet there is nothing to annotate, so the view opens on the blank page of Edit.
    if (!reply.text) setMode(true)
    render()
    view.requestMeasure()
  }

  // A click on a reply in the reading view carries on here: the text under the pointer is found in this reply and
  // selected as a click here would select it. Text found more than once is left unselected.
  function pointAt(spot) {
    const pos = spotPos(spot)
    if (pos === null) return
    const unit = pickUnit(view.state, pos)
    if (!unit) return
    view.dispatch({ selection: EditorSelection.single(unit.from, unit.to), userEvent: 'select.pointer' })
    setTimeout(aim)
  }

  function spotPos(spot) {
    if (!view || !reply || !spot?.text?.trim()) return null
    const doc = view.state.doc.toString()
    const index = reply.key.split(' ').indexOf(spot.part)
    if (index < 0) return null
    const from = reply.starts?.[index] ?? 0
    const to = reply.starts?.[index + 1] ?? doc.length
    const text = spot.text.trim()
    const at = onlyIndex(doc.slice(from, to), text)
    if (at < 0) return null
    const lead = spot.text.length - spot.text.trimStart().length
    return from + at + Math.min(Math.max(0, spot.offset - lead), text.length)
  }

  function refresh() {
    const live = host.replies(session).find((item) => item.id === replyId)
    if (!live || live.key === reply.key || live.key === newer?.key) return
    if (hasWork()) newer = live
    else load(live)
  }

  // While the view is open: the reply shown picks up added text, and on the last reply a new reply is followed when
  // nothing here would be lost.
  function sync() {
    if (!session || !reply || !host.expanded() || host.currentId() !== session) return
    refresh()
    const latest = host.replies(session).at(-1)
    if (following && latest && latest.id !== replyId && !hasWork()) show(latest.id)
    render()
  }

  // Ctrl+click (Cmd on a Mac) on a link opens it, and leaves the selection and any open note as they are.
  // It opens after the click event, or the browser would see Ctrl held and open the tab in the background.
  function linkAt(event) {
    if (!view || event.button !== 0 || !opens(event) || !event.target.closest('.an-editor .cm-content')) return null
    const shown = event.target.closest('.cm-md-link')
    if (rendered && !shown) return null
    const pos = shown ? view.posAtDOM(shown) : view.posAtCoords({ x: event.clientX, y: event.clientY })
    if (pos === null) return null
    for (let node = treeOf(view.state).resolveInner(pos, 1); node; node = node.parent) {
      if (node.name !== 'Link' && node.name !== 'Autolink' && node.name !== 'URL') continue
      if (node.name === 'URL' && ['Link', 'Autolink'].includes(node.parent?.name)) continue
      const url = node.name === 'URL' ? node : node.getChild('URL')
      if (!url) return null
      const marks = node.name === 'Link' ? node.getChildren('LinkMark') : []
      const label = marks.length > 1 ? { from: marks[0].to, to: marks[1].from } : url
      return { url: view.state.sliceDoc(url.from, url.to).replace(/^<|>$/g, ''), label: view.state.sliceDoc(label.from, label.to) }
    }
    return null
  }

  const opens = (event) => (MAC ? event.metaKey : event.ctrlKey)
  const showLinks = (event) => panel.classList.toggle('linking', opens(event))
  document.addEventListener('keydown', showLinks)
  document.addEventListener('keyup', showLinks)
  panel.addEventListener('mousemove', showLinks)
  window.addEventListener('blur', () => panel.classList.remove('linking'))

  panel.addEventListener(
    'mousedown',
    (event) => {
      pressedLink = linkAt(event)
      if (!pressedLink) return
      event.preventDefault()
      event.stopPropagation()
    },
    true,
  )

  // The lines of a code block scroll sideways together.
  parts.editor.addEventListener(
    'scroll',
    ({ target }) => {
      if (!target.classList?.contains('cm-md-pre')) return
      for (const side of ['previousElementSibling', 'nextElementSibling']) {
        for (let line = target[side]; line?.classList.contains('cm-md-pre'); line = line[side]) line.scrollLeft = target.scrollLeft
      }
    },
    true,
  )

  panel.addEventListener('mouseup', (event) => {
    if (pressedLink || editing) return
    if (event.button !== 0 || !event.target.closest('.an-editor') || event.target.closest('.note-pop, .cm-badge')) return
    setTimeout(aim)
  })

  panel.addEventListener('click', (event) => {
    if (pressedLink) {
      const { url, label } = pressedLink
      pressedLink = null
      const link = linkAt(event)
      if (link?.url === url && link.label === label) setTimeout(() => host.openLink(link))
      return
    }
    const drop = event.target.closest('.an-notes [data-remove]')
    if (drop) return dropNote(drop.dataset.remove)
    const note = event.target.closest('.cm-badge, .an-notes li')
    if (note) return edit(note.dataset.note)
    const choice = event.target.closest('button[data-look]')
    if (choice) return setLook(choice.dataset.look === 'rendered')
    const modeChoice = event.target.closest('button[data-mode]')
    if (modeChoice) return setMode(modeChoice.dataset.mode === 'edit')
    const action = event.target.closest('button[data-act]')?.dataset.act
    if (action === 'save') save()
    else if (action === 'remove') removeNote()
    else if (action === 'copy') copy()
    else if (action === 'newer') takeNewer()
    else if (action === 'diff') toggleDiff()
    else if (action === 'clear') clearPage()
    else if (action === 'collapse') host.collapse()
  })

  paintLook()
  paintMode()
  // Measured again when the screen or anything under the page changes height, such as a notice in the Send row. The
  // page's own height does not feed back: the fill leaves it out.
  const pageSizer = new ResizeObserver(() => fillPage())
  pageSizer.observe(panel)
  pageSizer.observe(host.scroller())

  return {
    panel,
    open,
    pointAt,
    hold,
    release,
    sync,
    notesText,
    blocked,
    clear,
    count,
    edits,
    onLast: () => !reply || onLast(),
    noted: () => (prepare() ? new Set(notedReplies().map(([id]) => id)) : new Set()),
    toggleLook: () => setLook(!rendered),
    shownKey: () => reply?.key ?? '',
    measure: () => {
      view?.requestMeasure()
      fillPage()
    },
    focus: () => Boolean(editing && view && (view.focus(), true)),
  }
}
