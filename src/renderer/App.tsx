import { useEffect, useState } from 'react'
import { useStore } from './state/store'
import { kernel } from './lib/kernel'
import { Sidebar } from './shell/Sidebar'
import { VaultPicker } from './shell/VaultPicker'
import { Toasts } from './shell/Toasts'
import { modKey, isMac } from './lib/platform'
import { isSlideShortcut } from '@core/keys'
import { UpdatePrompt } from './shell/UpdatePrompt'
import { PageView } from './shell/PageView'
import { SearchPalette } from './shell/SearchPalette'
import { CommandPalette } from './shell/CommandPalette'
import { SettingsDialog } from './shell/SettingsDialog'
import { TocPanel } from './shell/TocPanel'
import { ExportDialog } from './shell/ExportDialog'
import { GuidePage } from './guide/GuidePage'
import { HistoryPanel } from './shell/HistoryPanel'
import { ImportWizard } from './notion/ImportWizard'
import { AskVaultPanel } from './shell/AskVaultPanel'
import { Tour, TipBubble } from './guide/Tour'
import './guide/tips'
import { flushAll } from './editor/Editor'
import { SplitDrop, TabBar } from './shell/TabBar'
import { tNow, useLang } from './lib/i18n'
import { Icon } from './assets/icons'
import { FindBar } from './editor/ui/FindBar'
import { HomePage } from './home/HomePage'
import { TagPage } from './shell/TagPage'
import { GraphView } from './graph/GraphView'
import { StudyPage } from './study/StudyPage'
import { TasksPage } from './tasks/TasksPage'
import { SlideShow } from './slides/SlideShow'
import { CanvasView } from './canvas/CanvasView'
import { ErrorBoundary, PageCrashFallback } from './shell/ErrorBoundary'

function useTheme() {
  const settings = useStore((s) => s.settings)
  useEffect(() => {
    const root = document.documentElement
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
      root.dataset['theme'] = dark ? 'dark' : 'light'
    }
    apply()
    root.dataset['bodyFont'] = settings.bodyFont
    root.dataset['codeTheme'] = settings.codeTheme
    root.dataset['pageWidth'] = settings.pageWidth
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings.theme, settings.bodyFont, settings.codeTheme, settings.pageWidth])
}

