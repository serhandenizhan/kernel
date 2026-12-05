import { normalizeTr } from '@core/normalize-tr'

// Yerel BM25 tabanlı not parçacığı getirici (saf modül, ağa ve diske dokunmaz)

export interface NoteInput {
  id: string
  title: string
  path: string
  markdown: string
}

export interface NoteChunk {
  pageId: string
  title: string
  path: string
  heading: string | null
  text: string
  tokens: number
}

export interface RetrievedChunk extends NoteChunk {
  score: number
}

export interface RetrieveOptions {
  topK?: number
  tokenBudget?: number
  maxChunkChars?: number
}

const DEFAULT_TOP_K = 8
const DEFAULT_TOKEN_BUDGET = 3000
const DEFAULT_MAX_CHUNK_CHARS = 1600
const BM25_K1 = 1.5
const BM25_B = 0.75

/** Türkçe uyumlu küçük harf + aksan katlamalı sözcük ayırıcı */
export function tokenizeTr(text: string): string[] {
  const norm = normalizeTr(text)
  return norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/** Metin için yaklaşık token sayısı (~4 karakter / token) */
export function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.max(1, Math.ceil(text.length / 4))
}

function splitOversized(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text]
  const paras = text.split(/\n{2,}/)
  const out: string[] = []
  let buf = ''
  for (const p of paras) {
    const candidate = buf ? `${buf}\n\n${p}` : p
    if (candidate.length <= maxChars) {
      buf = candidate
    } else {
      if (buf) out.push(buf)
      if (p.length <= maxChars) {
        buf = p
      } else {
        // Çok uzun tek paragrafı sabit boyutlu parçalara böl
        for (let i = 0; i < p.length; i += maxChars) {
          out.push(p.slice(i, i + maxChars))
        }
        buf = ''
      }
    }
  }
  if (buf) out.push(buf)
  return out
}

/** Markdown notunu başlıklara göre parçalara böler (kod bloklarındaki # satırları atlanır) */
export function chunkNote(note: NoteInput, maxChunkChars = DEFAULT_MAX_CHUNK_CHARS): NoteChunk[] {
  const lines = note.markdown.replace(/\r\n/g, '\n').split('\n')
  const sections: { heading: string | null; lines: string[] }[] = []
  let currentHeading: string | null = null
  let buf: string[] = []
  let fence: string | null = null

  const flush = () => {
    const body = buf.join('\n').trim()
    if (body) sections.push({ heading: currentHeading, lines: [body] })
    buf = []
  }

  for (const line of lines) {
    const fenceMatch = line.match(/^(`{3,}|~{3,})/)
    if (fenceMatch) {
      const marker = fenceMatch[1]![0]!
      if (!fence) fence = marker
      else if (fence === marker) fence = null
      buf.push(line)
      continue
    }
    if (!fence) {
      const h = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)
      if (h) {
        flush()
        currentHeading = h[1]!.trim()
        continue
      }
    }
    buf.push(line)
  }
  flush()

  const chunks: NoteChunk[] = []
  for (const sec of sections) {
    const raw = sec.lines.join('\n')
    for (const part of splitOversized(raw, maxChunkChars)) {
      const text = part.trim()
      if (!text) continue
      chunks.push({
        pageId: note.id,
        title: note.title,
        path: note.path,
        heading: sec.heading,
        text,
        tokens: estimateTokens(text)
      })
    }
  }
  return chunks
}

/** Sorguya en ilgili not parçalarını BM25 ile puanlayıp token bütçesi içinde döndürür */
export function retrieveRelevantChunks(notes: NoteInput[], query: string, opts: RetrieveOptions = {}): RetrievedChunk[] {
  const queryTerms = tokenizeTr(query)
  if (!queryTerms.length) return []

  const topK = opts.topK ?? DEFAULT_TOP_K
  const tokenBudget = opts.tokenBudget ?? DEFAULT_TOKEN_BUDGET
  const maxChunkChars = opts.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS
  if (topK <= 0 || tokenBudget <= 0) return []

  const chunks: NoteChunk[] = []
  for (const note of notes) {
    chunks.push(...chunkNote(note, maxChunkChars))
  }
  if (!chunks.length) return []

  // Başlık ve alt başlık eşleşmelerine ek ağırlık vermek için terimleri belgeye iki kez ekle
  const chunkTermFreqs = chunks.map((c) => {
    const tf = new Map<string, number>()
    const titleTerms = tokenizeTr(c.title)
    const headingTerms = c.heading ? tokenizeTr(c.heading) : []
    const bodyTerms = tokenizeTr(c.text)
    const all = [...titleTerms, ...titleTerms, ...headingTerms, ...headingTerms, ...bodyTerms]
    for (const t of all) tf.set(t, (tf.get(t) ?? 0) + 1)
    return { tf, dl: all.length }
  })

  const n = chunks.length
  const avgdl = chunkTermFreqs.reduce((s, d) => s + d.dl, 0) / n || 1
  const uniqueQuery = Array.from(new Set(queryTerms))

  // Belge sıklığı (df)
  const df = new Map<string, number>()
  for (const q of uniqueQuery) {
    let count = 0
    for (const doc of chunkTermFreqs) {
      if (doc.tf.has(q)) count++
    }
    df.set(q, count)
  }

  const scored: RetrievedChunk[] = []
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!
    const { tf, dl } = chunkTermFreqs[i]!
    let score = 0
    for (const q of uniqueQuery) {
      const freq = tf.get(q) ?? 0
      if (!freq) continue
      const docFreq = df.get(q) ?? 0
      // +1 eklenerek küçük kasalarda negatif IDF oluşması engellenir
      const idf = Math.log((n - docFreq + 0.5) / (docFreq + 0.5) + 1)
      const norm = 1 - BM25_B + BM25_B * (dl / avgdl)
      score += idf * ((freq * (BM25_K1 + 1)) / (freq + BM25_K1 * norm))
    }
    if (score > 0) scored.push({ ...chunk, score })
  }

  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))

  const selected: RetrievedChunk[] = []
  let usedTokens = 0
  for (const c of scored) {
    if (selected.length >= topK) break
    if (usedTokens + c.tokens > tokenBudget) continue
    selected.push(c)
    usedTokens += c.tokens
  }
  return selected
}
