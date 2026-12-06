import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import { extractBlockId, type BlockIdMatch } from '@core/blocks'

/** Metin bloğunun sonundaki geçerli ^kimlik ekini bulur (kod işareti ve boşluksuz yazımlar hariç) */
export function matchBlockIdInTextblock(node: PMNode): (BlockIdMatch & { lastChildSize: number }) | null {
  if (!node.isTextblock || node.type.spec.code || node.childCount === 0) return null
  const last = node.lastChild
  if (!last?.isText || !last.text || last.marks.some((m) => m.type.name === 'code')) return null
  const m = extractBlockId(last.text)
  if (!m) return null
  // önünde başka düğüm/işaret varsa ^ öncesinde boşluk olmalı (**kalın**^id sayılmaz)
  if (m.start === 0 && !/^[ \t]/.test(last.text) && node.childCount > 1) return null
  return { ...m, lastChildSize: last.nodeSize }
}

/** Metin bloğunun blok kimliğini döndürür; yoksa null */
export function blockIdOfTextblock(node: PMNode): string | null {
  return matchBlockIdInTextblock(node)?.id ?? null
}

// Blok sonundaki " ^abc123" ekini sönük/üzerine gelince görünür biçimler ve DOM'a data-block-id yazar
function decorate(doc: PMNode, flashId: string | null): DecorationSet {
  const decos: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false
    if (!node.isTextblock) return true
    const m = matchBlockIdInTextblock(node)
    if (!m) return false
    const id = m.id.toLowerCase()
    const lastStart = pos + node.nodeSize - 1 - m.lastChildSize
    const attrs: Record<string, string> = { 'data-block-id': id }
    if (flashId === id) attrs['class'] = 'block-flash'
    decos.push(Decoration.node(pos, pos + node.nodeSize, attrs))
    // tek başına "^kimlik" satırı tablo / kod bloğuna aittir: vurgu önceki bloğa da uygulanır
    const before = flashId === id && node.textContent.trim().toLowerCase() === `^${id}` ? doc.resolve(pos).nodeBefore : null
    if (before) decos.push(Decoration.node(pos - before.nodeSize, pos, { class: 'block-flash' }))
    decos.push(Decoration.inline(lastStart + m.start, lastStart + m.end, { class: 'block-id' }))
    return false
  })
  return DecorationSet.create(doc, decos)
}

interface PluginState {
  decos: DecorationSet
  flashId: string | null
}

export const BlockIdHighlight = Extension.create({
  name: 'blockIdHighlight',
  addProseMirrorPlugins() {
    const key = new PluginKey<PluginState>('blockIdHighlight')
    return [
      new Plugin<PluginState>({
        key,
        state: {
          init: (_c, state) => ({ decos: decorate(state.doc, null), flashId: null }),
          apply: (tr, prev) => {
            const meta = tr.getMeta(key) as { flashId: string | null } | undefined
            const flashId = meta !== undefined ? meta.flashId : prev.flashId
            if (!tr.docChanged && meta === undefined) return prev
            return { decos: decorate(tr.doc, flashId), flashId }
          }
        },
        view(editorView) {
          let timer: ReturnType<typeof setTimeout> | null = null
          const onFlash = (e: Event) => {
            // gömülü kart içindeki salt okunur editör vurgulanmaz
            if (editorView.isDestroyed || editorView.dom.closest('.page-embed')) return
            const id = String((e as CustomEvent<string>).detail ?? '').toLowerCase()
            if (!id) return
            if (timer) clearTimeout(timer)
            editorView.dispatch(editorView.state.tr.setMeta(key, { flashId: id }))
            timer = setTimeout(() => {
              if (!editorView.isDestroyed) editorView.dispatch(editorView.state.tr.setMeta(key, { flashId: null }))
            }, 1700)
          }
          window.addEventListener('kernel:flash-block', onFlash)
          return {
            destroy() {
              if (timer) clearTimeout(timer)
              window.removeEventListener('kernel:flash-block', onFlash)
            }
          }
        },
        props: { decorations: (state) => key.getState(state)?.decos }
      })
    ]
  }
})
