import { mkdir, readdir, readFile, rename, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { ulid } from 'ulid'
import type { CanvasFileData, PageData, PageMeta, TreeNode, PageSummary } from '@shared/types'
import { extraKeys, joinFrontmatter, patchFrontmatter, setFrontmatterProperty, splitFrontmatter } from './frontmatter'
import { foldKey, sanitizeTitle, uniqueName } from './names'
import { writeAtomic } from './atomic'
import { loadOrder, saveOrder, type Order } from './order'
import { mainT } from '../i18n'

const ROOT_KEY = 'root'
const isHidden = (name: string) => name.startsWith('.')
const isCanvasFile = (file: string) => file.endsWith('.canvas')
const canvasIdFor = (relPath: string) => `canvas:${relPath}`
const titleOf = (file: string) => basename(file, isCanvasFile(file) ? '.canvas' : '.md').normalize('NFC')
const folderOf = (mdPath: string) => mdPath.slice(0, -3) // "X.md" → "X" (alt sayfa klasörü)
const key = foldKey

interface Cached {
  id: string
  icon?: string
  cover?: string
  aliases?: string[]
  created?: string
  updated?: string
  mtimeMs: number
  /** ikili veri ya da bozuk YAML: dosyaya asla yazılmaz */
  readOnly?: boolean
}

const SKIP_DIRS = new Set(['node_modules'])

// Kasa: düz Markdown dosyaları. X.md'nin alt sayfaları kardeş X/ klasöründedir.
export class Vault {
  readonly root: string
  private byId = new Map<string, string>() // id → mutlak yol
  private cache = new Map<string, Cached>() // mutlak yol → meta önbelleği
  /** Kendi yazımlarımız: watcher bunları yok sayar (mutlak yol → yazım sonrası mtimeMs) */
  readonly recentWrites = new Map<string, number>()

  constructor(root: string) {
    this.root = root
  }

  async init(): Promise<void> {
    await mkdir(join(this.root, '.kernel'), { recursive: true })
    await mkdir(join(this.root, 'attachments'), { recursive: true })
    await this.reindex()
  }

  private reindexChain: Promise<void> = Promise.resolve()

  /** Tüm .md dosyalarını tarar; id'si olmayan ya da yinelenen dosyalara yeni id yazar. Çağrılar sıraya alınır. */
  reindex(): Promise<void> {
    const run = this.reindexChain.then(() => this.doReindex())
    this.reindexChain = run.catch(() => undefined)
    return run
  }

  private async doReindex(): Promise<void> {
    const prev = this.byId
    const next = new Map<string, string>()
    const needId: string[] = []
    for (const file of await this.allPages(this.root)) {
      const id = (await this.metaOf(file)).id
      if (!id) {
        needId.push(file)
        continue
      }
      const owner = next.get(id)
      if (!owner) {
        next.set(id, file)
      } else if (prev.get(id) === file) {
        // yinelenen kimlik (Finder'da kopyalanmış dosya): kimlik önceki sahibinde kalır
        next.set(id, file)
        needId.push(owner)
      } else {
        needId.push(file)
      }
    }
    for (const file of needId) next.set(await this.assignId(file), file)
    // .canvas dosyaları yol tabanlı kimlikle indekslenir (JSON biçimi bozulmaz)
    for (const file of await this.allFiles(this.root, '.canvas')) {
      next.set(canvasIdFor(this.rel(file)), file)
    }
    // tarama sırasında oluşturulan sayfaları kaybetme
    const paths = new Set(next.values())
    for (const [id, p] of this.byId) if (!next.has(id) && !paths.has(p) && existsSync(p)) next.set(id, p)
    this.byId = next
  }

  /** Kasa olarak seçilmeden önce: kimlik eklenecek (yazılacak) dosya sayısı */
  static async countFilesNeedingId(root: string): Promise<number> {
    const probe = new Vault(root)
    let n = 0
    for (const file of await probe.allPages(root)) {
      const text = await readFile(file, 'utf8')
      if (text.includes('\u0000')) continue
      const { meta, error } = splitFrontmatter(text)
      if (!error && typeof meta['id'] !== 'string') n++
    }
    return n
  }

  private async allPages(dir: string): Promise<string[]> {
    return this.allFiles(dir, '.md')
  }

  private async allFiles(dir: string, ext: string): Promise<string[]> {
    const out: string[] = []
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return out
    }
    // iç içe git deposu (kod projesi) not kasası değildir
    if (dir !== this.root && entries.some((e) => e.name === '.git')) return out
    for (const e of entries) {
      if (isHidden(e.name)) continue
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        if ((dir === this.root && e.name === 'attachments') || SKIP_DIRS.has(e.name)) continue
        out.push(...(await this.allFiles(p, ext)))
      } else if (e.name.endsWith(ext)) {
        out.push(p)
      }
    }
    return out
  }

  private async metaOf(file: string): Promise<Partial<Cached>> {
    const st = await stat(file)
    const c = this.cache.get(file)
    if (c && c.mtimeMs === st.mtimeMs) return c
    const { meta } = splitFrontmatter(await readFile(file, 'utf8'))
    const str = (k: string) => (typeof meta[k] === 'string' ? (meta[k] as string) : meta[k] instanceof Date ? (meta[k] as Date).toISOString() : undefined)
    // tarih alanları yalnızca geçerliyse (ISO'ya çevrilerek) tutulur
    const date = (k: string) => {
      const v = meta[k] instanceof Date ? (meta[k] as Date).getTime() : typeof meta[k] === 'string' ? Date.parse(meta[k] as string) : NaN
      return Number.isFinite(v) ? new Date(v).toISOString() : undefined
    }
    // aliases: liste ya da tek metin; boşlar atılır (Obsidian / ikinci beyin uyumu)
    const rawAliases = Array.isArray(meta['aliases']) ? meta['aliases'] : typeof meta['aliases'] === 'string' ? [meta['aliases']] : []
    const aliases = rawAliases.filter((a): a is string => typeof a === 'string').map((a) => a.trim()).filter(Boolean)
    const entry: Cached = { id: str('id') ?? '', icon: str('icon'), cover: str('cover'), created: date('created'), updated: date('updated'), mtimeMs: st.mtimeMs }
    if (aliases.length) entry.aliases = aliases
    this.cache.set(file, entry)
    return entry
  }

  /** Dosyaya kalıcı kimlik yazar ve döner; ikili ya da bozuk YAML dosyaya asla yazmaz (bellekte kimlik) */
  private async assignId(file: string): Promise<string> {
    const text = await readFile(file, 'utf8')
    const { meta, body, error } = splitFrontmatter(text)
    if (text.includes('\u0000') || error) {
      const id = `ro-${createHash('sha1').update(file).digest('hex').slice(0, 16)}`
      this.cache.set(file, { id, mtimeMs: (await stat(file)).mtimeMs, readOnly: true })
      return id
    }
    const st = await stat(file)
    const full = this.normalizeMeta(meta, st)
    full.id = ulid()
    await this.writeFile(file, patchFrontmatter(text, full, body))
    return full.id
  }

  private normalizeMeta(meta: Record<string, unknown>, st: { birthtime: Date; mtime: Date }): PageMeta {
    const str = (k: string) => (typeof meta[k] === 'string' ? (meta[k] as string) : undefined)
    const out: PageMeta = {
      id: str('id') ?? '',
      created: str('created') ?? st.birthtime.toISOString(),
      updated: str('updated') ?? st.mtime.toISOString()
    }
    if (str('icon')) out.icon = str('icon')
    if (str('cover')) out.cover = str('cover')
    if (typeof meta['coverPosition'] === 'number') out.coverPosition = meta['coverPosition'] as number
    if (str('coverCredit')) out.coverCredit = str('coverCredit')
    if (str('coverCreditUrl')) out.coverCreditUrl = str('coverCreditUrl')
    if (Array.isArray(meta['tags'])) out.tags = (meta['tags'] as unknown[]).map(String)
    return out
  }

  private async writeFile(file: string, text: string): Promise<void> {
    await writeAtomic(file, text)
    this.cache.delete(file)
    // watcher kendi yazımımızı mtime eşleşmesiyle tanır
    this.recentWrites.set(file, (await stat(file)).mtimeMs)
  }

  idOf(absPath: string): string | null {
    for (const [id, p] of this.byId) if (p === absPath) return id
    return null
  }

  pathOf(id: string): string {
    const p = this.byId.get(id)
    if (!p) throw new Error(mainT('err.pageNotFound', { id }))
    return p
  }

  private rel(abs: string): string {
    return relative(this.root, abs).split(sep).join('/')
  }

  private parentKey(abs: string): string {
    const dir = dirname(abs)
    if (dir === this.root) return ROOT_KEY
    const parentMd = `${dir}.md`
    for (const [id, p] of this.byId) if (p === parentMd) return id
    return ROOT_KEY
  }

  private dirForChildren(parentId: string | null): string {
    return parentId ? folderOf(this.pathOf(parentId)) : this.root
  }

  async tree(): Promise<TreeNode[]> {
    const order = await loadOrder(this.root)
    return this.buildLevel(this.root, ROOT_KEY, order)
  }

  private async buildLevel(dir: string, parentKey: string, order: Order): Promise<TreeNode[]> {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return []
    }
    const nodes: TreeNode[] = []
    for (const e of entries) {
      if (isHidden(e.name) || !e.isFile()) continue
      if (e.name.endsWith('.canvas')) {
        const abs = join(dir, e.name)
        const rel = this.rel(abs)
        const id = canvasIdFor(rel)
        if (this.byId.get(id) !== abs) await this.reindex()
        nodes.push({ id, title: titleOf(e.name), path: rel, kind: 'canvas', children: [] })
        continue
      }
      if (!e.name.endsWith('.md')) continue
      const abs = join(dir, e.name)
      const meta = await this.metaOf(abs)
      let id = meta.id ?? ''
      if (!id || this.byId.get(id) !== abs) {
        // dışarıdan eklenmiş dosya: yeniden indeksle
        await this.reindex()
        id = (await this.metaOf(abs)).id ?? ''
      }
      const node: TreeNode = { id, title: titleOf(e.name), path: this.rel(abs), children: [] }
      if (meta.icon) node.icon = meta.icon
      if (meta.aliases) node.aliases = meta.aliases
      const sub = folderOf(abs)
      if (existsSync(sub)) node.children = await this.buildLevel(sub, id, order)
      nodes.push(node)
    }
    const list = order[parentKey] ?? []
    const rank = (id: string) => {
      const i = list.indexOf(id)
      return i === -1 ? Number.MAX_SAFE_INTEGER : i
    }
    return nodes.sort((a, b) => rank(a.id) - rank(b.id) || a.title.localeCompare(b.title, 'tr'))
  }

  /** Ana sayfa için tüm sayfaların özeti, ağaç sırasıyla (frontmatter önbellekten okunur) */
  async summaries(): Promise<PageSummary[]> {
    const out: PageSummary[] = []
    const walk = async (nodes: TreeNode[], parentId: string | null) => {
      for (const n of nodes) {
        if (n.kind === 'canvas') continue
        const meta = await this.metaOf(join(this.root, n.path))
        const s: PageSummary = { id: n.id, title: n.title, path: n.path, parentId, childCount: n.children.length }
        if (n.icon) s.icon = n.icon
        if (meta.cover) s.cover = meta.cover
        if (meta.created) s.created = meta.created
        if (meta.updated) s.updated = meta.updated
        out.push(s)
        await walk(n.children, n.id)
      }
    }
    await walk(await this.tree(), null)
    return out
  }

  async read(id: string): Promise<PageData> {
    const abs = this.pathOf(id)
    const text = await readFile(abs, 'utf8')
    const { meta, body, error } = splitFrontmatter(text)
    const full = this.normalizeMeta(meta, await stat(abs))
    full.id = id
    const page: PageData = { id, title: titleOf(abs), path: this.rel(abs), meta: full, markdown: error ? text : body }
    if (error || text.includes('\u0000')) page.readOnly = true
    else page.properties = extraKeys(meta)
    return page
  }

  /** Tek bir özelliği frontmatter'a yerinde yazar (undefined: siler); yorumlar ve diğer alanlar korunur */
  async setProperty(id: string, key: string, value: unknown): Promise<void> {
    const abs = this.pathOf(id)
    const current = await readFile(abs, 'utf8')
    if (splitFrontmatter(current).error || current.includes('\u0000')) throw new Error(mainT('err.readOnly'))
    const next = setFrontmatterProperty(current, key, value)
    if (next !== current) await this.writeFile(abs, next)
  }

  async write(id: string, input: { markdown: string; meta: PageMeta }): Promise<{ updated: string }> {
    const abs = this.pathOf(id)
    const current = await readFile(abs, 'utf8')
    const { error } = splitFrontmatter(current)
    if (error || current.includes('\u0000')) throw new Error(mainT('err.readOnly'))
    const updated = new Date().toISOString()
    // Kernel'in tanımadığı alanlar ve YAML biçimi (yorumlar, boş değerler) korunur
    await this.writeFile(abs, patchFrontmatter(current, { ...input.meta, id, updated }, input.markdown))
    return { updated }
  }

  async create(parentId: string | null, title?: string): Promise<TreeNode> {
    const dir = this.dirForChildren(parentId)
    await mkdir(dir, { recursive: true })
    const name = await uniqueName(dir, sanitizeTitle(title ?? ''), '.md')
    const abs = join(dir, `${name}.md`)
    if (existsSync(abs)) throw new Error(`Hedef dosya zaten var: ${name}.md`)
    const now = new Date().toISOString()
    const id = ulid()
    await this.writeFile(abs, joinFrontmatter({ id, created: now, updated: now }, ''))
    this.byId.set(id, abs)
    const order = await loadOrder(this.root)
    const k = parentId ?? ROOT_KEY
    order[k] = [...(order[k] ?? []).filter((x) => x !== id), id]
    await saveOrder(this.root, order)
    return { id, title: name, path: this.rel(abs), children: [] }
  }

  /** Kasadaki tüm sayfa kimliklerini döndürür */
  allIds(): string[] {
    return [...this.byId.keys()]
  }

  /** Klasör adına göre yeni not oluşturur (üst sayfa .md dosyası olmasa bile çalışır) */
  async createInFolder(folder: string | null, title?: string, properties?: Record<string, unknown>): Promise<TreeNode> {
    const parts = (folder ?? '').split('/').map((s) => s.trim()).filter(Boolean)
    const dir = parts.length ? resolve(this.root, ...parts) : this.root
    if (dir !== this.root && !dir.startsWith(this.root + sep)) {
      throw new Error(mainT('err.invalidFolder'))
    }
    await mkdir(dir, { recursive: true })
    const name = await uniqueName(dir, sanitizeTitle(title ?? ''), '.md')
    const abs = join(dir, `${name}.md`)
    if (existsSync(abs)) throw new Error(`Hedef dosya zaten var: ${name}.md`)
    const now = new Date().toISOString()
    const id = ulid()
    let text = joinFrontmatter({ id, created: now, updated: now }, '')
    if (properties) {
      for (const [k, v] of Object.entries(properties)) {
        if (v !== undefined) text = setFrontmatterProperty(text, k, v)
      }
    }
    await this.writeFile(abs, text)
    this.byId.set(id, abs)
    const order = await loadOrder(this.root)
    const k = this.parentKey(abs)
    order[k] = [...(order[k] ?? []).filter((x) => x !== id), id]
    await saveOrder(this.root, order)
    return { id, title: name, path: this.rel(abs), children: [] }
  }

  /** .md dosyasını ve varsa alt sayfa klasörünü birlikte taşır */
  async createCanvas(parentId: string | null, title?: string): Promise<TreeNode> {
    const dir = this.dirForChildren(parentId)
    await mkdir(dir, { recursive: true })
    const name = await uniqueName(dir, sanitizeTitle(title ?? mainT('canvas.untitled')), '.canvas')
    const abs = join(dir, `${name}.canvas`)
    if (existsSync(abs)) throw new Error(`Hedef dosya zaten var: ${name}.canvas`)
    await this.writeFile(abs, '{\n  "nodes": [],\n  "edges": []\n}\n')
    const rel = this.rel(abs)
    const id = canvasIdFor(rel)
    this.byId.set(id, abs)
    const order = await loadOrder(this.root)
    const k = parentId ?? ROOT_KEY
    order[k] = [...(order[k] ?? []).filter((x) => x !== id), id]
    await saveOrder(this.root, order)
    return { id, title: name, path: rel, kind: 'canvas', children: [] }
  }

  async readCanvas(id: string): Promise<CanvasFileData> {
    const abs = this.pathOf(id)
    const raw = await readFile(abs, 'utf8')
    return {
      id,
      title: titleOf(abs),
      path: this.rel(abs),
      raw,
      readOnly: raw.includes('\u0000') || undefined
    }
  }

  async writeCanvas(id: string, raw: string): Promise<void> {
    const abs = this.pathOf(id)
    await this.writeFile(abs, raw)
  }

  /** .md veya .canvas dosyasını (ve varsa alt sayfa klasörünü) birlikte taşır */
  private async relocate(id: string, targetDir: string, desiredTitle: string): Promise<string> {
    const abs = this.pathOf(id)
    const canvas = isCanvasFile(abs)
    const ext = canvas ? '.canvas' : '.md'
    const sameDir = dirname(abs) === targetDir
    let name: string
    if (sameDir && key(desiredTitle) === key(titleOf(abs))) {
      name = desiredTitle // yalnızca büyük/küçük harf değişimi ya da aynı ad
    } else {
      name = await uniqueName(targetDir, desiredTitle, ext)
    }
    const nextAbs = join(targetDir, `${name}${ext}`)
    if (nextAbs === abs) return abs
    // son güvence: aynı dosya değilse (yalnızca harf değişimi hariç) var olan dosyanın üzerine taşıma
    if (existsSync(nextAbs) && !(sameDir && key(name) === key(titleOf(abs)))) throw new Error(`Hedef dosya zaten var: ${name}${ext}`)
    await mkdir(targetDir, { recursive: true })
    await rename(abs, nextAbs)
    if (!canvas) {
      const oldFolder = folderOf(abs)
      if (existsSync(oldFolder)) await rename(oldFolder, folderOf(nextAbs))
    }
    this.cache.clear()
    await this.reindex()
    return nextAbs
  }

  async rename(id: string, title: string): Promise<TreeNode> {
    const abs = this.pathOf(id)
    const nextAbs = await this.relocate(id, dirname(abs), sanitizeTitle(title))
    if (isCanvasFile(nextAbs)) {
      const rel = this.rel(nextAbs)
      const nextId = canvasIdFor(rel)
      if (nextId !== id) {
        const order = await loadOrder(this.root)
        const pk = this.parentKey(nextAbs)
        if (order[pk]) order[pk] = order[pk].map((x) => (x === id ? nextId : x))
        await saveOrder(this.root, order)
      }
      return { id: nextId, title: titleOf(nextAbs), path: rel, kind: 'canvas', children: [] }
    }
    const meta = await this.metaOf(nextAbs)
    const node: TreeNode = { id, title: titleOf(nextAbs), path: this.rel(nextAbs), children: [] }
    if (meta.icon) node.icon = meta.icon
    return node
  }

  async move(id: string, parentId: string | null, index: number): Promise<void> {
    const abs = this.pathOf(id)
    if (parentId) {
      const target = this.pathOf(parentId)
      if (target === abs || (!isCanvasFile(abs) && target.startsWith(folderOf(abs) + sep))) throw new Error(mainT('err.moveIntoChild'))
    }
    const oldKey = this.parentKey(abs)
    const nextAbs = await this.relocate(id, this.dirForChildren(parentId), titleOf(abs))
    const nextId = isCanvasFile(nextAbs) ? canvasIdFor(this.rel(nextAbs)) : id
    const order = await loadOrder(this.root)
    order[oldKey] = (order[oldKey] ?? []).filter((x) => x !== id)
    const k = parentId ?? ROOT_KEY
    const list = (order[k] ?? []).filter((x) => x !== id && x !== nextId)
    list.splice(Math.max(0, Math.min(index, list.length)), 0, nextId)
    order[k] = list
    await saveOrder(this.root, order)
  }

  async trash(id: string, trashFn: (absPath: string) => Promise<void>): Promise<void> {
    const abs = this.pathOf(id)
    const canvas = isCanvasFile(abs)
    const folder = folderOf(abs)
    await trashFn(abs)
    if (!canvas && existsSync(folder)) await trashFn(folder)
    this.cache.clear()
    await this.reindex()
  }

  async saveAttachment(bytes: Uint8Array, ext: string, nameHint?: string): Promise<string> {
    const base = sanitizeTitle(nameHint ?? 'image').replace(/\s+$/, '')
    const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin'
    const name = `${base}-${randomBytes(4).toString('hex').slice(0, 6)}.${safeExt}`
    const abs = join(this.root, 'attachments', name)
    await mkdir(dirname(abs), { recursive: true })
    await writeAtomic(abs, bytes)
    return `attachments/${name}`
  }
}
