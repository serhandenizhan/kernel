// Süper etiket / not türleri: şema doğrulama, tür birleştirme ve eksik alan çıkarımı (saf modül)

import type { FieldKind, TagTypeMap, TagTypeSchema, TypeField } from '@shared/types'
import { foldKey } from './fold'
import { EDITABLE_KINDS, formatComplex, propertyKeyError, type KeyError } from './properties'

export type { FieldKind, TagTypeMap, TagTypeSchema, TypeField }

/** Hazır tür renkleri (açık ve koyu temada ayırt edilebilir) */
export const TYPE_COLORS = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#d97706', '#16a34a', '#0891b2', '#64748b'] as const

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const KIND_SET = new Set<string>(EDITABLE_KINDS)

export function isFieldKind(v: unknown): v is FieldKind {
  return typeof v === 'string' && KIND_SET.has(v)
}

/** Etiket adını extractTags ile aynı biçimde normalleştirir */
export function normalizeTagName(raw: string): string {
  const t = raw.trim().replace(/^#/, '').replace(/[-/]+$/, '').replace(/İ/g, 'i').toLowerCase()
  return t && /\p{L}/u.test(t) ? t : ''
}

/** Tek bir tür alanının adını ve türünü denetler */
export function validateTypeField(key: string, kind: unknown, existingKeys: string[]): KeyError | 'invalid-kind' | null {
  const err = propertyKeyError(key, existingKeys)
  if (err) return err
  if (!isFieldKind(kind)) return 'invalid-kind'
  return null
}

/** Tek bir etiket şemasını temizler; tamamen boşsa (alan, renk, ikon yoksa) null döner */
export function sanitizeTypeSchema(raw: unknown): TagTypeSchema | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as { fields?: unknown; color?: unknown; icon?: unknown }
  const fields: TypeField[] = []
  const seenKeys: string[] = []
  if (Array.isArray(obj.fields)) {
    for (const item of obj.fields) {
      if (!item || typeof item !== 'object') continue
      const f = item as { key?: unknown; kind?: unknown }
      if (typeof f.key !== 'string') continue
      const k = f.key.trim()
      if (validateTypeField(k, f.kind, seenKeys) !== null) continue
      seenKeys.push(k)
      fields.push({ key: k, kind: f.kind as FieldKind })
    }
  }
  const color = typeof obj.color === 'string' && HEX_COLOR.test(obj.color.trim()) ? obj.color.trim() : undefined
  const iconRaw = typeof obj.icon === 'string' ? obj.icon.trim() : ''
  const icon = iconRaw ? [...iconRaw].slice(0, 4).join('') : undefined
  if (!fields.length && !color && !icon) return null
  const schema: TagTypeSchema = { fields }
  if (color) schema.color = color
  if (icon) schema.icon = icon
  return schema
}

/** .kernel/types.json içeriğini güvenli biçimde ayrıştırır ve doğrular */
export function parseTypeSchemas(raw: unknown): TagTypeMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: TagTypeMap = {}
  const seenFold = new Set<string>()
  for (const [rawTag, rawSchema] of Object.entries(raw as Record<string, unknown>)) {
    const tag = normalizeTagName(rawTag)
    if (!tag) continue
    const fk = foldKey(tag)
    if (seenFold.has(fk)) continue
    const schema = sanitizeTypeSchema(rawSchema)
    if (!schema) continue
    seenFold.add(fk)
    out[tag] = schema
  }
  return out
}

export interface MergedTagField extends TypeField {
  sourceTag: string
}

export interface MatchedTagType {
  tag: string
  schema: TagTypeSchema
}

/** Notun etiketlerine karşılık gelen tür şemalarını bulur ve alanlarını birleştirir (çakışmada ilk etiket kazanır) */
export function mergeTagTypes(tags: string[], schemas: TagTypeMap): { types: MatchedTagType[]; fields: MergedTagField[] } {
  const byFold = new Map<string, { tag: string; schema: TagTypeSchema }>()
  for (const [tag, schema] of Object.entries(schemas)) {
    byFold.set(foldKey(tag), { tag, schema })
  }
  const seenTypes = new Set<string>()
  const seenFields = new Set<string>()
  const types: MatchedTagType[] = []
  const fields: MergedTagField[] = []
  for (const raw of tags) {
    const fk = foldKey(raw.replace(/^#/, ''))
    if (!fk || seenTypes.has(fk)) continue
    const hit = byFold.get(fk)
    if (!hit) continue
    seenTypes.add(fk)
    types.push(hit)
    for (const f of hit.schema.fields) {
      if (seenFields.has(f.key)) continue
      seenFields.add(f.key)
      fields.push({ ...f, sourceTag: hit.tag })
    }
  }
  return { types, fields }
}

/** Notun şemalarından gelen ama henüz frontmatter'da bulunmayan alanları döndürür */
export function missingTypeFields(tags: string[], schemas: TagTypeMap, existingProps: Record<string, unknown>): MergedTagField[] {
  const { fields } = mergeTagTypes(tags, schemas)
  return fields.filter((f) => !Object.prototype.hasOwnProperty.call(existingProps, f.key))
}

/** Etiket sayfası tablosu için özellik değerini okunur metne çevirir */
export function formatFieldValue(value: unknown, kind: FieldKind): string {
  if (value === undefined || value === null) return '—'
  if (kind === 'checkbox' || typeof value === 'boolean') return value === true ? '✓' : '—'
  if (Array.isArray(value)) {
    const parts = value.map((x) => (x === null || x === undefined ? '' : String(x))).filter(Boolean)
    return parts.length ? parts.join(', ') : '—'
  }
  if (typeof value === 'object') return formatComplex(value)
  const s = String(value).trim()
  return s || '—'
}
