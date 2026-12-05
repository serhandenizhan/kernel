import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { generateBlockId } from '@core/blocks'
import { linkTargetFor } from '@core/wiki'
import { ContextMenu, type MenuItem } from '../../shell/ContextMenu'
import { tNow } from '../../lib/i18n'
import type { MessageKey } from '@shared/i18n'
import { Icon } from '../../assets/icons'
import { useStore } from '../../state/store'
import { BLOCK_TYPES, currentBlockType } from '../block-types'
import { blockIdOfTextblock } from '../nodes/BlockIdHighlight'

interface Target {
  pos: number
  /** Liste içinde geziniliyorsa ilgili listItem/taskItem konumu */
  itemPos: number | null
  top: number
}

/** Blok kimliğinin ekleneceği/okunacağı iç metin bloğunu bulur */
function findBlockIdTarget(doc: PMNode, pos: number, itemPos: number | null): { textblockPos: number; node: PMNode } | null {
  const block = doc.nodeAt(pos)
  if (!block) return null
  if (block.type.name === 'paragraph' || block.type.name === 'heading') {
    return { textblockPos: pos, node: block }
  }
  if (block.type.name === 'bulletList' || block.type.name === 'orderedList' || block.type.name === 'taskList') {
    const liPos = itemPos ?? pos + 1
    const li = doc.nodeAt(liPos)
    const first = li?.firstChild
    if (first && first.isTextblock && !first.type.spec.code) return { textblockPos: liPos + 1, node: first }
    return null
  }
  if (block.type.name === 'blockquote' || block.type.name === 'callout') {
    let found: { textblockPos: number; node: PMNode } | null = null
    block.descendants((child, relPos) => {
      if (child.isTextblock && !child.type.spec.code) found = { textblockPos: pos + 1 + relPos, node: child }
      return !child.isTextblock
    })
    return found
  }
  return null
}

/** Tablo / kod bloğu: metin içi ek olmaz; Obsidian gibi hemen altına tek başına "^kimlik" paragrafı */
const standsAlone = (n: PMNode | null | undefined) => n?.type.name === 'table' || n?.type.name === 'codeBlock'

/** Belgedeki tüm mevcut blok kimliklerini toplar (çakışmasız kimlik üretimi için) */
function collectDocBlockIds(doc: PMNode): Set<string> {
  const ids = new Set<string>()
  doc.descendants((node) => {
    if (node.type.spec.code) return false
    if (!node.isTextblock) return true
    const id = blockIdOfTextblock(node)
    if (id) ids.add(id)
    return false
  })
  return ids
}

