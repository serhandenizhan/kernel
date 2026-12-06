import { foldKey } from '../fold'
import type { CompareOp, QueryAst, QueryRecord, QueryResult, SortKey, SourceExpr, WhereExpr, WhereOperand } from './types'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:$|[T ])/

const stripMd = (p: string) => p.replace(/\.md$/i, '')

const folderOf = (path: string): string => {
  const i = path.lastIndexOf('/')
  return i >= 0 ? path.slice(0, i) : ''
}

/** Kayıttan yerleşik (file.* / title / path / tags / created / updated) veya frontmatter özelliğini okur */
export function resolveField(record: QueryRecord, rawName: string): unknown {
  const key = rawName.toLowerCase()
  switch (key) {
    case 'title':
    case 'file.name':
    case 'file.link':
    case 'başlık':
      return record.title
    case 'path':
    case 'file.path':
    case 'yol':
      return record.path
    case 'folder':
    case 'file.folder':
    case 'klasör':
      return folderOf(record.path)
    case 'tags':
    case 'file.tags':
    case 'etiketler':
      return record.tags
    case 'created':
    case 'file.ctime':
    case 'file.cday':
    case 'oluşturuldu':
      return record.created ?? null
    case 'updated':
    case 'file.mtime':
    case 'file.mday':
    case 'güncellendi':
      return record.updated ?? null
    case 'links':
    case 'file.outlinks':
      return record.links
  }

  // Önce birebir anahtar, yoksa Türkçe harf duyarsız eşleşme
  if (Object.prototype.hasOwnProperty.call(record.properties, rawName)) {
    return record.properties[rawName]
  }
  const folded = foldKey(rawName)
  for (const [k, v] of Object.entries(record.properties)) {
    if (foldKey(k) === folded) return v
  }
  return undefined
}

/** Tarih karşılaştırması için YYYY-MM-DD (veya ISO zaman damgası) değerini karşılaştırılabilir güne/zamana çevirir */
function toDateComparable(v: unknown): string | null {
  if (v instanceof Date && Number.isFinite(v.getTime())) return v.toISOString().slice(0, 10)
  if (typeof v === 'string' && ISO_DATE_RE.test(v)) return v.slice(0, 10)
  return null
}

function evalOperand(record: QueryRecord, op: WhereOperand): unknown {
  if (op.kind === 'field') return resolveField(record, op.name)
  return op.value
}

function compareScalar(a: unknown, b: unknown): number | null {
  if (a === null || a === undefined || b === null || b === undefined) return null

  const da = toDateComparable(a)
  const db = toDateComparable(b)
  if (da !== null && db !== null) {
    return da < db ? -1 : da > db ? 1 : 0
  }

  if (typeof a === 'number' && typeof b === 'number') {
    return a - b
  }

  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return a === b ? 0 : a ? 1 : -1
  }

  const sa = foldKey(String(a))
  const sb = foldKey(String(b))
  return sa.localeCompare(sb, 'tr')
}

