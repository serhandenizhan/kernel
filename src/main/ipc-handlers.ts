import { findClaude } from './ai-cli'
import { unwatchFile, watchFile } from 'node:fs'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdir } from 'node:fs/promises'
import { extname } from 'node:path'
import { IPC } from '@shared/ipc'
import type { PageMeta, PdfOptions, Settings, TagTypeSchema, TreeNode } from '@shared/types'
import { Vault } from './vault/vault'
import { watchVault } from './vault/watcher'
import { readSettings, writeSettings } from './vault/settings'
import { mainLang, mainT, setMainLanguage } from './i18n'
import { defaultVaultPath, saveVaultPath } from './config'
import { requireVault, state } from './state'
import { SearchIndex } from './search'
import { LinkIndex, rewriteLinksAfterRelocate } from './links'
import { SrsStore } from './srs'
import type { Deck, DeckInfo, ReviewRating } from '@shared/types'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from './vault/atomic'
import { exportPdf } from './pdf'
import { HistoryStore } from './history'
import { BackupScheduler, readLastBackup } from './backup'
import { TemplateStore, formatTemplateDate } from './templates'
import { exportHtml, exportMarkdownZip } from './export'
import { registerNotionIpc } from './notion/service'
import { splitFrontmatter } from './vault/frontmatter'
import { log } from './log'
import { PinStore } from './pins'
import { TypeStore } from './types'
import { ActivityStore } from './activity'
import { computeHome, localDay } from '@core/home'
import { toggleTaskInMarkdown } from '@core/tasks'
import { isReleaseUrl, shouldOffer } from '@core/update'
import { checkLatestRelease, fetchLatestRelease } from './updates'
import { installUpdate } from './update-install'
import { fetchPhoto, searchPhotos } from './unsplash'
import { readAnthropicKey, readUnsplashKey, saveAnthropicKey, saveUnsplashKey } from './config'
import { askVault, cancelAiRequest } from './ai'
import { isUnsplashLink } from '@core/unsplash'
import { devEnv, isPackagedApp } from './env'
import { fetchBytes } from './fetch-bytes'
import type { UpdateInfo } from '@core/update'
import { track } from './pending'

// ana sayfa canlı yenilemesi: değişiklikler 500 ms içinde tek olayda birleştirilir
let homeTimer: ReturnType<typeof setTimeout> | null = null
function notifyHome(): void {
  if (homeTimer) clearTimeout(homeTimer)
  homeTimer = setTimeout(() => {
    homeTimer = null
    broadcast(IPC.eventHomeChanged)
  }, 500)
}

// link dizini değişince geri bağlantı paneli / graf / etiketler tek olayla yenilenir
let linksTimer: ReturnType<typeof setTimeout> | null = null
function notifyLinks(): void {
  if (linksTimer) clearTimeout(linksTimer)
  linksTimer = setTimeout(() => {
    linksTimer = null
    broadcast(IPC.eventLinksChanged)
  }, 500)
}

let lastOffer: UpdateInfo | null = null

function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(channel, ...args)
}

export async function openVault(path: string): Promise<void> {
  await state.stopWatcher?.()
  await mkdir(path, { recursive: true })
  const vault = new Vault(path)
  await vault.init()
  state.vault = vault
  search = new SearchIndex()
  void search.build(vault)
  links = new LinkIndex()
  srs = new SrsStore(path)
  void links.build(vault).then(notifyLinks)
  const interval = devEnv('KERNEL_TEST_HISTORY_INTERVAL_MS')
  history = new HistoryStore(path, undefined, interval !== undefined ? Number(interval) : undefined)
  void history.prune()
  activity = new ActivityStore(path)
  backupSettings = await readSettings(path)
  setMainLanguage(backupSettings.language)
  backups.stop()
  backups.start()
  recentIds = await loadRecent(path)
  state.stopWatcher = await watchVault(vault, (e) => {
    if (e.type === 'tree-changed') {
      broadcast(IPC.eventTreeChanged)
      void search?.build(vault)
      void links?.build(vault).then(notifyLinks)
    } else {
      broadcast(IPC.eventPageChanged, e.id)
      void search?.update(vault, e.id)
      void links?.update(vault, e.id).then(notifyLinks)
    }
    notifyHome()
  })
  // .kernel/ izleyicinin dışında: tür şemaları dışarıdan değişirse ayrıca fark edilir
  const typesFile = join(path, '.kernel', 'types.json')
  const onTypes = () => broadcast(IPC.eventTypesChanged)
  watchFile(typesFile, { interval: 1000 }, onTypes)
  const stopVault = state.stopWatcher
  state.stopWatcher = async () => {
    unwatchFile(typesFile, onTypes)
    await stopVault?.()
  }
  // ilk kurulumda ısı haritası sayfaların son düzenlenme günleriyle kabaca doldurulur
  void vault
    .summaries()
    .then((pages) => activity?.seedIfMissing(pages))
    .catch((e) => log.warn('Etkinlik başlangıcı yazılamadı', e))
  log.info('Kasa açıldı', path)
}

