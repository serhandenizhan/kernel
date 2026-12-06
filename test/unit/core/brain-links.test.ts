import { describe, it, expect } from 'vitest'
import type { TreeNode } from '../../../src/shared/types'
import { extractLinks, renameLinks } from '../../../src/core/links'
import { filterPages, resolveWikiTarget, splitWikiTarget } from '../../../src/core/wiki'
import { dailyNoteTitle } from '../../../src/core/daily'

const node = (id: string, title: string, path: string, extra: Partial<TreeNode> = {}): TreeNode => ({ id, title, path, children: [], ...extra })

const tree: TreeNode[] = [
  node('a', 'Bitirme Projesi', 'Bitirme Projesi.md', { aliases: ['capstone', 'graduation project'] }),
  node('b', 'Mimari', 'Ders/Mimari.md'),
  node('c', 'Capstone Notları', 'Capstone Notları.md')
]

describe('başlığa link', () => {
  it('hedef sayfa, başlık ve blok kimliği olarak ayrılır', () => {
    expect(splitWikiTarget('Mimari#UML Diyagramları')).toEqual({ page: 'Mimari', heading: 'UML Diyagramları', blockId: null })
    expect(splitWikiTarget('Mimari#^abc123')).toEqual({ page: 'Mimari', heading: null, blockId: 'abc123' })
    expect(splitWikiTarget('Mimari#^')).toEqual({ page: 'Mimari', heading: null, blockId: null })
    expect(splitWikiTarget('Mimari')).toEqual({ page: 'Mimari', heading: null, blockId: null })
    expect(splitWikiTarget('#Giriş')).toEqual({ page: '', heading: 'Giriş', blockId: null })
    expect(splitWikiTarget('#^b1')).toEqual({ page: '', heading: null, blockId: 'b1' })
  })
  it('[[Sayfa#Başlık]] sayfaya çözümlenir', () => {
    expect(resolveWikiTarget(tree, 'Mimari#UML')).toBe('b')
    expect(resolveWikiTarget(tree, 'Ders/Mimari#UML')).toBe('b')
  })
  it('yalnızca başlık içeren link bir sayfaya çözümlenmez', () => {
    expect(resolveWikiTarget(tree, '#UML')).toBeNull()
  })
})

describe('alias', () => {
  it('frontmatter aliases ile yazılan link sayfaya gider (harf duyarsız)', () => {
    expect(resolveWikiTarget(tree, 'Capstone')).toBe('a')
    expect(resolveWikiTarget(tree, 'graduation project#Kapsam')).toBe('a')
  })
  it('başlık ve yol eşleşmesi alias eşleşmesinden önce gelir', () => {
    expect(resolveWikiTarget(tree, 'Capstone Notları')).toBe('c')
  })
  it('[[ seçicisi alias ile de bulur', () => {
    expect(filterPages(tree, 'gradu').map((n) => n.id)).toEqual(['a'])
  })
})

describe('gömme ![[...]]', () => {
  it('gömmeler link olarak sayılır ve işaretlenir', () => {
    const links = extractLinks('Bak: ![[Mimari]] ve [[Bitirme Projesi]]')
    expect(links.map((l) => [l.target, l.embed])).toEqual([
      ['Mimari', true],
      ['Bitirme Projesi', false]
    ])
  })
  it('yeniden adlandırma gömmeleri de günceller, ! korunur', () => {
    expect(renameLinks('![[Mimari]] [[Mimari|m]]', ['Mimari'], 'Yazılım Mimarisi')).toBe('![[Yazılım Mimarisi]] [[Yazılım Mimarisi|m]]')
  })
})

describe('yeniden adlandırmada başlık parçası', () => {
  it('[[Eski#Başlık]] → [[Yeni#Başlık]]', () => {
    expect(renameLinks('[[Mimari#UML|uml]] ve ![[Mimari#ADL]]', ['Mimari'], 'Yazılım Mimarisi')).toBe('[[Yazılım Mimarisi#UML|uml]] ve ![[Yazılım Mimarisi#ADL]]')
  })
})

describe('günlük not', () => {
  it('yerel tarih YYYY-AA-GG biçimindedir', () => {
    expect(dailyNoteTitle(new Date(2026, 11, 5, 23, 59))).toBe('2026-12-05')
    expect(dailyNoteTitle(new Date(2027, 0, 9, 0, 1))).toBe('2027-01-09')
  })
})
