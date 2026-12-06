import { describe, it, expect } from 'vitest'
import { splitFrontmatter, joinFrontmatter, patchFrontmatter, setFrontmatterProperty } from '../../../../src/main/vault/frontmatter'

const c = '2026-11-04T10:00:00.000Z'
const u = '2026-11-04T11:00:00.000Z'

describe('frontmatter', () => {
  it('yazılan meta geri okunur', () => {
    const t = joinFrontmatter({ id: '01J', icon: '🧮', created: c, updated: u }, 'Merhaba\n')
    expect(splitFrontmatter(t)).toEqual({ meta: { id: '01J', icon: '🧮', created: c, updated: u }, body: 'Merhaba\n' })
  })
  it('alan sırası sabittir ve tanımsız alanlar yazılmaz', () => {
    const t = joinFrontmatter({ updated: u, created: c, id: 'X', cover: 'kernel:teal' }, '')
    expect(t).toBe(`---\nid: X\ncover: kernel:teal\ncreated: ${c}\nupdated: ${u}\n---\n`)
  })
  it('frontmatter yoksa tüm metin gövdedir', () => {
    expect(splitFrontmatter('frontmatter yok')).toEqual({ meta: {}, body: 'frontmatter yok' })
  })
  it('bozuk YAML gövdeyi korur, meta boş döner ve hatayı bildirir', () => {
    expect(splitFrontmatter('---\n: : :\n  - [\n---\ngövde')).toEqual({ meta: {}, body: 'gövde', error: true })
  })
  it('bilinmeyen alanlar bilinenlerden sonra yazılır', () => {
    expect(joinFrontmatter({ id: 'X', created: c, updated: u }, '', { aliases: ['a'], date: '2024' })).toBe(`---\nid: X\ncreated: ${c}\nupdated: ${u}\naliases:\n  - a\ndate: "2024"\n---\n`)
  })
})

describe('patchFrontmatter: başka araçların YAML biçimi korunur', () => {
  const original = '---\n# şablon açıklaması\ntitle:\nfacts:\n  rol:\naliases: [a, b]\nvisibility: internal\n---\neski gövde\n'

  it('yorum, boş değer, satır içi liste ve alan sırası bozulmaz; Kernel alanları eklenir', () => {
    const t = patchFrontmatter(original, { id: 'X', created: c, updated: u }, 'yeni gövde\n')
    expect(t).toBe(`---\n# şablon açıklaması\ntitle:\nfacts:\n  rol:\naliases: [ a, b ]\nvisibility: internal\nid: X\ncreated: ${c}\nupdated: ${u}\n---\nyeni gövde\n`)
  })
  it('var olan Kernel alanı yerinde güncellenir', () => {
    const t = patchFrontmatter(`---\nid: X\nupdated: ${c}\n# not\nkind: person\n---\n`, { id: 'X', created: c, updated: u }, '')
    expect(t).toBe(`---\nid: X\nupdated: ${u}\n# not\nkind: person\ncreated: ${c}\n---\n`)
  })
  it('meta da olmayan Kernel alanı (kaldırılan kapak) silinir, diğerleri kalır', () => {
    const t = patchFrontmatter('---\ncover: kernel:teal\nkind: x\n---\n', { id: 'X', created: c, updated: u }, '')
    expect(splitFrontmatter(t).meta).toEqual({ kind: 'x', id: 'X', created: c, updated: u })
  })
  it('frontmatter yoksa joinFrontmatter gibi davranır', () => {
    expect(patchFrontmatter('düz metin', { id: 'X', created: c, updated: u }, 'b')).toBe(joinFrontmatter({ id: 'X', created: c, updated: u }, 'b'))
  })
})

describe('setFrontmatterProperty', () => {
  it('alanı yerinde ekler / değiştirir / siler; yorumlar ve gövde korunur', () => {
    const t = '---\n# not\ndurum: taslak\nfacts:\n  rol:\n---\ngövde\n'
    expect(setFrontmatterProperty(t, 'durum', 'bitti')).toBe('---\n# not\ndurum: bitti\nfacts:\n  rol:\n---\ngövde\n')
    expect(setFrontmatterProperty(t, 'etiketler', ['a', 'b'])).toBe('---\n# not\ndurum: taslak\nfacts:\n  rol:\netiketler:\n  - a\n  - b\n---\ngövde\n')
    expect(setFrontmatterProperty(t, 'durum', undefined)).toBe('---\n# not\nfacts:\n  rol:\n---\ngövde\n')
  })
  it('frontmatter yoksa oluşturur', () => {
    expect(setFrontmatterProperty('gövde', 'puan', 5)).toBe('---\npuan: 5\n---\ngövde')
  })
  it('Kernel alanına ya da bozuk YAML a yazmayı reddeder', () => {
    expect(() => setFrontmatterProperty('---\nid: x\n---\n', 'id', 'y')).toThrow()
    expect(() => setFrontmatterProperty('---\n: : :\n  - [\n---\n', 'a', 'b')).toThrow()
  })
})

describe('kapak kaynağı', () => {
  it('coverCredit ve coverCreditUrl kayıtta korunur', () => {
    const text = joinFrontmatter({ id: 'x', created: 'a', updated: 'b', cover: 'attachments/k.jpg', coverCredit: 'Ada · Unsplash', coverCreditUrl: 'https://unsplash.com/@ada' }, 'gövde\n')
    expect(splitFrontmatter(text).meta).toMatchObject({ coverCredit: 'Ada · Unsplash', coverCreditUrl: 'https://unsplash.com/@ada' })
  })
})
