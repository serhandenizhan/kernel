// Kasadaki görevlerin (- [ ] / - [x]) saf çıkarımı, gruplanması ve güvenli satır güncellemesi
import { foldKey } from './fold'
import { TAG } from './links'

export type TaskPriority = 'high' | 'medium' | 'low'

export type TaskGroupKey = 'overdue' | 'today' | 'upcoming' | 'undated' | 'done'

export interface TaskItem {
  /** Görevin bulunduğu sayfanın kimliği */
  noteId: string
  /** Görevin bulunduğu sayfanın başlığı */
  noteTitle: string
  /** Gövde içindeki 1 tabanlı satır numarası */
  line: number
  /** Satırın dosyadaki ham hali (güvenli yazım doğrulaması için) */
  raw: string
  /** İşaretlerden arındırılmış okunabilir görev metni */
  text: string
  /** Tamamlandı mı (- [x] / - [X]) */
  done: boolean
  /** İç içe girinti düzeyi (0 = üst seviye) */
  level: number
  /** Son tarih (YYYY-MM-DD) ya da null */
  due: string | null
  /** Öncelik (⏫ / !! → high, 🔼 → medium, 🔽 → low) */
  priority: TaskPriority | null
  /** Satırdaki #etiket'ler (küçük harf, tekil) */
  tags: string[]
}

export interface TaskGroup {
  key: TaskGroupKey
  items: TaskItem[]
}

