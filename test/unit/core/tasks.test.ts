import { describe, it, expect } from 'vitest'
import { extractTasks, filterTasks, groupTasks, toggleTaskInMarkdown, toggleTaskLine } from '../../../src/core/tasks'

describe('extractTasks', () => {
  it('extracts unchecked and checked tasks with note metadata and 1-based line numbers', () => {
    const md = [
      '# Haftalık Plan',
      '',
      '- [ ] Makaleyi oku',
      '- [x] Notları düzenle',
      '- [X] Özeti paylaş',
      '- Normal madde'
    ].join('\n')

    const tasks = extractTasks('n1', 'Plan', md)
    expect(tasks).toEqual([
      {
        noteId: 'n1',
        noteTitle: 'Plan',
        line: 3,
        raw: '- [ ] Makaleyi oku',
        text: 'Makaleyi oku',
        done: false,
        level: 0,
        due: null,
        priority: null,
        tags: []
      },
      {
        noteId: 'n1',
        noteTitle: 'Plan',
        line: 4,
        raw: '- [x] Notları düzenle',
        text: 'Notları düzenle',
        done: true,
        level: 0,
        due: null,
        priority: null,
        tags: []
      },
      {
        noteId: 'n1',
        noteTitle: 'Plan',
        line: 5,
        raw: '- [X] Özeti paylaş',
        text: 'Özeti paylaş',
        done: true,
        level: 0,
        due: null,
        priority: null,
        tags: []
      }
    ])
  })

  it('computes nested indentation levels across spaces, tabs, and parent bullets', () => {
    const md = [
      '- [ ] Ana görev',
      '  - [ ] Alt görev 1',
      '    - [ ] Alt görev 2',
      '  - [x] Kardeş alt görev',
      '- Düz liste maddesi',
      '\t- [ ] Sekmeli alt görev'
    ].join('\n')

    const tasks = extractTasks('n1', 'Not', md)
    expect(tasks.map((t) => ({ text: t.text, level: t.level, line: t.line }))).toEqual([
      { text: 'Ana görev', level: 0, line: 1 },
      { text: 'Alt görev 1', level: 1, line: 2 },
      { text: 'Alt görev 2', level: 2, line: 3 },
      { text: 'Kardeş alt görev', level: 1, line: 4 },
      { text: 'Sekmeli alt görev', level: 1, line: 6 }
    ])
  })

  it('extracts due dates from 📅 YYYY-MM-DD, @YYYY-MM-DD, and [[YYYY-MM-DD]] daily-note links', () => {
    const md = [
      '- [ ] Sunumu tamamla 📅 2026-12-10',
      '- [ ] Faturayı öde @2026-12-05',
      '- [ ] Toplantı hazırlığı [[2026-12-12]]',
      '- [ ] Günlük bağlantı [[Günlük/2026-12-15|Salı]]',
      '- [ ] Geçersiz tarih @2026-02-30'
    ].join('\n')

    const tasks = extractTasks('n1', 'Takvim', md)
    expect(tasks.map((t) => ({ text: t.text, due: t.due }))).toEqual([
      { text: 'Sunumu tamamla', due: '2026-12-10' },
      { text: 'Faturayı öde', due: '2026-12-05' },
      { text: 'Toplantı hazırlığı', due: '2026-12-12' },
      { text: 'Günlük bağlantı Salı', due: '2026-12-15' },
      { text: 'Geçersiz tarih @2026-02-30', due: null }
    ])
  })

  it('prefers explicit 📅 due date when a task also links to another daily note', () => {
    const md = '- [ ] [[2026-12-01|Notlar]] üzerinden özet çıkar 📅 2026-12-10'
    const [task] = extractTasks('n1', 'Özet', md)
    expect(task?.due).toBe('2026-12-10')
    expect(task?.text).toBe('Notlar üzerinden özet çıkar')
  })

  it('extracts priority markers (⏫, 🔼, 🔽, !!) and inline #tags', () => {
    const md = [
      '- [ ] Kritikleri çöz ⏫ #yazılım #Acil',
      '- [ ] Sunum provaları !! #okul/sunum',
      '- [ ] Kaynak taraması 🔼 #araştırma',
      '- [ ] Raf düzeni 🔽'
    ].join('\n')

    const tasks = extractTasks('n1', 'İşler', md)
    expect(tasks.map((t) => ({ text: t.text, priority: t.priority, tags: t.tags }))).toEqual([
      { text: 'Kritikleri çöz', priority: 'high', tags: ['yazılım', 'acil'] },
      { text: 'Sunum provaları', priority: 'high', tags: ['okul/sunum'] },
      { text: 'Kaynak taraması', priority: 'medium', tags: ['araştırma'] },
      { text: 'Raf düzeni', priority: 'low', tags: [] }
    ])
  })

  it('ignores tasks inside backtick and tilde code fences and metadata inside inline code', () => {
    const md = [
      '- [ ] Gerçek görev `#kod-içi` `📅 2026-12-10` `!!` #gerçek',
      '```markdown',
      '- [ ] Kod bloğu içindeki görev 📅 2026-12-10',
      '```',
      '~~~',
      '- [x] Dalgalı çit içindeki görev',
      '~~~',
      '- [ ] Son görev @2026-12-20'
    ].join('\n')

    const tasks = extractTasks('n1', 'Kodlu', md)
    expect(tasks).toHaveLength(2)
    expect(tasks[0]).toMatchObject({
      line: 1,
      due: null,
      priority: null,
      tags: ['gerçek'],
      text: 'Gerçek görev `#kod-içi` `📅 2026-12-10` `!!`'
    })
    expect(tasks[1]).toMatchObject({
      line: 8,
      due: '2026-12-20',
      text: 'Son görev'
    })
  })
})

