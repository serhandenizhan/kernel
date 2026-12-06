import type { RetrievedChunk } from './retrieve'

// Anthropic Messages API için istem oluşturucu ve [[Not]] atıf ayrıştırıcısı (saf modül)

export interface AiPrompt {
  system: string
  messages: { role: 'user'; content: string }[]
}

export type AnswerSegment =
  | { type: 'text'; value: string }
  | { type: 'citation'; target: string; label: string }

const SYSTEM_INSTRUCTION = [
  'Sen kullanıcının kişisel Markdown not kasası için çalışan bir asistansın.',
  'Kurallar:',
  '1. Yalnızca aşağıda verilen not alıntılarına dayanarak yanıt ver; dış bilgi veya tahmin ekleme.',
  '2. Yanıtında kullandığın her bilgi için ilgili notun başlığını [[Not Başlığı]] biçiminde kaynak göster.',
  '3. Sorunun yanıtı verilen notlarda yoksa uydurma, doğrudan "notlarında bulamadım" de.',
  '4. Kullanıcının sorusunun dilinde, açık ve öz yanıt ver.'
].join('\n')

/** Getirilen not parçalarından sistem yönergesi ve kullanıcı iletisini kurar */
export function buildPrompt(question: string, chunks: RetrievedChunk[]): AiPrompt {
  const excerpts = chunks.length
    ? chunks
        .map((c, i) => {
          const loc = c.heading ? `${c.title} > ${c.heading}` : c.title
          return `[${i + 1}] [[${c.title}]] (${loc})\n${c.text}`
        })
        .join('\n\n---\n\n')
    : '(İlgili not parçası bulunamadı)'

  const content = `Not alıntıları:\n\n${excerpts}\n\nSoru: ${question.trim()}`
  return {
    system: SYSTEM_INSTRUCTION,
    messages: [{ role: 'user', content }]
  }
}

/** Yanıt metnindeki [[Not]] / [[Not#Başlık|Etiket]] atıflarını tıklanabilir parçalara ayırır */
export function extractCitations(text: string): AnswerSegment[] {
  const segments: AnswerSegment[] = []
  const re = /\[\[([^[\]\n]+)\]\]/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      segments.push({ type: 'text', value: text.slice(last, m.index) })
    }
    const inner = m[1]!
    const pipe = inner.indexOf('|')
    const target = (pipe === -1 ? inner : inner.slice(0, pipe)).trim()
    const label = (pipe === -1 ? inner : inner.slice(pipe + 1)).trim()
    if (target) {
      segments.push({ type: 'citation', target, label: label || target })
    } else {
      segments.push({ type: 'text', value: m[0] })
    }
    last = re.lastIndex
  }
  if (last < text.length) {
    segments.push({ type: 'text', value: text.slice(last) })
  }
  return segments
}
