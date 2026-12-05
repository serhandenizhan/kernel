import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('tuval oluşturma, metin ve not kartı ekleme, bağlama ve yeniden yükleme', async () => {
  const vault = tmpVault()
  writeFileSync(join(vault, 'Bilgi.md'), '# Başlık\n\nÖrnek not içeriği\n')

  const { app, win } = await launch(vault)

  // Yeni menüsünden tuval oluştur
  await win.getByTestId('new-menu').click()
  await win.getByText('Yeni tuval').click()

  await expect(win.getByTestId('canvas-view')).toBeVisible()
  await expect(win.getByTestId('tree-row').filter({ hasText: 'Adsız Tuval' })).toBeVisible()

  // Boş alana çift tıklayarak metin kartı ekle ve düzenle
  const stage = win.getByTestId('canvas-stage')
  const stageBox = (await stage.boundingBox())!
  await win.mouse.dblclick(stageBox.x + 180, stageBox.y + 220)
  const textInput = win.getByTestId('canvas-text-input')
  await expect(textInput).toBeVisible()
  await textInput.fill('Merhaba Tuval')
  await textInput.press('Escape')
  await expect(win.getByTestId('canvas-node-text')).toContainText('Merhaba Tuval')

  // Seçici ile not kartı ekle
  await win.getByTestId('canvas-add-note').click()
  await win.getByTestId('canvas-note-option').filter({ hasText: 'Bilgi' }).click()
  const fileCard = win.getByTestId('canvas-node-file')
  await expect(fileCard).toBeVisible()
  await expect(fileCard).toContainText('Örnek not içeriği')

  // Not kartını sağa taşı (metin kartıyla çakışmasın)
  const fileBox = (await fileCard.boundingBox())!
  await win.mouse.move(fileBox.x + 40, fileBox.y + 16)
  await win.mouse.down()
  await win.mouse.move(fileBox.x + 280, fileBox.y + 16, { steps: 5 })
  await win.mouse.up()

  // Metin kartının sağ tutamacından not kartının sol tutamacına bağla
  const textCard = win.getByTestId('canvas-node-text')
  await textCard.hover()
  const fromHandle = (await textCard.getByTestId('canvas-handle-right').boundingBox())!
  const toBox = (await fileCard.boundingBox())!
  await win.mouse.move(fromHandle.x + fromHandle.width / 2, fromHandle.y + fromHandle.height / 2)
  await win.mouse.down()
  await win.mouse.move(toBox.x + 10, toBox.y + toBox.height / 2, { steps: 8 })
  await win.mouse.up()

  await expect(win.getByTestId('canvas-edge')).toHaveCount(1)

  // Otomatik kaydın tamamlanmasını bekle
  await expect(win.getByTestId('canvas-save-status')).toHaveText('Kaydedildi')
  await app.close()

  // Diskteki JSON Canvas dosyasını doğrula
  const raw = readFileSync(join(vault, 'Adsız Tuval.canvas'), 'utf8')
  const json = JSON.parse(raw)
  expect(json.nodes).toHaveLength(2)
  expect(json.edges).toHaveLength(1)
  const textNode = json.nodes.find((n: { type: string }) => n.type === 'text')
  const fileNode = json.nodes.find((n: { type: string }) => n.type === 'file')
  expect(textNode.text).toBe('Merhaba Tuval')
  expect(fileNode.file).toBe('Bilgi.md')
  expect(json.edges[0]).toMatchObject({ fromNode: textNode.id, toNode: fileNode.id, toEnd: 'arrow' })

  // Uygulamayı yeniden aç ve tuvalin aynı şekilde çizildiğini doğrula
  const { app: app2, win: win2 } = await launch(vault)
  await win2.getByTestId('tree-row').filter({ hasText: 'Adsız Tuval' }).click()
  await expect(win2.getByTestId('canvas-view')).toBeVisible()
  await expect(win2.getByTestId('canvas-node-text')).toContainText('Merhaba Tuval')
  await expect(win2.getByTestId('canvas-node-file')).toContainText('Örnek not içeriği')
  await expect(win2.getByTestId('canvas-edge')).toHaveCount(1)
  await app2.close()
})