/** Cmd+W: önce bölme, sonra sekme; tek sekme kaldıysa pencere kapanır */
function closeTabOrWindow() {
  const s = useStore.getState()
  if (s.split && s.view === 'page') s.openSplit(null)
  else if (s.tabs.length > 1) s.closeTab(s.activeTab)
  else window.close()
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // sunum modu modKey'den önce bakılır: Windows'ta Ctrl+Alt, AltGr sayılıp elenir
      if (isSlideShortcut(e, isMac)) {
        e.preventDefault()
        const st = useStore.getState()
        if (st.view === 'page' && st.currentId) st.setOverlay(st.overlay === 'slides' ? null : 'slides')
        return
      }
      if (!modKey(e)) return
      const s = useStore.getState()
      const k = e.key.toLowerCase()
      if (k === '\\') {
        e.preventDefault()
        s.toggleSidebar()
      } else if (k === 'n' && !e.shiftKey) {
        e.preventDefault()
        void s.createPage(null)
      } else if (k === 'n' && e.shiftKey) {
        e.preventDefault()
        void s.createPage(s.currentId)
      } else if (k === 'k') {
        e.preventDefault()
        s.setOverlay(s.overlay === 'search' ? null : 'search')
      } else if (k === ',') {
        e.preventDefault()
        s.setOverlay('settings')
      } else if (k === '/') {
        e.preventDefault()
        s.setOverlay(s.overlay === 'guide' ? null : 'guide')
      } else if (k === 'e' && !e.shiftKey) {
        e.preventDefault()
        if (s.currentId) s.setOverlay('export')
      } else if (k === 't' && e.shiftKey) {
        e.preventDefault()
        s.toggleToc()
      } else if (k === 'w' && !e.shiftKey) {
        e.preventDefault()
        closeTabOrWindow()
      } else if (k === 'p' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        s.setOverlay(s.overlay === 'palette' ? null : 'palette')
      } else if (k === 'f' && !e.shiftKey && !e.altKey) {
        // sayfa içi arama: yalnızca bir not açıkken
        if (s.view === 'page' && s.currentId) {
          e.preventDefault()
          s.setFindOpen(true)
        }
      } else if (k === 'f' && e.shiftKey) {
        e.preventDefault()
        s.toggleFocus()
      } else if (k === 'a' && e.shiftKey) {
        e.preventDefault()
        s.setOverlay(s.overlay === 'ai' ? null : 'ai')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export function App() {
  // dil değişince bütün arayüz yeniden çizilir (yeniden başlatma gerekmez)
  const lang = useLang()
  const ready = useStore((s) => s.ready)
  const vaultPath = useStore((s) => s.vaultPath)
  const sidebarVisible = useStore((s) => s.sidebarVisible)
  const focusMode = useStore((s) => s.focusMode)
  const split = useStore((s) => s.split)
  const overlay = useStore((s) => s.overlay)
  const view = useStore((s) => s.view)
  const currentId = useStore((s) => s.currentId)
  const tourDone = useStore((s) => s.settings.tourDone)
  const [pendingImport, setPendingImport] = useState(false)
  const [resumeImport, setResumeImport] = useState(false)
  // sihirbaz kapanınca devam modu sıfırlanır (sonraki açılış baştan başlar)
  useEffect(() => {
    if (overlay !== 'notion') setResumeImport(false)
  }, [overlay])
  useTheme()
  useShortcuts()

  useEffect(() => {
    void useStore.getState().init()
    // uygulama kapanırken bekleyen kaydı yap
    kernel.app.onFlushRequest(flushAll)
    const off = kernel.events.onTreeChanged(() => void useStore.getState().refreshTree())
    const offTypes = kernel.events.onTypesChanged(() => void useStore.getState().refreshTypes())
    void kernel.notion.pendingResume().then(setPendingImport).catch(() => undefined)
    const offToast = kernel.events.onToast((m, kind) => useStore.getState().toast(m, kind))
    const offMenu = kernel.events.onMenuCommand((cmd) => {
      const s = useStore.getState()
      if (cmd === 'settings') s.setOverlay('settings')
      else if (cmd === 'toggle-sidebar') s.toggleSidebar()
      else if (cmd === 'toggle-focus') s.toggleFocus()
      else if (cmd === 'palette') s.setOverlay('palette')
      else if (cmd === 'close-tab') closeTabOrWindow()
      else s.toggleToc()
    })
    return () => {
      off()
      offTypes()
      offToast()
      offMenu()
    }
  }, [])

  // kısayollar dinleniyor ve ilk veriler yüklendi: otomatik testler bu işareti bekler (erken basılan tuş kaybolmasın)
  useEffect(() => {
    if (ready) document.documentElement.dataset['ready'] = '1'
  }, [ready])

  if (!ready) return null
  if (!vaultPath) {
    return (
      <div className="app">
        <VaultPicker />
        <Toasts />
      </div>
    )
  }
  return (
    <div key={vaultPath} className={`app${sidebarVisible && !focusMode ? '' : ' sidebar-hidden'}${focusMode ? ' focus-mode' : ''}`} lang={lang}>
      {sidebarVisible && !focusMode && <Sidebar />}
      <main className="main">
        <div className="main-drag" />
        {!sidebarVisible && !focusMode && (
          <button className="icon-btn sidebar-show" data-testid="sidebar-show" title={tNow('sidebar.show')} aria-label={tNow('sidebar.show')} onClick={() => useStore.getState().toggleSidebar()}>
            <Icon name="sidebar" size={16} />
          </button>
        )}
        {!focusMode && <TabBar />}
        <FindBar />
        <div className="surfaces">
          <div className="page-surface">
            {/* hata olursa çökmeyen yedek ekrana düşer; sayfa veya görünüm değişince yeniden dener */}
            <ErrorBoundary
              resetKey={`${view}:${overlay}:${currentId ?? ''}`}
              fallback={
                <PageCrashFallback
                  title={tNow('error.pageCrashTitle')}
                  actionLabel={tNow('error.backHome')}
                  onHome={() => {
                    useStore.getState().setOverlay(null)
                    useStore.getState().openHome()
                  }}
                />
              }
            >
              {overlay === 'guide' ? <GuidePage /> : view === 'home' ? <HomePage /> : view === 'tag' ? <TagPage /> : view === 'graph' ? <GraphView /> : view === 'study' ? <StudyPage /> : view === 'tasks' ? <TasksPage /> : currentId?.startsWith('canvas:') ? <CanvasView canvasId={currentId} /> : <PageView />}
            </ErrorBoundary>
          </div>
          {split && view === 'page' && !overlay && (
            <div className="page-surface split-pane" data-testid="split-pane">
              <button className="glass-btn split-close" data-testid="split-close" aria-label={tNow('tabs.closeSplit')} onClick={() => useStore.getState().openSplit(null)}>
                ×
              </button>
              <ErrorBoundary resetKey={split} fallback={null}>
                {split.startsWith('canvas:') ? <CanvasView canvasId={split} secondary /> : <PageView pageId={split} secondary />}
              </ErrorBoundary>
            </div>
          )}
          {view === 'page' && !split && <SplitDrop />}
        </div>
        {!focusMode && <TocPanel />}
      </main>
      {overlay === 'search' && <SearchPalette />}
      {overlay === 'palette' && <CommandPalette />}
      {overlay === 'settings' && <SettingsDialog />}
      {overlay === 'export' && <ExportDialog />}
      {overlay === 'slides' && <SlideShow />}
      {overlay === 'history' && <HistoryPanel />}
      {overlay === 'notion' && <ImportWizard resume={resumeImport} />}
      {overlay === 'ai' && <AskVaultPanel />}
      {pendingImport && overlay !== 'notion' && (
        <div className="resume-banner glass" data-testid="notion-resume-banner">
          {tNow('notion.resumeBanner')}
          <button
            className="btn small primary"
            data-testid="notion-resume"
            onClick={() => {
              setPendingImport(false)
              setResumeImport(true)
              useStore.getState().setOverlay('notion')
            }}
          >
            {tNow('notion.resume')}
          </button>
        </div>
      )}
      {!tourDone && <Tour />}
      <TipBubble />
      <UpdatePrompt />
      <Toasts />
    </div>
  )
}
