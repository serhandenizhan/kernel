import { parse as parseYaml } from 'yaml'

export type ViewLayout = 'table' | 'board' | 'calendar'

export interface ViewSource {
  /** Klasör yolu (boşsa tüm kasa) */
  folder?: string
  /** Etiket filtresi (# olmadan) */
  tag?: string
}

export interface ViewSort {
  field: string
  dir: 'asc' | 'desc'
}

export type FilterOp = 'eq' | 'neq' | 'contains' | 'empty' | 'notEmpty'

export interface ViewFilter {
  field: string
  op: FilterOp
  value?: string
}

export interface ViewSpec {
  source: ViewSource
  layout: ViewLayout
  columns: string[]
  sort?: ViewSort
  filter?: ViewFilter[]
  groupBy?: string
  dateField?: string
}

const VALID_LAYOUTS = new Set<ViewLayout>(['table', 'board', 'calendar'])
const VALID_OPS = new Set<FilterOp>(['eq', 'neq', 'contains', 'empty', 'notEmpty'])

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function normalizeSource(raw: unknown): ViewSource | null {
  if (raw === undefined || raw === null) return {}
  if (!isRecord(raw)) return null
  const out: ViewSource = {}
  if (typeof raw['folder'] === 'string') {
    const clean = raw['folder'].trim().replace(/^\/+|\/+$/g, '')
    if (clean) out.folder = clean
  }
  if (typeof raw['tag'] === 'string') {
    const clean = raw['tag'].trim().replace(/^#/, '')
    if (clean) out.tag = clean
  }
  return out
}

function normalizeSort(raw: unknown): ViewSort | undefined {
  if (!isRecord(raw) || typeof raw['field'] !== 'string' || !raw['field'].trim()) return undefined
  const dir = raw['dir'] === 'desc' ? 'desc' : 'asc'
  return { field: raw['field'].trim(), dir }
}

function normalizeFilters(raw: unknown): ViewFilter[] | undefined {
  if (raw === undefined || raw === null) return undefined
  const list = Array.isArray(raw) ? raw : [raw]
  const out: ViewFilter[] = []
  for (const item of list) {
    if (!isRecord(item) || typeof item['field'] !== 'string' || !item['field'].trim()) continue
    const op = typeof item['op'] === 'string' && VALID_OPS.has(item['op'] as FilterOp) ? (item['op'] as FilterOp) : 'eq'
    const f: ViewFilter = { field: item['field'].trim(), op }
    if (item['value'] !== undefined && item['value'] !== null) f.value = String(item['value'])
    out.push(f)
  }
  return out.length ? out : undefined
}

/** ```kernel-view kod bloğu metnini (JSON veya YAML) ayrıştırır ve doğrular */
export function parseView(raw: string): { spec: ViewSpec } | { error: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { error: 'empty' }
  let parsed: unknown
  try {
    parsed = parseYaml(trimmed)
  } catch {
    return { error: 'syntax' }
  }
  if (!isRecord(parsed)) return { error: 'object' }

  const layoutRaw = parsed['layout'] ?? 'table'
  if (typeof layoutRaw !== 'string' || !VALID_LAYOUTS.has(layoutRaw as ViewLayout)) {
    return { error: 'layout' }
  }
  const source = normalizeSource(parsed['source'])
  if (!source) return { error: 'source' }

  const columns: string[] = Array.isArray(parsed['columns'])
    ? parsed['columns'].filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map((c) => c.trim())
    : []

  const spec: ViewSpec = {
    source,
    layout: layoutRaw as ViewLayout,
    columns
  }
  const sort = normalizeSort(parsed['sort'])
  if (sort) spec.sort = sort
  const filter = normalizeFilters(parsed['filter'])
  if (filter) spec.filter = filter
  if (typeof parsed['groupBy'] === 'string' && parsed['groupBy'].trim()) spec.groupBy = parsed['groupBy'].trim()
  if (typeof parsed['dateField'] === 'string' && parsed['dateField'].trim()) spec.dateField = parsed['dateField'].trim()

  return { spec }
}

/** Görünüm yapılandırmasını okunaklı JSON metnine çevirir */
export function serializeView(spec: ViewSpec): string {
  return JSON.stringify(spec, null, 2)
}

/** "/" menüsünden eklenen varsayılan veritabanı görünümü */
export function defaultView(layout: ViewLayout = 'table', folder?: string): ViewSpec {
  return {
    source: folder ? { folder } : {},
    layout,
    columns: ['durum', 'tarih'],
    groupBy: 'durum',
    dateField: 'tarih'
  }
}
