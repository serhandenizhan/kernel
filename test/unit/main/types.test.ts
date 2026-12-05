import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { TypeStore } from '../../../src/main/types'

const dirs: string[] = []
function tmpRoot(): string {
  const d = mkdtempSync(join(tmpdir(), 'kernel-types-'))
  dirs.push(d)
  return d
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('TypeStore', () => {
  it('dosya yokken boş harita döner; şema yazıp geri okur ve silebilir', async () => {
    const root = tmpRoot()
    const store = new TypeStore(root)
    expect(await store.list()).toEqual({})

    const afterSet = await store.set('#Kişi', {
      fields: [
        { key: 'rol', kind: 'text' },
        { key: 'doğum', kind: 'date' }
      ],
      color: '#2563eb',
      icon: '👤'
    })
    expect(afterSet).toEqual({
      kişi: {
        fields: [
          { key: 'rol', kind: 'text' },
          { key: 'doğum', kind: 'date' }
        ],
        color: '#2563eb',
        icon: '👤'
      }
    })

    // diskten yeni örnekle okuma
    const disk = JSON.parse(readFileSync(join(root, '.kernel', 'types.json'), 'utf8'))
    expect(disk.kişi.fields).toHaveLength(2)
    expect(await new TypeStore(root).list()).toEqual(afterSet)

    // boş şema yazmak etiketi kaldırır
    const afterEmpty = await store.set('kişi', { fields: [] })
    expect(afterEmpty).toEqual({})

    // tekrar ekleyip remove ile silme
    await store.set('kitap', { fields: [{ key: 'yazar', kind: 'text' }] })
    expect(await store.remove('KİTAP')).toEqual({})
  })

  it('bozuk types.json dosyasını yedekler ve boş harita döner', async () => {
    const root = tmpRoot()
    mkdirSync(join(root, '.kernel'), { recursive: true })
    writeFileSync(join(root, '.kernel', 'types.json'), '{bozuk json')
    const store = new TypeStore(root, { onWarn: () => undefined })
    expect(await store.list()).toEqual({})
    const files = readdirSync(join(root, '.kernel'))
    expect(files.some((f) => f.startsWith('types.json.corrupt-'))).toBe(true)
  })
})
