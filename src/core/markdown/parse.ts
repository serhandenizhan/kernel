import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import type { Nodes, Parents, PhrasingContent, RootContent, List, Table } from 'mdast'
import { CALLOUT_TYPES, ESCAPED_BS, ESCAPED_EQ, ESCAPED_LB, ESCAPED_PIPE, ESCAPED_RB, MARK_ORDER, type CalloutType, type JSONContent } from './schema'
import { DETAILS_CLOSE, parseDetailsOpen, parseInlineHtml, scanDetailsBalance } from './html-blocks'
import { normalizeLanguage } from '../smart-paste/language'

type Mark = NonNullable<JSONContent['marks']>[number]

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath)

// Markdown metnini TipTap belgesine (JSONContent) çevirir
export function markdownToDoc(md: string): JSONContent {
  // .md uzantılı ikili dosya: düzenlenirse bozulur, salt okunur açılmalı
  if (md.includes('\u0000')) throw new Error('Dosya ikili veri içeriyor')
  // "\=" kaçışlarını koru: remark onları "=" yapar ve == vurgusundan ayırt edilemez hale gelirdi
  const src = protectEscapes(md)
  const tree = processor.parse(src)
  // referans linkleri/görselleri tanımlarından çözülür (tanımlar satır içi bağlantıya dönüşür)
  resolveReferences(tree, collectDefinitions(tree))
  const content = convertBlocks(tree.children)
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

type AnyNode = { type: string; children?: AnyNode[]; identifier?: string; url?: string; label?: string | null; alt?: string | null; title?: string | null; value?: string }

function collectDefinitions(node: AnyNode, defs = new Map<string, { url: string; title: string | null }>()) {
  if (node.type === 'definition' && node.identifier) defs.set(node.identifier.toLowerCase(), { url: node.url ?? '', title: node.title ?? null })
  node.children?.forEach((c) => collectDefinitions(c, defs))
  return defs
}

function resolveReferences(node: AnyNode, defs: Map<string, { url: string; title: string | null }>): void {
  if (!node.children) return
  node.children = node.children.map((c) => {
    const def = c.identifier ? defs.get(c.identifier.toLowerCase()) : undefined
    if (c.type === 'linkReference') return def ? { type: 'link', url: def.url, title: def.title, children: c.children ?? [] } : { type: 'text', value: `[${c.label ?? c.identifier}]` }
    if (c.type === 'imageReference') return def ? { type: 'image', url: def.url, alt: c.alt ?? '', title: def.title } : { type: 'text', value: `![${c.alt ?? ''}][${c.label ?? c.identifier}]` }
    return c
  })
  node.children.forEach((c) => resolveReferences(c, defs))
}

/** Satır içi Markdown parçasını (örn. <summary> içeriği) çevirir */
function parseInlineMarkdown(md: string): JSONContent[] {
  const doc = markdownToDoc(md)
  const first = doc.content?.[0]
  return first?.type === 'paragraph' ? (first.content ?? []) : []
}

const ESC_TO_CHAR: Record<string, string> = { '=': ESCAPED_EQ, '[': ESCAPED_LB, ']': ESCAPED_RB, '|': ESCAPED_PIPE, '\\': ESCAPED_BS }
const CHAR_TO_TEXT: Record<string, string> = { [ESCAPED_EQ]: '=', [ESCAPED_LB]: '[', [ESCAPED_RB]: ']', [ESCAPED_PIPE]: '|', [ESCAPED_BS]: '\\' }
const PRIVATE = /[\uE000-\uE004]/g

/** Bazı kaçışları (\\ \= \[ \] \|) özel karakterlere çevirir: remark kaçışı silince ==, [[…]] gibi yapılarla karışmasın */
function protectEscapes(md: string): string {
  return md.replace(/\\([\\=[\]|])/g, (_, c: string) => ESC_TO_CHAR[c]!)
}
/** Metin olarak: özel karakter → karakterin kendisi */
const restoreText = (s: string) => s.replace(PRIVATE, (c) => CHAR_TO_TEXT[c]!)
/** Ham (kod, formül) olarak: özel karakter → kaçışlı biçim (kaynakta olduğu gibi) */
const restoreRaw = (s: string) => s.replace(PRIVATE, (c) => `\\${CHAR_TO_TEXT[c]}`)

function convertBlocks(nodes: RootContent[]): JSONContent[] {
  const out: JSONContent[] = []
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!
    if (node.type === 'html') {
      const open = parseDetailsOpen(node.value)
      if (open) {
        let inner: JSONContent[]
        let trailing = open.trailing
        if (open.closed) {
          // açılış ve kapanış aynı HTML bloğunda: sonraki kardeş blokları yutma
          inner = open.rest ? convertBlocks(processor.parse(open.rest).children) : []
        } else {
          // eşleşen </details>'e kadar olan kardeşleri grupla (iç içe için derinlik sayacı)
          let depth = open.depth
          let j = i + 1
          let closeBefore = ''
          for (; j < nodes.length; j++) {
            const n = nodes[j]!
            if (n.type === 'html') {
              const bal = scanDetailsBalance(n.value, depth)
              depth = bal.depth
              if (depth === 0) {
                closeBefore = n.value.slice(0, bal.closeAt).trim()
                trailing = n.value.slice(bal.closeAt + bal.closeLen).trim()
                break
              }
            }
          }
          inner = convertBlocks(nodes.slice(i + 1, j))
          if (open.rest) inner.unshift(...convertBlocks(processor.parse(open.rest).children))
          if (closeBefore) inner.push(...convertBlocks(processor.parse(closeBefore).children))
          i = j
        }
        const summary = parseInlineMarkdown(open.summary)
        out.push({
          type: 'details',
          attrs: { card: open.card, heading: open.heading },
          content: [
            summary.length ? { type: 'detailsSummary', content: summary } : { type: 'detailsSummary' },
            { type: 'detailsContent', content: inner.length ? inner : [{ type: 'paragraph' }] }
          ]
        })
        if (trailing) out.push(...convertBlocks(processor.parse(trailing).children))
        continue
      }
      if (DETAILS_CLOSE.test(node.value.trim())) continue
      // bilinmeyen HTML: veri kaybetmemek için metin olarak koru
      out.push({ type: 'paragraph', content: [{ type: 'text', text: restoreText(node.value) }] })
      continue
    }
    out.push(...convertBlock(node))
  }
  return out
}

