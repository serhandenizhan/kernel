import { useMemo, useState } from 'react'
import type { TreeNode } from '@shared/types'
import { useStore } from '../state/store'
import { useT } from '../lib/i18n'
import { Icon } from '../assets/icons'

function flattenNotes(nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] {
  for (const n of nodes) {
    if (n.kind !== 'canvas') out.push(n)
    flattenNotes(n.children, out)
  }
  return out
}

/** Tuvale not kartı eklemek için aranabilir not seçici penceresi */
export function CanvasNotePicker({ onPick, onClose }: { onPick(node: TreeNode): void; onClose(): void }) {
  const t = useT()
  const tree = useStore((s) => s.tree)
  const [query, setQuery] = useState('')
  const notes = useMemo(() => flattenNotes(tree), [tree])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return notes
    return notes.filter((n) => n.title.toLowerCase().includes(q) || n.path.toLowerCase().includes(q))
  }, [notes, query])

  return (
    <div className="canvas-picker-backdrop" onClick={onClose}>
      <div className="canvas-picker glass" data-testid="canvas-note-picker" onClick={(e) => e.stopPropagation()}>
        <div className="canvas-picker-head">
          <span>{t('canvas.pickNoteTitle')}</span>
          <button type="button" className="icon-btn" aria-label={t('canvas.close')} onClick={onClose}>
            <Icon name="close" size={14} />
          </button>
        </div>
        <input
          className="canvas-picker-input"
          data-testid="canvas-note-search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('canvas.pickNotePlaceholder')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'Enter' && filtered[0]) onPick(filtered[0])
          }}
        />
        <div className="canvas-picker-list">
          {filtered.length === 0 ? (
            <div className="canvas-picker-empty">{t('canvas.noNotes')}</div>
          ) : (
            filtered.map((n) => (
              <button
                key={n.id}
                type="button"
                className="canvas-picker-item"
                data-testid="canvas-note-option"
                onClick={() => onPick(n)}
              >
                <Icon name="doc" size={14} />
                <span className="canvas-picker-title">{n.title}</span>
                <span className="canvas-picker-path">{n.path}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
