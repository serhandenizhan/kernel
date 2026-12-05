// Ana süreç, preload ve arayüz arasında paylaşılan tipler
import type { TaskGroup, TaskGroupKey, TaskItem, TaskPriority } from '../core/tasks'

export type { TaskGroup, TaskGroupKey, TaskItem, TaskPriority }
import type { QueryRecord } from '@core/query/types'
export type { QueryRecord }
import type { ViewRow } from '@core/views/query'
export type { ViewRow }

export interface PageMeta {
  id: string
  icon?: string
  cover?: string
  coverPosition?: number
  /** Unsplash kapağında fotoğrafçı adı ("Ad · Unsplash") ve profil bağlantısı */
  coverCredit?: string
  coverCreditUrl?: string
  created: string
  updated: string
  tags?: string[]
}

/** Ana sayfa için sayfa özeti (frontmatter tarihleri ve kapakla) */
export interface PageSummary {
  id: string
  title: string
  path: string
  parentId: string | null
  icon?: string
  cover?: string
  created?: string
  updated?: string
  childCount: number
}

export interface HomeItem {
  id: string
  title: string
  icon?: string
  /** en üst seviyedeki atanın (dersin) başlığı; üst seviye sayfada yok */
  parentTitle?: string
  /** ilgili tarih (ISO): düzenlenme ya da oluşturulma */
  at?: string
}

export interface HomeCourse {
  id: string
  title: string
  icon?: string
  cover?: string
  childCount: number
  descendantCount: number
  /** alt sayfalar dahil en yeni düzenleme */
  lastUpdated?: string
}

export interface HomeData {
  courses: HomeCourse[]
  pins: HomeItem[]
  recentEdited: HomeItem[]
  recentAdded: HomeItem[]
  /** tam 84 gün, bugünle biter, eskiden yeniye */
  activity: { day: string; count: number }[]
  totalPages: number
}

export interface TreeNode {
  id: string
  title: string
  /** Kasaya göre göreli yol, örn. "Lineer Cebir/Özdeğerler.md" */
  path: string
  /** Düğüm türü: varsayılan Markdown sayfası veya JSON Canvas tuvali */
  kind?: 'page' | 'canvas'
  icon?: string
  /** frontmatter `aliases`: [[link]] bu adlarla da sayfaya çözümlenir */
  aliases?: string[]
  children: TreeNode[]
}

export interface CanvasFileData {
  id: string
  title: string
  path: string
  raw: string
  readOnly?: boolean
}

export interface PageData {
  id: string
  title: string
  path: string
  meta: PageMeta
  /** Kernel'in tanımadığı frontmatter alanları (özellik paneli): Obsidian / ikinci beyin alanları */
  properties?: Record<string, unknown>
  markdown: string
  /** Bozuk frontmatter ya da ikili veri: dosyayı korumak için düzenlenemez */
  readOnly?: boolean
}

export interface SearchHit {
  id: string
  title: string
  path: string
  snippet: string
  score: number
}

export interface HistoryEntry {
  /** "20261104T101500123" (UTC) */
  versionId: string
  time: string
  size: number
}

export interface ImportReport {
  rootPageId: string
  pages: number
  files: number
  failedFiles: { page: string; url: string }[]
  unsupported: { page: string; type: string }[]
  notes: string[]
  mismatches: { page: string; notion: number; kernel: number }[]
  /** Notion'dan okunamayan sayfalar (aktarım bunları atlayıp sürer) */
  failedPages: { page: string; error: string }[]
}

export type ImportProgress = { phase: 'scanning' | 'importing' | 'done' | 'error' | 'canceled'; pagesDone: number; pagesTotal: number; current?: string; report?: ImportReport; error?: string }

export interface PdfOptions {
  pageSize: 'A4' | 'Letter'
  margin: 'narrow' | 'normal' | 'wide'
  showCover: boolean
  pageNumbers: boolean
  includeSubpages: boolean
  theme: 'light' | 'dark'
  /** her slayt ayrı bir yatay sayfa (sunum dışa aktarımı) */
  slides?: boolean
}

