import { create } from 'zustand'
import { DEFAULT_SETTINGS, type Deck, type Settings, type TagTypeMap, type TagTypeSchema, type TreeNode, type UpdateOffer } from '@shared/types'
import { kernel } from '../lib/kernel'

export interface Toast {
  id: number
  message: string
  kind: 'info' | 'error'
}

interface State {
  ready: boolean
  vaultPath: string | null
  tree: TreeNode[]
  currentId: string | null
  settings: Settings
  /** macOS sistem dili (dil ayarı 'system' iken kullanılır) */
  systemLocale: string
  sidebarVisible: boolean
  tocVisible: boolean
  expanded: Record<string, boolean>
  renamingId: string | null
  toasts: Toast[]
  /** köşedeki güncelleme penceresinde gösterilen sürüm (açılış denetimi ya da ayarlardan elle denetim) */
  updateOffer: UpdateOffer | null
  setUpdateOffer(offer: UpdateOffer | null): void
  overlay: 'search' | 'settings' | 'export' | 'guide' | 'history' | 'notion' | 'palette' | 'slides' | 'ai' | null
  /** odak modu: kenar çubuğu, içindekiler ve araç çubukları gizli */
  focusMode: boolean
  /** sayfa içi arama çubuğu (⌘F); nonce: açıkken yeniden basılınca kutuyu seçmek için */
  findOpen: boolean
  findNonce: number
  setFindOpen(open: boolean): void
  /** Sayfanın diskten yeniden okunmasını tetikler (örn. sürüm geri yükleme) */
  reloadToken: number
  reloadPage(): void
  init(): Promise<void>
  refreshTree(): Promise<void>
  openPage(id: string | null): void
  /** açık sekmeler (sayfa kimlikleri) ve etkin sekme; tek sekmede çubuk gizli */
  tabs: string[]
  activeTab: number
  /** bölünmüş ekranın sağ bölmesindeki sayfa */
  split: string | null
  openInNewTab(id: string): void
  selectTab(i: number): void
  closeTab(i: number): void
  openSplit(id: string | null): void
  /** sayfa alanında ne gösterilir: ana sayfa ya da açık sayfa */
  view: 'home' | 'page' | 'tag' | 'graph' | 'study' | 'tasks'
  openTasks(): void
  /** çalışma ekranı açılınca doğrudan başlatılacak deste */
  studyDeck: Deck | null
  openStudy(deck?: Deck): void
  /** graf görünümü: null = genel graf, kimlik = o sayfanın yerel grafı */
  graphFocus: string | null
  openGraph(focus: string | null): void
  /** etiket görünümünde gösterilen etiket */
  currentTag: string | null
  openTag(tag: string): void
  openHome(): void
  /** sabitlenen sayfa kimlikleri (kullanıcı sırası) */
  pins: string[]
  togglePin(id: string): Promise<void>
  setPins(ids: string[]): Promise<void>
  /** etiket tür şemaları (.kernel/types.json) */
  tagTypes: TagTypeMap
  refreshTypes(): Promise<void>
  setTagType(tag: string, schema: TagTypeSchema): Promise<void>
  removeTagType(tag: string): Promise<void>
  createPage(parentId: string | null): Promise<void>
  createCanvas(parentId: string | null): Promise<void>
  replaceNodeId(oldId: string, newId: string): void
  setSettings(patch: Partial<Settings>): Promise<void>
  toggleSidebar(): void
  toggleToc(): void
  toggleFocus(): void
  setExpanded(id: string, open: boolean): void
  setRenaming(id: string | null): void
  setOverlay(o: State['overlay']): void
  toast(message: string, kind?: Toast['kind']): void
}

let toastSeq = 0

const TABS_KEY = (vault: string) => `kernel.tabs:${vault}`
/** Sekmeler oturumlar arası hatırlanır (userData'daki tarayıcı deposu; kasaya yazılmaz) */
function loadTabs(vault: string, tree: TreeNode[]): { tabs: string[]; activeTab: number } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(TABS_KEY(vault)) ?? 'null') as { tabs?: unknown; activeTab?: unknown } | null
    if (!raw || !Array.isArray(raw.tabs)) return null
    const tabs = raw.tabs.filter((x): x is string => typeof x === 'string' && findNode(tree, x) !== null)
    if (tabs.length < 2) return null
    const activeTab = typeof raw.activeTab === 'number' ? Math.max(0, Math.min(raw.activeTab, tabs.length - 1)) : 0
    return { tabs, activeTab }
  } catch {
    return null
  }
}

function findNode(nodes: TreeNode[], id: string): TreeNode | null {
  for (const n of nodes) {
    if (n.id === id) return n
    const c = findNode(n.children, id)
    if (c) return c
  }
  return null
}

