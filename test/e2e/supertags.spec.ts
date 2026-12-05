import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('süper etiket: #kişi için 2 alan tanımlanır, notta yer tutucu görünür, doldurulunca frontmatter yazılır ve etiket tablosunda çıkar', async () => {
  const vault = tmpVault()
  const personFile = join(vault, 'Deniz.md')
  writeFileSync(personFile, 'Ürün ekibinde #kişi\n')
  writeFileSync(join(vault, 'Diğer.md'), 'Normal not\n')
  const readPerson = () => readFileSync(personFile, 'utf8')

  const { app, win } = await launch(vault)

  // kenar çubuğundan #kişi etiket sayfasını aç ve "Tür alanları" ile 2 alan tanımla
  await win.getByTestId('tags-toggle').click()
  await win.getByTestId('tag-row').filter({ hasText: 'kişi' }).click()
  await expect(win.getByTestId('tag-page')).toContainText('#kişi')

  await win.getByTestId('type-fields-toggle').click()
  await win.getByTestId('type-field-key').fill('rol')
  await win.getByTestId('type-field-add').click()
  await expect(win.getByTestId('type-field-row')).toHaveCount(1)

  await win.getByTestId('type-field-key').fill('şirket')
  await win.getByTestId('type-field-add').click()
  await expect(win.getByTestId('type-field-row')).toHaveCount(2)

  // .kernel/types.json diske yazıldı
  const schemaJson = JSON.parse(readFileSync(join(vault, '.kernel', 'types.json'), 'utf8'))
  expect(schemaJson.kişi.fields).toEqual([
    { key: 'rol', kind: 'text' },
    { key: 'şirket', kind: 'text' }
  ])

  // tablo henüz boş değerlerle görünüyor; Deniz notunu aç
  await expect(win.getByTestId('tag-type-table')).toBeVisible()
  await win.getByTestId('tag-page-row').filter({ hasText: 'Deniz' }).click()

  // başlıkta tür yongası ve özellik panelinde 2 boş yer tutucu satırı görünür
  await expect(win.getByTestId('type-chip')).toHaveText('#kişi')
  const placeholder = (k: string) => win.locator(`[data-testid="property-placeholder"][data-key="${k}"]`)
  await expect(placeholder('rol')).toBeVisible()
  await expect(placeholder('şirket')).toBeVisible()

  // yer tutucular doldurulmadan frontmatter'a yazılmaz
  expect(readPerson()).not.toContain('rol:')
  expect(readPerson()).not.toContain('şirket:')

  // bir alanı doldur → frontmatter'a yazılır, diğeri yer tutucu olarak kalır
  const rolInput = placeholder('rol').getByTestId('property-input')
  await rolInput.fill('Tasarımcı')
  await rolInput.press('Enter')

  await expect.poll(readPerson).toContain('rol: Tasarımcı')
  expect(readPerson()).not.toContain('şirket:')
  await expect(win.locator('[data-testid="property-row"][data-key="rol"]')).toBeVisible()
  await expect(placeholder('şirket')).toBeVisible()

  // tür yongasına tıklayınca etiket sayfası tablosu dolu değeri gösterir
  await win.getByTestId('type-chip').click()
  const denizRow = win.getByTestId('tag-page-row').filter({ hasText: 'Deniz' })
  await expect(denizRow.locator('td[data-field="rol"]')).toHaveText('Tasarımcı')
  await expect(denizRow.locator('td[data-field="şirket"]')).toHaveText('—')

  await app.close()
})
