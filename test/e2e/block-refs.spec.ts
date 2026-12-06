import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('blok bağlantısı kopyalama, başka nota yapıştırma, tıklayınca blok vurgusu, blok gömmesi ve gidiş-dönüş', async () => {
  const vault = tmpVault()
  const filler = Array.from({ length: 45 }, (_, i) => `dolgu satırı ${i}`).join('\n\n')
  writeFileSync(
    join(vault, 'Hedef.md'),
    `${filler}\n\nHedef paragraf metni\n\n- Liste öğesi ^lst1\n  - Alt madde\n\n> Alıntı satırı ^q1\n`
  )
  writeFileSync(
    join(vault, 'Kaynak.md'),
    'Bağlantı:\n\n![[Hedef#^lst1]]\n\n![[Hedef#^q1]]\n\n![[Hedef#^olmayan]]\n'
  )

  const { app, win } = await launch(vault)

  // sistem panosuna dokunmamak için clipboard.writeText yakalanır
  await win.evaluate(() => {
    const w = window as unknown as { __copied: string[] }
    w.__copied = []
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: async (text: string) => {
        w.__copied.push(text)
      }
    })
  })

  // 1. Hedef sayfasında bir paragrafın blok bağlantısını kopyala
  await win.getByTestId('tree-row').filter({ hasText: 'Hedef' }).first().click()
  await expect(win.getByTestId('page-title')).toHaveValue('Hedef')

  const targetPara = win.locator('.kernel-editor p', { hasText: 'Hedef paragraf metni' })
  await targetPara.scrollIntoViewIfNeeded()
  const box = (await targetPara.boundingBox())!
  await win.mouse.move(box.x + 20, box.y + box.height / 2)
  await expect(win.getByTestId('block-handle')).toBeVisible()
  await win.getByTestId('block-handle').click()

  await win.getByRole('menuitem', { name: 'Blok bağlantısını kopyala' }).click()

  await expect
    .poll(() => win.evaluate(() => (window as unknown as { __copied: string[] }).__copied.length))
    .toBe(1)
  const copied = await win.evaluate(() => (window as unknown as { __copied: string[] }).__copied[0]!)
  const match = /^\[\[Hedef#\^([a-z0-9]{6})\]\]$/.exec(copied)
  expect(match).not.toBeNull()
  const blockId = match![1]!

  // kimlik diske yazılmış olmalı
  await expect
    .poll(() => readFileSync(join(vault, 'Hedef.md'), 'utf8'), { timeout: 5000 })
    .toContain(`Hedef paragraf metni ^${blockId}`)

  // blok kimliği DOM'da sönük ek olarak görünür
  await expect(win.locator(`.kernel-editor [data-block-id="${blockId}"] .block-id`)).toHaveText(` ^${blockId}`)

  // aynı blokta tekrar kopyalamak yeni kimlik eklemez, mevcut kimliği döndürür
  await win.mouse.move(box.x + 20, box.y + box.height / 2)
  await win.getByTestId('block-handle').click()
  await win.getByRole('menuitem', { name: 'Blok bağlantısını kopyala' }).click()
  await expect
    .poll(() => win.evaluate(() => (window as unknown as { __copied: string[] }).__copied.length))
    .toBe(2)
  const copiedAgain = await win.evaluate(() => (window as unknown as { __copied: string[] }).__copied[1]!)
  expect(copiedAgain).toBe(copied)

  // 2. Kaynak sayfasında blok gömmelerini doğrula ve kopyalanan bağlantıyı yapıştır
  await win.getByTestId('tree-row').filter({ hasText: 'Kaynak' }).first().click()
  await expect(win.getByTestId('page-title')).toHaveValue('Kaynak')

  const embeds = win.getByTestId('page-embed')
  await expect(embeds).toHaveCount(3)

  // liste öğesi gömmesi yalnızca o maddeyi ve alt maddesini gösterir
  const listEmbed = embeds.nth(0)
  await expect(listEmbed).toContainText('Liste öğesi')
  await expect(listEmbed).toContainText('Alt madde')
  await expect(listEmbed).not.toContainText('Alıntı satırı')
  await expect(listEmbed).not.toContainText('Hedef paragraf metni')
  await expect(listEmbed.locator('.page-embed-body')).not.toContainText('^lst1')

  // alıntı gömmesi yalnızca alıntıyı gösterir
  const quoteEmbed = embeds.nth(1)
  await expect(quoteEmbed).toContainText('Alıntı satırı')
  await expect(quoteEmbed).not.toContainText('Liste öğesi')

  // olmayan blok uyarısı
  await expect(embeds.nth(2)).toContainText('^olmayan')

  // kopyalanan blok bağlantısını sentetik ClipboardEvent ile yapıştır
  await win.locator('.kernel-editor p', { hasText: 'Bağlantı:' }).click()
  await win.keyboard.press('End')
  await win.keyboard.type(' ')
  await win.evaluate((text) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', text)
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, copied)

  const link = win.locator(`.wiki-link[data-wiki="Hedef#^${blockId}"]`)
  await expect(link).toBeVisible()
  await expect(link).not.toHaveClass(/missing/)

  // Kaynak.md diske yazıldığında blok bağlantısı ve gömmeler aynen korunur
  await expect
    .poll(() => readFileSync(join(vault, 'Kaynak.md'), 'utf8'), { timeout: 5000 })
    .toContain(`[[Hedef#^${blockId}]]`)
  const kaynakDisk = readFileSync(join(vault, 'Kaynak.md'), 'utf8')
  expect(kaynakDisk).toContain('![[Hedef#^lst1]]')
  expect(kaynakDisk).toContain('![[Hedef#^q1]]')

  // 3. Blok bağlantısına tıkla → Hedef açılır, blok görünür alana kayar ve vurgulanır
  await link.click()
  await expect(win.getByTestId('page-title')).toHaveValue('Hedef')
  const flashed = win.locator(`.kernel-editor [data-block-id="${blockId}"]`)
  await expect(flashed).toBeInViewport()
  await expect(flashed).toHaveClass(/block-flash/)

  // Hedef.md gidiş-dönüşte tüm blok kimliklerini aynen korur
  const hedefDisk = readFileSync(join(vault, 'Hedef.md'), 'utf8')
  expect(hedefDisk).toContain(`Hedef paragraf metni ^${blockId}`)
  expect(hedefDisk).toContain('- Liste öğesi ^lst1\n  - Alt madde')
  expect(hedefDisk).toContain('> Alıntı satırı ^q1')

  await app.close()
})