function convertBlock(node: RootContent): JSONContent[] {
  switch (node.type) {
    case 'paragraph':
      return convertParagraph(node.children)
    case 'heading':
      return [withContent({ type: 'heading', attrs: { level: node.depth } }, convertInline(node.children))]
    case 'thematicBreak':
      return [{ type: 'horizontalRule' }]
    case 'blockquote':
      return [convertBlockquote(node.children)]
    case 'list':
      return [convertList(node)]
    case 'code': {
      const lineNumbers = /\{lineNumbers\}/.test(node.meta ?? '')
      const value = restoreRaw(node.value)
      return [withContent({ type: 'codeBlock', attrs: { language: normalizeLanguage(node.lang ?? null), lineNumbers } }, value ? [{ type: 'text', text: value }] : [])]
    }
    case 'math':
      return [{ type: 'blockMath', attrs: { latex: restoreRaw(node.value) } }]
    case 'table':
      return [convertTable(node)]
    case 'footnoteDefinition': {
      // dipnot tanımı: içerik kaybolmasın, "[^1]: …" metni olarak korunur
      const blocks = convertBlocks(node.children)
      const label = `[^${node.label ?? node.identifier}]: `
      const first = blocks[0]
      if (first?.type === 'paragraph') first.content = [{ type: 'text', text: label }, ...(first.content ?? [])]
      else blocks.unshift({ type: 'paragraph', content: [{ type: 'text', text: label.trim() }] })
      return mergeParagraphText(blocks)
    }
    default:
      return []
  }
}

function mergeParagraphText(blocks: JSONContent[]): JSONContent[] {
  for (const b of blocks) if (b.type === 'paragraph' && b.content) b.content = mergeText(b.content)
  return blocks
}

function withContent(node: JSONContent, content: JSONContent[]): JSONContent {
  return content.length ? { ...node, content } : node
}

