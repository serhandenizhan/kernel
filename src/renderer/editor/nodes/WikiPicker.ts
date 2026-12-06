import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import { PluginKey } from '@tiptap/pm/state'
import { filterPages, linkTargetFor } from '@core/wiki'
import { normalizeTr } from '@core/normalize-tr'
import { addBlockId, listBlocks } from '@core/blocks'
import { resolveWikiTarget } from '@core/wiki'
import { kernel } from '../../lib/kernel'
import { useStore } from '../../state/store'
import { useWikiMenu, type WikiItem } from '../ui/wiki-state'

/** Seçicide gösterilecek maddeler: eşleşen sayfalar + (tam eşleşme yoksa) "oluştur" maddesi */
export function wikiItems(query: string): WikiItem[] {
  const tree = useStore.getState().tree
  const q = query.trim()
  const pages: WikiItem[] = filterPages(tree, q).map((n) => ({ kind: 'page', id: n.id, title: n.title, path: n.path, target: linkTargetFor(tree, n.id), ...(n.icon ? { icon: n.icon } : {}) }))
  const exact = pages.some((p) => p.kind === 'page' && normalizeTr(p.title) === normalizeTr(q))
  return q && !exact ? [...pages, { kind: 'create', title: q, target: q }] : pages
}

const isOpen = (id: string) => {
  const s = useStore.getState()
  return s.currentId === id || s.split === id
}

/** "[[Not#^arama": o notun blokları. Açık sayfaya diskten yazılmaz: orada yalnızca kimliği olanlar listelenir */
async function blockItems(query: string): Promise<WikiItem[]> {
  const at = query.indexOf('#^')
  const name = query.slice(0, at).trim()
  const needle = normalizeTr(query.slice(at + 2).trim())
  const s = useStore.getState()
  const pageId = name ? resolveWikiTarget(s.tree, name) : s.currentId
  if (!pageId) return []
  const page = await kernel.pages.read(pageId)
  return listBlocks(page.markdown)
    .filter((b) => (b.id || (!page.readOnly && !isOpen(pageId))) && normalizeTr(`${b.text} ${b.id ?? ''}`).includes(needle))
    .slice(0, 30)
    .map((b) => ({ kind: 'block', title: b.text.slice(0, 80) || `^${b.id}`, target: name, pageId, line: b.line, blockId: b.id }))
}

/** Seçilen bloğun bağlantı hedefi; kimliği yoksa kaynak nota eklenir */
async function blockTarget(item: Extract<WikiItem, { kind: 'block' }>): Promise<string> {
  let id = item.blockId
  if (!id) {
    const page = await kernel.pages.read(item.pageId)
    const next = addBlockId(page.markdown, item.line)
    id = next.id
    await kernel.pages.write(item.pageId, { markdown: next.markdown, meta: page.meta })
  }
  return `${item.target}#^${id}`
}

// "[[" yazınca sayfa seçici (spec §12); seçilen sayfa [[Başlık]] olarak eklenir
export const WikiPicker = Extension.create({
  name: 'wikiPicker',
  addProseMirrorPlugins() {
    return [
      Suggestion<WikiItem>({
        editor: this.editor,
        char: '[[',
        pluginKey: new PluginKey('wikiPicker'),
        allowSpaces: true,
        startOfLine: false,
        items: ({ query }) => (query.includes('#^') ? blockItems(query) : wikiItems(query)),
        command: ({ editor, range, props }) => {
          const insert = (target: string) =>
            editor
              .chain()
              .focus()
              .deleteRange(range)
              .insertContent([{ type: 'wikiLink', attrs: { target, label: null } }, { type: 'text', text: ' ' }])
              .run()
          if (props.kind === 'block') void blockTarget(props).then(insert)
          else insert(props.target)
        },
        render: () => ({
          onStart: (p) => useWikiMenu.getState().show(p.items, p.command, p.clientRect?.() ?? null),
          onUpdate: (p) => useWikiMenu.getState().show(p.items, p.command, p.clientRect?.() ?? null),
          onKeyDown: ({ event }) => useWikiMenu.getState().key(event),
          onExit: () => useWikiMenu.getState().hide()
        })
      })
    ]
  }
})
