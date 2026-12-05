import { isMap, isScalar, parse, parseDocument, stringify, type Scalar } from 'yaml'
import type { PageMeta } from '@shared/types'
import { RESERVED_KEYS } from '@core/properties'

const FM = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/
export const KNOWN_KEYS: (keyof PageMeta)[] = [...RESERVED_KEYS]

export function splitFrontmatter(text: string): { meta: Record<string, unknown>; body: string; error?: true } {
  const m = FM.exec(text)
  if (!m) return { meta: {}, body: text }
  const body = text.slice(m[0].length)
  try {
    const meta = parse(m[1] ?? '')
    return { meta: meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}, body }
  } catch {
    // bozuk YAML: gövdeyi koru, meta boş; çağıran dosyayı değiştirmemeli
    return { meta: {}, body, error: true }
  }
}

/** Kernel'in tanımadığı alanlar (Obsidian'ın aliases, date vb.) — kayıtta korunur */
export function extraKeys(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(meta)) if (!(KNOWN_KEYS as string[]).includes(k)) out[k] = v
  return out
}

/**
 * Dosyanın mevcut frontmatter'ını yerinde günceller: yalnızca Kernel alanlarına dokunur.
 * Başka araçların (Obsidian, ikinci beyin vb.) yorumları, boş değerleri, satır içi
 * listeleri ve alan sırası korunur. Frontmatter yoksa joinFrontmatter'a düşer.
 */
export function patchFrontmatter(original: string, meta: PageMeta, body: string): string {
  const m = FM.exec(original)
  if (!m) return joinFrontmatter(meta, body)
  const doc = parseDocument(m[1] ?? '')
  // bozuk ya da nesne olmayan YAML: güvenli yol eski davranış
  if (doc.errors.length || !isMap(doc.contents)) return joinFrontmatter(meta, body, extraKeys(splitFrontmatter(original).meta))
  for (const k of KNOWN_KEYS) {
    if (meta[k] === undefined) doc.delete(k)
    else doc.set(k, meta[k])
  }
  return `---\n${doc.toString({ lineWidth: 0 })}---\n${body}`
}

export function joinFrontmatter(meta: PageMeta, body: string, extra: Record<string, unknown> = {}): string {
  const ordered: Record<string, unknown> = {}
  for (const k of KNOWN_KEYS) if (meta[k] !== undefined) ordered[k] = meta[k]
  for (const [k, v] of Object.entries(extra)) if (!(k in ordered)) ordered[k] = v
  return `---\n${stringify(ordered, { lineWidth: 0 })}---\n${body}`
}

/**
 * Tek bir özelliği (Kernel'in tanımadığı alan) frontmatter'da yerinde yazar; `undefined` siler.
 * Yorumlar, diğer alanlar ve gövde korunur. Kernel alanına ya da bozuk YAML'a yazmaz (hata fırlatır).
 */
export function setFrontmatterProperty(text: string, key: string, value: unknown): string {
  if ((KNOWN_KEYS as string[]).includes(key)) throw new Error(`reserved key: ${key}`)
  const m = FM.exec(text)
  if (!m) return value === undefined ? text : `---\n${stringify({ [key]: value }, { lineWidth: 0 })}---\n${text}`
  const doc = parseDocument(m[1] ?? '')
  if (doc.errors.length || (doc.contents !== null && !isMap(doc.contents))) throw new Error('Bozuk frontmatter')
  if (value === undefined && isMap(doc.contents)) {
    // silinen alanın üstündeki yorum kaybolmasın: bir sonraki alana (yoksa belgenin sonuna) taşınır
    const items = doc.contents.items
    const i = items.findIndex((p) => isScalar(p.key) && p.key.value === key)
    const comment = i >= 0 && isScalar(items[i]!.key) ? (items[i]!.key as Scalar).commentBefore : undefined
    doc.delete(key)
    if (comment) {
      const next = items[i]?.key
      if (next && isScalar(next)) next.commentBefore = next.commentBefore ? `${comment}\n${next.commentBefore}` : comment
      else doc.comment = doc.comment ? `${comment}\n${doc.comment}` : comment
    }
  } else if (value !== undefined) doc.set(key, value)
  const yaml = doc.contents === null || (isMap(doc.contents) && doc.contents.items.length === 0) ? '' : doc.toString({ lineWidth: 0 })
  return `---\n${yaml}---\n${text.slice(m[0].length)}`
}
