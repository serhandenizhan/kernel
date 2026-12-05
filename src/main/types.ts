import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { TagTypeMap, TagTypeSchema } from '@shared/types'
import { foldKey } from '@core/fold'
import { normalizeTagName, parseTypeSchemas, sanitizeTypeSchema } from '@core/types'
import { writeAtomic } from './vault/atomic'
import { readJsonFile, type JsonFileOpts } from './vault/json-file'

// Etiket tür şemaları: .kernel/types.json → { "kişi": { "fields": [...], "color": "...", "icon": "..." } }
export class TypeStore {
  private readonly file: string

  constructor(
    root: string,
    private readonly opts?: JsonFileOpts
  ) {
    this.file = join(root, '.kernel', 'types.json')
  }

  async list(): Promise<TagTypeMap> {
    const { value } = await readJsonFile<unknown>(this.file, () => ({}), this.opts)
    return parseTypeSchemas(value)
  }

  /** Bir etiket için şema kaydeder; şema boşsa (alan/renk/ikon yoksa) kaydı siler */
  async set(rawTag: string, rawSchema: TagTypeSchema): Promise<TagTypeMap> {
    const tag = normalizeTagName(rawTag)
    const current = await this.list()
    if (!tag) return current
    const fk = foldKey(tag)
    const next: TagTypeMap = {}
    for (const [k, v] of Object.entries(current)) {
      if (foldKey(k) !== fk) next[k] = v
    }
    const clean = sanitizeTypeSchema(rawSchema)
    if (clean) next[tag] = clean
    await this.write(next)
    return next
  }

  async remove(rawTag: string): Promise<TagTypeMap> {
    const tag = normalizeTagName(rawTag)
    const current = await this.list()
    if (!tag) return current
    const fk = foldKey(tag)
    const next: TagTypeMap = {}
    let changed = false
    for (const [k, v] of Object.entries(current)) {
      if (foldKey(k) === fk) changed = true
      else next[k] = v
    }
    if (changed) await this.write(next)
    return next
  }

  private async write(map: TagTypeMap): Promise<void> {
    await mkdir(join(this.file, '..'), { recursive: true })
    await writeAtomic(this.file, JSON.stringify(map, null, 2))
  }
}
