import type { Backlink, Deck, GraphData, QueryRecord, TagCount, TaggedPage, TreeNode, ViewRow } from '@shared/types'
import { extractCards, type Card } from '@core/cards'
import { extractLinks, extractTags, renameLinks, type LinkRef } from '@core/links'
import { extractTasks, type TaskItem } from '@core/tasks'
import { resolveWikiTarget, splitWikiTarget } from '@core/wiki'
import { foldKey } from '@core/fold'
import { canvasNoteRefs, parseCanvas, retargetCanvasFiles } from '@core/canvas'
import type { Vault } from './vault/vault'
import { log } from './log'
import { readFile } from 'node:fs/promises'

interface Entry {
  title: string
  path: string
  links: LinkRef[]
  tags: string[]
  cards: Card[]
  tasks: TaskItem[]
  properties: Record<string, unknown>
  created?: string
  updated?: string
}

function flatten(nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] {
  for (const n of nodes) {
    out.push(n)
    flatten(n.children, out)
  }
  return out
}

// Kasadaki [[link]] ve #etiketlerin bellek içi dizini: geri bağlantılar, graf ve etiket paneli buradan beslenir
export class LinkIndex {
  private pages = new Map<string, Entry>()
  private tree: TreeNode[] = []
  private built = false
  private firstBuild: Promise<void> | null = null

  build(vault: Vault): Promise<void> {
    const job = this.doBuild(vault).finally(() => {
      this.built = true
    })
    if (!this.built && !this.firstBuild) this.firstBuild = job
    return job
  }

  /** İlk dizinleme henüz sürüyorsa tamamlanmasını bekler */
  async whenReady(): Promise<void> {
    if (!this.built && this.firstBuild) await this.firstBuild
  }


  private async doBuild(vault: Vault): Promise<void> {
    // yeni dizin ayrı kurulur, bitince eskisiyle değiştirilir: tarama sürerken geri bağlantı / graf boş görünmez
    const tree = await vault.tree()
    const pages = new Map<string, Entry>()
    for (const id of vault.allIds()) {
      const e = await this.read(vault, id)
      if (e) pages.set(id, e)
    }
    this.tree = tree
    this.pages = pages
  }

  async update(vault: Vault, id: string): Promise<void> {
    this.tree = await vault.tree()
    await this.load(vault, id)
  }

  remove(id: string): void {
    this.pages.delete(id)
  }

  private async read(vault: Vault, id: string): Promise<Entry | null> {
    try {
      if (id.startsWith('canvas:')) {
        const c = await vault.readCanvas(id)
        const parsed = parseCanvas(c.raw)
        const refs = parsed ? canvasNoteRefs(parsed) : []
        return {
          title: c.title,
          path: c.path,
          links: refs.map((target) => ({ target, label: null, line: c.title, embed: false })),
          tags: [],
          cards: [],
          tasks: [],
          properties: {}
        }
      }
      const p = await vault.read(id)
      return {
        title: p.title,
        path: p.path,
        links: extractLinks(p.markdown),
        tags: extractTags(p.markdown, p.meta.tags),
        cards: extractCards(id, p.markdown),
        tasks: extractTasks(id, p.title, p.markdown),
        properties: p.properties ?? {},
        created: p.meta.created,
        updated: p.meta.updated
      }
    } catch (e) {
      log.warn('Link dizinine eklenemedi', e instanceof Error ? e.message : 'bilinmeyen')
      return null
    }
  }

  private async load(vault: Vault, id: string): Promise<void> {
    const e = await this.read(vault, id)
    if (e) this.pages.set(id, e)
    else this.pages.delete(id)
  }

  private resolve(target: string): string | null {
    return resolveWikiTarget(this.tree, target)
  }

  rows(): ViewRow[] {
    const out: ViewRow[] = []
    for (const [id, e] of this.pages) {
      // tuvaller not değildir: görünüm ve sorgularda satır olmaz
      if (id.startsWith('canvas:')) continue
      out.push({
        id,
        title: e.title,
        path: e.path,
        tags: e.tags,
        properties: e.properties,
        created: e.created,
        updated: e.updated
      })
    }
    return out
  }

  backlinks(id: string): Backlink[] {
    const out: Backlink[] = []
    for (const [src, e] of this.pages) {
      if (src === id) continue
      const hit = e.links.find((l) => this.resolve(l.target) === id)
      if (hit) out.push({ id: src, title: e.title, context: hit.line })
    }
    return out.sort((a, b) => a.title.localeCompare(b.title))
  }

