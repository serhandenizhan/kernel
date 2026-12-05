import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('veritabanı görünümü: tablo düzenleme, pano sürükle-bırak, takvim ve "/" menüsü', async () => {
  const vault = tmpVault()
  const folder = join(vault, 'Görevler')
  mkdirSync(folder, { recursive: true })

  const f1 = join(folder, 'Görev 1.md')
  const f2 = join(folder, 'Görev 2.md')
  const f3 = join(folder, 'Görev 3.md')

  const now = new Date()
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

  writeFileSync(f1, `---\n# özel yorum\ndurum: Yapılacak\ntarih: ${ym}-05\n---\ngörev 1 gövdesi\n`)
  writeFileSync(f2, `---\ndurum: Devam\ntarih: ${ym}-10\n---\ngörev 2 gövdesi\n`)
  writeFileSync(f3, `---\ndurum: Bitti\ntarih: ${ym}-15\n---\ngörev 3 gövdesi\n`)

  const viewConfig = JSON.stringify(
    {
      source: { folder: 'Görevler' },
      layout: 'table',
      columns: ['durum', 'tarih'],
      groupBy: 'durum',
      dateField: 'tarih'
    },
    null,
    2
  )
  writeFileSync(join(vault, 'Takip.md'), `# Takip\n\n\`\`\`kernel-view\n${viewConfig}\n\`\`\`\n`)

  const { app, win } = await launch(vault)

  // Tablo 3 sentetik notu gösterir
  await win.getByTestId('tree-row').filter({ hasText: 'Takip' }).click()
  const table = win.getByTestId('db-table')
  await expect(table).toBeVisible()
  await expect(table.getByTestId('db-row')).toHaveCount(3)

  // Hücre düzenle -> dosyaya yerinde yazılır (yorum ve gövde korunur)
  const g1Row = table.getByTestId('db-row').filter({ hasText: 'Görev 1' })
  await g1Row.locator('[data-testid="db-cell"][data-col="durum"]').click()
  const input = g1Row.getByTestId('db-cell-input')
  await input.fill('Devam')
  await input.press('Enter')

  await expect.poll(() => readFileSync(f1, 'utf8')).toContain('durum: Devam')
  expect(readFileSync(f1, 'utf8')).toContain('# özel yorum')
  expect(readFileSync(f1, 'utf8')).toContain('görev 1 gövdesi')

  // Pano görünümüne geç ve kartı başka sütuna sürükle
  await win.getByTestId('db-tab-board').click()
  const board = win.getByTestId('db-board')
  await expect(board).toBeVisible()
  const card = board.getByTestId('db-board-card').filter({ hasText: 'Görev 1' })
  const targetCol = board.locator('[data-testid="db-board-col"][data-group="Bitti"]')
  await card.dragTo(targetCol)

  await expect.poll(() => readFileSync(f1, 'utf8')).toContain('durum: Bitti')

  // Takvim görünümüne geç ve bir güne tıklayıp o tarihle not oluştur
  await win.getByTestId('db-tab-calendar').click()
  const cal = win.getByTestId('db-calendar')
  await expect(cal).toBeVisible()
  const dayCell = cal.locator(`[data-testid="db-cal-cell"][data-date="${ym}-20"]`)
  await dayCell.hover()
  await dayCell.getByTestId('db-cal-add').click()
  await expect(dayCell).toContainText('Yeni not')

  // "/" menüsünden "Veritabanı görünümü" ekle
  const editor = win.locator('.ProseMirror')
  await editor.click()
  await win.keyboard.press('Meta+End')
  await win.keyboard.press('Enter')
  await win.keyboard.type('/Veritabanı')
  await win.getByText('Veritabanı görünümü').click()
  await expect(win.getByTestId('db-view-block')).toHaveCount(2)

  // Bozuk kernel-view bloğu kod olarak kalır ve uyarı gösterir
  writeFileSync(join(vault, 'Bozuk.md'), '# Bozuk\n\n```kernel-view\n{ bozuk: [\n```\n')
  await win.getByTestId('tree-row').filter({ hasText: 'Bozuk' }).click()
  await expect(win.getByTestId('db-view-invalid')).toBeVisible()

  await app.close()
})
