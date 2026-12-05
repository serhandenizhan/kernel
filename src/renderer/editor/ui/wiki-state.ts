import { createMenuStore } from './slash-state'

export type WikiItem = { kind: 'page'; id: string; title: string; path: string; target: string; icon?: string } | { kind: 'create'; title: string; target: string }
  | { kind: 'block'; title: string; target: string; pageId: string; line: number; blockId: string | null }

// "[[" sayfa seçicisinin durumu
export const useWikiMenu = createMenuStore<WikiItem>()
