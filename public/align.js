// The text of a view that is on the screen, as { node, text, offset, y }: for each text node, the word nearest the
// middle of the area and its height on the screen, with the nearest first.
export function textInView(root, area) {
  const middle = (area.top + area.bottom) / 2
  const found = []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (node.data.trim().length < 3 || !isLine(node)) continue
    range.selectNodeContents(node)
    const box = range.getBoundingClientRect()
    if (!box.height || box.bottom < area.top || box.top > area.bottom) continue
    let best = null
    for (const word of node.data.matchAll(/\S+/g)) {
      // Its second letter: the first can count as the end of the line before when the text wraps there.
      const offset = word.index + Math.min(1, word[0].length - 1)
      const y = heightOf(node, offset)
      if (y === null || y < area.top || y > area.bottom) continue
      const away = Math.abs(y - middle)
      if (!best || away < best.away) best = { node, text: node.data, offset, y, away }
    }
    if (best) found.push(best)
  }
  return found.sort((a, b) => a.away - b.away)
}

// Text to align by: not a label drawn in a diagram, which the other view shows inside the diagram's source, and not the
// hidden source a diagram keeps for its copy button.
function isLine(node) {
  return !node.parentElement?.closest('svg, [hidden]')
}

export function heightOf(node, offset) {
  const range = document.createRange()
  range.setStart(node, offset)
  range.setEnd(node, Math.min(offset + 1, node.length))
  return [...range.getClientRects()].at(-1)?.top ?? null
}

// Where a text stands in another, when it is there exactly once.
export function onlyIndex(whole, text) {
  const at = text ? whole.indexOf(text) : -1
  return at >= 0 && whole.indexOf(text, at + 1) < 0 ? at : -1
}

// The height on the screen of the same text in another view, or null when it is not there exactly once.
export function heightIn(root, { text, offset }) {
  const nodes = []
  let whole = ''
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!isLine(node)) continue
    nodes.push([whole.length, node])
    whole += node.data
  }
  const at = onlyIndex(whole, text.trim())
  if (at < 0) return null
  const pos = at + Math.max(0, offset - (text.length - text.trimStart().length))
  const [start, node] = nodes.findLast(([from]) => from <= pos)
  return heightOf(node, pos - start)
}
