import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('[[Not#^ seçicisi blok önerir ve kimliği olmayan bloğa kimlik ekler', async () => {
  const vault = tmpVault()
  writeFileSync(join(vault, 'Hedef.md'), 'ilk paragraf\n\naranan paragraf\n')
  writeFileSync(join(vault, 'Kaynak.md'), 'yaz\n')
  const { app, win } = await launch(vault)
  await win.getByTestId('tree-row').filter({ hasText: 'Kaynak' }).click()
  await win.getByText('yaz', { exact: true }).click()
  await win.keyboard.press('End')
  await win.keyboard.type(' [[Hedef#^aranan')
  await expect(win.getByTestId('wiki-item')).toHaveCount(1)
  await win.keyboard.press('Enter')
  await expect.poll(() => readFileSync(join(vault, 'Hedef.md'), 'utf8')).toMatch(/aranan paragraf \^[a-z0-9]{6}/)
  await expect.poll(() => readFileSync(join(vault, 'Kaynak.md'), 'utf8'), { timeout: 5000 }).toMatch(/\[\[Hedef#\^[a-z0-9]{6}\]\]/)
  await app.close()
})

test('tür şeması dışarıdan değişince yenilenir; tuval metin kartı Markdown çizer ve yeniden adlandırma yolu izler', async () => {
  const vault = tmpVault()
  writeFileSync(join(vault, 'Kişi.md'), 'bir #kişi notu\n')
  writeFileSync(
    join(vault, 'Pano.canvas'),
    JSON.stringify({ nodes: [{ id: 't', type: 'text', text: '**kalın** metin', x: 0, y: 0, width: 220, height: 120 }, { id: 'f', type: 'file', file: 'Kişi.md', x: 260, y: 0, width: 220, height: 120 }], edges: [] })
  )
  const { app, win } = await launch(vault)
  await win.getByTestId('tree-row').filter({ hasText: 'Pano' }).click()
  await expect(win.getByTestId('canvas-text-body').locator('strong')).toHaveText('kalın')

  await win.getByTestId('tree-row').filter({ hasText: 'Kişi' }).click()
  await expect(win.getByTestId('page-title')).toHaveValue('Kişi')
  mkdirSync(join(vault, '.kernel'), { recursive: true })
  writeFileSync(join(vault, '.kernel', 'types.json'), JSON.stringify({ kişi: { fields: [{ key: 'meslek', kind: 'text' }] } }))
  await expect(win.locator('[data-key="meslek"]')).toBeVisible({ timeout: 8000 })

  await win.getByTestId('page-title').fill('İnsan')
  await win.getByTestId('page-title').press('Enter')
  await expect.poll(() => readFileSync(join(vault, 'Pano.canvas'), 'utf8'), { timeout: 8000 }).toContain('İnsan.md')
  await app.close()
})