  graph(): GraphData {
    const nodes = [...this.pages].map(([id, e]) => ({ id, title: e.title, folder: e.path.includes('/') ? e.path.split('/')[0]! : '', tags: e.tags }))
    const seen = new Set<string>()
    const links: GraphData['links'] = []
    for (const [src, e] of this.pages) {
      for (const l of e.links) {
        const t = this.resolve(l.target)
        const k = `${src}>${t}`
        if (!t || t === src || !this.pages.has(t) || seen.has(k)) continue
        seen.add(k)
        links.push({ source: src, target: t })
      }
    }
    return { nodes, links }
  }

  tags(): TagCount[] {
    const counts = new Map<string, TagCount>()
    for (const e of this.pages.values()) {
      for (const tag of e.tags) {
        const k = foldKey(tag)
        const c = counts.get(k)
        if (c) c.count++
        else counts.set(k, { tag, count: 1 })
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  }

  allCards(): Card[] {
    return [...this.pages.values()].flatMap((e) => e.cards)
  }

  allTasks(): TaskItem[] {
    return [...this.pages.values()].flatMap((e) => e.tasks)
  }

  /** Deste kartları: tüm kasa, tek sayfa, klasör (sayfa + alt sayfaları) ya da etiket */
  cardsIn(deck: Deck): Card[] {
    if (deck.kind === 'all') return this.allCards()
    if (deck.kind === 'page') return this.pages.get(deck.id)?.cards ?? []
    if (deck.kind === 'tag') return this.pagesWithTag(deck.tag).flatMap((p) => this.pages.get(p.id)?.cards ?? [])
    const root = flatten(this.tree).find((n) => n.id === deck.id)
    return root ? flatten([root]).flatMap((n) => this.pages.get(n.id)?.cards ?? []) : []
  }

  /** Kartı olan sayfalar (ağaç sırasıyla) ve alt sayfalarında kart olan üst sayfalar */
  cardPages(): { id: string; title: string; own: number; withChildren: number }[] {
    const out: { id: string; title: string; own: number; withChildren: number }[] = []
    for (const n of flatten(this.tree)) {
      const own = this.pages.get(n.id)?.cards.length ?? 0
      const withChildren = this.cardsIn({ kind: 'folder', id: n.id }).length
      if (withChildren > 0) out.push({ id: n.id, title: n.title, own, withChildren })
    }
    return out
  }

  tagsOf(id: string): string[] {
    return this.pages.get(id)?.tags ?? []
  }

  pagesWithTag(tag: string): TaggedPage[] {
    const k = foldKey(tag.replace(/^#/, ''))
    return [...this.pages]
      .filter(([, e]) => e.tags.some((t) => foldKey(t) === k))
      .map(([id, e]) => ({ id, title: e.title, properties: e.properties }))
      .sort((a, b) => a.title.localeCompare(b.title))
  }

  /** Sorgu bloğu için tüm not kayıtlarını (özellikler, etiketler, tarihler ve çözümlenmiş linklerle) döndürür */
  queryRecords(): QueryRecord[] {
    const aliasMap = new Map<string, string[]>()
    for (const n of flatten(this.tree)) {
      if (n.aliases?.length) aliasMap.set(n.id, n.aliases)
    }
    const out: QueryRecord[] = []
    for (const [id, e] of this.pages) {
      // tuvaller not değildir: görünüm ve sorgularda satır olmaz
      if (id.startsWith('canvas:')) continue
      const linkSet = new Set<string>()
      for (const l of e.links) {
        const resolved = this.resolve(l.target)
        if (resolved && resolved !== id) linkSet.add(resolved)
        const raw = splitWikiTarget(l.target).page
        if (raw && resolved !== id) linkSet.add(raw)
      }
      const aliases = aliasMap.get(id)
      out.push({
        id,
        title: e.title,
        path: e.path,
        tags: e.tags,
        properties: e.properties,
        created: e.created,
        updated: e.updated,
        links: [...linkSet],
        ...(aliases ? { aliases } : {})
      })
    }
    return out
  }
}

const noExt = (p: string) => p.replace(/\.md$/i, '')

/**
 * Sayfa yeniden adlandırılınca / taşınınca, eskiden o sayfaya ya da alt sayfalarına çözümlenen linkleri kasa genelinde günceller.
 * Yeni başlık başka bir sayfayla çakışıyorsa link yol biçiminde yazılır. `snapshot` yazmadan önceki hali geçmişe alır.
 * Değişen sayfa kimliklerini döndürür.
 */
export async function rewriteLinksAfterRelocate(vault: Vault, id: string, oldTree: TreeNode[], snapshot?: (pageId: string, text: string) => Promise<void>): Promise<string[]> {
  const old = flatten(oldTree).find((n) => n.id === id)
  if (!old) return []
  const all = flatten(await vault.tree())
  // taşınan sayfa ve alt sayfalarının her biri için: eski hedefler → yeni hedef
  const rules: { olds: string[]; next: string }[] = []
  for (const o of flatten([old])) {
    const now = all.find((n) => n.id === o.id)
    if (!now) continue
    const olds = [o.title, noExt(o.path)].filter((t) => resolveWikiTarget(oldTree, t) === o.id)
    const ambiguous = all.some((n) => n.id !== o.id && foldKey(n.title) === foldKey(now.title))
    const next = ambiguous ? noExt(now.path) : now.title
    if (olds.length && !olds.every((t) => t === next)) rules.push({ olds, next })
  }
  // ad çakışması: eskiden başka bir sayfayı gösteren [[Ad]] linkleri, artık aynı adı taşıyan iki sayfa olduğundan
  // o sayfanın yoluna sabitlenir; görünen metin aynı kalır ([[Ders1/Notlar|Notlar]])
  const moved = new Set(flatten([old]).map((o) => o.id))
  const clashed = new Set(flatten([old]).map((o) => all.find((n) => n.id === o.id)).filter((n): n is TreeNode => !!n).map((n) => foldKey(n.title)))
  const pinCache = new Map<string, string | null>()
  const pinFor = (target: string): string | null => {
    const key = foldKey(target.trim())
    if (pinCache.has(key)) return pinCache.get(key)!
    let pin: string | null = null
    if (clashed.has(key)) {
      // link ad biçiminde yazılmış ve eskiden taşınmayan bir sayfayı gösteriyordu; şimdi bu adı taşıyan birden çok sayfa var
      const was = resolveWikiTarget(oldTree, target)
      const still = was && !moved.has(was) ? all.find((n) => n.id === was) : undefined
      const byPath = still && foldKey(noExt(still.path)) === key
      const ambiguous = all.filter((n) => foldKey(n.title) === key).length > 1
      if (still && !byPath && ambiguous) pin = noExt(still.path)
    }
    pinCache.set(key, pin)
    return pin
  }
  const changed: string[] = []
  // tuvallerdeki file yolları da taşınan sayfaları izler
  const moves = new Map<string, string>()
  for (const o of flatten([old])) {
    const nextId = o.id === id && o.kind === 'canvas' ? null : o.id
    const now = nextId ? all.find((n) => n.id === nextId) : undefined
    if (now && now.path !== o.path) moves.set(o.path.normalize('NFC'), now.path)
  }
  for (const n of all) {
    if (n.kind === 'canvas') {
      if (!moves.size) continue
      try {
        const next = retargetCanvasFiles((await vault.readCanvas(n.id)).raw, moves)
        if (next === null) continue
        await vault.writeCanvas(n.id, next)
        changed.push(n.id)
      } catch (e) {
        log.warn('Tuval yolu güncellenemedi', e instanceof Error ? e.message : 'bilinmeyen')
      }
      continue
    }
    try {
      const p = await vault.read(n.id)
      if (p.readOnly) continue
      // önce yazıldığı haliyle sabitlenir (eski ağaçta ne gösteriyordu), sonra taşınan sayfanın linkleri yenilenir
      let md = p.markdown
      for (const l of extractLinks(md)) {
        // #başlık parçası renameLinks'te korunur; sabitleme yalnızca sayfa adına bakar
        const page = splitWikiTarget(l.target).page
        const pin = page ? pinFor(page) : null
        if (pin) md = renameLinks(md, [page], pin, { keepText: true })
      }
      md = rules.reduce((body, r) => renameLinks(body, r.olds, r.next), md)
      if (md === p.markdown) continue
      if (snapshot) await snapshot(n.id, await readFile(vault.pathOf(n.id), 'utf8')).catch(() => undefined)
      await vault.write(n.id, { markdown: md, meta: p.meta })
      changed.push(n.id)
    } catch (e) {
      log.warn('Link güncellenemedi', e instanceof Error ? e.message : 'bilinmeyen')
    }
  }
  return changed
}
