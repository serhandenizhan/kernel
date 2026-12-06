import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { NodeViewProps } from '@tiptap/react'
import { formatComplex, parsePropertyInput, propertyKind } from '@core/properties'
import { calendarGrid, getFieldValue, groupRows, queryViewRows, type ViewRow } from '@core/views/query'
import { serializeView, type ViewLayout, type ViewSpec } from '@core/views/spec'
import { activeEditor } from '../Editor'
import { kernel } from '../../lib/kernel'
import { useT } from '../../lib/i18n'
import { useStore } from '../../state/store'

function discoverColumns(rows: ViewRow[]): string[] {
  const seen = new Set<string>()
  for (const r of rows) {
    for (const k of Object.keys(r.properties)) seen.add(k)
  }
  return [...seen]
}

function formatCellText(v: unknown): string {
  if (v === undefined || v === null || v === '') return ''
  if (Array.isArray(v)) return v.map((x) => String(x ?? '')).join(', ')
  if (typeof v === 'object') return formatComplex(v)
  return String(v)
}

function CellEditor({ rowId, col, value, editable, onSave }: { rowId: string; col: string; value: unknown; editable: boolean; onSave(next: unknown): void }) {
  const kind = propertyKind(value)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  if (kind === 'checkbox') {
    return (
      <td className="db-cell-td">
        <input
          type="checkbox"
          data-testid="db-cell-checkbox"
          data-row-id={rowId}
          data-col={col}
          checked={Boolean(value)}
          disabled={!editable}
          onChange={(e) => onSave(e.target.checked)}
        />
      </td>
    )
  }

  if (kind === 'complex') {
    return (
      <td className="db-cell-td">
        <span className="db-cell-complex">{formatComplex(value)}</span>
      </td>
    )
  }

  const display = formatCellText(value)

  const startEdit = () => {
    if (!editable) return
    setDraft(display)
    setEditing(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const commit = () => {
    setEditing(false)
    if (draft === display) return
    const parsed = parsePropertyInput(kind, draft)
    onSave(parsed)
  }

  if (editing) {
    return (
      <td className="db-cell-td editing">
        <input
          ref={inputRef}
          className="db-cell-input"
          data-testid="db-cell-input"
          type={kind === 'date' ? 'date' : 'text'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(false)
            }
          }}
        />
      </td>
    )
  }

  return (
    <td className="db-cell-td">
      <button
        type="button"
        className={`db-cell-btn${display ? '' : ' empty'}`}
        data-testid="db-cell"
        data-row-id={rowId}
        data-col={col}
        onClick={startEdit}
        disabled={!editable}
      >
        {display || '—'}
      </button>
    </td>
  )
}

