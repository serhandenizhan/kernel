import { tokenize, type Token } from './tokenize'
import type {
  CompareOp,
  ParseResult,
  QueryAst,
  QueryColumn,
  QueryErrorCode,
  SortKey,
  SourceExpr,
  WhereExpr,
  WhereOperand
} from './types'

const CLAUSE_WORDS = new Set(['FROM', 'WHERE', 'SORT', 'LIMIT', 'GROUP', 'FLATTEN'])
const UNSUPPORTED_VIEWS = new Set(['TASK', 'CALENDAR'])

class ParseAbort extends Error {
  constructor(public readonly result: Exclude<ParseResult, { ok: true }>) {
    super('parse')
  }
}

/** Sorgu metnini (```query veya ```dataview) AST'ye dönüştürür */
export function parseQuery(source: string, fence?: string): ParseResult {
  if (fence?.toLowerCase() === 'dataviewjs') {
    return { ok: false, kind: 'unsupported', feature: 'dataviewjs', line: 1, column: 1 }
  }

  const lex = tokenize(source)
  if (!lex.ok) {
    return { ok: false, kind: 'error', code: lex.code, message: lex.message, detail: lex.detail, line: lex.line, column: lex.column }
  }

  const tokens = lex.tokens
  let pos = 0

  const peek = (offset = 0): Token => tokens[pos + offset] ?? tokens[tokens.length - 1]!
  const next = (): Token => tokens[pos++] ?? tokens[tokens.length - 1]!
  const isWord = (kw: string, offset = 0): boolean => {
    const t = peek(offset)
    return t.kind === 'word' && t.value.toUpperCase() === kw
  }
  const isClause = (offset = 0): boolean => {
    const t = peek(offset)
    return t.kind === 'word' && CLAUSE_WORDS.has(t.value.toUpperCase())
  }

  function fail(code: QueryErrorCode, message: string, tok: Token = peek(), detail?: string): never {
    throw new ParseAbort({ ok: false, kind: 'error', code, message: `${message} (${tok.line}:${tok.column})`, detail, line: tok.line, column: tok.column })
  }

  function unsupported(feature: string, tok: Token = peek()): never {
    throw new ParseAbort({ ok: false, kind: 'unsupported', feature, line: tok.line, column: tok.column })
  }

  /** Fonksiyon çağrısı (ör. contains(...), date(...)) desteklenmeyen Dataview özelliği olarak bildirilir */
  const checkFunctionCall = (tok: Token): void => {
    if (peek().kind === 'lparen') unsupported(`${tok.value}(...)`, tok)
  }

  const parseView = (): { view: 'list' | 'table'; withoutId: boolean; columns: QueryColumn[] } => {
    const t = peek()
    if (t.kind === 'eof') fail('empty', 'Boş sorgu', { ...t, line: 1, column: 1 })
    if (t.kind !== 'word') fail('expected_view', 'Sorgu LIST veya TABLE ile başlamalı', t)

    const kw = t.value.toUpperCase()
    if (UNSUPPORTED_VIEWS.has(kw)) unsupported(kw, t)
    if (kw !== 'LIST' && kw !== 'TABLE') {
      fail('expected_view', `Sorgu LIST veya TABLE ile başlamalı, "${t.value}" bulundu`, t, t.value)
    }
    next()

    let withoutId = false
    if (isWord('WITHOUT') && isWord('ID', 1)) {
      next()
      next()
      withoutId = true
    }

    const columns: QueryColumn[] = []
    if (kw === 'TABLE') {
      if (peek().kind !== 'eof' && !isClause()) {
        while (true) {
          const colTok = peek()
          if (colTok.kind !== 'word') fail('expected_field', 'Sütun adı bekleniyordu', colTok)
          next()
          checkFunctionCall(colTok)
          let label = colTok.value
          if (isWord('AS')) {
            next()
            const aliasTok = peek()
            if (aliasTok.kind === 'string' || aliasTok.kind === 'word') {
              label = next().value
            } else {
              fail('expected_string', 'AS sonrası sütun başlığı bekleniyordu', aliasTok)
            }
          }
          columns.push({ key: colTok.value, label })
          if (peek().kind === 'comma') {
            next()
            continue
          }
          break
        }
      }
    } else if (peek().kind !== 'eof' && !isClause()) {
      // LIST sonrası fonksiyon çağrısı gibi Dataview ifadeleri varsa açıkça desteklenmiyor de
      const extra = peek()
      if (extra.kind === 'word' && peek(1).kind === 'lparen') {
        unsupported(`${extra.value}(...)`, extra)
      }
    }

    return { view: kw === 'LIST' ? 'list' : 'table', withoutId, columns }
  }

  const parseSourceOr = (): SourceExpr => {
    let left = parseSourceAnd()
    while (isWord('OR')) {
      next()
      left = { kind: 'or', left, right: parseSourceAnd() }
    }
    return left
  }

  const parseSourceAnd = (): SourceExpr => {
    let left = parseSourceUnary()
    while (isWord('AND')) {
      next()
      left = { kind: 'and', left, right: parseSourceUnary() }
    }
    return left
  }

  const parseSourceUnary = (): SourceExpr => {
    if (isWord('NOT') || peek().kind === 'bang' || peek().kind === 'minus') {
      next()
      return { kind: 'not', expr: parseSourceUnary() }
    }
    if (peek().kind === 'lparen') {
      next()
      const expr = parseSourceOr()
      if (peek().kind !== 'rparen') fail('expected_rparen', 'Kapatılmamış parantez')
      next()
      return expr
    }
    const t = peek()
    if (t.kind === 'tag') {
      next()
      return { kind: 'tag', tag: t.value }
    }
    if (t.kind === 'string') {
      next()
      return { kind: 'folder', folder: t.value }
    }
    if (t.kind === 'link') {
      next()
      return { kind: 'link', target: t.value }
    }
    fail('expected_source', 'FROM sonrası #etiket, "Klasör" veya [[Sayfa]] bekleniyordu', t)
  }

  const parseWhereOr = (): WhereExpr => {
    let left = parseWhereAnd()
    while (isWord('OR')) {
      next()
      left = { kind: 'or', left, right: parseWhereAnd() }
    }
    return left
  }

  const parseWhereAnd = (): WhereExpr => {
    let left = parseWhereUnary()
    while (isWord('AND')) {
      next()
      left = { kind: 'and', left, right: parseWhereUnary() }
    }
    return left
  }

  const parseWhereUnary = (): WhereExpr => {
    if (isWord('NOT') || peek().kind === 'bang') {
      next()
      return { kind: 'not', expr: parseWhereUnary() }
    }
    if (peek().kind === 'lparen') {
      next()
      const expr = parseWhereOr()
      if (peek().kind !== 'rparen') fail('expected_rparen', 'Kapatılmamış parantez')
      next()
      return expr
    }
    return parseWhereComparison()
  }

  const parseOperand = (): WhereOperand => {
    const t = peek()
    if (t.kind === 'string') {
      next()
      return { kind: 'string', value: t.value }
    }
    if (t.kind === 'number') {
      next()
      return { kind: 'number', value: Number(t.value) }
    }
    if (t.kind === 'date') {
      next()
      return { kind: 'date', value: t.value }
    }
    if (t.kind === 'tag') {
      next()
      return { kind: 'tag', value: t.value }
    }
    if (t.kind === 'word') {
      const upper = t.value.toUpperCase()
      if (upper === 'TRUE') {
        next()
        return { kind: 'boolean', value: true }
      }
      if (upper === 'FALSE') {
        next()
        return { kind: 'boolean', value: false }
      }
      if (upper === 'NULL') {
        next()
        return { kind: 'null', value: null }
      }
      next()
      checkFunctionCall(t)
      return { kind: 'field', name: t.value }
    }
    fail('expected_value', 'Alan adı veya değer bekleniyordu', t)
  }

  const parseWhereComparison = (): WhereExpr => {
    const startTok = peek()
    const left = parseOperand()
    const opTok = peek()
    let op: CompareOp | null = null
    if (opTok.kind === 'op') {
      op = opTok.value as CompareOp
      next()
    } else if (isWord('CONTAINS')) {
      op = 'contains'
      next()
    }

    if (!op) {
      if (left.kind === 'field') return { kind: 'truthy', field: left.name }
      fail('expected_operator', 'Karşılaştırma operatörü (=, !=, <, <=, >, >=, CONTAINS) bekleniyordu', startTok)
    }

    const right = parseOperand()
    return { kind: 'compare', left, op, right }
  }

  const parseSort = (): SortKey[] => {
    const keys: SortKey[] = []
    while (true) {
      const t = peek()
      if (t.kind !== 'word') fail('expected_field', 'SORT sonrası alan adı bekleniyordu', t)
      next()
      checkFunctionCall(t)
      let direction: 'asc' | 'desc' = 'asc'
      if (isWord('ASC')) {
        next()
        direction = 'asc'
      } else if (isWord('DESC')) {
        next()
        direction = 'desc'
      }
      keys.push({ field: t.value, direction })
      if (peek().kind === 'comma') {
        next()
        continue
      }
      break
    }
    return keys
  }

  try {
    const { view, withoutId, columns } = parseView()
    let from: SourceExpr | null = null
    let where: WhereExpr | null = null
    let sort: SortKey[] = []
    let limit: number | null = null

    while (peek().kind !== 'eof') {
      const t = peek()
      if (isWord('FROM') && !from) {
        next()
        from = parseSourceOr()
        continue
      }
      if (isWord('WHERE') && !where) {
        next()
        where = parseWhereOr()
        continue
      }
      if (isWord('SORT') && sort.length === 0) {
        next()
        sort = parseSort()
        continue
      }
      if (isWord('LIMIT') && limit === null) {
        next()
        const numTok = peek()
        if (numTok.kind !== 'number' || !/^\d+$/.test(numTok.value)) {
          fail('expected_number', 'LIMIT sonrası pozitif tam sayı bekleniyordu', numTok)
        }
        next()
        limit = Number(numTok.value)
        continue
      }
      if (isWord('GROUP')) {
        const label = isWord('BY', 1) ? 'GROUP BY' : 'GROUP'
        unsupported(label, t)
      }
      if (isWord('FLATTEN')) {
        unsupported('FLATTEN', t)
      }
      fail('unexpected_token', `Beklenmeyen ifade "${t.value || t.kind}"`, t, t.value || t.kind)
    }

    const query: QueryAst = { view, withoutId, columns, from, where, sort, limit }
    return { ok: true, query }
  } catch (e) {
    if (e instanceof ParseAbort) return e.result
    throw e
  }
}
