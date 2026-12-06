// Sorgu bloğu (```query / ```dataview) saf tipleri

export interface QueryRecord {
  id: string
  title: string
  path: string
  tags: string[]
  properties: Record<string, unknown>
  created?: string
  updated?: string
  /** Bu notun bağlantı verdiği hedef sayfa adları, yolları veya kimlikleri */
  links: string[]
  /** Opsiyonel takma adlar ([[Sayfa]] geri bağlantı eşleşmesi için) */
  aliases?: string[]
}

export type QueryView = 'list' | 'table'

export interface QueryColumn {
  key: string
  label: string
}

export type SourceExpr =
  | { kind: 'tag'; tag: string }
  | { kind: 'folder'; folder: string }
  | { kind: 'link'; target: string }
  | { kind: 'not'; expr: SourceExpr }
  | { kind: 'and'; left: SourceExpr; right: SourceExpr }
  | { kind: 'or'; left: SourceExpr; right: SourceExpr }

export type LiteralValue =
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'date'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'null'; value: null }
  | { kind: 'tag'; value: string }

export type WhereOperand =
  | { kind: 'field'; name: string }
  | LiteralValue

export type CompareOp = '=' | '!=' | '<' | '<=' | '>' | '>=' | 'contains'

export type WhereExpr =
  | { kind: 'compare'; left: WhereOperand; op: CompareOp; right: WhereOperand }
  | { kind: 'truthy'; field: string }
  | { kind: 'not'; expr: WhereExpr }
  | { kind: 'and'; left: WhereExpr; right: WhereExpr }
  | { kind: 'or'; left: WhereExpr; right: WhereExpr }

export interface SortKey {
  field: string
  direction: 'asc' | 'desc'
}

export interface QueryAst {
  view: QueryView
  withoutId: boolean
  columns: QueryColumn[]
  from: SourceExpr | null
  where: WhereExpr | null
  sort: SortKey[]
  limit: number | null
}

export type QueryErrorCode =
  | 'empty'
  | 'expected_view'
  | 'expected_field'
  | 'expected_source'
  | 'expected_expr'
  | 'expected_operator'
  | 'expected_value'
  | 'expected_number'
  | 'expected_string'
  | 'expected_rparen'
  | 'unterminated_string'
  | 'unterminated_link'
  | 'unexpected_char'
  | 'unexpected_token'

export type ParseResult =
  | { ok: true; query: QueryAst }
  | { ok: false; kind: 'error'; code: QueryErrorCode; message: string; detail?: string; line: number; column: number }
  | { ok: false; kind: 'unsupported'; feature: string; line: number; column: number }

export interface QueryRow {
  id: string
  title: string
  path: string
  cells: Record<string, unknown>
}

export interface QueryResult {
  view: QueryView
  withoutId: boolean
  columns: QueryColumn[]
  rows: QueryRow[]
  totalMatched: number
}
