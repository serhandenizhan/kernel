import { useEffect, useRef, useState } from 'react'
import type { PageData } from '@shared/types'
import { findNode, useStore } from '../state/store'
import { tNow } from '../lib/i18n'
import { isUntitled } from '@shared/i18n'
import { kernel } from '../lib/kernel'
import { PageEditor, activeEditor } from '../editor/Editor'
import { PageHeader } from './PageHeader'
import { PropertiesPanel } from './PropertiesPanel'
import { Backlinks } from './Backlinks'

// Seçili sayfa: başlık alanı + editör
export function PageView({ pageId, secondary = false }: { pageId?: string; secondary?: boolean } = {}) {
  const storeId = useStore((s) => s.currentId)
  const currentId = pageId ?? storeId
  const reloadToken = useStore((s) => s.reloadToken)
  const [page, setPage] = useState<PageData | null>(null)

  useEffect(() => {
    let alive = true
    setPage(null)
    if (!currentId) return
    kernel.pages
      .read(currentId)
      .then((p) => alive && setPage(p))
      .catch(() => alive && useStore.getState().toast(tNow('page.openFailed'), 'error'))
    return () => {
      alive = false
    }
  }, [currentId, reloadToken])

  if (!currentId) {
    return (
      <div className="empty-state">
        <h2>{tNow('page.emptyTitle')}</h2>
        <span>{tNow('page.emptyHint')}</span>
        <button className="btn primary" onClick={() => void useStore.getState().createPage(null)}>
          {tNow('page.new')}
        </button>
      </div>
    )
  }
  if (!page || page.id !== currentId) return null
  return (
    <article className="page" key={`${page.id}:${reloadToken}`}>
      {!page.readOnly && !secondary && <PageHeader initialMeta={page.meta} />}
      <div className="page-column">
        <TitleField page={page} />
        {!page.readOnly && !secondary && <PropertiesPanel pageId={page.id} initial={page.properties ?? {}} />}
        <PageEditor page={page} secondary={secondary} />
        <Backlinks pageId={page.id} />
      </div>
    </article>
  )
}

/** Şablondan yeni oluşturulan sayfa: açılınca başlık seçili odaklanır (yazılan ad hazır adın yerine geçer) */
export const titleFocusRequest: { id: string | null } = { id: null }

function TitleField({ page }: { page: PageData }) {
  const [title, setTitle] = useState(isUntitled(page.title) ? '' : page.title)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)

  const committed = useRef(page.title)
  const chain = useRef<Promise<void>>(Promise.resolve())

  // sayfa başka yerden (kenar çubuğu, sağ tık) yeniden adlandırılırsa başlık alanı da güncellenir; yazarken dokunulmaz
  const treeTitle = useStore((s) => findNode(s.tree, page.id)?.title)
  useEffect(() => {
    if (!treeTitle || treeTitle === committed.current || document.activeElement === ref.current) return
    committed.current = treeTitle
    setTitle(isUntitled(treeTitle) ? '' : treeTitle)
  }, [treeTitle])

  // yeni (Adsız) sayfada, yalnızca açılışta başlığa odaklan
  useEffect(() => {
    if (titleFocusRequest.id === page.id) {
      titleFocusRequest.id = null
      ref.current?.focus()
      ref.current?.select()
    } else if (isUntitled(committed.current)) ref.current?.focus()
  }, [page.id])

  useEffect(() => {
    const el = ref.current
    if (el) {
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }
  }, [title])

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  // Enter, blur ve zamanlayıcı aynı anda tetikleyebilir: yeniden adlandırmalar sırayla ve bir kez yapılır
  const commit = (value: string): Promise<void> => {
    if (timer.current) clearTimeout(timer.current)
    const next = value.trim() || tNow('page.untitled')
    const job = chain.current.then(async () => {
      if (next === committed.current) return
      const node = await kernel.pages.rename(page.id, next)
      committed.current = node.title
      await useStore.getState().refreshTree()
    })
    chain.current = job.catch(() => useStore.getState().toast(tNow('page.renameFailed'), 'error'))
    return chain.current
  }

  return (
    <textarea
      ref={ref}
      className="page-title"
      data-testid="page-title"
      rows={1}
      placeholder={tNow('page.untitled')}
      value={title}
      onChange={(e) => {
        const v = e.target.value.replace(/\n/g, '')
        setTitle(v)
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => void commit(v), 500)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          void commit(title)
          // TipTap'in focus komutu bir kare gecikir; hemen yazılan harf başlığa kaçmasın diye senkron odakla
          const ed = activeEditor.editor
          if (ed && !ed.isDestroyed) {
            ed.view.focus()
            ed.commands.setTextSelection(1)
          }
        }
      }}
      onBlur={() => void commit(title)}
    />
  )
}