export interface PasteSettings {
  stripCitations: boolean
  latexLineHeuristic: boolean
  unfencedCodeHeuristic: boolean
}

/** Arayüz dili */
export type Lang = 'tr' | 'en' | 'de'

export interface Settings {
  theme: 'system' | 'light' | 'dark'
  /** yazı tipi paketi — plex: Fraunces başlık + IBM Plex Sans gövde + IBM Plex Mono kod (varsayılan); bricolage: Bricolage Grotesque + Figtree + DM Mono; sans: sistem (SF Pro); serif: New York */
  /** kod bloğu teması: auto uygulama temasını izler (klasik açık / koyu) */
  codeTheme: 'auto' | 'classic-light' | 'classic-dark' | 'claude-light' | 'claude-dark' | 'dracula' | 'solarized-light'
  bodyFont: 'plex' | 'bricolage' | 'editorial' | 'space' | 'book' | 'rounded' | 'serif' | 'sans'
  pageWidth: 'narrow' | 'normal' | 'wide'
  paste: PasteSettings
  tips: { enabled: boolean; seen: string[] }
  tourDone: boolean
  backup: { enabled: boolean; folder: string | null; keep: number }
  /** 'system': macOS dili (tr/en/de değilse Türkçe) */
  language: Lang | 'system'
  /** açılışta ana sayfa ya da son açık sayfa */
  startView: 'home' | 'last'
  /** açılışta GitHub'daki son sürümü denetle; skipped: "Bu sürümü atla" denen sürüm */
  updates: { check: boolean; skipped: string | null }
  /** Anthropic model kimliği */
  aiModel: string
  /** 'subscription': kurulu Claude Code CLI; 'api': Anthropic API anahtarı */
  aiProvider: 'subscription' | 'api'
  /** ayar dosyası şema sürümü (göçler için) */
  schema: number
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  codeTheme: 'auto',
  bodyFont: 'plex',
  pageWidth: 'normal',
  paste: { stripCitations: true, latexLineHeuristic: true, unfencedCodeHeuristic: true },
  tips: { enabled: true, seen: [] },
  tourDone: false,
  backup: { enabled: false, folder: null, keep: 14 },
  language: 'system',
  startView: 'home',
  updates: { check: true, skipped: null },
  aiModel: 'claude-sonnet-5-5',
  aiProvider: 'subscription',
  schema: 3
}

/** Yeni sürüm bilgisi (GitHub releases) */
export interface UpdateOffer {
  version: string
  url: string
  page: string
  notes: string
  /** uygulama içinde kurulabilir mi (değilse İndir tarayıcıda açar) */
  install: string | null
  /** çalışan sürüm */
  current: string
}

/** Unsplash arama sonucu (önizleme data: adresiyle gelir) */
export interface UnsplashThumb {
  id: string
  alt: string
  author: string
  thumb: string
}

