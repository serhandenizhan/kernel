import { test, expect } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, newLineAtEnd, tmpVault } from './helpers/app'

test('sorgu bloğu etiket ve özelliklere göre doğru satırları sıralar, not değişince canlı güncellenir', async () => {
  const vault = tmpVault()

  writeFileSync(
    join(vault, 'Proje A.md'),
    '---\ndurum: aktif\ntarih: 2026-02-01\ntags:\n  - proje\n---\nİlk proje notu.\n'
  )
  writeFileSync(
    join(vault, 'Proje B.md'),
    '---\ndurum: aktif\ntarih: 2026-04-15\ntags:\n  - proje\n---\nİkinci proje notu.\n'
  )
  const projeCPath = join(vault, 'Proje C.md')
  writeFileSync(
    projeCPath,
    '---\ndurum: beklemede\ntarih: 2026-05-01\ntags:\n  - proje\n---\nÜçüncü proje notu.\n'
  )
  writeFileSync(
    join(vault, 'Pano.md'),
    [
      '```query',
      'TABLE durum, tarih',
      'FROM #proje',
      'WHERE durum = "aktif"',
      'SORT tarih DESC',
      '```',
      '',
      '```dataview',
      'LIST',
      'FROM #proje',
      'SORT tarih ASC',
      '```',
      '',
      '```dataviewjs',
      'dv.list(dv.pages())',
      '```',
      '',
      '```query',
      'LIST',
      'LIMIT abc',
      '```',
      ''
    ].join('\n')
  )

  const { app, win } = await launch(vault)
  try {
    await win.getByTestId('tree-row').filter({ hasText: 'Pano' }).click()

    // 1) TABLE sorgusu: yalnızca aktif olanlar, tarih DESC sırasıyla (Proje B, sonra Proje A)
    const table = win.getByTestId('query-table')
    await expect(table).toBeVisible()
    const tableRows = table.getByTestId('query-row')
    await expect(tableRows).toHaveCount(2)
    await expect(tableRows.nth(0)).toContainText('Proje B')
    await expect(tableRows.nth(0)).toContainText('2026-04-15')
    await expect(tableRows.nth(1)).toContainText('Proje A')
    await expect(tableRows.nth(1)).toContainText('2026-02-01')

    // 2) Dataview alt kümesi: LIST FROM #proje SORT tarih ASC → Proje A, Proje B, Proje C
    const list = win.getByTestId('query-list')
    await expect(list).toBeVisible()
    const listRows = list.getByTestId('query-row')
    await expect(listRows).toHaveCount(3)
    await expect(listRows.nth(0)).toContainText('Proje A')
    await expect(listRows.nth(1)).toContainText('Proje B')
    await expect(listRows.nth(2)).toContainText('Proje C')

    // 3) Desteklenmeyen DataviewJS uyarısı + kod görünür
    await expect(win.getByTestId('query-unsupported')).toContainText('desteklenmiyor')

    // 4) Sözdizimi hatası kodun altında görünür
    await expect(win.getByTestId('query-error')).toBeVisible()

    // 5) Not özelliği değiştirilince (Proje C: beklemede → aktif) sorgu sonucu güncellenir ve Proje C en üste gelir
    await win.getByTestId('tree-row').filter({ hasText: 'Proje C' }).click()
    const durumInput = win.locator('[data-testid="property-row"][data-key="durum"]').getByTestId('property-input')
    await durumInput.fill('aktif')
    await durumInput.press('Enter')

    await win.getByTestId('tree-row').filter({ hasText: 'Pano' }).click()
    await expect(tableRows).toHaveCount(3, { timeout: 5000 })
    await expect(tableRows.nth(0)).toContainText('Proje C')
    await expect(tableRows.nth(1)).toContainText('Proje B')
    await expect(tableRows.nth(2)).toContainText('Proje A')

    // 6) "/" menüsünden "Sorgu" eklenebilir
    await newLineAtEnd(win)
    await win.keyboard.type('/sorgu')
    await expect(win.getByTestId('slash-menu')).toBeVisible()
    await win.keyboard.press('Enter')
    await expect(win.getByTestId('query-done')).toBeVisible()

    // 7) Sonuç satırına tıklayınca ilgili not açılır
    await tableRows.nth(0).getByRole('button', { name: 'Proje C' }).click()
    await expect(win.getByTestId('page-title')).toHaveValue('Proje C')
  } finally {
    await app.close()
  }
})
