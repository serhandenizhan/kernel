import { useCallback, useEffect, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import type { JSONContent } from '@tiptap/core'
import type { TreeNode } from '@shared/types'
import { markdownToDoc } from '@core/markdown/parse'
import { sliceSection } from '@core/sections'
import { resolveWikiTarget } from '@core/wiki'
import { kernel } from '../lib/kernel'
import { useT } from '../lib/i18n'
import { modKey } from '../lib/platform'
import { useStore } from '../state/store'
import { buildExtensions } from '../editor/extensions'
import { Icon } from '../assets/icons'

type CardState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'no-heading'; heading: string }
  | { kind: 'ready'; doc: JSONContent; empty: boolean }

export function FilePreviewBody({ doc }: { doc: JSONContent }) {
  const editor = useEditor({ extensions: buildExtensions({ readOnly: true, nested: true }), content: doc, editable: false }, [doc])
  return <EditorContent editor={editor} className="canvas-file-content" />
}

function findTitle(nodes: TreeNode[], id: string): string | null {
  for (const n of nodes) {
    if (n.id === id) return n.title
    const c = findTitle(n.children, id)
    if (c) return c
  }
  return null
}

/** Tuval üzerindeki `file` kartı: notu salt okunur önizler, çift tıklamada notu açar */
export function CanvasFileCard({ file, subpath }: { file: string; subpath?: string }) {
  const t = useT()
  const target = file.replace(/\.md$/i, '')
  const heading = subpath && subpath.startsWith('#') && !subpath.startsWith('#^') ? subpath.slice(1) : null
  const id = useStore((s) => resolveWikiTarget(s.tree, target))
  const title = useStore((s) => (id ? findTitle(s.tree, id) : null))
  const [state, setState] = useState<CardState>({ kind: 'loading' })

  const load = useCallback(async () => {
    if (!id) {
      setState({ kind: 'missing' })
      return
    }
    try {
      const p = await kernel.pages.read(id)
      const md = heading ? sliceSection(p.markdown, heading) : p.markdown
      if (md === null) {
        setState({ kind: 'no-heading', heading: heading! })
        return
      }
      setState({ kind: 'ready', doc: markdownToDoc(md), empty: !md.trim() })
    } catch {
      setState({ kind: 'missing' })
    }
  }, [id, heading])

  useEffect(() => {
    void load()
    const offLinks = kernel.events.onLinksChanged(() => void load())
    const offExt = kernel.events.onPageChangedExternally((changed) => {
      if (changed === id) void load()
    })
    return () => {
      offLinks()
      offExt()
    }
  }, [load, id])

  const openNote = (e: React.MouseEvent) => {
    if (!id) return
    e.stopPropagation()
    if (modKey(e)) useStore.getState().openInNewTab(id)
    else useStore.getState().openPage(id)
  }

  const label = (title ?? target) + (heading ? ` › ${heading}` : '')

  return (
    <div className="canvas-file-card" onDoubleClick={openNote}>
      <div className="canvas-file-head">
        <Icon name="doc" size={13} />
        <span className="canvas-file-title">{label}</span>
        {id && (
          <button
            type="button"
            className="canvas-file-open icon-btn"
            data-testid="canvas-open-note"
            title={t('canvas.openNote')}
            onClick={openNote}
            onPointerDown={(e) => e.stopPropagation()}
          >
            ↗
          </button>
        )}
      </div>
      <div className="canvas-file-body">
        {state.kind === 'missing' && <p className="canvas-card-muted">{t('canvas.noteMissing', { file })}</p>}
        {state.kind === 'no-heading' && <p className="canvas-card-muted">{t('embed.headingMissing', { heading: state.heading })}</p>}
        {state.kind === 'ready' && (state.empty ? <p className="canvas-card-muted">{t('embed.empty')}</p> : <FilePreviewBody doc={state.doc} />)}
      </div>
    </div>
  )
}
