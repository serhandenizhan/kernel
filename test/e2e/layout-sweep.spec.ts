import { test, expect, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, tmpVault } from './helpers/app'

// Yeni ekranlar koyu temada, Almanca etiketlerle ve dar pencerede taşmamalı
const SHOTS = process.env['KERNEL_SWEEP_DIR']

/** Sayfa ya da ana kapsayıcılar yatayda taşıyor mu */
async function overflowing(win: Page): Promise<string[]> {
  return win.evaluate(() => {
    const bad: string[] = []
    const root = document.documentElement
    if (root.scrollWidth > root.clientWidth + 1) bad.push('document')
    for (const e of document.querySelectorAll('button, .nav-row, .modal, .tasks-page, .guide, .slide-tools, .db-tabs')) {
      // pano ve tuval kendi içinde kaydırılır
      if (e.closest('.db-board, .canvas-stage')) continue
      const r = (e as HTMLElement).getBoundingClientRect()
      if (r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)) bad.push(`${e.className || e.tagName}@${Math.round(r.right)}`)
      if (e.tagName === 'BUTTON' && (e.textContent ?? '').trim().length > 2 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis') bad.push(`btn:${(e.textContent ?? '').slice(0, 20)}`)
    }
    return bad
  })
}

for (const lang of ['tr', 'de'] as const)
  for (const theme of ['light', 'dark'] as const)
    for (const width of [1100, 720] as const) {
      test(`yeni ekranlar taşmaz: ${lang} / ${theme} / ${width}px`, async () => {
        const vault = tmpVault()
        mkdirSync(join(vault, '.kernel'), { recursive: true })
        writeFileSync(join(vault, '.kernel', 'settings.json'), JSON.stringify({ schema: 3, language: lang, theme, startView: 'last', tourDone: true, tips: { enabled: false, seen: [] } }))
        mkdirSync(join(vault, 'Görev'), { recursive: true })
        for (const [i, d] of ['Yapılacak', 'Devam', 'Bitti'].entries()) writeFileSync(join(vault, 'Görev', `G${i}.md`), `---\ndurum: ${d}\ntarih: 2026-12-0${i + 1}\n---\ngövde\n`)
        const view = JSON.stringify({ source: { folder: 'Görev' }, layout: 'board', columns: ['durum', 'tarih'], groupBy: 'durum', dateField: 'tarih' })
        writeFileSync(join(vault, 'Takip.md'), `# Takip\n\n\`\`\`kernel-view\n${view}\n\`\`\`\n\n![[G0]]\n\n- [ ] görev 📅 2026-12-01 🔁 every 1 week\n\n---\n\n# İkinci\n`)
        writeFileSync(join(vault, 'G0.md'), 'kısa not\n')
        const nodes = [{ id: 'a', type: 'text', text: '# Kart\nmetin', x: 0, y: 0, width: 240, height: 120 }, { id: 'b', type: 'file', file: 'G0.md', x: 320, y: 0, width: 240, height: 160 }]
        writeFileSync(join(vault, 'Tuval.canvas'), JSON.stringify({ nodes, edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }] }))
        const { app, win } = await launch(vault)
        await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setSize(w, 800), width)
        await win.waitForTimeout(300)
        const shot = async (name: string) => {
          if (SHOTS) await win.screenshot({ path: join(SHOTS, `${lang}-${theme}-${width}-${name}.png`) })
        }
        const check = async (name: string) => {
          await shot(name)
          expect(await overflowing(win), name).toEqual([])
        }

        await win.getByTestId('tree-row').filter({ hasText: 'Takip' }).click()
        await win.locator('.ProseMirror').first().waitFor()
        await check('note')
        await win.getByTestId('nav-tasks').click()
        await expect(win.getByTestId('tasks-page')).toBeVisible()
        await check('tasks')
        await win.getByTestId('tree-row').filter({ hasText: 'Tuval' }).click()
        await expect(win.getByTestId('canvas-view')).toBeVisible()
        await check('canvas')
        await win.keyboard.press('ControlOrMeta+Shift+A')
        await expect(win.getByTestId('ai-panel')).toBeVisible()
        await check('ask')
        await win.keyboard.press('Escape')
        await win.getByTestId('tree-row').filter({ hasText: 'Takip' }).click()
        await win.keyboard.press('ControlOrMeta+Alt+P')
        await expect(win.getByTestId('slideshow')).toBeVisible()
        await check('slides')
        await win.keyboard.press('Escape')
        await win.keyboard.press('ControlOrMeta+/')
        await expect(win.getByTestId('guide')).toBeVisible()
        await check('guide')
        await app.close()
      })
    }