let search: SearchIndex | null = null
let links: LinkIndex | null = null
let srs: SrsStore | null = null

/** Yeniden adlandırma / taşıma sonrası: kasadaki linkleri güncelle, dizinleri yenile, açık sayfalara haber ver */
async function relinkAfter(vault: Vault, id: string, before: TreeNode[]): Promise<void> {
  // toplu değişiklik geri alınabilsin: her sayfanın önceki hali sürüm geçmişine alınır
  const changed = await rewriteLinksAfterRelocate(vault, id, before, async (pid, text) => {
    await history?.snapshot(pid, text, { force: true })
  }).catch((e) => {
    log.warn('Linkler güncellenemedi', e)
    return [] as string[]
  })
  for (const c of changed) broadcast(IPC.eventPageChanged, c)
  void search?.build(vault)
  void links?.build(vault).then(notifyLinks)
}
let history: HistoryStore | null = null
let activity: ActivityStore | null = null
let backupSettings: Settings | null = null
const backups = new BackupScheduler(
  () => (state.vault && backupSettings ? { root: state.vault.root, settings: backupSettings } : null),
  (msg) => broadcast(IPC.eventToast, msg, 'error')
)
let recentIds: string[] = []
const RECENT_MAX = 8

async function loadRecent(root: string): Promise<string[]> {
  try {
    const v = JSON.parse(await readFile(join(root, '.kernel', 'recent.json'), 'utf8'))
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

/** Son açılan sayfalar (.kernel/recent.json) */
async function touchRecent(id: string): Promise<void> {
  recentIds = [id, ...recentIds.filter((x) => x !== id)].slice(0, RECENT_MAX)
  const root = state.vault?.root
  if (root) await writeAtomic(join(root, '.kernel', 'recent.json'), JSON.stringify(recentIds))
}

/** Kaydet diyaloğu (testlerde KERNEL_TEST_PDF_DIR klasörüne diyalogsuz) */
async function pickTarget(id: string, ext: 'pdf' | 'html' | 'zip', label: string): Promise<string | null> {
  const { title } = await requireVault().read(id)
  const name = `${title.replace(/[/:]/g, '-')}.${ext}`
  const testDir = devEnv('KERNEL_TEST_PDF_DIR')
  if (testDir) return join(testDir, name)
  const res = await dialog.showSaveDialog({ defaultPath: join(app.getPath('documents'), name), filters: [{ name: label, extensions: [ext] }] })
  return res.canceled || !res.filePath ? null : res.filePath
}

async function exportPdfWithDialog(id: string, options: PdfOptions): Promise<{ filePath: string } | { canceled: true }> {
  const target = await pickTarget(id, 'pdf', 'PDF')
  if (!target) return { canceled: true }
  return { filePath: await exportPdf(requireVault(), id, options, target) }
}

export function registerIpc(): void {
  registerNotionIpc(broadcast)
  // her istek takip edilir: kapanışta yarım kalan yazım beklenir (pending.ts)
  const h = (ch: string, fn: (...a: never[]) => unknown) => ipcMain.handle(ch, (_e, ...args) => track(Promise.resolve().then(() => (fn as (...a: unknown[]) => unknown)(...args))))

  h(IPC.vaultInfo, () => (state.vault ? { path: state.vault.root } : null))
  h(IPC.vaultChoose, async (create?: boolean) => {
    let path: string | undefined
    if (create) {
      path = defaultVaultPath()
    } else {
      const res = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], defaultPath: defaultVaultPath() })
      path = res.canceled ? undefined : res.filePaths[0]
      // mevcut dosyalara kimlik yazmadan önce sor
      const n = path ? await Vault.countFilesNeedingId(path) : 0
      if (path && n > 0) {
        const answer = await dialog.showMessageBox({
          type: 'question',
          buttons: [mainT('ids.continue'), mainT('ids.cancel')],
          defaultId: 0,
          cancelId: 1,
          message: mainT('ids.message', { count: n }),
          detail: mainT('ids.detail')
        })
        if (answer.response !== 0) return null
      }
    }
    if (!path) return null
    await openVault(path)
    await saveVaultPath(path)
    return { path }
  })
  // boş id: kasa klasörünü aç
  h(IPC.vaultReveal, (id: string) => (id ? shell.showItemInFolder(requireVault().pathOf(id)) : void shell.openPath(requireVault().root)))

  h(IPC.pagesTree, () => requireVault().tree())
  h(IPC.pagesRead, async (id: string) => {
    const page = await requireVault().read(id)
    void touchRecent(id)
    return page
  })
  h(IPC.pagesWrite, async (id: string, input: { markdown: string; meta: PageMeta }) => {
    const vault = requireVault()
    // sürüm geçmişi: yazmadan ÖNCEki hal saklanır (en fazla 5 dk'da bir) → düzenleme öncesi duruma dönülebilir
    try {
      await history?.snapshot(id, await readFile(vault.pathOf(id), 'utf8'))
    } catch (e) {
      log.warn('Anlık görüntü alınamadı', e)
    }
    const res = await vault.write(id, input)
    void search?.update(vault, id)
    void links?.update(vault, id).then(notifyLinks)
    // ana sayfa ısı haritası: bugün düzenlenen sayfalar
    void activity?.record(id).catch((e) => log.warn('Etkinlik kaydedilemedi', e))
    notifyHome()
    return res
  })
  h(IPC.pagesSetProperty, async (id: string, key: string, value: unknown) => {
    const vault = requireVault()
    try {
      await history?.snapshot(id, await readFile(vault.pathOf(id), 'utf8'))
    } catch (e) {
      log.warn('Anlık görüntü alınamadı', e)
    }
    await vault.setProperty(id, key, value)
    void search?.update(vault, id)
    // aliases değişince link çözümlemesi de değişir
    void links?.update(vault, id).then(notifyLinks)
    notifyHome()
  })
  h(IPC.pagesCreate, async (parentId: string | null, title?: string) => {
    const vault = requireVault()
    const node = await vault.create(parentId, title)
    void links?.update(vault, node.id).then(notifyLinks)
    notifyHome()
    return node
  })
  h(IPC.pagesRename, async (id: string, title: string) => {
    const vault = requireVault()
    const before = await vault.tree()
    const node = await vault.rename(id, title)
    if (id.startsWith('canvas:')) {
      void search?.build(vault)
      void links?.build(vault).then(notifyLinks)
    } else {
      await relinkAfter(vault, id, before)
    }
    notifyHome()
    return node
  })
  h(IPC.pagesMove, async (id: string, parentId: string | null, index: number) => {
    const vault = requireVault()
    const before = await vault.tree()
    await vault.move(id, parentId, index)
    if (id.startsWith('canvas:')) {
      void search?.build(vault)
      void links?.build(vault).then(notifyLinks)
    } else {
      await relinkAfter(vault, id, before)
    }
    notifyHome()
  })
  h(IPC.pagesTrash, async (id: string) => {
    await requireVault().trash(id, (p) => shell.trashItem(p))
    search?.remove(id)
    void links?.build(requireVault()).then(notifyLinks)
    recentIds = recentIds.filter((x) => x !== id)
    await new PinStore(requireVault().root).remove(id).catch((e) => log.warn('Sabitleme kaldırılamadı', e))
    notifyHome()
  })
  h(IPC.canvasCreate, async (parentId: string | null, title?: string) => {
    const node = await requireVault().createCanvas(parentId, title)
    void search?.update(requireVault(), node.id)
    void links?.update(requireVault(), node.id).then(notifyLinks)
    return node
  })
  h(IPC.canvasRead, async (id: string) => {
    const data = await requireVault().readCanvas(id)
    void touchRecent(id)
    return data
  })
  h(IPC.canvasWrite, async (id: string, raw: string) => {
    const vault = requireVault()
    await vault.writeCanvas(id, raw)
    void search?.update(vault, id)
    void links?.update(vault, id).then(notifyLinks)
  })

  h(IPC.linksBacklinks, (id: string) => links?.backlinks(id) ?? [])
  h(IPC.linksGraph, () => links?.graph() ?? { nodes: [], links: [] })
  h(IPC.tagsList, () => links?.tags() ?? [])
  h(IPC.studyDecks, async (): Promise<DeckInfo[]> => {
    if (!links || !srs) return []
    const all = links.allCards()
    await srs.sync(all)
    const info = async (deck: Deck, title: string): Promise<DeckInfo> => {
      const cards = links!.cardsIn(deck)
      return { deck, title, total: cards.length, due: (await srs!.due(cards)).length }
    }
    const out: DeckInfo[] = [await info({ kind: 'all' }, mainT('study.allCards'))]
    for (const p of links.cardPages()) out.push(await info(p.withChildren > p.own ? { kind: 'folder', id: p.id } : { kind: 'page', id: p.id }, p.title))
    for (const t of links.tags()) {
      const d = await info({ kind: 'tag', tag: t.tag }, `#${t.tag}`)
      if (d.total > 0) out.push(d)
    }
    return out
  })
  h(IPC.studySession, async (deck: Deck, exam: boolean) => {
    if (!links || !srs) return []
    const cards = links.cardsIn(deck)
    if (!exam) return srs.due(cards)
    // sınav modu: Fisher–Yates ile karıştır
    const a = [...cards]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[a[i], a[j]] = [a[j]!, a[i]!]
    }
    return a
  })
  h(IPC.studyReview, async (id: string, rating: ReviewRating) => {
    await srs?.review(id, rating)
    notifyHome()
  })
  h(IPC.studyDueCount, async () => (links && srs ? (await srs.due(links.allCards())).length : 0))
  h(IPC.tagsPages, (tag: string) => links?.pagesWithTag(tag) ?? [])
  h(IPC.tasksList, async () => {
    if (!links) return []
    await links.whenReady()
    return links.allTasks()
  })
  h(IPC.tasksToggle, async (noteId: string, line: number, expectedRaw: string) => {
    const vault = requireVault()
    const page = await vault.read(String(noteId))
    if (page.readOnly) return { ok: false }
    const res = toggleTaskInMarkdown(page.markdown, Number(line), String(expectedRaw), undefined, localDay(new Date()))
    if (!res.ok) {
      // satır dışarıda değiştiyse dizini hemen yenile ki arayüz güncel listeyi göstersin
      await links?.update(vault, page.id)
      notifyLinks()
      return { ok: false }
    }
    try {
      await history?.snapshot(page.id, await readFile(vault.pathOf(page.id), 'utf8'))
    } catch (e) {
      log.warn('Anlık görüntü alınamadı', e)
    }
    await vault.write(page.id, { markdown: res.markdown, meta: page.meta })
    void search?.update(vault, page.id)
    await links?.update(vault, page.id)
    notifyLinks()
    void activity?.record(page.id).catch((e) => log.warn('Etkinlik kaydedilemedi', e))
    notifyHome()
    broadcast(IPC.eventPageChanged, page.id)
    return { ok: true }
  })
  h(IPC.queryRecords, async () => {
    if (!links) return []
    await links.whenReady()
    return links.queryRecords()
  })
  h(IPC.tagsForPage, (id: string) => links?.tagsOf(id) ?? [])
  h(IPC.typesList, () => new TypeStore(requireVault().root).list())
  h(IPC.typesSet, async (tag: string, schema: TagTypeSchema) => {
    const next = await new TypeStore(requireVault().root).set(tag, schema)
    broadcast(IPC.eventTypesChanged)
    return next
  })
  h(IPC.typesRemove, async (tag: string) => {
    const next = await new TypeStore(requireVault().root).remove(tag)
    broadcast(IPC.eventTypesChanged)
    return next
  })

  h(IPC.attachmentsSave, (bytes: Uint8Array, ext: string, nameHint?: string) => requireVault().saveAttachment(bytes, ext, nameHint))
  h(IPC.attachmentsFetchRemote, async (url: string) => {
    try {
      if (!/^https?:\/\//.test(url)) return null
      const got = await fetchBytes(url, {
        maxBytes: 25 * 1024 * 1024,
        timeoutMs: 20_000,
        checkType: (ct) => ct.startsWith('image/')
      })
      if (!got) return null
      const ext = got.contentType.split('/')[1]?.replace('jpeg', 'jpg') || extname(new URL(url).pathname).slice(1) || 'png'
      return await requireVault().saveAttachment(got.bytes, ext, 'web')
    } catch (e) {
      log.warn('Uzak görsel indirilemedi', url, e)
      return null
    }
  })

  h(IPC.searchQuery, (q: string, limit?: number) => search?.query(q, limit) ?? [])
  h(IPC.searchRecent, async () => {
    const vault = requireVault()
    const out = []
    for (const id of recentIds) {
      try {
        const p = await vault.read(id)
        out.push({ id, title: p.title, path: p.path, icon: p.meta.icon, children: [] })
      } catch {
        // silinmiş sayfa
      }
    }
    return out
  })
  h(IPC.pdfExport, (id: string, o: PdfOptions) => exportPdfWithDialog(id, o))
  h(IPC.exportMarkdown, async (id: string, includeSubpages: boolean) => {
    const target = await pickTarget(id, 'zip', 'Markdown (zip)')
    return target ? { filePath: await exportMarkdownZip(requireVault(), id, includeSubpages, target) } : { canceled: true }
  })
  h(IPC.exportHtml, async (id: string, o: PdfOptions) => {
    const target = await pickTarget(id, 'html', 'HTML')
    return target ? { filePath: await exportHtml(requireVault(), id, o, target) } : { canceled: true }
  })

  h(IPC.historyList, (id: string) => history?.list(id) ?? [])
  h(IPC.historyRead, async (id: string, versionId: string) => splitFrontmatter((await history!.read(id, versionId))).body)
  h(IPC.historyRestore, async (id: string, versionId: string) => {
    const vault = requireVault()
    const body = splitFrontmatter(await history!.read(id, versionId)).body
    // geri yükleme geri alınabilsin: şu anki hal (son 5 dk'nın düzenlemeleri dahil) önce saklanır
    await history!.snapshot(id, await readFile(vault.pathOf(id), 'utf8'), { force: true })
    const current = await vault.read(id)
    await vault.write(id, { markdown: body, meta: current.meta })
    void search?.update(vault, id)
  })
  // sabitlenenler: ağaçta olmayan (silinmiş) sayfalar listeden düşer
  h(IPC.pinsList, async () => {
    const vault = requireVault()
    const ids = new Set<string>()
    const walk = (ns: TreeNode[]) => ns.forEach((n) => (ids.add(n.id), walk(n.children)))
    walk(await vault.tree())
    return new PinStore(vault.root).list(ids)
  })
  h(IPC.pinsSet, async (ids: string[]) => {
    await new PinStore(requireVault().root).set(ids)
    notifyHome()
  })
  h(IPC.homeData, async () => {
    const vault = requireVault()
    const pages = await vault.summaries()
    const ids = new Set(pages.map((p) => p.id))
    const [pins, act] = await Promise.all([new PinStore(vault.root).list(ids), activity?.read() ?? {}])
    return computeHome(pages, pins, act, localDay(new Date()))
  })
  h(IPC.templatesList, async () => {
    const t = new TemplateStore(requireVault().root, undefined, mainLang())
    await t.ensureDefault()
    return t.list()
  })
  h(IPC.templatesCreate, async (parentId: string | null, name: string) => {
    const vault = requireVault()
    const t = new TemplateStore(vault.root, undefined, mainLang())
    const node = await vault.create(parentId, `${name} ${formatTemplateDate(new Date(), mainLang())}`)
    const { markdown, meta } = await t.render(name, node.title)
    const page = await vault.read(node.id)
    await vault.write(node.id, { markdown, meta: { ...page.meta, ...meta } })
    void search?.update(vault, node.id)
    return node
  })
  h(IPC.templatesSaveAs, async (id: string, name: string) => {
    const page = await requireVault().read(id)
    return new TemplateStore(requireVault().root, undefined, mainLang()).saveFrom(page.markdown, page.meta, name)
  })
  h(IPC.backupStatus, async () => ({ last: await readLastBackup(requireVault().root) }))
  h(IPC.backupNow, async () => {
    backupSettings = await readSettings(requireVault().root)
    const res = await backups.tick(true)
    if (res === 'done') return { filePath: backupSettings.backup.folder ?? '' }
    return { error: mainT('backup.failedShort') }
  })
  h(IPC.backupChooseFolder, async () => {
    // testlerde diyalog yerine verilen klasör
    const testDir = devEnv('KERNEL_TEST_BACKUP_DIR')
    let folder: string | null = testDir ?? null
    if (!testDir) {
      const res = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], title: mainT('backup.chooseFolder') })
      folder = res.canceled ? null : (res.filePaths[0] ?? null)
    }
    if (folder) {
      const settings = await readSettings(requireVault().root)
      backupSettings = await writeSettings(requireVault().root, { backup: { ...settings.backup, folder } })
    }
    return folder
  })
  h(IPC.settingsGet, () => readSettings(requireVault().root))
  h(IPC.settingsSet, async (patch: Partial<Settings>) => {
    backupSettings = await writeSettings(requireVault().root, patch)
    setMainLanguage(backupSettings.language)
    return backupSettings
  })
  h(IPC.appLocale, () => app.getLocale())
  h(IPC.viewsRows, () => links?.rows() ?? [])
  h(IPC.viewsCreateNote, async (input: { folder?: string; title?: string; properties?: Record<string, unknown> }) => {
    const vault = requireVault()
    const node = await vault.createInFolder(input.folder ?? null, input.title, input.properties)
    void links?.update(vault, node.id).then(notifyLinks)
    notifyHome()
    broadcast(IPC.eventTreeChanged)
    return node
  })
  h(IPC.updatesCheck, async () => {
    const { updates } = await readSettings(requireVault().root)
    if (!updates.check) return null
    const info = await fetchLatestRelease({ packaged: isPackagedApp() })
    if (!info || !shouldOffer(info, app.getVersion(), updates.skipped)) return null
    lastOffer = info
    return { ...info, current: app.getVersion() }
  })
  // ayarlardan elle denetim: açılış ayarı ve atlanan sürüm yok sayılır
  h(IPC.updatesCheckNow, async () => {
    const current = app.getVersion()
    const { ok, info } = await checkLatestRelease({ packaged: isPackagedApp() })
    if (!ok) return { status: 'error', current }
    if (!info || !shouldOffer(info, current, null)) return { status: 'current', current }
    lastOffer = info
    return { status: 'available', current, offer: { ...info, current } }
  })
  // kurulacak dosya arayüzden alınmaz: yalnızca ana sürecin kendi bulduğu sürüm kurulur
  h(IPC.updatesInstall, async () => {
    if (!lastOffer) return 'manual'
    try {
      return await installUpdate(lastOffer, (r) => broadcast(IPC.updatesProgress, r))
    } catch (e) {
      log.warn(`update install failed: ${String(e)}`)
      return 'manual'
    }
  })
  // Unsplash kapak görselleri (anahtar userData/config.json'da; kasaya ve depoya girmez)
  h(IPC.unsplashStatus, async () => ({ hasKey: !!(await readUnsplashKey()) }))
  h(IPC.unsplashSetKey, (key: string) => saveUnsplashKey(typeof key === 'string' ? key : ''))
  h(IPC.unsplashSearch, async (query: string, page: number) => searchPhotos(await readUnsplashKey(), typeof query === 'string' ? query : '', Number(page) || 1))
  h(IPC.unsplashPick, async (id: string) => {
    const photo = await fetchPhoto(await readUnsplashKey(), String(id))
    const src = await requireVault().saveAttachment(photo.bytes, 'jpg', `unsplash-${photo.author}`)
    return { src, credit: photo.credit, creditUrl: photo.creditUrl }
  })
  h(IPC.unsplashOpen, async (url: string) => {
    if (typeof url === 'string' && isUnsplashLink(url)) await shell.openExternal(url)
  })
  h(IPC.updatesOpen, async (url: string) => {
    // yalnızca bu deponun sürüm adresleri açılır
    if (typeof url === 'string' && isReleaseUrl(url)) await shell.openExternal(url)
  })
  // Kasaya sor (Anthropic anahtarı userData/config.json'da; kasaya ve depoya girmez)
  h(IPC.aiStatus, async () => ({ hasKey: !!(await readAnthropicKey()), hasCli: !!findClaude() }))
  h(IPC.aiSetKey, (key: string) => saveAnthropicKey(typeof key === 'string' ? key : ''))
  h(IPC.aiAsk, async (question: string) => {
    const vault = requireVault()
    const [apiKey, settings] = await Promise.all([readAnthropicKey(), readSettings(vault.root)])
    return askVault(vault, apiKey, settings.aiModel, settings.aiProvider, typeof question === 'string' ? question : '', (ev) => broadcast(IPC.aiStream, ev))
  })
  h(IPC.aiCancel, (requestId: string) => {
    if (typeof requestId === 'string') cancelAiRequest(requestId)
  })
}