function equalsValue(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined) return b === null || b === undefined
  if (b === null || b === undefined) return false

  const da = toDateComparable(a)
  const db = toDateComparable(b)
  if (da !== null && db !== null) return da === db

  if (typeof a === 'number' && typeof b === 'number') return a === b
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b

  // Dizi = tekil değer: dizinin içinde geçiyor mu (ör. tags = #proje)
  if (Array.isArray(a) && !Array.isArray(b)) {
    const target = foldKey(String(b).replace(/^#/, ''))
    return a.some((x) => foldKey(String(x).replace(/^#/, '')) === target)
  }

  return foldKey(String(a)) === foldKey(String(b))
}

function containsValue(left: unknown, right: unknown): boolean {
  if (left === null || left === undefined || right === null || right === undefined) return false
  const needle = foldKey(String(right).replace(/^#/, ''))
  if (Array.isArray(left)) {
    return left.some((item) => {
      const s = foldKey(String(item).replace(/^#/, ''))
      return s === needle || s.startsWith(`${needle}/`)
    })
  }
  return foldKey(String(left)).includes(needle)
}

function evalCompare(left: unknown, op: CompareOp, right: unknown): boolean {
  if (op === '=') return equalsValue(left, right)
  if (op === '!=') return !equalsValue(left, right)
  if (op === 'contains') return containsValue(left, right)
  const cmp = compareScalar(left, right)
  if (cmp === null) return false
  if (op === '<') return cmp < 0
  if (op === '<=') return cmp <= 0
  if (op === '>') return cmp > 0
  return cmp >= 0
}

function evalWhere(record: QueryRecord, expr: WhereExpr): boolean {
  switch (expr.kind) {
    case 'and':
      return evalWhere(record, expr.left) && evalWhere(record, expr.right)
    case 'or':
      return evalWhere(record, expr.left) || evalWhere(record, expr.right)
    case 'not':
      return !evalWhere(record, expr.expr)
    case 'truthy': {
      const v = resolveField(record, expr.field)
      if (Array.isArray(v)) return v.length > 0
      return Boolean(v)
    }
    case 'compare':
      return evalCompare(evalOperand(record, expr.left), expr.op, evalOperand(record, expr.right))
  }
}

/** Hedef [[Sayfa]] için eşleşebilecek kimlik, başlık, yol ve takma ad kümesi */
function linkMatchKeys(target: string, records: QueryRecord[]): Set<string> {
  const raw = foldKey(stripMd(target.trim()))
  const keys = new Set<string>([raw])
  for (const r of records) {
    const titleKey = foldKey(r.title)
    const pathKey = foldKey(stripMd(r.path))
    const aliasMatch = r.aliases?.some((a) => foldKey(a) === raw) ?? false
    if (titleKey === raw || pathKey === raw || aliasMatch) {
      keys.add(foldKey(r.id))
      keys.add(titleKey)
      keys.add(pathKey)
      for (const a of r.aliases ?? []) keys.add(foldKey(a))
    }
  }
  return keys
}

function evalSource(record: QueryRecord, expr: SourceExpr, allRecords: QueryRecord[]): boolean {
  switch (expr.kind) {
    case 'and':
      return evalSource(record, expr.left, allRecords) && evalSource(record, expr.right, allRecords)
    case 'or':
      return evalSource(record, expr.left, allRecords) || evalSource(record, expr.right, allRecords)
    case 'not':
      return !evalSource(record, expr.expr, allRecords)
    case 'tag': {
      const want = foldKey(expr.tag.replace(/^#/, ''))
      return record.tags.some((t) => {
        const k = foldKey(t.replace(/^#/, ''))
        return k === want || k.startsWith(`${want}/`)
      })
    }
    case 'folder': {
      const want = foldKey(expr.folder.trim().replace(/^\/+|\/+$/g, ''))
      if (!want) return true
      const p = foldKey(record.path)
      return p.startsWith(`${want}/`) || stripMd(p) === want
    }
    case 'link': {
      const keys = linkMatchKeys(expr.target, allRecords)
      return record.links.some((l) => keys.has(foldKey(stripMd(l))))
    }
  }
}

function compareSort(a: QueryRecord, b: QueryRecord, keys: SortKey[]): number {
  for (const { field, direction } of keys) {
    const va = resolveField(a, field)
    const vb = resolveField(b, field)
    const emptyA = va === null || va === undefined || va === ''
    const emptyB = vb === null || vb === undefined || vb === ''
    // Boş değerler her zaman sona düşer
    if (emptyA && emptyB) continue
    if (emptyA) return 1
    if (emptyB) return -1
    const cmp = compareScalar(va, vb) ?? 0
    if (cmp !== 0) return direction === 'desc' ? -cmp : cmp
  }
  return 0
}

/** Ayrıştırılmış sorguyu kayıt listesi üzerinde değerlendirir */
export function evaluateQuery(ast: QueryAst, records: QueryRecord[]): QueryResult {
  let matched = records.filter((r) => {
    if (ast.from && !evalSource(r, ast.from, records)) return false
    if (ast.where && !evalWhere(r, ast.where)) return false
    return true
  })

  if (ast.sort.length > 0) {
    matched = [...matched].sort((a, b) => compareSort(a, b, ast.sort))
  }

  const totalMatched = matched.length
  const sliced = ast.limit !== null ? matched.slice(0, ast.limit) : matched

  const rows = sliced.map((r) => {
    const cells: Record<string, unknown> = {}
    for (const col of ast.columns) {
      cells[col.key] = resolveField(r, col.key)
    }
    return { id: r.id, title: r.title, path: r.path, cells }
  })

  return {
    view: ast.view,
    withoutId: ast.withoutId,
    columns: ast.columns,
    rows,
    totalMatched
  }
}

/** Tablo hücresindeki değeri insan okunur metne çevirir */
export function formatQueryValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? '✓' : '✗'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return value.slice(0, 10)
    return value
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '—'
    return value.map((v) => formatQueryValue(v)).join(', ')
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${formatQueryValue(v)}`)
      .join(', ')
  }
  return String(value)
}
