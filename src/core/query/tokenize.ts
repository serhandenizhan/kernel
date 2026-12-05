import type { QueryErrorCode } from './types'

export type TokenKind =
  | 'word'
  | 'string'
  | 'number'
  | 'date'
  | 'tag'
  | 'link'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'bang'
  | 'minus'
  | 'eof'

export interface Token {
  kind: TokenKind
  value: string
  line: number
  column: number
}

export type TokenizeResult =
  | { ok: true; tokens: Token[] }
  | { ok: false; code: QueryErrorCode; message: string; detail?: string; line: number; column: number }

const WORD_START = /[\p{L}_]/u
const WORD_CHAR = /[\p{L}\p{N}_.-]/u
const TAG_CHAR = /[\p{L}\p{N}_/-]/u
const DIGIT = /[0-9]/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?![\p{L}\p{N}_-])/u

/** Sorgu metnini satır/sütun bilgisiyle belirteçlere böler */
export function tokenize(input: string): TokenizeResult {
  const tokens: Token[] = []
  let i = 0
  let line = 1
  let column = 1

  const advance = () => {
    const ch = input[i++]!
    if (ch === '\n') {
      line++
      column = 1
    } else {
      column++
    }
    return ch
  }

  while (i < input.length) {
    const ch = input[i]!

    // Boşluklar
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance()
      continue
    }

    // Satır yorumu: // ...
    if (ch === '/' && input[i + 1] === '/') {
      while (i < input.length && input[i] !== '\n') advance()
      continue
    }

    const startLine = line
    const startCol = column

    // Tek karakterli ayraçlar
    if (ch === '(') {
      advance()
      tokens.push({ kind: 'lparen', value: '(', line: startLine, column: startCol })
      continue
    }
    if (ch === ')') {
      advance()
      tokens.push({ kind: 'rparen', value: ')', line: startLine, column: startCol })
      continue
    }
    if (ch === ',') {
      advance()
      tokens.push({ kind: 'comma', value: ',', line: startLine, column: startCol })
      continue
    }

    // İki karakterli karşılaştırma operatörleri
    const two = input.slice(i, i + 2)
    if (two === '!=' || two === '<>' || two === '<=' || two === '>=') {
      advance()
      advance()
      tokens.push({ kind: 'op', value: two === '<>' ? '!=' : two, line: startLine, column: startCol })
      continue
    }
    if (ch === '=' || ch === '<' || ch === '>') {
      advance()
      tokens.push({ kind: 'op', value: ch, line: startLine, column: startCol })
      continue
    }
    if (ch === '!') {
      advance()
      tokens.push({ kind: 'bang', value: '!', line: startLine, column: startCol })
      continue
    }

    // Metin sabitleri: "..." veya '...'
    if (ch === '"' || ch === "'") {
      const quote = advance()
      let val = ''
      let closed = false
      while (i < input.length) {
        const c = input[i]!
        if (c === '\n') break
        if (c === '\\' && i + 1 < input.length) {
          advance()
          val += advance()
          continue
        }
        if (c === quote) {
          advance()
          closed = true
          break
        }
        val += advance()
      }
      if (!closed) {
        return { ok: false, code: 'unterminated_string', message: `Kapatılmamış metin (${startLine}:${startCol})`, line: startLine, column: startCol }
      }
      tokens.push({ kind: 'string', value: val, line: startLine, column: startCol })
      continue
    }

    // Wiki bağlantısı: [[Sayfa]]
    if (two === '[[') {
      advance()
      advance()
      let val = ''
      let closed = false
      while (i < input.length) {
        if (input[i] === '\n') break
        if (input[i] === ']' && input[i + 1] === ']') {
          advance()
          advance()
          closed = true
          break
        }
        val += advance()
      }
      if (!closed || !val.trim()) {
        return { ok: false, code: 'unterminated_link', message: `Kapatılmamış bağlantı (${startLine}:${startCol})`, line: startLine, column: startCol }
      }
      tokens.push({ kind: 'link', value: val.trim(), line: startLine, column: startCol })
      continue
    }

    // Etiket: #etiket veya #etiket/alt
    if (ch === '#') {
      advance()
      let val = ''
      while (i < input.length && TAG_CHAR.test(input[i]!)) val += advance()
      if (!val) {
        return { ok: false, code: 'unexpected_char', message: `Geçersiz etiket (${startLine}:${startCol})`, detail: '#', line: startLine, column: startCol }
      }
      tokens.push({ kind: 'tag', value: val, line: startLine, column: startCol })
      continue
    }

    // ISO tarih: YYYY-MM-DD (sayıdan önce denetlenir)
    if (DIGIT.test(ch) && ISO_DATE.test(input.slice(i))) {
      const val = input.slice(i, i + 10)
      for (let k = 0; k < 10; k++) advance()
      tokens.push({ kind: 'date', value: val, line: startLine, column: startCol })
      continue
    }

    // Eksi işareti: sayı ön eki veya FROM olumsuzlama (-#etiket, -"Klasör")
    if (ch === '-') {
      if (i + 1 < input.length && DIGIT.test(input[i + 1]!)) {
        let val = advance()
        while (i < input.length && DIGIT.test(input[i]!)) val += advance()
        if (input[i] === '.' && i + 1 < input.length && DIGIT.test(input[i + 1]!)) {
          val += advance()
          while (i < input.length && DIGIT.test(input[i]!)) val += advance()
        }
        tokens.push({ kind: 'number', value: val, line: startLine, column: startCol })
        continue
      }
      advance()
      tokens.push({ kind: 'minus', value: '-', line: startLine, column: startCol })
      continue
    }

    // Sayı: 42 veya 3.14
    if (DIGIT.test(ch)) {
      let val = ''
      while (i < input.length && DIGIT.test(input[i]!)) val += advance()
      if (input[i] === '.' && i + 1 < input.length && DIGIT.test(input[i + 1]!)) {
        val += advance()
        while (i < input.length && DIGIT.test(input[i]!)) val += advance()
      }
      tokens.push({ kind: 'number', value: val, line: startLine, column: startCol })
      continue
    }

    // Tanımlayıcı veya anahtar sözcük (Türkçe harfler, nokta ve tire desteklenir)
    if (WORD_START.test(ch)) {
      let val = ''
      while (i < input.length && WORD_CHAR.test(input[i]!)) val += advance()
      tokens.push({ kind: 'word', value: val, line: startLine, column: startCol })
      continue
    }

    return { ok: false, code: 'unexpected_char', message: `Beklenmeyen karakter "${ch}" (${startLine}:${startCol})`, detail: ch, line: startLine, column: startCol }
  }

  tokens.push({ kind: 'eof', value: '', line, column })
  return { ok: true, tokens }
}
