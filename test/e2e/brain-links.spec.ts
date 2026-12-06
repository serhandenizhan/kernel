import { test, expect } from '@playwright/test'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('alias ve başlığa link sayfayı açar; gömme geri bağlantı sayılır; günlük not komutu sayfayı oluşturur', async () => {
  const vault = tmpVault()
  const filler = Array.from({ length: 60 }, (_, i) => `satır ${i}`).join('\n\n')
  writeFileSync(join(vault, 'Bitirme Projesi.md'), `---\naliases: [capstone]\n---\n# Giriş\n\n${filler}\n\n## Kapsam\n\nkapsam metni\n`)
  writeFileSync(join(vault, 'Ana.md'), 'bkz. [[capstone]] ve [[Bitirme Projesi#Kapsam|kapsam]]\n\n![[Gömülen]]\n')
  writeFileSync(join(vault, 'Gömülen.md'), 'gömülen sayfa\n')
  const { app, win } = await launch(vault)

  // alias ile yazılan link çözülür (soluk değil) ve sayfayı açar
  await win.getByTestId('tree-row').filter({ hasText: 'Ana' }).click()
  await expect(win.locator('.wiki-link').first()).not.toHaveClass(/missing/)
  await win.locator('.wiki-link').first().click()
  await expect(win.getByTestId('page-title')).toHaveValue('Bitirme Projesi')
  expect(existsSync(join(vault, 'capstone.md'))).toBe(false)

  // başlığa link sayfayı açar ve başlığı görünür alana kaydırır
  await win.getByTestId('tree-row').filter({ hasText: 'Ana' }).click()
  await win.locator('.wiki-link').filter({ hasText: 'kapsam' }).click()
  await expect(win.getByTestId('page-title')).toHaveValue('Bitirme Projesi')
  await expect(win.locator('.ProseMirror h2', { hasText: 'Kapsam' })).toBeInViewport()

  // ![[Gömülen]] gömmesi geri bağlantı olarak görünür
  await win.getByTestId('tree-row').filter({ hasText: 'Gömülen' }).click()
  await expect(win.getByTestId('backlink')).toHaveCount(1)
  await expect(win.getByTestId('backlink')).toContainText('Ana')

  // günlük not: komut paletinden açılır, Günlük/YYYY-AA-GG oluşur
  await win.keyboard.press('ControlOrMeta+p')
  await win.getByTestId('command-input').fill('günlük')
  await win.keyboard.press('Enter')
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  await expect(win.getByTestId('page-title')).toHaveValue(today)
  await expect.poll(() => existsSync(join(vault, 'Günlük', `${today}.md`))).toBe(true)
  // ikinci çağrı yeni sayfa açmaz, aynısını açar
  await win.keyboard.press('ControlOrMeta+p')
  await win.getByTestId('command-input').fill('günlük')
  await win.keyboard.press('Enter')
  await expect(win.getByTestId('page-title')).toHaveValue(today)
  expect(readdirSync(join(vault, 'Günlük')).filter((f) => f.endsWith('.md'))).toHaveLength(1)
  await app.close()
})