describe('toggleTaskLine & toggleTaskInMarkdown', () => {
  it('toggles task checkbox while preserving indentation, bullet, and metadata', () => {
    expect(toggleTaskLine('  - [ ] Alt görev 📅 2026-12-10 #etiket')).toBe('  - [x] Alt görev 📅 2026-12-10 #etiket')
    expect(toggleTaskLine('* [X] Biten görev')).toBe('* [ ] Biten görev')
    expect(toggleTaskLine('Normal satır')).toBeNull()
  })

  it('safely toggles exact matching line and rejects mismatched line', () => {
    const md = '# Başlık\n\n- [ ] İlk görev\n- [ ] İkinci görev\n'
    const ok = toggleTaskInMarkdown(md, 4, '- [ ] İkinci görev')
    expect(ok).toEqual({
      ok: true,
      markdown: '# Başlık\n\n- [ ] İlk görev\n- [x] İkinci görev\n'
    })

    // satır dışarıdan değişmişse yazmayı reddeder
    expect(toggleTaskInMarkdown(md, 4, '- [ ] Farklı satır')).toEqual({ ok: false })
    expect(toggleTaskInMarkdown(md, 99, '- [ ] İkinci görev')).toEqual({ ok: false })
  })
})

describe('groupTasks & filterTasks', () => {
  const sample = extractTasks(
    'n1',
    'Ders',
    [
      '- [ ] Geciken ödev 📅 2026-12-01 #fizik',
      '- [ ] Bugünkü quiz @2026-12-05 #fizik',
      '- [ ] Haftaya proje [[2026-12-12]] #proje',
      '- [ ] Tarihsiz okuma #kitap',
      '- [x] Eski tamamlanan 📅 2026-11-20 #fizik'
    ].join('\n')
  )

  it('groups into overdue, today, upcoming, undated, and done relative to today', () => {
    const groups = groupTasks(sample, '2026-12-05')
    expect(groups.map((g) => [g.key, g.items.map((i) => i.text)])).toEqual([
      ['overdue', ['Geciken ödev']],
      ['today', ['Bugünkü quiz']],
      ['upcoming', ['Haftaya proje']],
      ['undated', ['Tarihsiz okuma']],
      ['done', ['Eski tamamlanan']]
    ])
  })

  it('filters tasks by folded tag and noteId', () => {
    expect(filterTasks(sample, { tag: 'FİZİK' }).map((t) => t.text)).toEqual([
      'Geciken ödev',
      'Bugünkü quiz',
      'Eski tamamlanan'
    ])
    expect(filterTasks(sample, { noteId: 'other' })).toEqual([])
    expect(filterTasks(sample, { noteId: 'n1', tag: 'proje' }).map((t) => t.text)).toEqual(['Haftaya proje'])
  })
})
