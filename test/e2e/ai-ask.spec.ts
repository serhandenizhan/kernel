import { test, expect } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

test('Kasaya sor: anahtar, yerel getirme, akış yanıtı, atıf tıklaması ve yük doğrulaması', async () => {
  const vault = tmpVault()
  writeFileSync(join(vault, 'Bayes Teoremi.md'), '# Koşullu Olasılık\nBayes kuralı sonsal olasılığı hesaplar.\n', 'utf8')
  writeFileSync(join(vault, 'Yemek Tarifleri.md'), '# Çorba\nGizli tarif: kırmızı mercimek ve kimyon.\n', 'utf8')

  const dir = mkdtempSync(join(tmpdir(), 'kernel-ai-test-'))
  const fixturePath = join(dir, 'stream.sse')
  const dumpPath = join(dir, 'payload.json')

  const sse = [
    'event: content_block_delta',
    `data: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Bayes kuralı sonsal olasılığı hesaplar ' } })}`,
    '',
    'event: content_block_delta',
    `data: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '[[Bayes Teoremi]].' } })}`,
    '',
    'event: message_stop',
    'data: {"type":"message_stop"}',
    ''
  ].join('\n')
  writeFileSync(fixturePath, sse, 'utf8')

  const { app, win } = await launch(vault, {
    KERNEL_TEST_AI_FIXTURE: fixturePath,
    KERNEL_TEST_AI_DUMP: dumpPath
  })

  try {
    // varsayılan sağlayıcı abonelik; testte CLI yoktur
    await win.keyboard.press('ControlOrMeta+Shift+A')
    await win.getByTestId('ai-open-settings').click()
    await win.getByTestId('setting-ai-provider').selectOption('api')
    await win.getByTestId('settings-close').click()

    // 1. Kısayol ile paneli aç; anahtar yok uyarısı ve gizlilik açıklaması görünmeli
    await win.keyboard.press('ControlOrMeta+Shift+A')
    await expect(win.getByTestId('ai-panel')).toBeVisible()
    await expect(win.getByTestId('ai-privacy')).toBeVisible()
    await expect(win.getByTestId('ai-no-key')).toBeVisible()

    // 2. Ayarlara geçip Anthropic API anahtarını kaydet
    await win.getByTestId('ai-open-settings').click()
    await expect(win.getByTestId('settings-dialog')).toBeVisible()
    await win.getByTestId('setting-ai-provider').selectOption('api')
    await expect(win.getByTestId('setting-ai-model')).toHaveValue('claude-sonnet-5-5')
    await win.getByTestId('setting-ai-key').fill('sk-ant-test-12345')
    await win.getByTestId('setting-ai-key-save').click()
    await expect(win.getByTestId('setting-ai-key-status')).toBeVisible()
    await win.getByTestId('settings-close').click()

    // 3. Paneli yeniden açıp soru sor
    await win.keyboard.press('ControlOrMeta+Shift+A')
    await expect(win.getByTestId('ai-question-input')).toBeVisible()
    await win.getByTestId('ai-question-input').fill('Bayes kuralı nedir?')
    await win.getByTestId('ai-ask-btn').click()

    // 4. Akış yanıtı ve tıklanabilir [[Bayes Teoremi]] atıfı görünmeli
    await expect(win.getByTestId('ai-answer')).toContainText('Bayes kuralı sonsal olasılığı hesaplar')
    const citation = win.getByTestId('ai-citation').first()
    await expect(citation).toHaveText('[[Bayes Teoremi]]')

    // 5. İstek dökümü yalnızca getirilen parçaları içermeli (ilgisiz not gönderilmemeli)
    const dumped = JSON.parse(readFileSync(dumpPath, 'utf8')) as { model: string; messages: { content: string }[] }
    expect(dumped.model).toBe('claude-sonnet-5-5')
    expect(dumped.messages[0]!.content).toContain('Bayes kuralı sonsal olasılığı hesaplar')
    expect(dumped.messages[0]!.content).not.toContain('kırmızı mercimek')

    // 6. Atfa tıklayınca ilgili not açılmalı
    await citation.click()
    await expect(win.getByTestId('ai-panel')).toBeHidden()
    await expect(win.locator('.page-title')).toHaveValue('Bayes Teoremi')
  } finally {
    await app.close()
  }
})

test('Kasaya sor: abonelik sağlayıcısı yerel Claude Code CLI ile yanıtlar', async () => {
  test.skip(process.platform === 'win32', 'sahte CLI kabuk betiğidir')
  const vault = tmpVault()
  writeFileSync(join(vault, 'Bayes Teoremi.md'), 'Bayes kuralı sonsal olasılığı hesaplar.\n')
  const dir = mkdtempSync(join(tmpdir(), 'kernel-cli-test-'))
  const bin = join(dir, 'claude')
  const line = JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'abonelik yanıtı' } } })
  writeFileSync(bin, `#!/bin/sh\ncat > "${dir}/stdin.txt"\nprintf '%s\\n' '${line}' '{"type":"result","is_error":false}'\n`, { mode: 0o755 })
  const { app, win } = await launch(vault, { KERNEL_TEST_CLAUDE_BIN: bin })
  await win.keyboard.press('ControlOrMeta+Shift+A')
  await win.getByTestId('ai-question-input').fill('Bayes kuralı nedir?')
  await win.getByTestId('ai-ask-btn').click()
  await expect(win.getByTestId('ai-answer')).toContainText('abonelik yanıtı')
  expect(readFileSync(join(dir, 'stdin.txt'), 'utf8')).toContain('sonsal olasılığı')
  await app.close()
})
