import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

function isoOffset(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

test('Görevler sayfası görevleri tarihe göre gruplar, kutu işaretleyince dosyayı günceller, dış düzenlemeyi canlı yansıtır ve satıra kaydırır', async () => {
  const vault = tmpVault()
  const yesterday = isoOffset(-1)
  const today = isoOffset(0)
  const upcoming = isoOffset(5)
  const filler = Array.from({ length: 55 }, (_, i) => `dolgu paragrafı ${i + 1}`).join('\n\n')

  writeFileSync(
    join(vault, 'Fizik.md'),
    [
      '---',
      'course: PHYS101',
      '---',
      '# Fizik Çalışması',
      '',
      `- [ ] Geciken deney raporu 📅 ${yesterday} ⏫ #fizik`,
      `- [ ] Bugünkü problem seti @${today} #fizik`,
      '- [x] Tamamlanan okuma',
      '```markdown',
      `- [ ] Kod içindeki sahte görev 📅 ${today}`,
      '```',
      '',
      filler,
      '',
      '- [ ] Sayfa sonu sorusu #fizik',
      ''
    ].join('\n')
  )

  writeFileSync(
    join(vault, 'Proje.md'),
    [
      '# Dönem Projesi',
      '',
      `- [ ] Sunum taslağı [[${upcoming}]] !! #proje`,
      ''
    ].join('\n')
  )

  const { app, win } = await launch(vault)
  try {
    // kenar çubuğundan Görevler sayfasını aç
    await win.getByTestId('nav-tasks').click()
    await expect(win.getByTestId('tasks-page')).toBeVisible()

    // 5 grup doğru görevleri içermeli, kod bloğundaki satır yok sayılmalı
    await expect(win.getByTestId('tasks-group-overdue')).toContainText('Geciken deney raporu')
    await expect(win.getByTestId('tasks-group-today')).toContainText('Bugünkü problem seti')
    await expect(win.getByTestId('tasks-group-upcoming')).toContainText('Sunum taslağı')
    await expect(win.getByTestId('tasks-group-undated')).toContainText('Sayfa sonu sorusu')
    await expect(win.getByTestId('tasks-group-done')).toContainText('Tamamlanan okuma')
    await expect(win.getByTestId('tasks-page')).not.toContainText('Kod içindeki sahte görev')

    // gruplar katlanıp açılabilir
    await win.getByTestId('tasks-group-toggle-done').click()
    await expect(win.getByTestId('tasks-group-done').getByTestId('task-row')).toHaveCount(0)
    await win.getByTestId('tasks-group-toggle-done').click()
    await expect(win.getByTestId('tasks-group-done').getByTestId('task-row')).toHaveCount(1)

    // etikete ve nota göre filtreleme
    await win.getByTestId('tasks-filter-tag').selectOption('proje')
    await expect(win.getByTestId('task-row')).toHaveCount(1)
    await expect(win.getByTestId('task-row').first()).toContainText('Sunum taslağı')
    await win.getByTestId('tasks-filter-clear').click()
    await expect(win.getByTestId('task-row')).toHaveCount(5)

    const fizikOption = await win.getByTestId('tasks-filter-note').locator('option', { hasText: 'Fizik' }).getAttribute('value')
    await win.getByTestId('tasks-filter-note').selectOption(fizikOption!)
    await expect(win.getByTestId('task-row')).toHaveCount(4)
    await win.getByTestId('tasks-filter-clear').click()

    // onay kutusunu işaretleme kaynak dosyadaki ilgili satırı günceller ve yabancı frontmatter alanını korur
    await win.getByTestId('tasks-group-today').getByTestId('task-checkbox').click()
    await expect(win.getByTestId('tasks-group-done')).toContainText('Bugünkü problem seti')
    const fizikDisk = readFileSync(join(vault, 'Fizik.md'), 'utf8')
    expect(fizikDisk).toContain(`- [x] Bugünkü problem seti @${today} #fizik`)
    expect(fizikDisk).toContain('course: PHYS101')

    // dış düzenleme listeyi canlı olarak günceller
    const projeBefore = readFileSync(join(vault, 'Proje.md'), 'utf8')
    await new Promise((r) => setTimeout(r, 30))
    writeFileSync(join(vault, 'Proje.md'), `${projeBefore.trimEnd()}\n- [ ] Dışarıdan eklenen görev 📅 ${upcoming} #proje\n`)
    await expect(win.getByTestId('tasks-group-upcoming')).toContainText('Dışarıdan eklenen görev')

    // görev metnine tıklama notu açar ve o satıra kaydırır
    await win.getByTestId('tasks-group-undated').getByTestId('task-text').click()
    await expect(win.getByTestId('page-title')).toHaveValue('Fizik')
    await expect(win.locator(".ProseMirror ul[data-type='taskList'] li", { hasText: 'Sayfa sonu sorusu' })).toBeInViewport()

    // komut paletinden "Görevler" yeniden açılır
    await win.keyboard.press('ControlOrMeta+p')
    await win.getByTestId('command-input').fill('Görevler')
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('tasks-page')).toBeVisible()

    // güvenli yazım: satır diskte değiştiyse üzerine yazmaz, listeyi yeniler ve bildirim gösterir
    const projeCurrent = readFileSync(join(vault, 'Proje.md'), 'utf8')
    const projeEdited = projeCurrent.replace('Sunum taslağı', 'Güncellenmiş sunum planı')
    writeFileSync(join(vault, 'Proje.md'), projeEdited)
    // izleyici olayı henüz ulaşmadan eski satırın kutusuna tıkla
    await win
      .getByTestId('task-row')
      .filter({ hasText: 'Sunum taslağı' })
      .getByTestId('task-checkbox')
      .click()
    await expect(win.getByTestId('toast')).toContainText('Görev satırı değiştiği için liste yenilendi')
    await expect(win.getByTestId('tasks-group-upcoming')).toContainText('Güncellenmiş sunum planı')
    expect(readFileSync(join(vault, 'Proje.md'), 'utf8')).toContain('- [ ] Güncellenmiş sunum planı')
  } finally {
    await app.close()
  }
})
