import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault, keyText } from './helpers/app'

test('pano kartı Alt+←/→ ile sütun değiştirir; tuval kartı ok tuşlarıyla kayar', async () => {
  const vault = tmpVault()
  mkdirSync(join(vault, 'Görev'), { recursive: true })
  const dosya = (n: string) => join(vault, 'Görev', `${n}.md`)
  for (const [n, d] of [['A', 'Yapılacak'], ['B', 'Devam'], ['D', 'Devam'], ['C', 'Bitti']] as const) writeFileSync(dosya(n), `---\ndurum: ${d}\n---\ngövde\n`)
  const view = JSON.stringify({ source: { folder: 'Görev' }, layout: 'board', groupBy: 'durum' })
  writeFileSync(join(vault, 'Takip.md'), `# Takip\n\n\`\`\`kernel-view\n${view}\n\`\`\`\n`)
  writeFileSync(join(vault, 'Tuval.canvas'), JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: 'kart', x: 0, y: 0, width: 200, height: 100 }], edges: [] }))
  const { app, win } = await launch(vault)

  await win.getByTestId('tree-row').filter({ hasText: 'Takip' }).click()
  await win.getByTestId('db-tab-board').click()
  const card = win.getByTestId('db-board-card').filter({ hasText: 'B' })
  await card.focus()
  const durum = () => readFileSync(dosya('B'), 'utf8').match(/durum: (.+)/)![1]
  await win.keyboard.press('Alt+ArrowRight')
  await expect.poll(durum).not.toBe('Devam')
  const sag = durum()
  await win.getByTestId('db-board-card').filter({ hasText: 'B' }).focus()
  await win.keyboard.press('Alt+ArrowLeft')
  await expect.poll(durum).toBe('Devam')
  expect(sag).not.toBe('Devam')

  await win.getByTestId('tree-row').filter({ hasText: 'Tuval' }).click()
  await win.getByTestId('canvas-node-text').click()
  await win.keyboard.press('ArrowRight')
  await win.keyboard.press('Shift+ArrowDown')
  await expect(win.getByTestId('canvas-save-status')).toHaveText('Kaydedildi')
  await expect.poll(() => JSON.parse(readFileSync(join(vault, 'Tuval.canvas'), 'utf8')).nodes[0].x).toBe(10)
  expect(JSON.parse(readFileSync(join(vault, 'Tuval.canvas'), 'utf8')).nodes[0].y).toBe(50)
  await app.close()
})

test('sunum kısayol ipucu görünür; rehberde yeni bölümler ve sunum kısayolu var; Kasaya sor yeniden denetlenir', async () => {
  const vault = tmpVault()
  writeFileSync(join(vault, 'Ders.md'), '# Bir\n\n---\n\n# İki\n')
  const { app, win } = await launch(vault)
  await win.getByTestId('tree-row').filter({ hasText: 'Ders' }).click()
  await win.getByTestId('start-slides').click()
  await expect(win.getByTestId('slide-hint')).toBeVisible()
  await win.keyboard.press('Escape')

  await win.keyboard.press('ControlOrMeta+/')
  for (const k of ['embed', 'tasks', 'canvas', 'dbview', 'ask', 'slides']) await expect(win.getByTestId(`guide-${k}`)).toBeVisible()
  await win.getByTestId('shortcut-search').fill('sunum')
  await expect(win.getByTestId('shortcut-row').first()).toContainText(keyText('⌘⌥P'))
  await win.keyboard.press('Escape')

  await win.keyboard.press('ControlOrMeta+Shift+A')
  await expect(win.getByTestId('ai-recheck')).toBeVisible()
  await win.getByTestId('ai-recheck').click()
  await expect(win.getByTestId('ai-no-key')).toBeVisible()
  await app.close()
})