export interface KernelApi {
  vault: {
    info(): Promise<{ path: string } | null>
    choose(create?: boolean): Promise<{ path: string } | null>
    reveal(id: string): Promise<void>
  }
  pages: {
    tree(): Promise<TreeNode[]>
    read(id: string): Promise<PageData>
    write(id: string, input: { markdown: string; meta: PageMeta }): Promise<{ updated: string }>
    create(parentId: string | null, title?: string): Promise<TreeNode>
    rename(id: string, title: string): Promise<TreeNode>
    move(id: string, parentId: string | null, index: number): Promise<void>
    trash(id: string): Promise<void>
    /** tek bir özelliği yazar; value undefined ise siler */
    setProperty(id: string, key: string, value: unknown): Promise<void>
  }
  canvas: {
    create(parentId: string | null, title?: string): Promise<TreeNode>
    read(id: string): Promise<CanvasFileData>
    write(id: string, raw: string): Promise<void>
  }
  attachments: {
    save(bytes: Uint8Array, ext: string, nameHint?: string): Promise<string>
    fetchRemote(url: string): Promise<string | null>
  }
  search: {
    query(q: string, limit?: number): Promise<SearchHit[]>
    recent(): Promise<TreeNode[]>
  }
  pdf: {
    export(id: string, options: PdfOptions): Promise<{ filePath: string } | { canceled: true }>
  }
  exportAs: {
    markdown(id: string, includeSubpages: boolean): Promise<{ filePath: string } | { canceled: true }>
    html(id: string, options: PdfOptions): Promise<{ filePath: string } | { canceled: true }>
  }
  history: {
    list(id: string): Promise<HistoryEntry[]>
    /** Sürümün gövde Markdown'ı (frontmatter hariç) */
    read(id: string, versionId: string): Promise<string>
    restore(id: string, versionId: string): Promise<void>
  }
  notion: {
    connect(token: string): Promise<{ ok: true; workspace: string } | { ok: false; error: string }>
    connected(): Promise<boolean>
    disconnect(): Promise<void>
    pages(): Promise<{ id: string; title: string; icon?: string }[]>
    start(ids: string[]): Promise<void>
    resume(): Promise<void>
    cancel(): Promise<void>
    pendingResume(): Promise<boolean>
    onProgress(cb: (p: ImportProgress) => void): () => void
  }
  /** [[link]] dizini (spec §12) */
  links: {
    backlinks(id: string): Promise<Backlink[]>
    graph(): Promise<GraphData>
  }
  /** flashcard çalışması (spec §12) */
  study: {
    decks(): Promise<DeckInfo[]>
    /** exam: vadeye bakmadan tüm kartlar, karışık */
    session(deck: Deck, exam: boolean): Promise<StudyCard[]>
    review(cardId: string, rating: ReviewRating): Promise<void>
    dueCount(): Promise<number>
  }
  tags: {
    list(): Promise<TagCount[]>
    pages(tag: string): Promise<TaggedPage[]>
    forPage(id: string): Promise<string[]>
  }
  /** etiket tür şemaları (.kernel/types.json) */
  types: {
    list(): Promise<TagTypeMap>
    set(tag: string, schema: TagTypeSchema): Promise<TagTypeMap>
    remove(tag: string): Promise<TagTypeMap>
  }
  /** kasadaki görevlerin (- [ ] / - [x]) dizini ve güvenli satır güncellemesi */
  tasks: {
    list(): Promise<TaskItem[]>
    toggle(noteId: string, line: number, expectedRaw: string): Promise<{ ok: boolean }>
  }
  /** sorgu bloğu için tüm not kayıtları */
  query: {
    records(): Promise<QueryRecord[]>
  }
  /** veritabanı görünümleri */
  views: {
    rows(): Promise<ViewRow[]>
    createNote(input: { folder?: string; title?: string; properties?: Record<string, unknown> }): Promise<TreeNode>
  }
  /** ana sayfa verisi (spec §18.2) */
  home: { data(): Promise<HomeData> }
  /** sabitlenen sayfalar (.kernel/pins.json) */
  pins: {
    list(): Promise<string[]>
    set(ids: string[]): Promise<void>
  }
  templates: {
    list(): Promise<string[]>
    create(parentId: string | null, name: string): Promise<TreeNode>
    saveAs(id: string, name: string): Promise<string>
  }
  backup: {
    now(): Promise<{ filePath: string } | { error: string }>
    status(): Promise<{ last: string | null }>
    chooseFolder(): Promise<string | null>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
  }
  /** cb: kaydedilmemiş değişiklik kalmadıysa true */
  updates: {
    /** yeni ve atlanmamış sürüm varsa bilgisi, yoksa null */
    check(): Promise<UpdateOffer | null>
    /** indirme adresini varsayılan tarayıcıda açar (yalnızca bu deponun sürüm adresleri) */
    open(url: string): Promise<void>
    /** ayarlardan elle denetim (açılış ayarı ve atlanan sürüm yok sayılır) */
    checkNow(): Promise<{ status: 'available' | 'current' | 'error'; current: string; offer?: UpdateOffer }>
    /** son denetimde bulunan sürümü indirip kurar ve yeniden başlatır; kendini güncelleyemiyorsa 'manual' */
    install(): Promise<'restarting' | 'manual'>
    /** indirme ilerlemesi (0–1) */
    onProgress(cb: (ratio: number) => void): () => void
  }
  unsplash: {
    /** Unsplash anahtarı kayıtlı mı */
    status(): Promise<{ hasKey: boolean }>
    setKey(key: string): Promise<void>
    search(query: string, page: number): Promise<{ ok: true; photos: UnsplashThumb[]; totalPages: number } | { ok: false; error: 'no-key' | 'invalid-key' | 'rate-limit' | 'network' }>
    /** seçilen fotoğrafı kasaya kapak görseli olarak kaydeder */
    pick(id: string): Promise<{ src: string; credit: string; creditUrl: string }>
    /** yalnızca unsplash.com bağlantıları açılır */
    open(url: string): Promise<void>
  }
  ai: {
    /** Anthropic API anahtarı kayıtlı mı */
    status(): Promise<{ hasKey: boolean; hasCli: boolean }>
    setKey(key: string): Promise<void>
    ask(question: string): Promise<{ ok: true; requestId: string; sources: AiSource[] } | { ok: false; error: AiError }>
    cancel(requestId: string): Promise<void>
    onStream(cb: (ev: AiStreamEvent) => void): () => void
  }
  app: {
    onFlushRequest(cb: () => Promise<boolean>): void
    /** macOS sistem dili (örn. "tr-TR") */
    locale(): Promise<string>
    /** process.platform (darwin / win32 / linux) */
    platform: string
  }
  events: {
    onTreeChanged(cb: () => void): () => void
    onPageChangedExternally(cb: (id: string) => void): () => void
    /** Ana süreçten gelen bildirim (örn. otomatik yedek hatası) */
    onToast(cb: (message: string, kind: 'info' | 'error') => void): () => void
    /** ana sayfa verisi değişti (500 ms içinde birleştirilmiş) */
    onHomeChanged(cb: () => void): () => void
    /** link / etiket dizini değişti (500 ms içinde birleştirilmiş) */
    onLinksChanged(cb: () => void): () => void
    /** etiket tür şemaları (.kernel/types.json) değişti */
    onTypesChanged(cb: () => void): () => void
    /** uygulama menüsünden gelen komut */
    onMenuCommand(cb: (cmd: 'settings' | 'toggle-sidebar' | 'toggle-toc' | 'toggle-focus' | 'palette' | 'close-tab') => void): () => void
  }
}

