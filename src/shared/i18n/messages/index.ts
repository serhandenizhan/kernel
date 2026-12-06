import { common } from './common'
import { settings } from './settings'
import { notion } from './notion'
import { exportMessages } from './export'
import { shell } from './shell'
import { editor } from './editor'
import { guide } from './guide'
import { main } from './main'
import { home } from './home'
import { charts } from './charts'
import { tasksMessages } from './tasks'
import { query } from './query'
import { views } from './views'
import { canvas } from './canvas'

// Tüm bölümler: her anahtar [Türkçe, English, Deutsch] üçlüsü (eksik dil yapısal olarak imkânsız)
export const MESSAGES = {
  ...common,
  ...settings,
  ...notion,
  ...exportMessages,
  ...shell,
  ...editor,
  ...guide,
  ...main,
  ...home,
  ...charts,
  ...tasksMessages,
  ...query,
  ...views,
  ...canvas
} as const
