import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EditorContent, NodeViewWrapper, useEditor, type NodeViewProps } from '@tiptap/react'
import type { JSONContent } from '@tiptap/core'
import type { TreeNode } from '@shared/types'
import { findBlockById, stripBlockId } from '@core/blocks'
import { markdownToDoc } from '@core/markdown/parse'
import { sliceSection } from '@core/sections'
import { resolveWikiTarget, splitWikiTarget } from '@core/wiki'
import { kernel } from '../../lib/kernel'
import { useT } from '../../lib/i18n'
import { modKey } from '../../lib/platform'
import { useStore } from '../../state/store'
import { buildExtensions } from '../extensions'
import { openWikiTarget } from '../nodes/WikiLink'

const MAX_HEIGHT = 400

type State =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'no-heading'; heading: string }
  | { kind: 'no-block'; blockId: string }
  | { kind: 'ready'; doc: JSONContent; empty: boolean }

/** Gömme kartının gövdesi: salt okunur iç editör (iç gömmeler yalnızca link) */
function EmbedBody({ doc }: { doc: JSONContent }) {
  const editor = useEditor({ extensions: buildExtensions({ readOnly: true, nested: true }), content: doc, editable: false }, [doc])
  return <EditorContent editor={editor} className="page-embed-content" />
}

// ![[Sayfa]] kartı: başlık notu açar; içerik salt okunur, uzunsa kısaltılır; not değişince yenilenir
export function PageEmbedView({ node, extension }: NodeViewProps) {
  const t = useT()
  const target = String(node.attrs['target'] ?? '')
  const nested = (extension.options as { nested: boolean }).nested
  const { page, heading, blockId } = splitWikiTarget(target)
  const id = useStore((s) => resolveWikiTarget(s.tree, page))
  const title = useStore((s) => (id ? findTitle(s.tree, id) : null))
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)
  const body = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    if (!id) return setState({ kind: 'missing' })
    try {
      const p = await kernel.pages.read(id)
      if (blockId) {
        const block = findBlockById(p.markdown, blockId)
        if (block === null) return setState({ kind: 'no-block', blockId })
        const clean = stripBlockId(block, blockId)
        return setState({ kind: 'ready', doc: markdownToDoc(clean), empty: !clean.trim() })
      }
      const md = heading ? sliceSection(p.markdown, heading) : p.markdown
      if (md === null) return setState({ kind: 'no-heading', heading: heading! })
      setState({ kind: 'ready', doc: markdownToDoc(md), empty: !md.trim() })
    } catch {
      setState({ kind: 'missing' })
    }
  }, [id, heading, blockId])

  useEffect(() => {
    if (nested) return
    void load()
    // gömülen not uygulama içinde (links.changed) ya da dışarıda düzenlenince kart yenilenir
    const offLinks = kernel.events.onLinksChanged(() => void load())
    const offExt = kernel.events.onPageChangedExternally((changed: string) => changed === id && void load())
    return () => {
      offLinks()
      offExt()
    }
  }, [load, nested, id])

  useLayoutEffect(() => {
    const el = body.current
    if (!el) return
    const check = () => setOverflows(el.scrollHeight > MAX_HEIGHT + 8)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [state])

  const open = (e: React.MouseEvent) => {
    e.preventDefault()
    void openWikiTarget(target, modKey(e))
  }
  const label = (title ?? page) + (heading ? ` › ${heading}` : blockId ? ` › ^${blockId}` : '')

  // iç içe gömme: döngü olmasın diye yalnızca link
  if (nested) {
    return (
      <NodeViewWrapper className="page-embed nested" data-testid="page-embed-nested">
        <a className="wiki-link" href="#" onClick={open}>
          ↳ {label}
        </a>
      </NodeViewWrapper>
    )
  }

  return (
    <NodeViewWrapper className={`page-embed${state.kind === 'missing' ? ' missing' : ''}`} data-testid="page-embed" data-target={target}>
      <div className="page-embed-head" contentEditable={false}>
        <a className="page-embed-title" href="#" data-testid="page-embed-open" title={t('embed.open')} onClick={open}>
          {label}
        </a>
      </div>
      <div ref={body} className={`page-embed-body${expanded ? ' expanded' : ''}${overflows && !expanded ? ' clipped' : ''}`} style={expanded ? undefined : { maxHeight: MAX_HEIGHT }} contentEditable={false}>
        {state.kind === 'missing' && <p className="page-embed-note">{t('editor.pageNotFound', { target: page })}</p>}
        {state.kind === 'no-heading' && <p className="page-embed-note">{t('embed.headingMissing', { heading: state.heading })}</p>}
        {state.kind === 'no-block' && <p className="page-embed-note">{t('embed.blockMissing', { id: state.blockId })}</p>}
        {state.kind === 'ready' && (state.empty ? <p className="page-embed-note">{t('embed.empty')}</p> : <EmbedBody doc={state.doc} />)}
      </div>
      {overflows && (
        <button className="page-embed-more ghost-btn" data-testid="page-embed-toggle" contentEditable={false} onClick={() => setExpanded(!expanded)}>
          {expanded ? t('embed.collapse') : t('embed.expand')}
        </button>
      )}
    </NodeViewWrapper>
  )
}

function findTitle(nodes: TreeNode[], id: string): string | null {
  for (const n of nodes) {
    if (n.id === id) return n.title
    const c = findTitle(n.children, id)
    if (c) return c
  }
  return null
}
