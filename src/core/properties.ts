// Sayfa özellikleri (Kernel'in tanımadığı frontmatter alanları): tür çıkarımı, giriş çevirisi, anahtar denetimi

export type PropertyKind = 'text' | 'number' | 'checkbox' | 'list' | 'date' | 'complex'
export const EDITABLE_KINDS: Exclude<PropertyKind, 'complex'>[] = ['text', 'number', 'checkbox', 'list', 'date']

/** Kernel'in kendi yönettiği alanlar: özellik panelinde gösterilmez ve oradan yazılamaz */
export const RESERVED_KEYS = ['id', 'icon', 'cover', 'coverPosition', 'coverCredit', 'coverCreditUrl', 'created', 'updated', 'tags'] as const

const DATE = /^\d{4}-\d{2}-\d{2}$/
const isScalar = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v)

export function propertyKind(v: unknown): PropertyKind {
  if (v === null || v === undefined) return 'text'
  if (typeof v === 'boolean') return 'checkbox'
  if (typeof v === 'number') return 'number'
  if (typeof v === 'string') return DATE.test(v) ? 'date' : 'text'
  if (Array.isArray(v)) return v.every(isScalar) ? 'list' : 'complex'
  return 'complex'
}

/** Kutudaki metni türün değerine çevirir; boş/geçersiz giriş null (alan boş kalır) */
export function parsePropertyInput(kind: Exclude<PropertyKind, 'checkbox' | 'complex'>, raw: string): string | number | string[] | null {
  const s = raw.trim()
  if (kind === 'list') return s.split(',').map((x) => x.trim()).filter(Boolean)
  if (!s) return null
  if (kind === 'number') return Number.isFinite(Number(s)) ? Number(s) : null
  return s
}

export function defaultValueFor(kind: Exclude<PropertyKind, 'complex'>): boolean | string[] | null {
  if (kind === 'checkbox') return false
  if (kind === 'list') return []
  return null
}

export type KeyError = 'empty' | 'invalid' | 'reserved' | 'exists'

/** Yeni özellik anahtarı: boş, YAML'ı bozacak karakter, Kernel alanı ya da zaten var olan anahtar reddedilir */
export function propertyKeyError(key: string, existing: string[]): KeyError | null {
  const k = key.trim()
  if (!k) return 'empty'
  if (/[:#\n\r\t[\]{},&*!|>'"%@`]/.test(k) || k.startsWith('-')) return 'invalid'
  if ((RESERVED_KEYS as readonly string[]).some((r) => r.toLowerCase() === k.toLowerCase())) return 'reserved'
  if (existing.includes(k)) return 'exists'
  return null
}

/** İç içe değerin tek satırlık okunur hali (salt okunur gösterim) */
export function formatComplex(v: unknown): string {
  const one = (x: unknown): string => (x === null || x === undefined ? '—' : typeof x === 'object' ? formatComplex(x) : String(x))
  if (Array.isArray(v)) return v.map(one).join(', ')
  if (v && typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${one(x)}`).join(', ')
  return one(v)
}
