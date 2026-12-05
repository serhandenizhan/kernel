// Obsidian uyumlu blok kimlikleri (^abc123): bulma, üretme, ekleme (saf modül, Electron/DOM bağımsız)

const BLOCK_ID_RE = /(?:^|[ \t]+)\^([a-zA-Z0-9-]+)[ \t]*$/
const FENCE_RE = /^([ \t]*)(`{3,}|~{3,})(.*)$/
const LIST_ITEM_RE = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+/
const HEADING_RE = /^[ \t]*#{1,6}[ \t]+/
const QUOTE_RE = /^[ \t]*>/
const HR_RE = /^[ \t]*(?:-[ \t]*-[ \t]*-[ \t-]*|\*[ \t]*\*[ \t]*\*[ \t*]*|_[ \t]*_[ \t]*_[ \t_]*)$/
const STANDALONE_ID_RE = /^[ \t]*\^[a-zA-Z0-9-]+[ \t]*$/
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

export interface BlockIdMatch {
  id: string
  /** Öndeki boşluk dahil ek başlangıç indeksi */
  start: number
  /** Ek bitiş indeksi */
  end: number
}

/** Satır veya metin sonundaki Obsidian blok kimliği ekini (" ^abc123") çıkarır */
export function extractBlockId(text: string): BlockIdMatch | null {
  const m = BLOCK_ID_RE.exec(text)
  if (!m) return null
  return { id: m[1]!, start: m.index, end: m.index + m[0].length }
}

/** Markdown metnindeki blok kimliği eklerini kaldırır (kod çitleri hariç) */
export function stripBlockId(md: string, onlyId?: string): string {
  const want = onlyId?.toLowerCase()
  const lines = md.split('\n')
  const fences = markFencedLines(lines)
  return lines
    .map((line, i) => {
      if (fences[i]) return line
      const m = extractBlockId(line)
      if (!m) return line
      if (want && m.id.toLowerCase() !== want) return line
      return line.slice(0, m.start)
    })
    .join('\n')
}

/** 6 karakterli kısa blok kimliği üretir; `existing` kümesiyle çakışmaz */
export function generateBlockId(existing?: Iterable<string>, length = 6): string {
  const used = new Set<string>()
  if (existing) for (const id of existing) used.add(id.toLowerCase())
  for (let attempt = 0; attempt < 1000; attempt++) {
    const id = randomId(length)
    if (!used.has(id)) return id
  }
  return randomId(length + 2)
}

function randomId(length: number): string {
  const bytes = new Uint8Array(length)
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  let out = ''
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i]! % ALPHABET.length]
  return out
}

/** Kod çiti içindeki satırları (açılış/kapanış dahil) işaretler */
function markFencedLines(lines: string[]): boolean[] {
  const inFence = new Array<boolean>(lines.length).fill(false)
  let fence: { char: string; len: number } | null = null
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE_RE.exec(lines[i]!)
    if (m) {
      const ch = m[2]![0]!
      const len = m[2]!.length
      if (fence === null) {
        fence = { char: ch, len }
        inFence[i] = true
        continue
      }
      if (ch === fence.char && len >= fence.len && !m[3]!.trim()) {
        inFence[i] = true
        fence = null
        continue
      }
    }
    if (fence !== null) inFence[i] = true
  }
  return inFence
}

/** Markdown içindeki tüm blok kimliklerini toplar (kod çitleri hariç) */
export function collectBlockIds(md: string): Set<string> {
  const lines = md.split('\n')
  const fences = markFencedLines(lines)
  const ids = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    if (fences[i]) continue
    const m = extractBlockId(lines[i]!)
    if (m) ids.add(m.id)
  }
  return ids
}

function indentWidth(s: string): number {
  let w = 0
  for (const ch of s) {
    if (ch === ' ') w += 1
    else if (ch === '\t') w += 2
    else break
  }
  return w
}

function isParagraphLine(line: string, fenced: boolean): boolean {
  if (fenced || !line.trim()) return false
  if (HEADING_RE.test(line) || LIST_ITEM_RE.test(line) || QUOTE_RE.test(line) || HR_RE.test(line)) return false
  return true
}

/** İç içe liste öğesi çıkarılırken ilk satırın başındaki girintiyi tüm satırlardan düşer */
function dedent(lines: string[], prefix: string): string[] {
  if (!prefix) return lines
  const base = indentWidth(prefix)
  return lines.map((line) => {
    if (!line.trim()) return ''
    if (line.startsWith(prefix)) return line.slice(prefix.length)
    let cut = 0
    let w = 0
    while (cut < line.length && w < base) {
      if (line[cut] === ' ') w += 1
      else if (line[cut] === '\t') w += 2
      else break
      cut++
    }
    return line.slice(cut)
  })
}

/**
 * Markdown içinde `blockId` kimlikli bloğu bulur (paragraf, alt maddeli liste öğesi, alıntı, başlık).
 * Kod çitleri yok sayılır; bulunamazsa null döner.
 */
export function findBlockById(md: string, blockId: string): string | null {
  const want = blockId.trim().toLowerCase()
  if (!want) return null
  const lines = md.split('\n')
  const fences = markFencedLines(lines)

  for (let i = 0; i < lines.length; i++) {
    if (fences[i]) continue
    const m = extractBlockId(lines[i]!)
    if (!m || m.id.toLowerCase() !== want) continue

    const line = lines[i]!
    // tek başına "^kimlik" satırı: Obsidian'da bir önceki blok (tablo, kod çiti, görsel…)
    if (STANDALONE_ID_RE.test(line)) {
      let end = i - 1
      while (end >= 0 && !lines[end]!.trim()) end--
      if (end < 0) return null
      let start = end
      while (start > 0 && (fences[start - 1] ? fences[end]! : !fences[end]! && lines[start - 1]!.trim())) start--
      // çit içindeki boş satırlar bloğu bölmez
      return `${lines.slice(start, end + 1).join('\n').replace(/^\n+/, '')}\n`
    }

    // başlık: tek satır
    if (HEADING_RE.test(line)) return `${line}\n`

    // liste öğesi: kendi satırı + daha derine girintili tüm alt satırlar ve alt maddeler
    const listMatch = LIST_ITEM_RE.exec(line)
    if (listMatch) {
      const rawIndent = listMatch[1]!
      const base = indentWidth(rawIndent)
      let end = i
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j]!
        if (!next.trim()) continue
        if (indentWidth(next) > base) end = j
        else break
      }
      const chunk = dedent(lines.slice(i, end + 1), rawIndent)
      return `${chunk.join('\n')}\n`
    }

    // alıntı: bitişik > satırları
    if (QUOTE_RE.test(line)) {
      let start = i
      while (start > 0 && !fences[start - 1] && QUOTE_RE.test(lines[start - 1]!)) start--
      let end = i
      while (end + 1 < lines.length && !fences[end + 1] && QUOTE_RE.test(lines[end + 1]!)) end++
      return `${lines.slice(start, end + 1).join('\n')}\n`
    }

    // paragraf: bitişik paragraf satırları
    let start = i
    while (start > 0 && isParagraphLine(lines[start - 1]!, fences[start - 1]!)) start--
    let end = i
    while (end + 1 < lines.length && isParagraphLine(lines[end + 1]!, fences[end + 1]!)) end++
    return `${lines.slice(start, end + 1).join('\n')}\n`
  }

  return null
}

/**
 * Verilen satırın ait olduğu bloğa başka hiçbir şeyi değiştirmeden blok kimliği ekler.
 * Bloğun zaten kimliği varsa metne dokunmaz ve mevcut kimliği döndürür.
 */
export function addBlockId(md: string, lineIndex: number, preferredId?: string): { markdown: string; id: string } {
  const lines = md.split('\n')
  if (lineIndex < 0 || lineIndex >= lines.length) return { markdown: md, id: '' }
  const fences = markFencedLines(lines)
  if (fences[lineIndex]) return { markdown: md, id: '' }

  const line = lines[lineIndex]!
  let target = lineIndex
  if (HEADING_RE.test(line) || LIST_ITEM_RE.test(line)) {
    target = lineIndex
  } else if (QUOTE_RE.test(line)) {
    while (target + 1 < lines.length && !fences[target + 1] && QUOTE_RE.test(lines[target + 1]!)) target++
  } else if (line.trim()) {
    while (target + 1 < lines.length && isParagraphLine(lines[target + 1]!, fences[target + 1]!)) target++
  }

  const existing = extractBlockId(lines[target]!)
  if (existing) return { markdown: md, id: existing.id }

  const id = preferredId ?? generateBlockId(collectBlockIds(md))
  const trimmed = lines[target]!.replace(/[ \t]+$/, '')
  lines[target] = trimmed ? `${trimmed} ^${id}` : `^${id}`
  return { markdown: lines.join('\n'), id }
}

export interface BlockEntry {
  /** 0 tabanlı satır */
  line: number
  text: string
  id: string | null
}

/** "[[Not#^" seçicisi için kimlik verilebilecek metin blokları (paragraf ve liste öğeleri) */
export function listBlocks(md: string): BlockEntry[] {
  const lines = md.split('\n')
  const fences = markFencedLines(lines)
  const out: BlockEntry[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (fences[i] || !line.trim() || HEADING_RE.test(line) || HR_RE.test(line) || STANDALONE_ID_RE.test(line) || /^[ \t]*[|>]/.test(line)) continue
    const start = i
    if (!LIST_ITEM_RE.test(line)) while (i + 1 < lines.length && isParagraphLine(lines[i + 1]!, fences[i + 1]!)) i++
    const last = lines[i]!
    const m = extractBlockId(last)
    const joined = [...lines.slice(start, i), m ? last.slice(0, m.start) : last].join(' ')
    out.push({ line: start, text: joined.replace(LIST_ITEM_RE, '').replace(/^\[[ xX]\]\s*/, '').trim(), id: m?.id ?? null })
  }
  return out
}
