import { describe, it, expect } from 'vitest'
import { markdownToDoc } from '@core/markdown/parse'
import { docToMarkdown } from '@core/markdown/serialize'
import { sliceSection } from '@core/sections'

describe('sayfa gömmesi ![[Not]]', () => {
  it('tek başına duran gömme pageEmbed bloğu olur ve aynen geri yazılır', () => {
    for (const md of ['![[Mimari]]\n', '![[Ders/Mimari#UML Diyagramları]]\n']) {
      const doc = markdownToDoc(md)
      expect(doc.content).toEqual([{ type: 'pageEmbed', attrs: { target: md.slice(3, -3) } }])
      expect(docToMarkdown(doc)).toBe(md)
    }
  })
  it('cümle içindeki gömme ve dosya gömmeleri değişmez', () => {
    expect(markdownToDoc('bak ![[Mimari]] burada\n').content![0]!.type).toBe('paragraph')
    expect(markdownToDoc('![[attachments/resim.png]]\n').content![0]!.type).toBe('paragraph')
    expect(markdownToDoc('![[attachments/x.pdf]]\n').content![0]!.type).toBe('pdfEmbed')
  })
  it('özel karakterli hedef kaçışla korunur', () => {
    const md = '![[A \\[taslak\\]]]\n'
    expect(docToMarkdown(markdownToDoc(md))).toBe(md)
  })
})

describe('sliceSection', () => {
  const md = '# Giriş\n\ngiriş metni\n\n## Kapsam\n\nkapsam\n\n```\n## kod içi\n```\n\n### Alt\n\nalt metin\n\n## Sonuç\n\nson\n'
  it('başlıktan aynı ya da üst seviyedeki bir sonraki başlığa kadar keser (alt başlıklar dahil)', () => {
    expect(sliceSection(md, 'kapsam')).toBe('## Kapsam\n\nkapsam\n\n```\n## kod içi\n```\n\n### Alt\n\nalt metin\n')
  })
  it('son bölüm belgenin sonuna kadar sürer; başlık yoksa null', () => {
    expect(sliceSection(md, 'Sonuç')).toBe('## Sonuç\n\nson\n')
    expect(sliceSection(md, 'kod içi')).toBeNull()
    expect(sliceSection(md, 'Yok')).toBeNull()
  })
})