function convertParagraph(children: PhrasingContent[]): JSONContent[] {
  // tek başına ![[yol.pdf]] → gömülü PDF
  const only = children.length === 1 ? children[0] : undefined
  const embed = only?.type === 'text' ? /^!\[\[([^\]\n]+\.pdf)\]\]$/i.exec(only.value.trim()) : null
  if (embed) return [{ type: 'pdfEmbed', attrs: { src: restoreText(embed[1]!) } }]
  // tek başına ![[Sayfa]] / ![[Sayfa#Başlık]] → sayfa gömmesi (dosya gömmeleri hariç)
  const page = only?.type === 'text' ? /^!\[\[([^[\]|\n]+)\]\]$/.exec(only.value.trim()) : null
  if (page && !/\.(?!md$)[a-z0-9]{2,5}$/i.test(page[1]!.split('#')[0]!.trim())) return [{ type: 'pageEmbed', attrs: { target: restoreText(page[1]!.trim()) } }]
  const meaningful = children.filter((c) => !(c.type === 'text' && !c.value.trim()) && c.type !== 'break')
  // yalnızca görsel (ve isteğe bağlı *alt yazı*) içeren paragraf → görsel bloğu
  const img = meaningful[0]
  if (img?.type === 'image' && (meaningful.length === 1 || (meaningful.length === 2 && meaningful[1]!.type === 'emphasis'))) {
    const cap = meaningful[1]
    const caption = cap?.type === 'emphasis' ? cap.children.map((c) => (c.type === 'text' ? restoreText(c.value) : '')).join('') : ''
    const m = /^(.*)\|(\d+)$/.exec(img.alt ?? '')
    return [{ type: 'image', attrs: { src: img.url, alt: m ? m[1]! : (img.alt ?? ''), width: m ? Number(m[2]) : null, caption } }]
  }
  // metin içindeki görseller paragrafı böler
  const out: JSONContent[] = []
  let run: PhrasingContent[] = []
  const flush = () => {
    const content = convertInline(run)
    if (content.length) out.push({ type: 'paragraph', content })
    run = []
  }
  for (const c of children) {
    if (c.type === 'image') {
      flush()
      out.push(...convertParagraph([c]))
    } else run.push(c)
  }
  flush()
  return out.length ? out : [{ type: 'paragraph' }]
}

function convertBlockquote(children: RootContent[]): JSONContent {
  const first = children[0]
  if (first?.type === 'paragraph' && first.children[0]?.type === 'text') {
    const head = first.children[0].value
    const m = /^\[!([a-z]+)(?:\|([^\]]+))?\][ \t]*([^\n]*)(?:\n([\s\S]*))?$/i.exec(head)
    if (m) {
      const type = (CALLOUT_TYPES as readonly string[]).includes(m[1]!.toLowerCase()) ? (m[1]!.toLowerCase() as CalloutType) : 'note'
      const restFirst: PhrasingContent[] = []
      if (m[4]) restFirst.push({ type: 'text', value: m[4] })
      restFirst.push(...first.children.slice(1))
      const body: JSONContent[] = []
      if (restFirst.some((c) => c.type !== 'text' || c.value.trim())) body.push(...convertParagraph(restFirst))
      body.push(...convertBlocks(children.slice(1)))
      return { type: 'callout', attrs: { type, icon: m[2] ?? null, title: restoreText(m[3]!.trim()) }, content: body.length ? body : [{ type: 'paragraph' }] }
    }
  }
  const content = convertBlocks(children)
  return { type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] }
}

function convertList(node: List): JSONContent {
  const isTask = node.children.some((li) => typeof li.checked === 'boolean')
  const items = node.children.map((li) => {
    const content = convertBlocks(li.children)
    const body = content.length ? content : [{ type: 'paragraph' }]
    return isTask ? { type: 'taskItem', attrs: { checked: li.checked === true }, content: body } : { type: 'listItem', content: body }
  })
  if (isTask) return { type: 'taskList', content: items }
  if (node.ordered) return { type: 'orderedList', attrs: { start: node.start ?? 1 }, content: items }
  return { type: 'bulletList', content: items }
}

function convertTable(node: Table): JSONContent {
  const align = node.align ?? []
  return {
    type: 'table',
    content: node.children.map((row, r) => ({
      type: 'tableRow',
      content: row.children.map((cell, c) => {
        const inline = convertInline(cell.children)
        return { type: r === 0 ? 'tableHeader' : 'tableCell', attrs: { align: align[c] ?? null }, content: [inline.length ? { type: 'paragraph', content: inline } : { type: 'paragraph' }] }
      })
    }))
  }
}

// --- satır içi ---

function convertInline(children: PhrasingContent[]): JSONContent[] {
  const out: JSONContent[] = []
  const htmlMarks: Mark[] = []
  walkInline(children, [], htmlMarks, out)
  return mergeText(out)
}

