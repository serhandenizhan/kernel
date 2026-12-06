import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('![[Not]] gömmesi içeriği salt okunur kartta gösterir; bölüm, kısaltma, canlı yenileme ve döngü koruması çalışır', async () => {
  const vault = tmpVault()
  const long = Array.from({ length: 40 }, (_, i) => `uzun satır ${i}`).join('\n\n')
  writeFileSync(join(vault, 'Kaynak.md'), `# Giriş\n\ngiriş metni\n\n## Kapsam\n\nkapsam metni\n\n## Sonuç\n\nson metni\n`)
  writeFileSync(join(vault, 'Uzun.md'), `${long}\n`)
  writeFileSync(join(vault, 'Döngü.md'), 'döngü sayfası\n\n![[Ana]]\n')
  writeFileSync(join(vault, 'Ana.md'), 'üst\n\n![[Kaynak]]\n\n![[Kaynak#Kapsam]]\n\n![[Uzun]]\n\n![[Döngü]]\n\n![[Olmayan]]\n\nalt\n')
  const { app, win } = await launch(vault)
  await win.getByTestId('tree-row').filter({ hasText: 'Ana' }).first().click()

  const embeds = win.getByTestId('page-embed')
  await expect(embeds).toHaveCount(5)
  const full = embeds.nth(0)
  const section = embeds.nth(1)
  await expect(full).toContainText('giriş metni')
  await expect(full).toContainText('son metni')
  // bölüm gömmesi yalnızca o başlığı gösterir
  await expect(section).toContainText('kapsam metni')
  await expect(section).not.toContainText('giriş metni')
  await expect(section).not.toContainText('son metni')

  // uzun not kısaltılır, düğmeyle açılır
  const longEmbed = embeds.nth(2)
  await expect(longEmbed.getByTestId('page-embed-toggle')).toBeVisible()
  const body = longEmbed.locator('.page-embed-body')
  await expect(body).toHaveClass(/clipped/)
  expect((await body.boundingBox())!.height).toBeLessThanOrEqual(401)
  await longEmbed.getByTestId('page-embed-toggle').click()
  await expect(body).toHaveClass(/expanded/)
  expect((await body.boundingBox())!.height).toBeGreaterThan(401)

  // döngü: Döngü notunun içindeki ![[Ana]] yalnızca link olarak çizilir
  await expect(embeds.nth(3).getByTestId('page-embed-nested')).toHaveCount(1)
  // olmayan not
  await expect(embeds.nth(4)).toHaveClass(/missing/)

  // gömülen not dışarıda değişince kart yenilenir
  // Kernel'in eklediği kimlik frontmatter'ı korunur (başka araçlar da korur)
  const src = join(vault, 'Kaynak.md')
  writeFileSync(src, readFileSync(src, 'utf8').replace('giriş metni', 'yeni giriş'))
  await expect(full).toContainText('yeni giriş')

  // başlık notu açar; Ana dosyası değişmeden kalır
  await full.getByTestId('page-embed-open').click()
  await expect(win.getByTestId('page-title')).toHaveValue('Kaynak')
  expect(readFileSync(join(vault, 'Ana.md'), 'utf8')).toContain('![[Kaynak#Kapsam]]')
  await app.close()
})

test('Ana sayfa düzenlenince gömme satırları dosyada aynen korunur', async () => {
  const vault = tmpVault()
  writeFileSync(join(vault, 'Kaynak.md'), 'kaynak\n')
  writeFileSync(join(vault, 'Ana.md'), 'üst\n\n![[Kaynak]]\n\nalt\n')
  const { app, win } = await launch(vault)
  await win.getByTestId('tree-row').filter({ hasText: 'Ana' }).click()
  await expect(win.getByTestId('page-embed')).toContainText('kaynak')
  await win.getByText('alt', { exact: true }).click()
  await win.keyboard.press('End')
  await win.keyboard.type(' yazı')
  await expect.poll(() => readFileSync(join(vault, 'Ana.md'), 'utf8'), { timeout: 5000 }).toContain('alt yazı')
  // Kernel kimlik frontmatter'ı ekler; gövde aynen kalmalı
  expect(readFileSync(join(vault, 'Ana.md'), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '')).toBe('üst\n\n![[Kaynak]]\n\nalt yazı\n')
  await app.close()
})