/** Bir sayfaya bağlanan sayfa ve linkin geçtiği cümle */
export interface Backlink {
  id: string
  title: string
  context: string
}

export interface GraphData {
  nodes: { id: string; title: string; folder: string; tags: string[] }[]
  links: { source: string; target: string }[]
}

export interface TagCount {
  tag: string
  count: number
}

/** Etiket sayfasında listelenen not (özellikleriyle birlikte) */
export interface TaggedPage {
  id: string
  title: string
  properties?: Record<string, unknown>
}

/** Etiket tür alanı veri tipi (properties.ts EDITABLE_KINDS ile uyumlu) */
export type FieldKind = 'text' | 'number' | 'checkbox' | 'list' | 'date'

export interface TypeField {
  key: string
  kind: FieldKind
}

export interface TagTypeSchema {
  fields: TypeField[]
  color?: string
  icon?: string
}

export type TagTypeMap = Record<string, TagTypeSchema>

/** Kart değerlendirmesi: Tekrar / Zor / İyi / Kolay */
export type ReviewRating = 'again' | 'hard' | 'good' | 'easy'

/** Çalışma destesi (spec §12) */
export type Deck = { kind: 'all' } | { kind: 'page'; id: string } | { kind: 'folder'; id: string } | { kind: 'tag'; tag: string }

export interface StudyCard {
  id: string
  pageId: string
  question: string
  answer: string
}

export interface DeckInfo {
  deck: Deck
  title: string
  total: number
  due: number
}

export type AiError = 'no-cli' | 'cli-auth' | 'no-key' | 'invalid-key' | 'rate-limit' | 'network' | 'empty'

export interface AiSource {
  id: string
  title: string
  heading: string | null
}

export type AiStreamEvent =
  | { requestId: string; type: 'delta'; text: string }
  | { requestId: string; type: 'done' }
  | { requestId: string; type: 'error'; error: AiError }
