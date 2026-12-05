import { isMap, parse, parseDocument, stringify } from 'yaml'
import type { PageMeta } from '@shared/types'

const FM = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/
export const KNOWN_KEYS: (keyof PageMeta)[] = ['id', 'icon', 'cover', 'coverPosition', 'coverCredit', 'coverCreditUrl', 'created', 'updated', 'tags']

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
