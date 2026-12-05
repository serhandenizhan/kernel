import { test, expect } from '@playwright/test'
import { writeFileSync } from 'node:fs'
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
