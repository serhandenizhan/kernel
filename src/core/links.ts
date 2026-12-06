import { foldKey } from './fold'

export interface LinkRef {
  target: string
  label: string | null
  line: string
  /** ![[...]] gömmesi: geri bağlantı ve grafta normal link gibi sayılır */
  embed: boolean
}

const WIKI = /(!?)\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/g
const CONTEXT_MAX = 238

/**
 * Markdown'ı satır satır gezer; kod blokları ve satır içi kod dışındaki parçaları `fn` ile dönüştürür.
 * Kod parçaları olduğu gibi kalır (yeniden adlandırma ve çıkarım kodu görmez).
 */
function mapProse(md: string, fn: (text: string, lineIndex: number) => string): string {
  let fence: string | null = null
  return md
    .split('\n')
    .map((line, i) => {
      const f = /^\s*(```+|~~~+)/.exec(line)
      if (f) {
        if (fence === null) fence = f[1]![0]!
        else if (f[1]![0] === fence) fence = null
        return line
      }
      if (fence !== null) return line
      return line
        .split(/(`+[^`]*`+)/)
        .map((part) => (part.startsWith('`') ? part : fn(part, i)))
        .join('')
    })
    .join('\n')
}

/** Satırdaki linkleri görünen metinle değiştirip okunabilir bağlam cümlesi üretir; uzunsa linkin çevresinden keser */
function contextOf(rawLine: string, target: string): string {
  const plain = rawLine.replace(WIKI, (_m, bang: string, t: string, l?: string) => (bang ? '' : (l ?? t).trim())).trim()
  if (plain.length <= CONTEXT_MAX) return plain
  const at = Math.max(0, plain.indexOf(target))
  const start = Math.max(0, Math.min(at - CONTEXT_MAX / 2, plain.length - CONTEXT_MAX))
  const cut = plain.slice(start, start + CONTEXT_MAX)
  return (start > 0 ? '…' : '') + cut.slice(start > 0 ? 1 : 0) + (start + CONTEXT_MAX < plain.length ? '…' : '')
}

const isFileEmbed = (t: string) => /\.(?!md$)[a-z0-9]{2,5}$/i.test(t.split('#')[0]!.trim())

/** Gövdedeki [[link]] ve ![[gömme]]'leri bağlam satırıyla döndürür (kod hariç) */
export function extractLinks(body: string): LinkRef[] {
  const out: LinkRef[] = []
  const lines = body.split('\n')
  mapProse(body, (text, i) => {
    for (const m of text.matchAll(WIKI)) {
      const target = m[2]!.trim()
      // dosya gömmeleri (![[x.pdf]], ![[resim.png]]) sayfa linki değildir
      if (m[1] && isFileEmbed(target)) continue
      out.push({ target, label: m[3] ? m[3].trim() : null, line: contextOf(lines[i]!, m[3]?.trim() ?? target), embed: !!m[1] })
    }
    return text
  })
  return out
}

/** #etiket: önünde boşluk / satır başı olmalı (başlık, URL parçası ve C# gibi yazımlar hariç) */
export const TAG = /(^|[\s(\[{,;])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu

/** Etiketler: önce frontmatter `tags`, sonra metindeki #etiket; katlanmış ve tekil */
export function extractTags(body: string, frontmatterTags?: unknown): string[] {
  // anahtar katlanmış biçim (I/ı/İ eşit), gösterilen ilk görülen küçük harfli biçim
  const seen = new Map<string, string>()
  const add = (raw: string) => {
    const t = raw.trim().replace(/^#/, '').replace(/[-/]+$/, '').replace(/İ/g, 'i').toLowerCase()
    const k = foldKey(t)
    if (k && /\p{L}/u.test(k) && !seen.has(k)) seen.set(k, t)
  }
  if (Array.isArray(frontmatterTags)) frontmatterTags.forEach((x) => typeof x === 'string' && add(x))
  else if (typeof frontmatterTags === 'string') add(frontmatterTags)
  mapProse(body, (text) => {
    // Markdown link/görsel hedeflerindeki #parça etiket sayılmaz
    const clean = text.replace(/\]\((?:<[^>\n]*>|[^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)/g, ']')
    for (const m of clean.matchAll(TAG)) add(m[2]!)
    return text
  })
  return [...seen.values()]
}

const normTarget = (t: string) => foldKey(t.trim().replace(/\.md$/i, ''))

/** `oldTargets`'tan birine giden linkleri `newTarget`'a çevirir; görünen ad ve kod korunur */
export function renameLinks(body: string, oldTargets: string[], newTarget: string, opts: { keepText?: boolean } = {}): string {
  const olds = new Set(oldTargets.map(normTarget))
  const next = mapProse(body, (text) =>
    text.replace(WIKI, (m, bang: string, t: string, label?: string) => {
      // #başlık parçası sayfa adından ayrılır ve yeni hedefe aynen eklenir
      const hash = t.indexOf('#')
      const page = hash === -1 ? t : t.slice(0, hash)
      const suffix = hash === -1 ? '' : t.slice(hash).trimEnd()
      if (!page.trim() || !olds.has(normTarget(page))) return m
      // keepText: etiketsiz linkte eski metin görünen ad olarak korunur
      const shown = label ?? (opts.keepText ? t.trim() : undefined)
      return `${bang}[[${newTarget}${suffix}${shown !== undefined ? `|${shown}` : ''}]]`
    })
  )
  return next === body ? body : next
}
