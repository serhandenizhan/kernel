import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { markdownToDoc } from '@core/markdown/parse'
import { splitSlides, type Slide } from '@core/slides'
import { kernel } from '../lib/kernel'
import { useT } from '../lib/i18n'
import { useStore } from '../state/store'
import { activeEditor } from '../editor/Editor'
import { buildExtensions } from '../editor/extensions'

/** Tek slaydın gövdesi: salt okunur editör (matematik, kod, görsel, grafik, mermaid, callout çalışır) */
function SlideBody({ markdown }: { markdown: string }) {
  const editor = useEditor({ extensions: buildExtensions({ readOnly: true, nested: true }), content: markdownToDoc(markdown), editable: false }, [markdown])
  return <EditorContent editor={editor} className="slide-content" />
}

// Tam ekran sunum görünümü: notu --- (veya H1/H2) ile slaytlara böler
export function SlideShow() {
  const t = useT()
  const id = useStore((s) => s.currentId)
  const [slides, setSlides] = useState<Slide[] | null>(null)
  const [index, setIndex] = useState(0)
  const [showNotes, setShowNotes] = useState(false)
  const [hint, setHint] = useState(true)
  const stage = useRef<HTMLDivElement>(null)

  // kısayol ipucu ilk birkaç saniye görünür
  useEffect(() => {
    const timer = setTimeout(() => setHint(false), 5000)
    return () => clearTimeout(timer)
  }, [])

  const exit = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    useStore.getState().setOverlay(null)
  }, [])

  useEffect(() => {
    let alive = true
    void (async () => {
      if (!id) return setSlides([])
      // bekleyen düzenleme diske yazılsın, sunum güncel metni göstersin
      await activeEditor.flush?.()
      const p = await kernel.pages.read(id)
      if (alive) setSlides(splitSlides(p.markdown))
    })().catch(() => alive && setSlides([]))
    return () => {
      alive = false
    }
  }, [id])

  const count = slides?.length ?? 0

  const exportPdf = async () => {
    if (!id) return
    const theme = document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light'
    try {
      const res = await kernel.pdf.export(id, { pageSize: 'A4', margin: 'normal', showCover: false, pageNumbers: true, includeSubpages: false, theme, slides: true })
      if ('filePath' in res) useStore.getState().toast(t('slides.exported'))
    } catch {
      useStore.getState().toast(t('slides.exportError'), 'error')
    }
  }

  // yeni slayt en üstten başlar
  useEffect(() => {
    stage.current?.scrollTo(0, 0)
  }, [index])

  useEffect(() => {
    const go = (i: number) => setIndex(Math.max(0, Math.min(count - 1, i)))
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key
      let handled = true
      if (k === 'ArrowRight' || k === ' ' || k === 'PageDown') setIndex((i) => Math.min(count - 1, i + 1))
      else if (k === 'ArrowLeft' || k === 'PageUp') setIndex((i) => Math.max(0, i - 1))
      else if (k === 'Home') go(0)
      else if (k === 'End') go(count - 1)
      else if (k === 'ArrowDown') stage.current?.scrollBy(0, 120)
      else if (k === 'ArrowUp') stage.current?.scrollBy(0, -120)
      else if (k === 'n' || k === 'N') setShowNotes((v) => !v)
      else if (k === 'Escape') exit()
      else if (k === 'f' || k === 'F') {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
        else void document.documentElement.requestFullscreen().catch(() => undefined)
      } else handled = false
      if (handled) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    // yakalama aşamasında dinler: altta kalan editöre tuş geçmesin
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [count, exit])

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('a, button, .slide-notes')) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (e.clientX - rect.left < rect.width / 2) setIndex((i) => Math.max(0, i - 1))
    else setIndex((i) => Math.min(count - 1, i + 1))
  }

  const slide = slides?.[index]
  return (
    <div className="slideshow" data-testid="slideshow" role="dialog" aria-label={t('slides.title')} onClick={onClick}>
      <button className="slide-exit ghost-btn" data-testid="slide-exit" aria-label={t('slides.exit')} onClick={(e) => (e.stopPropagation(), exit())}>
        ×
      </button>
      <div ref={stage} className="slide-stage" data-testid="slide-stage">
        {slides && count === 0 && <p className="slide-empty">{t('slides.empty')}</p>}
        {slide && <SlideBody markdown={slide.markdown} />}
      </div>
      {showNotes && slide && (
        <aside className="slide-notes" data-testid="slide-notes">
          {slide.notes || t('slides.noNotes')}
        </aside>
      )}
      <div className="slide-tools">
        <button className="ghost-btn" data-testid="slide-notes-toggle" aria-pressed={showNotes} onClick={(e) => (e.stopPropagation(), setShowNotes((v) => !v))}>
          {t('slides.notes')}
        </button>
        <button className="ghost-btn" data-testid="slide-pdf" disabled={!count} onClick={(e) => (e.stopPropagation(), void exportPdf())}>
          {t('slides.pdf')}
        </button>
      </div>
      {hint && count > 0 && (
        <div className="slide-hint" data-testid="slide-hint">
          {t('slides.hint')}
        </div>
      )}
      {count > 0 && (
        <div className="slide-counter" data-testid="slide-counter">
          {index + 1} / {count}
        </div>
      )}
    </div>
  )
}
