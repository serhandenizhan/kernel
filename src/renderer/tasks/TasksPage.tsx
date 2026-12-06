import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TaskGroupKey, TaskItem, TaskPriority } from '@shared/types'
import type { MessageKey } from '@shared/i18n'
import { foldKey } from '@core/fold'
import { localDay } from '@core/home'
import { filterTasks, groupTasks } from '@core/tasks'
import { kernel } from '../lib/kernel'
import { useStore } from '../state/store'
import { tNow, useT } from '../lib/i18n'
import { Icon } from '../assets/icons'
import { flushAll } from '../editor/Editor'

const GROUP_LABEL: Record<TaskGroupKey, MessageKey> = {
  overdue: 'tasks.group.overdue',
  today: 'tasks.group.today',
  upcoming: 'tasks.group.upcoming',
  undated: 'tasks.group.undated',
  done: 'tasks.group.done'
}

const PRIORITY_LABEL: Record<TaskPriority, MessageKey> = {
  high: 'tasks.priority.high',
  medium: 'tasks.priority.medium',
  low: 'tasks.priority.low'
}

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  high: '⏫',
  medium: '🔼',
  low: '🔽'
}

/** Ham görev satırını TipTap paragraf metniyle karşılaştırılabilir düz metne indirger */
function plainTaskPreview(raw: string): string {
  return foldKey(
    raw
      .replace(/^(?:\s*>\s*)*[ \t]*[-*+]\s+\[[ xX]\]\s*/, '')
      .replace(/(!?)\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/g, (_m, bang: string, t: string, l?: string) =>
        bang ? '' : (l ?? t).trim()
      )
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|==|[`*_])/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/** Not açıldığında ilgili görev maddesini editörde bulup görünür alana kaydırır */
function scrollToTaskInNote(task: TaskItem, noteTasks: TaskItem[], tries = 40): void {
  if (useStore.getState().currentId !== task.noteId) return
  const editorEl = document.querySelector<HTMLElement>('.page-surface .ProseMirror')
  if (!editorEl) {
    if (tries > 0) setTimeout(() => scrollToTaskInNote(task, noteTasks, tries - 1), 50)
    return
  }

  const ordered = [...noteTasks].sort((a, b) => a.line - b.line)
  const wantPreview = plainTaskPreview(task.raw)
  const samePreviewBefore = ordered.filter((t) => t.line < task.line && plainTaskPreview(t.raw) === wantPreview).length
  const wantText = foldKey(task.text)
  const sameTextBefore = ordered.filter((t) => t.line < task.line && foldKey(t.text) === wantText).length
  const ordinal = ordered.findIndex((t) => t.line === task.line)

  const items = [...editorEl.querySelectorAll<HTMLElement>("ul[data-type='taskList'] li")]
  const ownText = (li: HTMLElement) => foldKey(((li.querySelector(':scope > div > p') ?? li).textContent ?? '').replace(/\s+/g, ' ').trim())

  const exactMatches = items.filter((li) => ownText(li) === wantPreview)
  let hit: HTMLElement | undefined = exactMatches[samePreviewBefore] ?? exactMatches[0]
  if (!hit && wantText) {
    const textMatches = items.filter((li) => ownText(li).includes(wantText))
    hit = textMatches[sameTextBefore] ?? textMatches[0]
  }
  if (!hit && ordinal >= 0) hit = items[ordinal]

  if (hit) {
    const target = hit.querySelector<HTMLElement>(':scope > div > p') ?? hit
    target.scrollIntoView({ block: 'center' })
    hit.classList.add('task-jump-flash')
    setTimeout(() => hit?.classList.remove('task-jump-flash'), 1400)
  } else if (tries > 0) {
    setTimeout(() => scrollToTaskInNote(task, noteTasks, tries - 1), 50)
  }
}

// Görevler ekranı: kasadaki tüm - [ ] / - [x] maddeleri tek listede toplar
export function TasksPage() {
  const t = useT()
  const [tasks, setTasks] = useState<TaskItem[] | null>(null)
  const [tagFilter, setTagFilter] = useState('')
  const [noteFilter, setNoteFilter] = useState('')
  const [collapsed, setCollapsed] = useState<Partial<Record<TaskGroupKey, boolean>>>({})
  const busyRef = useRef(false)

  const load = useCallback(() => {
    void kernel.tasks.list().then(setTasks)
  }, [])

  useEffect(() => {
    let alive = true
    void flushAll().then(() => {
      if (alive) load()
    })
    const offLinks = kernel.events.onLinksChanged(load)
    const offTree = kernel.events.onTreeChanged(load)
    return () => {
      alive = false
      offLinks()
      offTree()
    }
  }, [load])

  const allTags = useMemo(() => {
    if (!tasks) return []
    const map = new Map<string, string>()
    for (const item of tasks) {
      for (const tg of item.tags) {
        const k = foldKey(tg)
        if (!map.has(k)) map.set(k, tg)
      }
    }
    return [...map.values()].sort((a, b) => a.localeCompare(b, 'tr'))
  }, [tasks])

  const allNotes = useMemo(() => {
    if (!tasks) return []
    const map = new Map<string, string>()
    for (const item of tasks) {
      if (!map.has(item.noteId)) map.set(item.noteId, item.noteTitle)
    }
    return [...map.entries()]
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title, 'tr'))
  }, [tasks])

  const filtered = useMemo(
    () => (tasks ? filterTasks(tasks, { tag: tagFilter || null, noteId: noteFilter || null }) : []),
    [tasks, tagFilter, noteFilter]
  )

  const today = localDay(new Date())
  const groups = useMemo(() => groupTasks(filtered, today), [filtered, today])
  const visibleGroups = useMemo(() => groups.filter((g) => g.items.length > 0), [groups])

  const counts = useMemo(() => {
    const list = tasks ?? []
    let done = 0
    for (const item of list) if (item.done) done++
    return { open: list.length - done, done }
  }, [tasks])

  const onToggle = useCallback(async (task: TaskItem) => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      const res = await kernel.tasks.toggle(task.noteId, task.line, task.raw)
      const fresh = await kernel.tasks.list()
      setTasks(fresh)
      if (!res.ok) useStore.getState().toast(tNow('tasks.lineChanged'), 'error')
    } finally {
      busyRef.current = false
    }
  }, [])

  const openTask = useCallback(
    (task: TaskItem) => {
      const noteTasks = (tasks ?? []).filter((x) => x.noteId === task.noteId)
      useStore.getState().openPage(task.noteId)
      setTimeout(() => scrollToTaskInNote(task, noteTasks), 30)
    },
    [tasks]
  )

  return (
    <div className="tasks-page" data-testid="tasks-page">
      <div className="home-column">
        <header className="home-header">
          <h1>{t('tasks.title')}</h1>
          <p className="tasks-hint">{t('tasks.hint')}</p>
          {tasks && tasks.length > 0 && (
            <span className="tasks-summary" data-testid="tasks-summary">
              {t('tasks.summary', counts)}
            </span>
          )}
        </header>

        {tasks && tasks.length > 0 && (
          <div className="tasks-filters" data-testid="tasks-filters">
            <select
              className="tasks-select"
              data-testid="tasks-filter-tag"
              aria-label={t('tasks.filterTag')}
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
            >
              <option value="">{t('tasks.allTags')}</option>
              {allTags.map((tg) => (
                <option key={tg} value={tg}>
                  #{tg}
                </option>
              ))}
            </select>
            <select
              className="tasks-select"
              data-testid="tasks-filter-note"
              aria-label={t('tasks.filterNote')}
              value={noteFilter}
              onChange={(e) => setNoteFilter(e.target.value)}
            >
              <option value="">{t('tasks.allNotes')}</option>
              {allNotes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
            </select>
            {(tagFilter || noteFilter) && (
              <button
                type="button"
                className="ghost-btn tasks-clear-btn"
                data-testid="tasks-filter-clear"
                onClick={() => {
                  setTagFilter('')
                  setNoteFilter('')
                }}
              >
                {t('tasks.clearFilters')}
              </button>
            )}
          </div>
        )}

        {tasks && tasks.length === 0 ? (
          <p className="recent-empty" data-testid="tasks-empty">
            {t('tasks.empty')}
          </p>
        ) : tasks && visibleGroups.length === 0 ? (
          <p className="recent-empty" data-testid="tasks-no-match">
            {t('tasks.noMatch')}
          </p>
        ) : (
          <div className="tasks-groups">
            {visibleGroups.map((g) => {
              const isCollapsed = !!collapsed[g.key]
              return (
                <section key={g.key} className={`tasks-group tasks-group-${g.key}`} data-testid={`tasks-group-${g.key}`}>
                  <button
                    type="button"
                    className="tasks-group-head"
                    data-testid={`tasks-group-toggle-${g.key}`}
                    aria-expanded={!isCollapsed}
                    onClick={() => setCollapsed((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
                  >
                    <Icon name={isCollapsed ? 'chevron-right' : 'chevron-down'} size={14} />
                    <span className="tasks-group-title">{t(GROUP_LABEL[g.key])}</span>
                    <span className="tasks-group-count">{g.items.length}</span>
                  </button>
                  {!isCollapsed && (
                    <ul className="tasks-list">
                      {g.items.map((item) => (
                        <li
                          key={`${item.noteId}:${item.line}`}
                          className={`task-row${item.done ? ' is-done' : ''}`}
                          data-testid="task-row"
                          style={item.level > 0 ? { paddingLeft: 14 + Math.min(item.level, 4) * 18 } : undefined}
                        >
                          <input
                            type="checkbox"
                            className="task-checkbox"
                            data-testid="task-checkbox"
                            checked={item.done}
                            aria-label={item.text}
                            onChange={() => void onToggle(item)}
                          />
                          <button type="button" className="task-text" data-testid="task-text" onClick={() => openTask(item)}>
                            {item.priority && (
                              <span
                                className={`task-priority task-priority-${item.priority}`}
                                title={t(PRIORITY_LABEL[item.priority])}
                                aria-label={t(PRIORITY_LABEL[item.priority])}
                              >
                                {PRIORITY_BADGE[item.priority]}
                              </span>
                            )}
                            <span className="task-label">{item.text}</span>
                          </button>
                          <span className="task-meta">
                            {item.tags.map((tg) => (
                              <button
                                key={tg}
                                type="button"
                                className={`task-tag${foldKey(tagFilter) === foldKey(tg) && tagFilter ? ' active' : ''}`}
                                data-testid="task-tag"
                                onClick={() => setTagFilter((cur) => (foldKey(cur) === foldKey(tg) && cur ? '' : tg))}
                              >
                                #{tg}
                              </button>
                            ))}
                            {item.due && (
                              <span
                                className={`task-due${g.key === 'overdue' ? ' is-overdue' : g.key === 'today' ? ' is-today' : ''}`}
                                data-testid="task-due"
                              >
                                {item.due}
                              </span>
                            )}
                            <button
                              type="button"
                              className="task-note"
                              data-testid="task-note"
                              title={item.noteTitle}
                              onClick={() => openTask(item)}
                            >
                              <Icon name="doc" size={12} />
                              <span>{item.noteTitle}</span>
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