const FENCE_LINE = /^\s*(`{3,}|~{3,})(.*)$/
const LIST_MARKER = /^(?:\s*>\s*)*([ \t]*)(?:[-*+]|\d+[.)])\s+/
const TASK_LINE = /^(?:\s*>\s*)*([ \t]*)([-*+])\s+\[([ xX])\]\s*(.*)$/
const TASK_TOGGLE = /^((?:\s*>\s*)*[ \t]*[-*+]\s+\[)([ xX])(\]\s*.*)$/
const WIKI_LINK = /(!?)\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/g

function updateFence(
  fence: { ch: string; len: number } | null,
  line: string
): { fence: { ch: string; len: number } | null; toggled: boolean } {
  const f = FENCE_LINE.exec(line)
  if (!f) return { fence, toggled: false }
  const ch = f[1]![0]!
  const len = f[1]!.length
  const rest = f[2] ?? ''
  if (fence === null) {
    // CommonMark: backtick çitinin bilgi satırında backtick bulunamaz
    if (ch === '`' && rest.includes('`')) return { fence: null, toggled: false }
    return { fence: { ch, len }, toggled: true }
  }
  if (ch === fence.ch && len >= fence.len && !rest.trim()) return { fence: null, toggled: true }
  return { fence, toggled: false }
}

/** YYYY-AA-GG metninin gerçek bir takvim günü olup olmadığını doğrular */
export function isValidIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

function indentWidth(ws: string): number {
  let w = 0
  for (const ch of ws) w += ch === '\t' ? 4 : 1
  return w
}

/** Wiki hedefinin günlük not tarihi (YYYY-AA-GG ya da Klasör/YYYY-AA-GG) olup olmadığını çözer */
function dailyDateFromTarget(target: string): string | null {
  const base = target.split('#')[0]!.trim().replace(/\.md$/i, '')
  const tail = base.includes('/') ? base.slice(base.lastIndexOf('/') + 1) : base
  return isValidIsoDate(tail) ? tail : null
}

function extractDueFromProse(proseParts: string[]): string | null {
  // 1) Obsidian Tasks tarzı açık 📅 YYYY-AA-GG en yüksek önceliğe sahiptir
  for (const p of proseParts) {
    for (const m of p.matchAll(/(?:📅|🗓)\uFE0F?\s*(\d{4}-\d{2}-\d{2})/gu)) {
      if (isValidIsoDate(m[1]!)) return m[1]!
    }
  }
  // 2) @YYYY-AA-GG gösterimi
  for (const p of proseParts) {
    for (const m of p.matchAll(/(?:^|[\s(\[{,;])@(\d{4}-\d{2}-\d{2})(?=$|[^\d-])/g)) {
      if (isValidIsoDate(m[1]!)) return m[1]!
    }
  }
  // 3) [[YYYY-AA-GG]] ya da [[Günlük/YYYY-AA-GG]] günlük not bağlantıları
  for (const p of proseParts) {
    for (const m of p.matchAll(WIKI_LINK)) {
      if (m[1]) continue
      const d = dailyDateFromTarget(m[2]!)
      if (d) return d
    }
  }
  return null
}

function extractPriorityFromProse(proseParts: string[]): TaskPriority | null {
  const joined = proseParts.join(' ')
  if (/(?:⏫|🔺)/.test(joined) || /(?:^|\s)!{2,3}(?=\s|$)/.test(joined)) return 'high'
  if (/🔼/.test(joined)) return 'medium'
  if (/🔽/.test(joined)) return 'low'
  return null
}

function extractTagsFromProse(proseParts: string[]): string[] {
  const seen = new Map<string, string>()
  const add = (raw: string) => {
    const t = raw.trim().replace(/^#/, '').replace(/[-/]+$/, '').replace(/İ/g, 'i').toLowerCase()
    const k = foldKey(t)
    if (k && /\p{L}/u.test(k) && !seen.has(k)) seen.set(k, t)
  }
  for (const p of proseParts) {
    // wiki ve Markdown bağlantı hedeflerindeki #başlık parçaları etiket sayılmaz
    const clean = p
      .replace(WIKI_LINK, ' ')
      .replace(/\]\((?:<[^>\n]*>|[^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)/g, ']')
    for (const m of clean.matchAll(TAG)) add(m[2]!)
  }
  return [...seen.values()]
}

function cleanTaskText(content: string): string {
  const parts = content.split(/(`+[^`]*`+)/)
  const cleaned = parts
    .map((part) => {
      if (part.startsWith('`')) return part
      return part
        .replace(/(?:📅|🗓)\uFE0F?\s*(\d{4}-\d{2}-\d{2})/gu, (full, d: string) => (isValidIsoDate(d) ? ' ' : full))
        .replace(/(^|[\s(\[{,;])@(\d{4}-\d{2}-\d{2})(?=$|[^\d-])/g, (full, pre: string, d: string) => (isValidIsoDate(d) ? pre : full))
        .replace(WIKI_LINK, (_m, bang: string, target: string, label?: string) => {
          if (bang) return ''
          if (dailyDateFromTarget(target)) return label ? label.trim() : ''
          return (label ?? target).trim()
        })
        .replace(/(?:⏫|🔺|🔼|🔽)\uFE0F?/gu, ' ')
        .replace(/(^|\s)!{2,3}(?=\s|$)/g, '$1')
        .replace(TAG, (full, pre: string, rawTag: string) => {
          const k = foldKey(rawTag.trim().replace(/[-/]+$/, ''))
          return k && /\p{L}/u.test(k) ? pre : full
        })
    })
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()

  if (cleaned) return cleaned
  return content
    .replace(WIKI_LINK, (_m, bang: string, t: string, l?: string) => (bang ? '' : (l ?? t).trim()))
    .trim()
}

/** Bir sayfanın Markdown gövdesindeki tüm görevleri çıkarır (kod çitleri hariç) */
export function extractTasks(noteId: string, noteTitle: string, markdown: string): TaskItem[] {
  const out: TaskItem[] = []
  let fence: { ch: string; len: number } | null = null
  // liste maddelerinin girinti yığını: 2 boşluk, 4 boşluk ve sekme girintilerini doğru düzeye çevirir
  const indentStack: number[] = []
  const lines = markdown.split('\n')

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!.replace(/\r$/, '')
    const tf = updateFence(fence, raw)
    if (tf.toggled || tf.fence !== null) {
      fence = tf.fence
      continue
    }

    const listMatch = LIST_MARKER.exec(raw)
    if (listMatch) {
      const col = indentWidth(listMatch[1]!)
      while (indentStack.length > 0 && indentStack[indentStack.length - 1]! >= col) indentStack.pop()
      if (col > 0 && indentStack.length === 0) indentStack.push(0)
      indentStack.push(col)
    } else if (raw.trim() && !/^\s+/.test(raw)) {
      indentStack.length = 0
    }

    const m = TASK_LINE.exec(raw)
    if (!m) continue
    const body = m[4] ?? ''
    if (!body.trim()) continue

    const done = m[3]!.toLowerCase() === 'x'
    const level = Math.max(0, indentStack.length - 1)
    const segments = body.split(/(`+[^`]*`+)/)
    const proseParts = segments.filter((s) => !s.startsWith('`'))

    out.push({
      noteId,
      noteTitle,
      line: i + 1,
      raw,
      text: cleanTaskText(body),
      done,
      level,
      due: extractDueFromProse(proseParts),
      priority: extractPriorityFromProse(proseParts),
      tags: extractTagsFromProse(proseParts)
    })
  }

  return out
}

/** Tek bir görev satırının kutusunu tersine çevirir (ya da verilen duruma ayarlar); görev satırı değilse null */
export function toggleTaskLine(line: string, done?: boolean): string | null {
  const clean = line.replace(/\r$/, '')
  const m = TASK_TOGGLE.exec(clean)
  if (!m) return null
  const current = m[2]!.toLowerCase() === 'x'
  const next = done ?? !current
  return `${m[1]}${next ? 'x' : ' '}${m[3]}`
}

/** Kaynak gövdede verilen 1 tabanlı satırı doğrular; eşleşirse yalnızca o satırı günceller */
export function toggleTaskInMarkdown(
  markdown: string,
  line: number,
  expectedRaw: string,
  done?: boolean,
  today?: string
): { ok: true; markdown: string } | { ok: false } {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n'
  const lines = markdown.split(/\r?\n/)
  const idx = line - 1
  if (idx < 0 || idx >= lines.length) return { ok: false }
  if (lines[idx] !== expectedRaw.replace(/\r$/, '')) return { ok: false }
  const toggled = toggleTaskLine(lines[idx]!, done)
  if (toggled === null) return { ok: false }
  const next = today ? nextOccurrence(lines[idx]!, toggled) : null
  lines[idx] = toggled
  // Obsidian Tasks gibi: sonraki tekrar tamamlanan satırın üstüne eklenir
  if (next) lines.splice(idx, 0, next)
  return { ok: true, markdown: lines.join(eol) }
}

const PRIORITY_WEIGHT: Record<TaskPriority, number> = { high: 3, medium: 2, low: 0 }
const prioOf = (p: TaskPriority | null) => (p ? PRIORITY_WEIGHT[p] : 1)

const RECURRENCE = /🔁\s*every(?:\s+(\d+))?\s+(day|week|month|year)s?\b/u
const DUE_MARK = /((?:📅|🗓)\uFE0F?\s*)(\d{4}-\d{2}-\d{2})/u

function shiftDate(iso: string, n: number, unit: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  if (unit === 'day' || unit === 'week') return new Date(Date.UTC(y, m - 1, d + n * (unit === 'week' ? 7 : 1))).toISOString().slice(0, 10)
  const months = unit === 'year' ? n * 12 : n
  // ay sonu taşmasın: 31 Ocak + 1 ay → 28 Şubat
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10)
}

/** Tamamlanan tekrarlayan görev için yeni açık satır; tekrar yoksa ya da işaret kaldırılıyorsa null */
function nextOccurrence(before: string, after: string): string | null {
  if (TASK_LINE.exec(before)?.[3] !== ' ' || TASK_LINE.exec(after)?.[3] === ' ') return null
  const rule = RECURRENCE.exec(before)
  const n = Number(rule?.[1] ?? 1)
  if (!rule || n < 1) return null
  return before.replace(/[ \t]+\^[a-zA-Z0-9-]+[ \t]*$/, '').replace(DUE_MARK, (_m, mark: string, date: string) => mark + (isValidIsoDate(date) ? shiftDate(date, n, rule[2]!) : date))
}

/** Görevleri etiket ve not kimliğine göre süzer */
export function filterTasks(tasks: TaskItem[], filter: { tag?: string | null; noteId?: string | null }): TaskItem[] {
  const wantTag = filter.tag ? foldKey(filter.tag.replace(/^#/, '')) : ''
  const wantNote = filter.noteId ?? ''
  return tasks.filter((t) => {
    if (wantNote && t.noteId !== wantNote) return false
    if (wantTag && !t.tags.some((tg) => foldKey(tg) === wantTag)) return false
    return true
  })
}

const compareByPriorityAndSource = (a: TaskItem, b: TaskItem) =>
  prioOf(b.priority) - prioOf(a.priority) || a.noteTitle.localeCompare(b.noteTitle, 'tr') || a.line - b.line

const compareDated = (a: TaskItem, b: TaskItem) =>
  (a.due ?? '').localeCompare(b.due ?? '') || compareByPriorityAndSource(a, b)

/** Görevleri bugünün tarihine (YYYY-AA-GG) göre 5 gruba ayırır: Gecikmiş / Bugün / Yaklaşan / Tarihsiz / Tamamlanan */
export function groupTasks(tasks: TaskItem[], today: string): TaskGroup[] {
  const buckets: Record<TaskGroupKey, TaskItem[]> = {
    overdue: [],
    today: [],
    upcoming: [],
    undated: [],
    done: []
  }

  for (const t of tasks) {
    if (t.done) buckets.done.push(t)
    else if (!t.due) buckets.undated.push(t)
    else if (t.due < today) buckets.overdue.push(t)
    else if (t.due === today) buckets.today.push(t)
    else buckets.upcoming.push(t)
  }

  buckets.overdue.sort(compareDated)
  buckets.today.sort(compareByPriorityAndSource)
  buckets.upcoming.sort(compareDated)
  buckets.undated.sort(compareByPriorityAndSource)
  buckets.done.sort((a, b) => a.noteTitle.localeCompare(b.noteTitle, 'tr') || a.line - b.line)

  return [
    { key: 'overdue', items: buckets.overdue },
    { key: 'today', items: buckets.today },
    { key: 'upcoming', items: buckets.upcoming },
    { key: 'undated', items: buckets.undated },
    { key: 'done', items: buckets.done }
  ]
}
