import { useEffect, useMemo, useState } from 'react'
import { evaluateQuery, formatQueryValue, parseQuery, type ParseResult, type QueryRecord, type QueryResult } from '@core/query'
import type { MessageKey } from '@shared/i18n'
import { kernel } from '../../lib/kernel'
import { useT } from '../../lib/i18n'
import { modKey } from '../../lib/platform'
import { useStore } from '../../state/store'
import { LanguagePicker } from './LanguagePicker'

/** "/" menüsünden eklenen sorgu bloğu düzenleme modunda açık gelsin */
export const queryFocus = { pending: false }

/** Sorgu bloğu olarak işlenecek kod dilleri */
export function isQueryLanguage(language: string): boolean {
  const l = language.toLowerCase()
  return l === 'query' || l === 'dataview' || l === 'dataviewjs'
}

const TAG_COLS = new Set(['tags', 'file.tags', 'etiketler'])

/** Kasadaki not kayıtlarını tek IPC çağrısıyla alır ve links.changed olayında yeniler */
function useQueryRecords(): QueryRecord[] {
  const [records, setRecords] = useState<QueryRecord[]>([])

  useEffect(() => {
    let alive = true
    const load = () => {
      void kernel.query
        .records()
        .then((rows) => {
          if (alive) setRecords(rows)
        })
        .catch(() => undefined)
    }
    load()
    const off = kernel.events.onLinksChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [])

  return records
}

function openResultNote(e: React.MouseEvent, id: string): void {
  e.preventDefault()
  e.stopPropagation()
  if (modKey(e)) useStore.getState().openInNewTab(id)
  else useStore.getState().openPage(id)
}

function QueryCell({ colKey, value }: { colKey: string; value: unknown }) {
  if (TAG_COLS.has(colKey.toLowerCase()) && Array.isArray(value) && value.length > 0) {
    return (
      <span className="query-tags">
        {value.map((tag, i) => (
          <span key={i} className="query-tag">
            #{String(tag).replace(/^#/, '')}
          </span>
        ))}
      </span>
    )
  }
  return <>{formatQueryValue(value)}</>
}

function QueryResultView({ result }: { result: QueryResult }) {
  const t = useT()

  if (result.rows.length === 0) {
    return (
      <div className="query-empty" data-testid="query-empty">
        {t('query.empty')}
      </div>
    )
  }

  if (result.view === 'list') {
    return (
      <ul className="query-list" data-testid="query-list">
        {result.rows.map((row) => (
          <li key={row.id} className="query-list-item" data-testid="query-row">
            <button type="button" className="query-link" onClick={(e) => openResultNote(e, row.id)}>
              {row.title}
            </button>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="query-table-wrap">
      <table className="query-table" data-testid="query-table">
        <thead>
          <tr>
            {!result.withoutId && <th>{t('query.noteColumn')}</th>}
            {result.columns.map((c) => (
              <th key={c.key + ':' + c.label}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.rows.map((row) => (
            <tr key={row.id} data-testid="query-row">
              {!result.withoutId && (
                <td>
                  <button type="button" className="query-link" onClick={(e) => openResultNote(e, row.id)}>
                    {row.title}
                  </button>
                </td>
              )}
              {result.columns.map((c) => (
                <td key={c.key + ':' + c.label}>
                  <QueryCell colKey={c.key} value={row.cells[c.key]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function QueryNotice({ parsed }: { parsed: Exclude<ParseResult, { ok: true }> }) {
  const t = useT()
  if (parsed.kind === 'unsupported') {
    return (
      <div className="query-notice query-unsupported" data-testid="query-unsupported" contentEditable={false}>
        {t('query.unsupported', { feature: parsed.feature })}
      </div>
    )
  }
  const reason = t(`query.err.${parsed.code}` as MessageKey, { detail: parsed.detail ?? '' })
  return (
    <div className="query-notice query-error" data-testid="query-error" contentEditable={false}>
      {t('query.errorAt', { line: parsed.line, column: parsed.column, reason })}
    </div>
  )
}

interface QueryBlockViewProps {
  code: string
  language: string
  editable: boolean
  onLanguageChange(lang: string | null): void
  children: React.ReactNode
}

/** ```query ve ```dataview bloklarının canlı görünümü */
export function QueryBlockView({ code, language, editable, onLanguageChange, children }: QueryBlockViewProps) {
  const t = useT()
  const [editing, setEditing] = useState(() => {
    if (!queryFocus.pending) return false
    queryFocus.pending = false
    return true
  })

  const records = useQueryRecords()
  const parsed = useMemo(() => parseQuery(code, language), [code, language])
  const result = useMemo(() => (parsed.ok ? evaluateQuery(parsed.query, records) : null), [parsed, records])

  const showCode = !parsed.ok || (editable && editing)
  const countText = result
    ? result.totalMatched > result.rows.length
      ? t('query.countLimited', { shown: result.rows.length, total: result.totalMatched })
      : t('query.count', { count: result.rows.length })
    : ''

  return (
    <div className="query-block" data-testid="query-block">
      {showCode ? (
        <>
          <div className="code-toolbar query-toolbar" contentEditable={false}>
            <LanguagePicker value={language || null} disabled={!editable} onChange={onLanguageChange} />
            {parsed.ok && editable && (
              <button type="button" className="code-btn" data-testid="query-done" onClick={() => setEditing(false)}>
                {t('query.done')}
              </button>
            )}
          </div>
          <div className="query-code">{children}</div>
          {!parsed.ok && <QueryNotice parsed={parsed} />}
          {parsed.ok && result && (
            <div className="query-preview" contentEditable={false}>
              <QueryResultView result={result} />
            </div>
          )}
        </>
      ) : (
        <>
          <div className="query-header" contentEditable={false}>
            <span className="query-badge">{t('query.label')}</span>
            <span className="query-count" data-testid="query-count">
              {countText}
            </span>
            {editable && (
              <button type="button" className="code-btn query-edit-btn" data-testid="query-edit" onClick={() => setEditing(true)}>
                {t('query.edit')}
              </button>
            )}
          </div>
          <div className="query-body" contentEditable={false}>
            {result && <QueryResultView result={result} />}
          </div>
          <div style={{ display: 'none' }}>{children}</div>
        </>
      )}
    </div>
  )
}

/** Baskı / salt okunur görünüm */
export function StaticQueryBlock({ code, language }: { code: string; language: string }) {
  const records = useQueryRecords()
  const parsed = useMemo(() => parseQuery(code, language), [code, language])
  const result = useMemo(() => (parsed.ok ? evaluateQuery(parsed.query, records) : null), [parsed, records])

  if (!parsed.ok) {
    return (
      <div className="query-block">
        <pre>{code}</pre>
        <QueryNotice parsed={parsed} />
      </div>
    )
  }

  return (
    <div className="query-block">
      <div className="query-body">{result && <QueryResultView result={result} />}</div>
    </div>
  )
}