function TableView({
  spec,
  rows,
  editable,
  onSort,
  onSaveProp,
  onAddRow,
  onOpen
}: {
  spec: ViewSpec
  rows: ViewRow[]
  editable: boolean
  onSort(field: string): void
  onSaveProp(rowId: string, key: string, value: unknown): void
  onAddRow(): void
  onOpen(id: string): void
}) {
  const t = useT()
  const columns = useMemo(() => (spec.columns.length ? spec.columns : discoverColumns(rows)), [spec.columns, rows])

  const sortArrow = (field: string) => {
    if (spec.sort?.field !== field) return null
    return <span className="db-sort-arrow">{spec.sort.dir === 'desc' ? ' ↓' : ' ↑'}</span>
  }

  return (
    <div className="db-table-wrap" data-testid="db-table">
      <table className="db-table">
        <thead>
          <tr>
            <th>
              <button type="button" className="db-th-btn" data-testid="db-sort-title" onClick={() => onSort('title')}>
                {t('view.col.title')}
                {sortArrow('title')}
              </button>
            </th>
            {columns.map((col) => (
              <th key={col}>
                <button type="button" className="db-th-btn" data-testid={`db-sort-${col}`} onClick={() => onSort(col)}>
                  {col}
                  {sortArrow(col)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length + 1} className="db-empty">
                {t('view.empty')}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id} data-testid="db-row" data-row-id={row.id}>
                <td className="db-title-td">
                  <button type="button" className="db-row-title" data-testid="db-row-title" onClick={() => onOpen(row.id)}>
                    {row.title}
                  </button>
                </td>
                {columns.map((col) => (
                  <CellEditor
                    key={col}
                    rowId={row.id}
                    col={col}
                    value={getFieldValue(row, col)}
                    editable={editable}
                    onSave={(v) => onSaveProp(row.id, col, v)}
                  />
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {editable && (
        <button type="button" className="db-add-row ghost-btn" data-testid="db-add-row" onClick={onAddRow}>
          {t('view.addRow')}
        </button>
      )}
    </div>
  )
}

function BoardView({
  spec,
  rows,
  editable,
  onSaveProp,
  onAddCard,
  onOpen
}: {
  spec: ViewSpec
  rows: ViewRow[]
  editable: boolean
  onSaveProp(rowId: string, key: string, value: unknown): void
  onAddCard(groupValue: string): void
  onOpen(id: string): void
}) {
  const t = useT()
  const groupBy = spec.groupBy || spec.columns[0] || 'durum'
  const found = useMemo(() => groupRows(rows, groupBy), [rows, groupBy])
  // sütun sırası kart taşınınca değişmesin: görülen sütunlar yerinde kalır, boşalan sütun da bırakma hedefi olarak durur
  const order = useRef<{ groupBy: string; keys: string[] }>({ groupBy, keys: [] })
  if (order.current.groupBy !== groupBy) order.current = { groupBy, keys: [] }
  for (const g of found) if (!order.current.keys.includes(g.key)) order.current.keys.push(g.key)
  const groups = useMemo(() => {
    const byKey = new Map(found.map((g) => [g.key, g]))
    const keys = [...order.current.keys.filter((k) => k !== ''), ...(order.current.keys.includes('') ? [''] : [])]
    return found.length === 0 ? found : keys.map((key) => byKey.get(key) ?? { key, rows: [] })
  }, [found])
  const draggingId = useRef<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)

  const extraCols = useMemo(() => spec.columns.filter((c) => c !== groupBy), [spec.columns, groupBy])

  if (groups.length === 0) {
    return (
      <div className="db-board-empty" data-testid="db-board">
        <div className="db-empty">{t('view.empty')}</div>
        {editable && (
          <button type="button" className="db-add-row ghost-btn" onClick={() => onAddCard('')}>
            {t('view.addCard')}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="db-board" data-testid="db-board">
      {groups.map((g) => (
        <div
          key={g.key || '__empty'}
          className={`db-board-col${dragOver === g.key ? ' drag-over' : ''}`}
          data-testid="db-board-col"
          data-group={g.key}
          onDragOver={(e) => {
            if (!editable) return
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            if (dragOver !== g.key) setDragOver(g.key)
          }}
          onDragLeave={() => {
            if (dragOver === g.key) setDragOver(null)
          }}
          onDrop={(e) => {
            if (!editable) return
            e.preventDefault()
            setDragOver(null)
            const id = e.dataTransfer.getData('text/plain') || draggingId.current
            draggingId.current = null
            if (!id) return
            const row = rows.find((r) => r.id === id)
            if (!row) return
            const currentVal = formatCellText(getFieldValue(row, groupBy))
            if (currentVal === g.key) return
            onSaveProp(id, groupBy, g.key === '' ? undefined : g.key)
          }}
        >
          <div className="db-board-col-head">
            <span className="db-board-col-title">{g.key || t('view.uncategorized')}</span>
            <span className="db-board-col-count">{g.rows.length}</span>
          </div>
          <div className="db-board-cards">
            {g.rows.map((row) => (
              <div
                key={row.id}
                className="db-board-card"
                data-testid="db-board-card"
                data-row-id={row.id}
                draggable={editable}
                tabIndex={editable ? 0 : undefined}
                title={editable ? t('view.cardMoveHint') : undefined}
                onKeyDown={(e) => {
                  // sürüklemeye klavye alternatifi: Alt+←/→ kartı yandaki sütuna taşır
                  if (!editable || !e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
                  const at = groups.findIndex((x) => x.key === g.key)
                  const to = groups[at + (e.key === 'ArrowRight' ? 1 : -1)]
                  if (!to) return
                  e.preventDefault()
                  onSaveProp(row.id, groupBy, to.key === '' ? undefined : to.key)
                }}
                onDragStart={(e) => {
                  draggingId.current = row.id
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', row.id)
                }}
                onDragEnd={() => {
                  draggingId.current = null
                  setDragOver(null)
                }}
              >
                <button type="button" className="db-card-title" onClick={() => onOpen(row.id)}>
                  {row.title}
                </button>
                {extraCols.length > 0 && (
                  <div className="db-card-props">
                    {extraCols.map((c) => {
                      const txt = formatCellText(getFieldValue(row, c))
                      if (!txt) return null
                      return (
                        <span key={c} className="db-card-prop">
                          <span className="db-card-prop-k">{c}:</span> {txt}
                        </span>
                      )
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
          {editable && (
            <button type="button" className="db-board-add ghost-btn" onClick={() => onAddCard(g.key)}>
              {t('view.addCard')}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

function CalendarView({
  spec,
  rows,
  editable,
  onCreateOnDate,
  onOpen
}: {
  spec: ViewSpec
  rows: ViewRow[]
  editable: boolean
  onCreateOnDate(date: string): void
  onOpen(id: string): void
}) {
  const t = useT()
  const dateField = spec.dateField || 'tarih'
  const now = new Date()
  const [ym, setYm] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 })
  const cells = useMemo(() => calendarGrid(ym.year, ym.month, rows, dateField), [ym.year, ym.month, rows, dateField])
  const weekdays = t('view.weekdays').split(',')
  const monthLabel = useMemo(
    () => new Intl.DateTimeFormat('tr', { month: 'long', year: 'numeric' }).format(new Date(ym.year, ym.month - 1, 1)),
    [ym.year, ym.month]
  )

  const shiftMonth = (delta: number) => {
    const d = new Date(ym.year, ym.month - 1 + delta, 1)
    setYm({ year: d.getFullYear(), month: d.getMonth() + 1 })
  }

  return (
    <div className="db-cal" data-testid="db-calendar">
      <div className="db-cal-head">
        <span className="db-cal-month">{monthLabel}</span>
        <div className="db-cal-nav">
          <button type="button" className="code-btn" aria-label={t('view.prevMonth')} onClick={() => shiftMonth(-1)}>
            ‹
          </button>
          <button type="button" className="code-btn" onClick={() => setYm({ year: now.getFullYear(), month: now.getMonth() + 1 })}>
            {t('view.today')}
          </button>
          <button type="button" className="code-btn" aria-label={t('view.nextMonth')} onClick={() => shiftMonth(1)}>
            ›
          </button>
        </div>
      </div>
      <div className="db-cal-grid">
        {weekdays.map((w) => (
          <div key={w} className="db-cal-wday">
            {w}
          </div>
        ))}
        {cells.map((cell) => (
          <div
            key={cell.date}
            className={`db-cal-cell${cell.inMonth ? '' : ' out'}`}
            data-testid="db-cal-cell"
            data-date={cell.date}
            onClick={(e) => {
              if (!editable) return
              if ((e.target as HTMLElement).closest('button')) return
              onCreateOnDate(cell.date)
            }}
          >
            <div className="db-cal-day-row">
              <span className="db-cal-day">{cell.day}</span>
              {editable && (
                <button
                  type="button"
                  className="db-cal-add"
                  data-testid="db-cal-add"
                  aria-label={t('view.addCard')}
                  onClick={() => onCreateOnDate(cell.date)}
                >
                  +
                </button>
              )}
            </div>
            <div className="db-cal-items">
              {cell.rows.map((r) => (
                <button key={r.id} type="button" className="db-cal-item" onClick={() => onOpen(r.id)}>
                  {r.title}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function useVaultRows() {
  const [allRows, setAllRows] = useState<ViewRow[]>([])

  const load = useCallback(async () => {
    try {
      const next = await kernel.views.rows()
      setAllRows(next)
    } catch {
      // kasa henüz hazır değilse sessiz kal
    }
  }, [])

  useEffect(() => {
    void load()
    const offLinks = kernel.events.onLinksChanged(() => void load())
    const offExt = kernel.events.onPageChangedExternally(() => void load())
    return () => {
      offLinks()
      offExt()
    }
  }, [load])

  return { allRows, setAllRows, reload: load }
}

const LAYOUTS: ViewLayout[] = ['table', 'board', 'calendar']

/** ```kernel-view kod bloğunun etkileşimli veritabanı görünümü (tablo / pano / takvim) */
export function DatabaseViewBlock({ spec, editor, getPos, children }: Pick<NodeViewProps, 'editor' | 'getPos'> & { spec: ViewSpec; children: React.ReactNode }) {
  const t = useT()
  const currentId = useStore((s) => s.currentId)
  const { allRows, setAllRows, reload } = useVaultRows()
  const [showCode, setShowCode] = useState(false)
  const editable = editor.isEditable

  const rows = useMemo(() => queryViewRows(allRows, spec, currentId ?? undefined), [allRows, spec, currentId])

  const setSpec = (next: ViewSpec) => {
    const pos = typeof getPos === 'function' ? getPos() : undefined
    if (pos === undefined) return
    const text = serializeView(next)
    const { state } = editor
    const current = state.doc.nodeAt(pos)
    if (!current) return
    editor.view.dispatch(state.tr.replaceWith(pos + 1, pos + current.nodeSize - 1, state.schema.text(text)))
  }

  const saveProp = async (rowId: string, key: string, value: unknown) => {
    const prev = allRows
    setAllRows((list) =>
      list.map((r) => {
        if (r.id !== rowId) return r
        const props = { ...r.properties }
        if (value === undefined) delete props[key]
        else props[key] = value
        return { ...r, properties: props }
      })
    )
    try {
      await activeEditor.flush?.()
      await kernel.pages.setProperty(rowId, key, value)
    } catch {
      setAllRows(prev)
      useStore.getState().toast(t('view.saveError'), 'error')
    }
  }

  const createNote = async (title?: string, extraProps?: Record<string, unknown>) => {
    try {
      await activeEditor.flush?.()
      const props: Record<string, unknown> = { ...extraProps }
      if (spec.source.tag && props['tags'] === undefined) props['tags'] = [spec.source.tag]
      await kernel.views.createNote({
        folder: spec.source.folder,
        title: title ?? t('view.newNoteTitle'),
        properties: Object.keys(props).length ? props : undefined
      })
      await reload()
    } catch {
      useStore.getState().toast(t('view.createError'), 'error')
    }
  }

  const toggleSort = (field: string) => {
    const nextDir = spec.sort?.field === field && spec.sort.dir === 'asc' ? 'desc' : 'asc'
    setSpec({ ...spec, sort: { field, dir: nextDir } })
  }

  const openPage = (id: string) => useStore.getState().openPage(id)

  const sourceLabel = [spec.source.folder, spec.source.tag ? `#${spec.source.tag}` : null].filter(Boolean).join(' · ') || t('view.sourceAll')

  return (
    <div className="db-view-block" data-testid="db-view-block">
      <div className="db-view-bar" contentEditable={false}>
        <div className="db-view-tabs" role="tablist">
          {LAYOUTS.map((l) => (
            <button
              key={l}
              type="button"
              role="tab"
              aria-selected={spec.layout === l}
              className={`db-view-tab${spec.layout === l ? ' active' : ''}`}
              data-testid={`db-tab-${l}`}
              onClick={() => editable && setSpec({ ...spec, layout: l })}
            >
              {t(`view.layout.${l}`)}
            </button>
          ))}
        </div>
        <div className="db-view-meta">
          <span className="db-view-source">{sourceLabel}</span>
          {editable && (
            <button type="button" className="code-btn" data-testid="db-toggle-code" onClick={() => setShowCode(!showCode)}>
              {showCode ? t('view.preview') : t('view.code')}
            </button>
          )}
        </div>
      </div>

      {!showCode && (
        <div className="db-view-body" contentEditable={false}>
          {spec.layout === 'table' && (
            <TableView
              spec={spec}
              rows={rows}
              editable={editable}
              onSort={toggleSort}
              onSaveProp={(id, k, v) => void saveProp(id, k, v)}
              onAddRow={() => void createNote()}
              onOpen={openPage}
            />
          )}
          {spec.layout === 'board' && (
            <BoardView
              spec={spec}
              rows={rows}
              editable={editable}
              onSaveProp={(id, k, v) => void saveProp(id, k, v)}
              onAddCard={(val) => {
                const groupBy = spec.groupBy || spec.columns[0] || 'durum'
                void createNote(undefined, val ? { [groupBy]: val } : undefined)
              }}
              onOpen={openPage}
            />
          )}
          {spec.layout === 'calendar' && (
            <CalendarView
              spec={spec}
              rows={rows}
              editable={editable}
              onCreateOnDate={(date) => {
                const dateField = spec.dateField || 'tarih'
                void createNote(undefined, { [dateField]: date })
              }}
              onOpen={openPage}
            />
          )}
        </div>
      )}

      <div style={showCode ? undefined : { display: 'none' }}>{children}</div>
    </div>
  )
}

/** Baskı / salt okunur görünüm */
export function StaticDatabaseView({ spec }: { spec: ViewSpec }) {
  const t = useT()
  const { allRows } = useVaultRows()
  const rows = useMemo(() => queryViewRows(allRows, spec), [allRows, spec])
  const noop = () => undefined
  return (
    <div className="db-view-block static" data-testid="db-view-block">
      {spec.layout === 'table' && <TableView spec={spec} rows={rows} editable={false} onSort={noop} onSaveProp={noop} onAddRow={noop} onOpen={noop} />}
      {spec.layout === 'board' && <BoardView spec={spec} rows={rows} editable={false} onSaveProp={noop} onAddCard={noop} onOpen={noop} />}
      {spec.layout === 'calendar' && <CalendarView spec={spec} rows={rows} editable={false} onCreateOnDate={noop} onOpen={noop} />}
      {rows.length === 0 && <div className="db-empty">{t('view.empty')}</div>}
    </div>
  )
}
