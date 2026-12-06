import { useEffect, useMemo, useRef, useState } from 'react'
import type { MessageKey } from '@shared/i18n'
import { EDITABLE_KINDS, defaultValueFor, formatComplex, parsePropertyInput, propertyKeyError, propertyKind, type PropertyKind } from '@core/properties'
import { mergeTagTypes, missingTypeFields, type FieldKind } from '@core/types'
import { activeEditor } from '../editor/Editor'
import { kernel } from '../lib/kernel'
import { useT } from '../lib/i18n'
import { useStore } from '../state/store'
import { Icon } from '../assets/icons'

type Props = Record<string, unknown>
type Editable = Exclude<PropertyKind, 'complex'>

// Sayfa özellikleri: Kernel'in tanımadığı frontmatter alanları + tür şemalarının eksik yer tutucu alanları
export function PropertiesPanel({ pageId, initial, tags = [] }: { pageId: string; initial: Props; tags?: string[] }) {
  const t = useT()
  const tagTypes = useStore((s) => s.tagTypes)
  const [props, setProps] = useState<Props>(initial)
  const [open, setOpen] = useState(true)
  const [adding, setAdding] = useState(false)

  // üst kısımdaki "Özellik ekle" düğmesi
  useEffect(() => {
    const add = () => {
      setOpen(true)
      setAdding(true)
    }
    window.addEventListener('kernel:add-property', add)
    return () => window.removeEventListener('kernel:add-property', add)
  }, [])

  const save = async (key: string, value: unknown) => {
    const prev = props
    const next = { ...props }
    if (value === undefined) delete next[key]
    else next[key] = value
    setProps(next)
    try {
      // bekleyen editör kaydı önce yazılır: iki yazım aynı dosyayı ezmesin
      await activeEditor.flush?.()
      await kernel.pages.setProperty(pageId, key, value)
      if (key === 'aliases') await useStore.getState().refreshTree()
    } catch {
      setProps(prev)
      useStore.getState().toast(t('props.saveError'), 'error')
    }
  }

  const keys = Object.keys(props)
  const schemaKindByKey = useMemo(() => {
    const map = new Map<string, FieldKind>()
    for (const f of mergeTagTypes(tags, tagTypes).fields) map.set(f.key, f.kind)
    return map
  }, [tags, tagTypes])
  const missing = useMemo(() => missingTypeFields(tags, tagTypes, props), [tags, tagTypes, props])

  if (!keys.length && !missing.length && !adding) return null
  return (
    <section className="props" data-testid="properties">
      <button className="props-title" data-testid="properties-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`props-caret${open ? ' open' : ''}`} aria-hidden="true">
          ▸
        </span>
        {t('props.title')} <span className="props-count">{keys.length + missing.length}</span>
      </button>
      {open && (
        <div className="props-rows">
          {keys.map((k) => (
            <PropertyRow
              key={k}
              name={k}
              value={props[k]}
              schemaKind={schemaKindByKey.get(k)}
              onSave={(v) => void save(k, v)}
              onRemove={() => void save(k, undefined)}
            />
          ))}
          {missing.map((f) => (
            <PlaceholderRow
              key={`placeholder:${f.key}`}
              name={f.key}
              kind={f.kind}
              sourceTag={f.sourceTag}
              onFill={(v) => {
                // boş bırakılan alan diske yazılmaz; yalnızca kullanıcı bir değer girdiğinde frontmatter'a eklenir
                if (v === null || v === undefined || (Array.isArray(v) && v.length === 0)) return
                void save(f.key, v)
              }}
            />
          ))}
          {adding && (
            <AddProperty
              existing={[...keys, ...missing.map((f) => f.key)]}
              onCancel={() => setAdding(false)}
              onAdd={(k, kind) => {
                setAdding(false)
                void save(k, defaultValueFor(kind))
              }}
            />
          )}
          {!adding && (
            <button className="props-add ghost-btn" data-testid="property-add" onClick={() => setAdding(true)}>
              <Icon name="plus" size={13} /> {t('header.addProperty')}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function PropertyRow({
  name,
  value,
  schemaKind,
  onSave,
  onRemove
}: {
  name: string
  value: unknown
  schemaKind?: FieldKind
  onSave: (v: unknown) => void
  onRemove: () => void
}) {
  const t = useT()
  const kind = value === null && schemaKind ? schemaKind : propertyKind(value)
  return (
    <div className="props-row" data-testid="property-row" data-key={name}>
      <span className="props-key" title={name}>
        {name}
      </span>
      <div className="props-value">
        {kind === 'complex' ? (
          <span className="props-complex has-tip" data-testid="property-complex" data-tip={t('props.complexHint')}>
            {formatComplex(value)}
          </span>
        ) : kind === 'checkbox' ? (
          <input type="checkbox" data-testid="property-input" checked={value === true} onChange={(e) => onSave(e.target.checked)} />
        ) : (
          <ValueInput kind={kind} value={value} onSave={onSave} />
        )}
      </div>
      <button className="ghost-btn props-remove has-tip" data-testid="property-remove" data-tip={t('props.remove')} aria-label={t('props.remove')} onClick={onRemove}>
        <Icon name="close" size={12} />
      </button>
    </div>
  )
}

/** Tür şemasından gelen ama henüz frontmatter'a yazılmamış boş yer tutucu satırı */
function PlaceholderRow({ name, kind, sourceTag, onFill }: { name: string; kind: FieldKind; sourceTag: string; onFill: (v: unknown) => void }) {
  const t = useT()
  return (
    <div className="props-row props-placeholder" data-testid="property-placeholder" data-key={name} data-source-tag={sourceTag}>
      <span className="props-key has-tip" title={name} data-tip={t('types.fromTag', { tag: sourceTag })}>
        {name}
      </span>
      <div className="props-value">
        {kind === 'checkbox' ? (
          <input type="checkbox" data-testid="property-input" checked={false} onChange={(e) => onFill(e.target.checked)} />
        ) : (
          <ValueInput kind={kind} value={null} onSave={onFill} />
        )}
      </div>
      <span className="props-placeholder-spacer" aria-hidden="true" />
    </div>
  )
}

const asText = (kind: Editable, v: unknown) => (v === null || v === undefined ? '' : kind === 'list' && Array.isArray(v) ? v.join(', ') : String(v))

/** Metin / sayı / tarih / liste kutusu: Enter ya da odaktan çıkınca kaydeder, Esc eski değere döner */
function ValueInput({ kind, value, onSave }: { kind: Exclude<Editable, 'checkbox'>; value: unknown; onSave: (v: unknown) => void }) {
  const t = useT()
  const [text, setText] = useState(asText(kind, value))
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => setText(asText(kind, value)), [kind, value])
  const commit = () => {
    if (text === asText(kind, value)) return
    onSave(parsePropertyInput(kind, text))
  }
  return (
    <input
      ref={ref}
      className="props-input"
      data-testid="property-input"
      type={kind === 'date' ? 'date' : kind === 'number' ? 'number' : 'text'}
      value={text}
      placeholder={kind === 'list' ? t('props.listHint') : t('props.empty')}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') ref.current?.blur()
        if (e.key === 'Escape') {
          setText(asText(kind, value))
          setTimeout(() => ref.current?.blur())
        }
      }}
    />
  )
}

function AddProperty({ existing, onAdd, onCancel }: { existing: string[]; onAdd: (key: string, kind: Editable) => void; onCancel: () => void }) {
  const t = useT()
  const [key, setKey] = useState('')
  const [kind, setKind] = useState<Editable>('text')
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    const err = propertyKeyError(key, existing)
    if (err) return setError(t(`props.err.${err}` as MessageKey))
    onAdd(key.trim(), kind)
  }
  return (
    <div className="props-row props-new" data-testid="property-new">
      <input
        className="props-input props-key-input"
        data-testid="property-new-key"
        autoFocus
        value={key}
        placeholder={t('props.newKey')}
        onChange={(e) => {
          setKey(e.target.value)
          setError(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
          if (e.key === 'Escape') onCancel()
        }}
      />
      <select className="props-kind" data-testid="property-new-kind" value={kind} onChange={(e) => setKind(e.target.value as Editable)}>
        {EDITABLE_KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`props.kind.${k}` as MessageKey)}
          </option>
        ))}
      </select>
      <button className="btn primary props-confirm" data-testid="property-new-add" onClick={submit}>
        {t('props.add')}
      </button>
      <button className="ghost-btn props-remove" aria-label={t('props.remove')} onClick={onCancel}>
        <Icon name="close" size={12} />
      </button>
      {error && (
        <span className="props-error" data-testid="property-error" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
