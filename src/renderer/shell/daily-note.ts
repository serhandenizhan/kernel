import { dailyNoteTitle } from '@core/daily'
import { resolveWikiTarget } from '@core/wiki'
import { kernel } from '../lib/kernel'
import { tNow } from '../lib/i18n'
import { useStore } from '../state/store'

/** Bugünün günlük notunu açar: "Günlük" üst sayfası ve altındaki YYYY-AA-GG sayfası yoksa oluşturulur */
export async function openDailyNote(): Promise<void> {
  const s = useStore.getState()
  const folder = tNow('daily.folder')
  const title = dailyNoteTitle(new Date())
  try {
    const existing = resolveWikiTarget(s.tree, `${folder}/${title}`)
    if (existing) return s.openPage(existing)
    const parentId = resolveWikiTarget(s.tree, folder) ?? (await kernel.pages.create(null, folder)).id
    const node = await kernel.pages.create(parentId, title)
    await s.refreshTree()
    s.openPage(node.id)
  } catch {
    s.toast(tNow('editor.pageNotFound', { target: `${folder}/${title}` }), 'error')
  }
}
