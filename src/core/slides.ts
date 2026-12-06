export interface Slide {
  /** Slaytta gösterilecek Markdown (konuşmacı notları ayıklanmış) */
  markdown: string
  /** `Note:` satırından sonraki konuşmacı notu (yoksa boş metin) */
  notes: string
}

interface Fence {
  char: string
  len: number
}

const HR_RE = /^[ \t]{0,3}-+[ \t]*(?:-[ \t]*){2,}$/
const H1_H2_RE = /^[ \t]{0,3}#{1,2}[ \t]+\S/
const NOTE_RE = /^[ \t]*Note:[ \t]*(.*)$/i

/** Kod çiti (``` veya ~~~) açılış/kapanış durumunu izler; kapanış en az açılış uzunluğunda olmalıdır */
function stepFence(line: string, fence: Fence | null): { fence: Fence | null; isFenceLine: boolean } {
  if (fence === null) {
    const open = /^[ \t]*(`{3,}|~{3,})/.exec(line)
    if (open) return { fence: { char: open[1]![0]!, len: open[1]!.length }, isFenceLine: true }
    return { fence: null, isFenceLine: false }
  }
  const close = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line)
  if (close && close[1]![0] === fence.char && close[1]!.length >= fence.len) {
    return { fence: null, isFenceLine: true }
  }
  return { fence, isFenceLine: false }
}

/** Baştaki YAML frontmatter bloğunu ayıklar; baştaki slayt ayracıyla (---) karışmasın diye YAML yapısını doğrular */
function stripLeadingFrontmatter(md: string): string {
  const m = /^---[ \t]*\n(?:([\s\S]*?)\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(md)
  if (!m) return md
  const inner = m[1] ?? ''
  const lines = inner
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length === 0) return md.slice(m[0].length)
  const nonComment = lines.filter((l) => !l.startsWith('#'))
  if (nonComment.length > 0 && /^(?:[\w"'-][^:]*:|-\s)/.test(nonComment[0]!)) {
    return md.slice(m[0].length)
  }
  return md
}

/** Tek bir slayt diliminden `Note:` sonrası konuşmacı notlarını ayırır (kod çiti içindekilere dokunmaz) */
function extractSlideNotes(chunk: string): Slide {
  const lines = chunk.split('\n')
  let fence: Fence | null = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const next = stepFence(line, fence)
    fence = next.fence
    if (next.isFenceLine || fence !== null) continue
    const m = NOTE_RE.exec(line)
    if (m) {
      const markdown = lines.slice(0, i).join('\n').trim()
      const notes = [m[1] ?? '', ...lines.slice(i + 1)].join('\n').trim()
      return { markdown, notes }
    }
  }
  return { markdown: chunk.trim(), notes: '' }
}

/**
 * Bir notu sunum slaytlarına böler (Obsidian Slides / Marp kuralı):
 * - Kod çitleri ve frontmatter dışındaki `---` yatay çizgilerinden böler.
 * - Yatay çizgi yoksa `#` (H1) ve `##` (H2) başlıklarından böler.
 * - Her slaytta `Note:` satırı ve sonrası slayttan gizlenip `notes` alanına alınır.
 */
export function splitSlides(raw: string): Slide[] {
  const body = stripLeadingFrontmatter(raw.replace(/\r\n?/g, '\n'))
  if (!body.trim()) return []

  const lines = body.split('\n')
  let fence: Fence | null = null
  const hrIndices: number[] = []
  const headingIndices: number[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const next = stepFence(line, fence)
    fence = next.fence
    if (next.isFenceLine || fence !== null) continue
    if (HR_RE.test(line)) hrIndices.push(i)
    else if (H1_H2_RE.test(line)) headingIndices.push(i)
  }

  const chunks: string[] = []
  if (hrIndices.length > 0) {
    let start = 0
    for (const idx of hrIndices) {
      chunks.push(lines.slice(start, idx).join('\n'))
      start = idx + 1
    }
    chunks.push(lines.slice(start).join('\n'))
  } else if (headingIndices.length > 0) {
    let start = 0
    for (const idx of headingIndices) {
      if (idx > start) chunks.push(lines.slice(start, idx).join('\n'))
      start = idx
    }
    chunks.push(lines.slice(start).join('\n'))
  } else {
    chunks.push(body)
  }

  return chunks.map(extractSlideNotes).filter((s) => s.markdown !== '' || s.notes !== '')
}