function walkInline(nodes: PhrasingContent[], marks: Mark[], htmlMarks: Mark[], out: JSONContent[]): void {
  for (const n of nodes) {
    switch (n.type) {
      case 'text':
        pushText(out, n.value.replace(/\n/g, ' '), [...marks, ...htmlMarks])
        break
      case 'strong':
        walkInline(n.children, [...marks, { type: 'bold' }], htmlMarks, out)
        break
      case 'emphasis':
        walkInline(n.children, [...marks, { type: 'italic' }], htmlMarks, out)
        break
      case 'delete':
        walkInline(n.children, [...marks, { type: 'strike' }], htmlMarks, out)
        break
      case 'link':
        walkInline(n.children, [...marks, { type: 'link', attrs: { href: n.url } }], htmlMarks, out)
        break
      case 'inlineCode':
        out.push(textNode(restoreRaw(n.value), [...marks, ...htmlMarks, { type: 'code' }]))
        break
      case 'inlineMath':
        out.push({ type: 'inlineMath', attrs: { latex: restoreRaw(n.value) } })
        break
      case 'break':
        out.push({ type: 'hardBreak' })
        break
      case 'html': {
        const h = parseInlineHtml(n.value)
        if (!h) {
          pushText(out, n.value, [...marks, ...htmlMarks])
        } else if (h.kind === 'break') {
          out.push({ type: 'hardBreak' })
        } else if (h.kind === 'open') {
          htmlMarks.push(h.mark === 'highlight' ? { type: 'highlight', attrs: { color: h.color } } : { type: 'underline' })
        } else {
          const idx = htmlMarks.map((m) => m.type).lastIndexOf(h.mark)
          if (idx >= 0) htmlMarks.splice(idx, 1)
        }
        break
      }
      case 'image':
        pushText(out, n.alt ?? '', [...marks, ...htmlMarks])
        break
      case 'footnoteReference':
        pushText(out, `[^${n.label ?? n.identifier}]`, [...marks, ...htmlMarks])
        break
      default:
        break
    }
  }
}

/** Metindeki [[wiki link]] ve ==vurgu== işaretlerini ayırır */
function pushText(out: JSONContent[], value: string, marks: Mark[]): void {
  if (!value) return
  const wiki = /\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/g
  let wlast = 0
  let found = false
  for (let m = wiki.exec(value); m; m = wiki.exec(value)) {
    found = true
    if (m.index > wlast) pushHighlights(out, value.slice(wlast, m.index), marks)
    out.push({ type: 'wikiLink', attrs: { target: restoreText(m[1]!.trim()), label: m[2] ? restoreText(m[2].trim()) : null } })
    wlast = m.index + m[0].length
  }
  if (found) {
    if (wlast < value.length) pushHighlights(out, value.slice(wlast), marks)
    return
  }
  pushHighlights(out, value, marks)
}

function pushHighlights(out: JSONContent[], value: string, marks: Mark[]): void {
  if (!value) return
  const re = /==([^=\s](?:[^=]*[^=\s])?)==/g
  let last = 0
  for (let m = re.exec(value); m; m = re.exec(value)) {
    if (m.index > last) out.push(textNode(restoreText(value.slice(last, m.index)), marks))
    out.push(textNode(restoreText(m[1]!), [...marks, { type: 'highlight', attrs: { color: null } }]))
    last = m.index + m[0].length
  }
  if (last < value.length) out.push(textNode(restoreText(value.slice(last)), marks))
}

function textNode(text: string, marks: Mark[]): JSONContent {
  const sorted = normalizeMarks(marks)
  return sorted.length ? { type: 'text', text, marks: sorted } : { type: 'text', text }
}

function normalizeMarks(marks: Mark[]): Mark[] {
  const seen = new Map<string, Mark>()
  for (const m of marks) seen.set(m.type, m)
  return [...seen.values()].sort((a, b) => MARK_ORDER.indexOf(a.type as never) - MARK_ORDER.indexOf(b.type as never))
}

function mergeText(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = []
  for (const n of nodes) {
    const prev = out[out.length - 1]
    if (n.type === 'text' && prev?.type === 'text' && JSON.stringify(prev.marks ?? []) === JSON.stringify(n.marks ?? [])) {
      prev.text = (prev.text ?? '') + (n.text ?? '')
    } else if (!(n.type === 'text' && !n.text)) {
      out.push(n)
    }
  }
  return out
}

export type { Nodes, Parents }
