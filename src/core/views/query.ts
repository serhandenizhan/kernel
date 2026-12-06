import { foldKey } from '../fold'
import type { ViewFilter, ViewSort, ViewSpec } from './spec'

export interface ViewRow {
  id: string
  title: string
  /** Kasaya göre göreli yol (ör. "Projeler/Görev 1.md") */
  path: string
  tags: string[]
  /** Kernel dışı frontmatter özellikleri */
  properties: Record<string, unknown>
  created?: string
  updated?: string
}

export interface ViewGroup {
  /** Grup değeri (boş özellikler için "") */
  key: string
  rows: ViewRow[]
}

export interface CalendarCell {
  /** YYYY-MM-DD (yerel tarih) */
  date: string
  day: number
  inMonth: boolean
  rows: ViewRow[]
}

/** Satırdan alan değerini okur (yerleşik alanlar veya frontmatter özelliği) */
export function getFieldValue(row: ViewRow, field: string): unknown {
  if (field === 'title') return row.title
  if (field === 'tags') return row.tags
  if (field === 'created') return row.created ?? null
  if (field === 'updated') return row.updated ?? null
  if (field === 'path') return row.path
  return row.properties[field]
}

const isEmpty = (v: unknown): boolean => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)

/** Satırları filtre kurallarına göre süzer */
export function filterRows(rows: ViewRow[], filters?: ViewFilter[]): ViewRow[] {
  if (!filters?.length) return rows
  return rows.filter((row) =>
    filters.every((f) => {
      const v = getFieldValue(row, f.field)
      if (f.op === 'empty') return isEmpty(v)
      if (f.op === 'notEmpty') return !isEmpty(v)
      const target = foldKey(f.value ?? '')
      if (f.op === 'contains') {
        if (Array.isArray(v)) return v.some((item) => foldKey(String(item ?? '')).includes(target))
        return foldKey(String(v ?? '')).includes(target)
      }
      const eq = Array.isArray(v) ? v.some((item) => foldKey(String(item ?? '')) === target) : foldKey(String(v ?? '')) === target
      return f.op === 'eq' ? eq : !eq
    })
  )
}

function compareValues(a: unknown, b: unknown): number {
  const ea = isEmpty(a)
  const eb = isEmpty(b)
  if (ea && eb) return 0
  // boş değerler her zaman sona gider
  if (ea) return 1
  if (eb) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  const sa = Array.isArray(a) ? a.join(', ') : String(a)
  const sb = Array.isArray(b) ? b.join(', ') : String(b)
  return sa.localeCompare(sb, 'tr', { numeric: true })
}

/** Satırları belirtilen alana göre sıralar (boş değerler her zaman sonda kalır) */
export function sortRows(rows: ViewRow[], sort?: ViewSort): ViewRow[] {
  const copy = [...rows]
  if (!sort) {
    return copy.sort((a, b) => a.title.localeCompare(b.title, 'tr', { numeric: true }))
  }
  const factor = sort.dir === 'desc' ? -1 : 1
  return copy.sort((a, b) => {
    const va = getFieldValue(a, sort.field)
    const vb = getFieldValue(b, sort.field)
    const ea = isEmpty(va)
    const eb = isEmpty(vb)
    if (ea || eb) return compareValues(va, vb)
    const cmp = compareValues(va, vb) * factor
    return cmp !== 0 ? cmp : a.title.localeCompare(b.title, 'tr', { numeric: true })
  })
}

/** Kaynak (klasör / etiket), filtre ve sıralamayı uygulayarak satırları döndürür */
export function queryViewRows(allRows: ViewRow[], spec: ViewSpec, excludeId?: string): ViewRow[] {
  const folderPrefix = spec.source.folder ? `${foldKey(spec.source.folder)}/` : null
  const tagTarget = spec.source.tag ? foldKey(spec.source.tag) : null

  const matched = allRows.filter((row) => {
    if (excludeId && row.id === excludeId) return false
    if (folderPrefix && !foldKey(row.path).startsWith(folderPrefix)) return false
    if (tagTarget && !row.tags.some((t) => foldKey(t) === tagTarget)) return false
    return true
  })

  return sortRows(filterRows(matched, spec.filter), spec.sort)
}

/** Pano görünümü için satırları bir özelliğin değerine göre gruplar */
export function groupRows(rows: ViewRow[], groupBy: string): ViewGroup[] {
  const map = new Map<string, ViewRow[]>()
  for (const row of rows) {
    const raw = getFieldValue(row, groupBy)
    const key = isEmpty(raw) ? '' : Array.isArray(raw) ? String(raw[0] ?? '') : String(raw)
    const list = map.get(key)
    if (list) list.push(row)
    else map.set(key, [row])
  }
  const out: ViewGroup[] = []
  for (const [key, list] of map) {
    if (key !== '') out.push({ key, rows: list })
  }
  const empty = map.get('')
  if (empty) out.push({ key: '', rows: empty })
  return out
}

const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})/

function extractDateKey(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = v.trim().match(DATE_PREFIX)
  return m ? m[1]! : null
}

function formatYmd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Takvim görünümü için Pazartesi başlangıçlı aylık ızgara oluşturur (month: 1..12) */
export function calendarGrid(year: number, month: number, rows: ViewRow[], dateField: string): CalendarCell[] {
  const byDate = new Map<string, ViewRow[]>()
  for (const row of rows) {
    const key = extractDateKey(getFieldValue(row, dateField))
    if (!key) continue
    const list = byDate.get(key)
    if (list) list.push(row)
    else byDate.set(key, [row])
  }

  const first = new Date(year, month - 1, 1)
  // Pazartesi = 0 .. Pazar = 6
  const startOffset = (first.getDay() + 6) % 7
  const daysInMonth = new Date(year, month, 0).getDate()
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7

  const cells: CalendarCell[] = []
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, month - 1, 1 - startOffset + i)
    const date = formatYmd(d)
    cells.push({
      date,
      day: d.getDate(),
      inMonth: d.getMonth() === month - 1 && d.getFullYear() === year,
      rows: byDate.get(date) ?? []
    })
  }
  return cells
}
