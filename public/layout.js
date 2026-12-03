// The sidebar: its width, folded to a strip of chat icons, or hidden, all kept in the browser. The terminal panel hides
// a shown sidebar while it is open without saving that, so closing the panel brings back what was there before.
const STORE = 'code-web-companion:sidebar'
const WIDTH = 300
const MIN = 200
const MAX = 560
const FOLD_BELOW = 140
const MODES = new Set(['shown', 'folded', 'hidden'])

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null')
    if (saved && MODES.has(saved.mode)) {
      const width = Math.min(MAX, Math.max(MIN, Number(saved.width) || WIDTH))
      return { mode: saved.mode, width, open: saved.open === 'folded' ? 'folded' : 'shown' }
    }
  } catch {}
  return { mode: 'shown', width: WIDTH, open: 'shown' }
}

export function createLayout({ sidebar, handle, toggle, fold }) {
  let saved = read()
  let autoHidden = false
  let dragging = null

  function write() {
    try {
      localStorage.setItem(STORE, JSON.stringify(saved))
    } catch {}
  }

  const mode = () => (autoHidden ? 'hidden' : saved.mode)

  function paint(shown = mode(), width = saved.width) {
    document.documentElement.style.setProperty('--sidebar-width', `${width}px`)
    document.body.classList.toggle('sidebar-folded', shown === 'folded')
    document.body.classList.toggle('sidebar-hidden', shown === 'hidden')
    toggle.setAttribute('aria-pressed', String(shown !== 'hidden'))
    toggle.title = shown === 'hidden' ? 'Show the sidebar' : 'Hide the sidebar'
    fold.title = shown === 'folded' ? 'Unfold the sidebar' : 'Fold the sidebar to a strip of chat icons'
    fold.setAttribute('aria-pressed', String(shown === 'folded'))
  }

  // A mode you pick yourself is saved, and ends any hiding the terminal panel did.
  function set(next, width = saved.width) {
    autoHidden = false
    saved = { mode: next, width, open: next === 'hidden' ? saved.open : next }
    write()
    paint()
  }

  toggle.addEventListener('click', () => set(mode() === 'hidden' ? saved.open : 'hidden'))
  fold.addEventListener('click', () => set(mode() === 'folded' ? 'shown' : 'folded'))

  // Dragging the edge sets the width; letting go very narrow folds the sidebar to its strip, and dragging the strip
  // out unfolds it. A double click puts back the default width.
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || mode() === 'hidden') return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    dragging = { mode: mode(), width: saved.width }
    document.body.classList.add('sidebar-resizing')
  })
  handle.addEventListener('pointermove', (event) => {
    if (!dragging) return
    const x = event.clientX - sidebar.getBoundingClientRect().left
    dragging = x < FOLD_BELOW ? { mode: 'folded', width: saved.width } : { mode: 'shown', width: Math.round(Math.min(MAX, Math.max(MIN, x))) }
    paint(dragging.mode, dragging.width)
  })
  const drop = () => {
    if (!dragging) return
    const { mode: next, width } = dragging
    dragging = null
    document.body.classList.remove('sidebar-resizing')
    set(next, width)
  }
  handle.addEventListener('pointerup', drop)
  handle.addEventListener('pointercancel', drop)
  handle.addEventListener('dblclick', () => set('shown', WIDTH))

  paint()

  return {
    // The terminal panel opened: a shown sidebar makes room for it, without saving that.
    terminalOpened() {
      if (autoHidden || saved.mode !== 'shown') return
      autoHidden = true
      paint()
    },
    terminalClosed() {
      if (!autoHidden) return
      autoHidden = false
      paint()
    },
    // Moving to another session shows a hidden sidebar, and that sticks.
    sessionSwitched() {
      if (saved.mode === 'hidden') set(saved.open)
      else if (autoHidden) set(saved.mode)
    },
  }
}
