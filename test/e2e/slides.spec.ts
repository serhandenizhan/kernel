import { test, expect } from '@playwright/test'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('sunum: 3 slayt, tuşlarla gezinme, sayaç ve Esc ile çıkış', async () => {
  const vault = tmpVault()
  writeFileSync(join(vault, 'Ders.md'), '# Birinci\n\nilk metin\n\n---\n\n# İkinci\n\nNote: gizli not\n\n---\n\n# Üçüncü\n\nson metin\n')
  const { app, win } = await launch(vault)
  await win.getByTestId('tree-row').filter({ hasText: 'Ders' }).click()
  await win.locator('.ProseMirror').first().waitFor()

  await win.keyboard.press('ControlOrMeta+Alt+P')
  const counter = win.getByTestId('slide-counter')
  await expect(win.getByTestId('slideshow')).toBeVisible()
  await expect(counter).toHaveText('1 / 3')
  await expect(win.locator('.slide-content')).toContainText('Birinci')

  await win.keyboard.press('ArrowRight')
  await expect(counter).toHaveText('2 / 3')
  await expect(win.locator('.slide-content')).toContainText('İkinci')
  await expect(win.locator('.slide-content')).not.toContainText('gizli not')

  await win.keyboard.press('End')
  await expect(counter).toHaveText('3 / 3')
  await win.keyboard.press('ArrowLeft')
  await expect(counter).toHaveText('2 / 3')
  await win.keyboard.press('Home')
  await expect(counter).toHaveText('1 / 3')

  // sağ yarıya tıklama ilerletir
  const box = (await win.getByTestId('slideshow').boundingBox())!
  await win.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.5)
  await expect(counter).toHaveText('2 / 3')

  await win.keyboard.press('Escape')
  await expect(win.getByTestId('slideshow')).toHaveCount(0)
  await app.close()
})

test('sunum: sayfa düğmesi, konuşmacı notu, taşan slaytta kaydırma, grafik ve formül, PDF', async () => {
  const vault = tmpVault()
  const long = Array.from({ length: 40 }, (_, i) => `satır ${i}`).join('\n\n')
  const chart = '```chart\n{"type":"bar","labels":["a","b"],"series":[{"name":"s","data":[1,2]}]}\n```'
  writeFileSync(join(vault, 'Ders.md'), `$$\nx^2\n$$\n\n${chart}\n\nNote: gizli not\n\n---\n\n${long}\n`)
  const out = tmpVault()
  const { app, win } = await launch(vault, { KERNEL_TEST_PDF_DIR: out })
  await win.getByTestId('tree-row').filter({ hasText: 'Ders' }).click()
  await win.getByTestId('start-slides').click()
  await expect(win.locator('.slide-content .katex')).toBeVisible()
  await expect(win.locator('.slide-content svg [class*="kc-"]').first()).toBeAttached()
  await win.keyboard.press('n')
  await expect(win.getByTestId('slide-notes')).toHaveText('gizli not')
  await win.keyboard.press('ArrowRight')
  await win.keyboard.press('ArrowDown')
  await expect.poll(() => win.getByTestId('slide-stage').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await win.getByTestId('slide-pdf').click()
  await expect.poll(() => existsSync(join(out, 'Ders.pdf')), { timeout: 20000 }).toBe(true)
  await app.close()
})

test('sunum: F tam ekranı açıp kapatır, Mermaid diyagramı çizilir', async () => {
  const vault = tmpVault()
  writeFileSync(join(vault, 'Ders.md'), '```mermaid\ngraph TD\n  A[Başla] --> B[Bitir]\n```\n')
  const { app, win } = await launch(vault)
  await win.getByTestId('tree-row').filter({ hasText: 'Ders' }).click()
  await win.getByTestId('start-slides').click()
  await expect(win.locator('.slide-content svg').filter({ hasText: 'Başla' })).toBeVisible({ timeout: 15000 })
  const isFull = () => win.evaluate(() => !!document.fullscreenElement)
  await win.keyboard.press('f')
  await expect.poll(isFull).toBe(true)
  await win.waitForTimeout(2000) // macOS tam ekran geçişi sürerken çıkış isteği yok sayılır
  await win.keyboard.press('f')
  await expect.poll(isFull).toBe(false)
  await win.keyboard.press('f')
  await expect.poll(isFull).toBe(true)
  await win.waitForTimeout(2000) // macOS tam ekran geçişi sürerken çıkış isteği yok sayılır
  await win.keyboard.press('Escape')
  await expect(win.getByTestId('slideshow')).toHaveCount(0)
  await expect.poll(isFull).toBe(false)
  await app.close()
})