// Satırın solunda tutamak (altı nokta): sürükle-bırak ile blok taşıma, tıklayınca blok menüsü
export function BlockHandle({
  editor,
  container,
  pageId,
  onFlush
}: {
  editor: Editor
  container: HTMLElement | null
  pageId: string
  onFlush: () => Promise<boolean>
}) {
  const [target, setTarget] = useState<Target | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; pos: number; itemPos: number | null; header: string; turnable: boolean } | null>(null)
  const handleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!container) return
    const onMove = (e: MouseEvent) => {
      if (handleRef.current?.contains(e.target as Node)) return
      const view = editor.view
      const box = view.dom.getBoundingClientRect()
      if (e.clientY < box.top || e.clientY > box.bottom) return
      const hit = view.posAtCoords({ left: box.left + 8, top: e.clientY })
      if (!hit) return
      const $pos = view.state.doc.resolve(hit.pos)
      if ($pos.depth < 1 && !view.state.doc.nodeAt(hit.pos)) return
      const pos = $pos.depth >= 1 ? $pos.before(1) : hit.pos
      let itemPos: number | null = null
      for (let d = $pos.depth; d >= 1; d--) {
        const name = $pos.node(d).type.name
        if (name === 'listItem' || name === 'taskItem') {
          itemPos = $pos.before(d)
          break
        }
      }
      const dom = view.nodeDOM(pos) as HTMLElement | null
      if (!dom || !(dom instanceof HTMLElement)) return
      const cRect = container.getBoundingClientRect()
      const r = dom.getBoundingClientRect()
      const lineHeight = parseFloat(getComputedStyle(dom).lineHeight) || 24
      setTarget({ pos, itemPos, top: r.top - cRect.top + Math.min(r.height, lineHeight) / 2 - 11 })
    }
    container.addEventListener('mousemove', onMove)
    return () => container.removeEventListener('mousemove', onMove)
  }, [editor, container])

  if (!target || !editor.isEditable) return null

  const onDragStart = (e: React.DragEvent) => {
    const view = editor.view
    const sel = NodeSelection.create(view.state.doc, target.pos)
    view.dispatch(view.state.tr.setSelection(sel))
    const slice = sel.content()
    // ProseMirror'ın kendi sürükle-bırak akışını kullan (move: true → kaynak silinir)
    ;(view as unknown as { dragging: unknown }).dragging = { slice, move: true }
    const dom = view.nodeDOM(target.pos) as HTMLElement | null
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', view.state.doc.textBetween(sel.from, sel.to, '\n'))
    if (dom) e.dataTransfer.setDragImage(dom, 0, 0)
  }

  // tablo, görsel gibi metin olmayan bloklar için başlık satırında gösterilecek ad
  const otherLabel = (name: string): string => {
    const map: Record<string, MessageKey> = { table: 'block.type.table', image: 'block.type.image', callout: 'block.type.callout', blockMath: 'block.type.math', details: 'block.type.toggle', pdfEmbed: 'block.type.pdf', horizontalRule: 'block.type.divider' }
    return tNow(map[name] ?? 'block.type.block')
  }

  const open = (x: number, y: number, pos: number, itemPos: number | null) => {
    const node = editor.state.doc.nodeAt(pos)
    if (!node) return
    // metin bloklarında imleci bloğa koy: tür okunur ve "Dönüştür" o bloğa uygulanır
    if (node.isTextblock || ['bulletList', 'orderedList', 'taskList', 'blockquote'].includes(node.type.name)) {
      editor.commands.setTextSelection(Math.min(pos + (node.isTextblock ? 1 : 3), editor.state.doc.content.size))
    }
    const type = node.isTextblock || ['bulletList', 'orderedList', 'taskList', 'blockquote'].includes(node.type.name) ? currentBlockType(editor) : null
    setMenu({ x, y, pos, itemPos, header: type ? type.label() : otherLabel(node.type.name), turnable: !!type })
  }

  const copyBlockLink = async (pos: number, itemPos: number | null) => {
    const block = editor.state.doc.nodeAt(pos)
    const alone = standsAlone(block)
    const found = alone ? null : findBlockIdTarget(editor.state.doc, pos, itemPos)
    if (!found && !alone) return
    let id = found ? blockIdOfTextblock(found.node) : null
    if (alone) {
      const after = pos + block!.nodeSize
      const next = editor.state.doc.nodeAt(after)
      id = /^\^([a-zA-Z0-9-]+)$/.exec(next?.type.name === 'paragraph' ? next.textContent : '')?.[1] ?? null
      if (!id) {
        id = generateBlockId(collectDocBlockIds(editor.state.doc))
        const { schema } = editor.state
        editor.view.dispatch(editor.state.tr.insert(after, schema.nodes['paragraph']!.create(null, schema.text(`^${id}`))))
        await onFlush()
      }
    }
    if (!id && found) {
      id = generateBlockId(collectDocBlockIds(editor.state.doc))
      const text = found.node.textContent
      const suffix = !text || /[ \t]$/.test(text) ? `^${id}` : ` ^${id}`
      const insertPos = found.textblockPos + found.node.nodeSize - 1
      // işaret (kalın/kod vb.) bulaşmasın diye düz metin düğümü olarak ekle
      const tr = editor.state.tr.insert(insertPos, editor.state.schema.text(suffix))
      editor.view.dispatch(tr)
      await onFlush()
    }
    const pageTarget = linkTargetFor(useStore.getState().tree, pageId)
    if (!pageTarget) return
    const link = `[[${pageTarget}#^${id}]]`
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      // pano erişimi engellenirse sessiz geç
    }
    useStore.getState().toast(tNow('block.linkCopied'))
  }

  const items = (pos: number, itemPos: number | null, turnable: boolean): MenuItem[] => {
    const block = editor.state.doc.nodeAt(pos)
    const linkable = standsAlone(block) || !!findBlockIdTarget(editor.state.doc, pos, itemPos)
    // toggle: başlık = soru, içerik = cevap olan flashcard'a çevrilebilir (spec §12)
    const cardItem: MenuItem[] =
      block?.type.name === 'details'
        ? [
            {
              label: tNow(block.attrs['card'] ? 'block.unmarkCard' : 'block.markCard'),
              icon: 'card',
              onSelect: () => {
                editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'card', !block.attrs['card']))
              }
            }
          ]
        : []
    const turnInto: MenuItem[] = turnable
      ? [
          {
            label: tNow('block.turnInto'),
            icon: 'turn-into',
            onSelect: () => undefined,
            submenu: BLOCK_TYPES.map((t) => ({ label: t.label(), icon: t.icon, checked: t.active(editor), onSelect: () => t.apply(editor) }))
          }
        ]
      : []
    const copyLinkItem: MenuItem[] = linkable
      ? [
          {
            label: tNow('block.copyLink'),
            icon: 'link',
            separatorBefore: turnInto.length + cardItem.length > 0,
            onSelect: () => {
              void copyBlockLink(pos, itemPos)
            }
          }
        ]
      : []
    return [
      ...turnInto,
      ...cardItem,
      ...copyLinkItem,
      {
        label: tNow('block.duplicate'),
        icon: 'duplicate',
        separatorBefore: copyLinkItem.length === 0 && turnInto.length + cardItem.length > 0,
        onSelect: () => {
          const node = editor.state.doc.nodeAt(pos)
          if (node) editor.chain().focus().insertContentAt(pos + node.nodeSize, node.toJSON()).run()
        }
      },
      {
        label: tNow('block.delete'),
        icon: 'trash',
        danger: true,
        onSelect: () => {
          const node = editor.state.doc.nodeAt(pos)
          if (node) editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run()
        }
      }
    ]
  }

  return (
    <>
      <div
        ref={handleRef}
        className="block-handle"
        data-testid="block-handle"
        draggable
        title={tNow('block.handle')}
        style={{ top: target.top }}
        onDragStart={onDragStart}
        onClick={(e) => open(e.clientX, e.clientY, target.pos, target.itemPos)}
      >
        <Icon name="grip" size={14} />
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} header={menu.header} items={items(menu.pos, menu.itemPos, menu.turnable)} onClose={() => setMenu(null)} />}
    </>
  )
}
