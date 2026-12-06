import { foldKey } from './fold'

/**
 * Markdown'dan bir başlığın bölümünü keser: başlık satırından, aynı ya da daha üst seviyedeki
 * bir sonraki başlığa kadar (alt başlıklar dahil). Kod bloklarındaki # satırları başlık sayılmaz.
 * Başlık bulunamazsa null.
 */
export function sliceSection(md: string, heading: string): string | null {
  const want = foldKey(heading.trim())
  const lines = md.split('\n')
  let fence: string | null = null
  let start = -1
  let level = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const f = /^\s*(```+|~~~+)/.exec(line)
    if (f) {
      if (fence === null) fence = f[1]![0]!
      else if (f[1]![0] === fence) fence = null
      continue
    }
    if (fence !== null) continue
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (!h) continue
    if (start === -1) {
      if (foldKey(h[2]!) === want) {
        start = i
        level = h[1]!.length
      }
    } else if (h[1]!.length <= level) {
      return lines.slice(start, i).join('\n').replace(/\n+$/, '\n')
    }
  }
  if (start === -1) return null
  const rest = lines.slice(start).join('\n')
  return rest.endsWith('\n') ? rest : rest + '\n'
}