export const useStore = create<State>((set, get) => ({
  ready: false,
  vaultPath: null,
  tree: [],
  currentId: null,
  settings: DEFAULT_SETTINGS,
  systemLocale: 'tr-TR',
  sidebarVisible: true,
  tocVisible: false,
  focusMode: false,
  expanded: {},
  renamingId: null,
  toasts: [],
  findOpen: false,
  findNonce: 0,
  setFindOpen(open) {
    set((s) => ({ findOpen: open, findNonce: open ? s.findNonce + 1 : s.findNonce }))
  },
  updateOffer: null,
  overlay: null,
  reloadToken: 0,
  reloadPage: () => set((s) => ({ reloadToken: s.reloadToken + 1 })),

  async init() {
    const [info, systemLocale] = await Promise.all([kernel.vault.info(), kernel.app.locale().catch(() => 'tr-TR')])
    set({ systemLocale })
    if (!info) {
      set({ ready: true, vaultPath: null })
      return
    }
    const [settings, tree, pins, recent, tagTypes] = await Promise.all([
      kernel.settings.get(),
      kernel.pages.tree(),
      kernel.pins.list().catch(() => []),
      kernel.search.recent().catch(() => []),
      kernel.types.list().catch(() => ({}))
    ])
    // son açık sayfa: son açılanlardan ağaçta hâlâ var olan ilki, yoksa ilk sayfa
    const last = recent.find((r) => findNode(tree, r.id))?.id
    const saved = loadTabs(info.path, tree)
    const currentId = saved ? saved.tabs[saved.activeTab]! : (last ?? tree[0]?.id ?? null)
    // kasa değişince önceki kasadan kalan geçici sekmeler, bölme, etiket ve aramalar sıfırlanır
    set({
      ready: true,
      vaultPath: info.path,
      settings,
      tree,
      pins,
      tagTypes,
      currentId,
      tabs: saved?.tabs ?? [],
      activeTab: saved?.activeTab ?? 0,
      split: null,
      currentTag: null,
      graphFocus: null,
      studyDeck: null,
      findOpen: false,
      expanded: {},
      renamingId: null,
      overlay: null,
      view: settings.startView === 'home' ? 'home' : 'page'
    })
  },

  async refreshTree() {
    const [tree, pins] = await Promise.all([kernel.pages.tree(), kernel.pins.list().catch(() => get().pins)])
    const { currentId } = get()
    set({ tree, pins, currentId: currentId && findNode(tree, currentId) ? currentId : (tree[0]?.id ?? null) })
  },

  openPage(id) {
    set({ currentId: id, view: 'page' })
  },

  tabs: [],
  activeTab: 0,
  split: null,
  openInNewTab(id) {
    set((s) => {
      const base = s.tabs.length ? s.tabs : s.currentId ? [s.currentId] : []
      // zaten açık sayfa yeni sekme açmaz, kendi sekmesine geçer
      const open = base.indexOf(id)
      if (open >= 0) return { tabs: base.length > 1 ? base : [], activeTab: base.length > 1 ? open : 0, currentId: id, view: 'page', split: s.split === id ? null : s.split }
      return { tabs: [...base, id], activeTab: base.length, currentId: id, view: 'page' }
    })
  },
  selectTab(i) {
    const id = get().tabs[i]
    if (id) set({ activeTab: i, currentId: id, view: 'page', split: get().split === id ? null : get().split })
  },
  closeTab(i) {
    const s = get()
    if (s.tabs.length <= 1) return
    const tabs = s.tabs.filter((_, k) => k !== i)
    const activeTab = Math.min(i < s.activeTab ? s.activeTab - 1 : s.activeTab, tabs.length - 1)
    set({ tabs, activeTab, currentId: tabs[activeTab] ?? null, view: 'page' })
  },
  // aynı sayfa iki bölmede birden açılmaz (iki otomatik kayıt birbirini ezmesin)
  openSplit: (id) => set((s) => ({ split: id && id !== s.currentId ? id : null })),

  async createPage(parentId) {
    const node = await kernel.pages.create(parentId)
    if (parentId) set((s) => ({ expanded: { ...s.expanded, [parentId]: true } }))
    await get().refreshTree()
    set({ currentId: node.id, view: 'page' })
  },

  async createCanvas(parentId) {
    const node = await kernel.canvas.create(parentId)
    if (parentId) set((s) => ({ expanded: { ...s.expanded, [parentId]: true } }))
    await get().refreshTree()
    set({ currentId: node.id, view: 'page' })
  },

  replaceNodeId(oldId, newId) {
    if (oldId === newId) return
    set((s) => ({
      currentId: s.currentId === oldId ? newId : s.currentId,
      split: s.split === oldId ? newId : s.split,
      tabs: s.tabs.map((id) => (id === oldId ? newId : id))
    }))
  },

  async setSettings(patch) {
    // önce arayüzü güncelle (kontrollü bileşenler geri sıçramasın), sonra diske yaz
    set((s) => ({ settings: { ...s.settings, ...patch } }))
    const settings = await kernel.settings.set(patch)
    set({ settings })
  },

  toggleSidebar: () => set((s) => ({ sidebarVisible: !s.sidebarVisible })),
  toggleToc: () => set((s) => ({ tocVisible: !s.tocVisible })),
  toggleFocus: () => set((s) => ({ focusMode: !s.focusMode })),
  setExpanded: (id, open) => set((s) => ({ expanded: { ...s.expanded, [id]: open } })),
  setRenaming: (id) => set({ renamingId: id }),
  setOverlay: (overlay) => set({ overlay }),
  view: 'page',
  openHome: () => set({ view: 'home', overlay: null }),
  currentTag: null,
  graphFocus: null,
  studyDeck: null,
  openStudy: (deck) => set({ view: 'study', studyDeck: deck ?? null, overlay: null }),
  openTasks: () => set({ view: 'tasks', overlay: null }),
  openGraph: (focus) => set({ view: 'graph', graphFocus: focus, overlay: null }),
  openTag: (tag) => set({ view: 'tag', currentTag: tag, overlay: null }),
  pins: [],
  async togglePin(id) {
    const pins = get().pins
    const pinning = !pins.includes(id)
    await get().setPins(pinning ? [...pins, id] : pins.filter((p) => p !== id))
    if (pinning) window.dispatchEvent(new CustomEvent('kernel:tip', { detail: 'first-pin' }))
  },
  async setPins(ids) {
    set({ pins: ids })
    await kernel.pins.set(ids)
  },
  tagTypes: {},
  async refreshTypes() {
    const tagTypes = await kernel.types.list().catch(() => get().tagTypes)
    set({ tagTypes })
  },
  async setTagType(tag, schema) {
    const tagTypes = await kernel.types.set(tag, schema)
    set({ tagTypes })
  },
  async removeTagType(tag) {
    const tagTypes = await kernel.types.remove(tag)
    set({ tagTypes })
  },

  setUpdateOffer(offer) {
    set({ updateOffer: offer })
  },

  toast(message, kind = 'info') {
    const id = ++toastSeq
    set((s) => ({ toasts: [...s.toasts, { id, message, kind }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 4000)
  }
}))

export { findNode }

/** Sayfanın üst sayfalarının kimlikleri (kökten başlayarak) */
function ancestorsOf(nodes: TreeNode[], id: string, chain: string[] = []): string[] | null {
  for (const n of nodes) {
    if (n.id === id) return chain
    const found = ancestorsOf(n.children, id, [...chain, n.id])
    if (found) return found
  }
  return null
}

// açılan sayfa kenar çubuğunda görünsün: üst sayfaları açılır (kullanıcının kapattığı klasörler yalnızca sayfa değişince açılır)
useStore.subscribe((s, prev) => {
  if (!s.currentId || s.currentId === prev.currentId) return
  const chain = ancestorsOf(s.tree, s.currentId) ?? []
  if (chain.some((id) => !s.expanded[id])) useStore.setState({ expanded: { ...s.expanded, ...Object.fromEntries(chain.map((id) => [id, true])) } })
})

// Etkin sekme açık sayfayı izler; silinen sayfaların sekmeleri kapanır; sekmeler kaydedilir
useStore.subscribe((s, prev) => {
  // önce silinen sayfaların sekmeleri kapanır: etkin sekme silindiyse yerine ağacın ilk sayfası değil komşu sekme açılır
  if (s.tree !== prev.tree && s.tabs.length) {
    const alive = s.tabs.filter((id) => findNode(s.tree, id) !== null)
    if (alive.length !== s.tabs.length) {
      const kept = alive.indexOf(s.tabs[s.activeTab]!)
      const activeTab = kept >= 0 ? kept : Math.min(s.activeTab, Math.max(0, alive.length - 1))
      const currentId = alive[activeTab] ?? s.currentId
      const split = s.split && findNode(s.tree, s.split) && s.split !== currentId ? s.split : null
      useStore.setState({ tabs: alive.length > 1 ? alive : [], activeTab: alive.length > 1 ? activeTab : 0, currentId, split })
      return
    }
  }
  if (s.currentId !== prev.currentId && s.currentId && s.tabs.length && s.tabs[s.activeTab] !== s.currentId) {
    // sayfa başka bir sekmede zaten açıksa o sekmeye geçilir (aynı sayfa iki sekmede açılmaz)
    const open = s.tabs.indexOf(s.currentId)
    if (open >= 0) {
      useStore.setState({ activeTab: open, split: s.split === s.currentId ? null : s.split })
      return
    }
    const tabs = [...s.tabs]
    tabs[s.activeTab] = s.currentId
    useStore.setState({ tabs, split: s.split === s.currentId ? null : s.split })
    return
  }
  if (s.split && (s.tree !== prev.tree || s.split !== prev.split) && !findNode(s.tree, s.split)) useStore.setState({ split: null })
  // aynı sayfa iki bölmede görünmez (örn. sekme yokken açık sayfa çöpe atılınca ağacın ilk sayfası sağ bölmedeki sayfa olabilir)
  if (s.split && s.split === s.currentId && (s.currentId !== prev.currentId || s.split !== prev.split)) useStore.setState({ split: null })
  if ((s.tabs !== prev.tabs || s.activeTab !== prev.activeTab) && s.vaultPath) {
    try {
      localStorage.setItem(TABS_KEY(s.vaultPath), JSON.stringify({ tabs: s.tabs, activeTab: s.activeTab }))
    } catch {
      // depo kapalıysa sekmeler yalnızca bu oturumda kalır
    }
  }
})

