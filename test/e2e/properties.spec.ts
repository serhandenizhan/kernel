import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('özellik paneli frontmatter alanlarını gösterir, düzenler, ekler ve siler; YAML biçimi korunur', async () => {
  const vault = tmpVault()
  const file = join(vault, 'Kişi.md')
  writeFileSync(file, '---\n# kişi notu\ndurum: taslak\naktif: false\nfacts:\n  rol:\n---\ngövde metni\n')
  writeFileSync(join(vault, 'Boş.md'), 'özelliksiz\n')
  const read = () => readFileSync(file, 'utf8')
  const { app, win } = await launch(vault)

  // özelliği olmayan sayfada panel görünmez
  await win.getByTestId('tree-row').filter({ hasText: 'Boş' }).click()
  await expect(win.getByTestId('properties')).toHaveCount(0)

  await win.getByTestId('tree-row').filter({ hasText: 'Kişi' }).click()
  const row = (k: string) => win.locator(`[data-testid="property-row"][data-key="${k}"]`)
  await expect(win.getByTestId('property-row')).toHaveCount(3)
  await expect(row('facts').getByTestId('property-complex')).toHaveText('rol: —')

  // metin düzenleme
  const durum = row('durum').getByTestId('property-input')
  await durum.fill('bitti')
  await durum.press('Enter')
  await expect.poll(read).toContain('durum: bitti')

  // onay kutusu
  await row('aktif').getByTestId('property-input').check()
  await expect.poll(read).toContain('aktif: true')

  // ayrılmış ad reddedilir, yeni liste özelliği eklenir
  await win.getByTestId('property-add').click()
  await win.getByTestId('property-new-key').fill('id')
  await win.getByTestId('property-new-add').click()
  await expect(win.getByTestId('property-error')).toBeVisible()
  await win.getByTestId('property-new-key').fill('aliases')
  await win.getByTestId('property-new-kind').selectOption('list')
  await win.getByTestId('property-new-add').click()
  const aliases = row('aliases').getByTestId('property-input')
  await aliases.fill('ahmet, a. yılmaz')
  await aliases.press('Enter')
  await expect.poll(read).toContain('aliases:\n  - ahmet\n  - a. yılmaz')

  // silme
  await row('durum').hover()
  await row('durum').getByTestId('property-remove').click()
  await expect.poll(read).not.toContain('durum')

  // yorum, iç içe alan ve gövde bozulmadı; gövde düzenlemesi özellikleri ezmez
  const text = read()
  expect(text).toContain('# kişi notu')
  expect(text).toContain('facts:\n  rol:\n')
  await win.getByText('gövde metni').click()
  await win.keyboard.press('End')
  await win.keyboard.type(' ek')
  await expect.poll(read, { timeout: 5000 }).toContain('gövde metni ek')
  expect(read()).toContain('aktif: true')
  expect(read()).toContain('  - ahmet')
  await app.close()
})
