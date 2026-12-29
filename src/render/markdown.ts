import hljs from 'highlight.js'
import MarkdownIt, { type Token } from 'markdown-it'
import { createMermaid } from 'mermaid'
import type { Entry, RenderedEntry } from '../transcript/types.ts'
import { createPlainRenderer } from './plain.ts'

const COPY_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>'

const LINE_HINT = /:(\d+)(?:-\d+)?$/
const WRAP_CHARS = 100

export interface RendererOptions {
  wslDistro: string
}

// A diagram as the server drew it: the picture, or why it could not be drawn.
type Drawn = { svg: string } | { problem: string }
// Diagram types also drawn from a code block with no language, by their first word. Types whose first word could start
// other text, such as info, pie or timeline, are drawn only from a ```mermaid block.
const UNLABELLED = new Set([
  'flowchart-v2',
  'flowchart-elk',
  'sequence',
  'classDiagram',
  'stateDiagram',
  'er',
  'gantt',
  'gitGraph',
  'mindmap',
  'quadrantChart',
  'xychart',
  'sankey',
  'requirement',
  'c4',
  'architecture',
  'zenuml',
])
interface RenderEnv {
  drawn?: Map<number, Drawn>
}

export function createRenderer(options: RendererOptions): (entry: Entry, seq: number) => Promise<RenderedEntry> {
  const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
  const escape = md.utils.escapeHtml
  const validateLink = md.validateLink.bind(md)
  md.validateLink = (url) => /^file:\/\//i.test(url) || validateLink(url)

  // Mermaid 13 draws without a browser. Labels come out as text, and diagram text cannot loosen the security level.
  const mermaid = createMermaid()
  mermaid.initialize({ theme: 'dark' })
  let diagrams = 0
  const draw = async (source: string): Promise<Drawn> => {
    try {
      const { svg } = await mermaid.render(`mermaid-${++diagrams}`, source)
      // Web links in a diagram open in a new tab, as links in the text do.
      return { svg: svg.replace(/<a href="(https?:[^"]*)"/gi, '<a href="$1" target="_blank" rel="noopener noreferrer"') }
    } catch (error) {
      return { problem: (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '' }
    }
  }
  const unlabelled = (source: string) => {
    try {
      return UNLABELLED.has(mermaid.detectType(source))
    } catch {
      return false
    }
  }

  // Your edits to a reply, as the page sends them: [-Claude's words-] struck out, {+yours+} added. The marks stay in the
  // text, hidden, so the copy button copies what Claude got.
  const wordDiff = (code: string) =>
    escape(code).replace(/\[-([\s\S]*?)-\]|\{\+([\s\S]*?)\+\}/g, (_match, gone?: string, added?: string) =>
      gone !== undefined
        ? `<del><span class="wd-mark">[-</span>${gone}<span class="wd-mark">-]</span></del>`
        : `<ins><span class="wd-mark">{+</span>${added ?? ''}<span class="wd-mark">+}</span></ins>`,
    )

  const codeBlock = (content: string, info: string, problem?: string) => {
    const lang = info.trim().split(/\s+/)[0] ?? ''
    const known = Boolean(lang && hljs.getLanguage(lang))
    const code = content.replace(/\n$/, '')
    const body = lang === 'word-diff' ? wordDiff(code) : known ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : escape(code)
    const label = problem ? `${lang}: ${problem}` : lang
    const caption = lang ? `<figcaption${problem ? ` title="${escape(label)}"` : ''}>${escape(label)}</figcaption>` : ''
    const langClass = known || lang === 'word-diff' ? ` language-${escape(lang)}` : ''
    return `<figure class="code${problem ? ' failed' : ''}">${caption}<button class="copy" type="button" title="Copy" aria-label="Copy code">${COPY_ICON}</button><pre><code class="hljs${langClass}">${body}</code></pre></figure>\n`
  }

  // The diagram keeps its source, hidden, for the copy button.
  const diagram = (content: string, drawn: Drawn) =>
    'svg' in drawn
      ? `<figure class="code mermaid"><figcaption>mermaid</figcaption><button class="copy" type="button" title="Copy" aria-label="Copy code">${COPY_ICON}</button><div class="diagram">${drawn.svg}</div><pre hidden><code>${escape(content.replace(/\n$/, ''))}</code></pre></figure>\n`
      : codeBlock(content, 'mermaid', drawn.problem)

  md.renderer.rules.fence = (tokens, idx, _opts, env) => {
    const token = tokens[idx]
    const drawn = (env as RenderEnv | undefined)?.drawn?.get(idx)
    return token ? (drawn ? diagram(token.content, drawn) : codeBlock(token.content, token.info)) : ''
  }
  md.renderer.rules.code_block = (tokens, idx) => {
    const token = tokens[idx]
    return token ? codeBlock(token.content, '') : ''
  }

  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n'
  md.renderer.rules.table_close = () => '</table></div>\n'

  md.renderer.rules.link_open = (tokens, idx, opts, _env, self) => {
    const token = tokens[idx]
    if (!token) return ''
    const href = String(token.attrGet('href') ?? '')
    const local = localPath(href)
    if (local) {
      const line = lineHint(tokens[idx + 1])
      const target = options.wslDistro ? `vscode-remote/wsl+${encodeURIComponent(options.wslDistro)}` : 'file'
      token.attrSet('href', `vscode://${target}${local}${line ? `:${line}` : ''}`)
      token.attrSet('class', 'local')
      token.attrSet('title', safeDecode(local))
    } else if (/^https?:/i.test(href)) {
      token.attrSet('target', '_blank')
      token.attrSet('rel', 'noopener noreferrer')
    }
    return self.renderToken(tokens, idx, opts)
  }

  // Markdown to HTML, with each ```mermaid block drawn first. A block with no language that fails to draw stays code,
  // with no error: it may not be a diagram at all.
  const markdown = async (text: string) => {
    const tokens = md.parse(text, {})
    const drawn = new Map<number, Drawn>()
    await Promise.all(
      tokens.map(async (token, idx) => {
        if (token.type !== 'fence') return
        const lang = token.info.trim().split(/\s+/)[0]
        if (lang === 'mermaid') return drawn.set(idx, await draw(token.content))
        if (lang || !unlabelled(token.content)) return
        const result = await draw(token.content)
        if ('svg' in result) drawn.set(idx, result)
      }),
    )
    return md.renderer.render(tokens, md.options, { drawn } satisfies RenderEnv)
  }

  const plain = createPlainRenderer(md, codeBlock)

  return async (entry, seq) => ({
    seq,
    id: entry.id,
    kind: entry.kind,
    ts: entry.ts,
    label: entry.label,
    lines: entry.text.split('\n').length,
    rows: entry.text.split('\n').reduce((total, line) => total + Math.max(1, Math.ceil(line.length / WRAP_CHARS)), 0),
    html:
      (entry.format === 'plain' ? plain(entry.text) : await markdown(entry.text)) +
      (entry.note ? `<p class="note">${escape(entry.note)}</p>\n` : '') +
      (entry.detail ? `<details class="detail"><summary>${escape(entry.detailLabel ?? 'Result')}</summary>\n${await markdown(entry.detail)}</details>\n` : ''),
    markdown: entry.detail ? `${entry.text}\n\n${entry.detail}` : entry.text,
  })
}

function localPath(href: string): string | undefined {
  if (/^file:\/\//i.test(href)) return href.replace(/^file:\/\/(localhost)?/i, '')
  if (href.startsWith('/') && !href.startsWith('//')) return href.split('#')[0]
  return undefined
}

function lineHint(token: Token | undefined): string | undefined {
  return token?.type === 'text' ? LINE_HINT.exec(token.content)?.[1] : undefined
}

function safeDecode(value: string): string {
  try {
    return decodeURI(value)
  } catch {
    return value
  }
}
