import { describe, it, expect } from 'vitest'
import { toggleTaskInMarkdown } from '@core/tasks'

const run = (line: string, today = '2026-12-05') => {
  const r = toggleTaskInMarkdown(`${line}\n`, 1, line, undefined, today)
  return r.ok ? r.markdown : null
}

describe('tekrarlayan görev 🔁', () => {
  it('işaretlenince üstüne sonraki tarihli yeni görev ekler', () => {
    expect(run('- [ ] Rapor 🔁 every week 📅 2026-12-10')).toBe('- [ ] Rapor 🔁 every week 📅 2026-12-17\n- [x] Rapor 🔁 every week 📅 2026-12-10\n')
    expect(run('  - [ ] Su 🔁 every 3 days 📅 2026-12-30')).toBe('  - [ ] Su 🔁 every 3 days 📅 2027-01-02\n  - [x] Su 🔁 every 3 days 📅 2026-12-30\n')
  })
  it('ay sonu taşmaz; tarihsiz görevde tarih eklenmez', () => {
    expect(run('- [ ] Kira 🔁 every month 📅 2027-01-31')).toContain('- [ ] Kira 🔁 every month 📅 2027-02-28')
    expect(run('- [ ] Oku 🔁 every day')).toBe('- [ ] Oku 🔁 every day\n- [x] Oku 🔁 every day\n')
  })
  it('işaret kaldırılınca, kural tanınmayınca ve blok kimliği kopyalanmazken', () => {
    expect(run('- [x] A 🔁 every week')).toBe('- [ ] A 🔁 every week\n')
    expect(run('- [ ] A 🔁 every full moon')).toBe('- [x] A 🔁 every full moon\n')
    expect(run('- [ ] A 🔁 every day ^abc')).toBe('- [ ] A 🔁 every day\n- [x] A 🔁 every day ^abc\n')
  })
})
