import { Node, mergeAttributes } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { PageEmbedView } from '../ui/PageEmbedView'

export interface PageEmbedOptions {
  /** gömülen notun içinde çizilirken true: iç gömmeler yalnızca link olur (döngü ve sonsuz iç içelik olmaz) */
  nested: boolean
}

// ![[Sayfa]] / ![[Sayfa#Başlık]]: başka bir notun içeriğini salt okunur kart olarak gösterir
export const PageEmbed = Node.create<PageEmbedOptions>({
  name: 'pageEmbed',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addOptions: () => ({ nested: false }),
  addAttributes() {
    return { target: { default: '' } }
  },
  parseHTML: () => [{ tag: 'div[data-page-embed]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-page-embed': node.attrs['target'], class: 'page-embed' }), `![[${String(node.attrs['target'])}]]`],
  addNodeView() {
    return ReactNodeViewRenderer(PageEmbedView)
  }
})
