import { describe, expect, it } from 'vitest'
import { addBlockId, collectBlockIds, extractBlockId, findBlockById, generateBlockId, stripBlockId } from '@core/blocks'
import { markdownToDoc } from '@core/markdown/parse'
import { docToMarkdown } from '@core/markdown/serialize'

describe('extractBlockId & stripBlockId', () => {
  it('satır sonundaki geçerli blok kimliğini çıkarır', () => {
    expect(extractBlockId('Merhaba dünya ^abc123')).toEqual({ id: 'abc123', start: 13, end: 21 })
    expect(extractBlockId('Başlık ^my-block-1  ')).toEqual({ id: 'my-block-1', start: 6, end: 20 })
    expect(extractBlockId('^tekbasina')).toEqual({ id: 'tekbasina', start: 0, end: 10 })
  })

  it('boşluksuz ^, dipnot veya geçersiz karakterleri blok kimliği saymaz', () => {
    expect(extractBlockId('x^2 + y^2')).toBeNull()
    expect(extractBlockId('metin[^1]')).toBeNull()
    expect(extractBlockId('metin ^abc_def')).toBeNull()
    expect(extractBlockId('metin ^')).toBeNull()
  })

  it('stripBlockId yalnızca blok kimliği ekini kaldırır', () => {
    expect(stripBlockId('Paragraf metni ^abc123')).toBe('Paragraf metni')
    expect(stripBlockId('- Madde ^id1\n  - Alt madde')).toBe('- Madde\n  - Alt madde')
    expect(stripBlockId('Normal satır')).toBe('Normal satır')
  })
})

describe('generateBlockId & collectBlockIds', () => {
  it('6 karakterli küçük harf/rakam kimlik üretir ve mevcutlarla çakışmaz', () => {
    const id = generateBlockId()
    expect(id).toMatch(/^[a-z0-9]{6}$/)
    const existing = new Set(['aaaaaa', 'bbbbbb'])
    const next = generateBlockId(existing)
    expect(existing.has(next)).toBe(false)
  })

  it('kod çitleri dışındaki tüm blok kimliklerini toplar', () => {
    const md = [
      'Birinci paragraf ^p1',
      '',
      '```ts',
      'const x = 1 // ^kod1',
      '```',
      '',
      '~~~',
      'satır ^kod2',
      '~~~',
      '',
      '- Madde ^l1',
      '> Alıntı ^q1'
    ].join('\n')
    expect(collectBlockIds(md)).toEqual(new Set(['p1', 'l1', 'q1']))
  })
})

describe('findBlockById', () => {
  it('tek ve çok satırlı paragrafı bulur', () => {
    const md = [
      'İlk paragraf',
      '',
      'İkinci satır bir',
      'İkinci satır iki ^p2',
      '',
      'Üçüncü paragraf'
    ].join('\n')
    expect(findBlockById(md, 'p2')).toBe('İkinci satır bir\nİkinci satır iki ^p2\n')
    // harf duyarsız arama
    expect(findBlockById(md, 'P2')).toBe('İkinci satır bir\nİkinci satır iki ^p2\n')
  })

  it('liste öğesini alt maddeleriyle birlikte bulur', () => {
    const md = [
      '- Birinci',
      '- İkinci ^lst2',
      '  - Alt A',
      '    - Torun',
      '  - Alt B',
      '- Üçüncü'
    ].join('\n')
    expect(findBlockById(md, 'lst2')).toBe(['- İkinci ^lst2', '  - Alt A', '    - Torun', '  - Alt B', ''].join('\n'))
  })

  it('iç içe liste öğesini girintisi sıfırlanmış olarak döndürür', () => {
    const md = [
      '- Üst',
      '    - Derin madde ^deep1',
      '      - Daha derin',
      '    - Kardeş'
    ].join('\n')
    expect(findBlockById(md, 'deep1')).toBe('- Derin madde ^deep1\n  - Daha derin\n')
  })

  it('numaralı liste ve görev listesi öğesini bulur', () => {
    const md = [
      '1. Adım bir ^s1',
      '   - Not',
      '2. Adım iki',
      '',
      '- [ ] Görev ^t1',
      '  - Alt görev'
    ].join('\n')
    expect(findBlockById(md, 's1')).toBe('1. Adım bir ^s1\n   - Not\n')
    expect(findBlockById(md, 't1')).toBe('- [ ] Görev ^t1\n  - Alt görev\n')
  })

  it('alıntı bloğunu bulur', () => {
    const md = [
      'Giriş',
      '',
      '> İlk satır',
      '> İkinci satır ^q1',
      '',
      'Sonuç'
    ].join('\n')
    expect(findBlockById(md, 'q1')).toBe('> İlk satır\n> İkinci satır ^q1\n')
  })

  it('kod çitleri içindeki kimlikleri yok sayar', () => {
    const md = [
      '```md',
      'Sahte paragraf ^fake1',
      '```',
      '',
      '~~~md',
      'Sahte iki ^fake2',
      '~~~',
      '',
      'Gerçek paragraf ^real1'
    ].join('\n')
    expect(findBlockById(md, 'fake1')).toBeNull()
    expect(findBlockById(md, 'fake2')).toBeNull()
    expect(findBlockById(md, 'real1')).toBe('Gerçek paragraf ^real1\n')
  })
})

describe('addBlockId', () => {
  it('paragrafın son satırına başka hiçbir şeyi değiştirmeden kimlik ekler', () => {
    const md = 'Üst\n\nSatır 1\nSatır 2\n\nAlt\n'
    const res = addBlockId(md, 2, 'abc123')
    expect(res).toEqual({
      id: 'abc123',
      markdown: 'Üst\n\nSatır 1\nSatır 2 ^abc123\n\nAlt\n'
    })
  })

  it('liste öğesinde kimliği öğenin kendi satırına ekler (alt maddelere dokunmaz)', () => {
    const md = '- Bir\n- İki\n  - Alt\n- Üç\n'
    const res = addBlockId(md, 1, 'lst99')
    expect(res).toEqual({
      id: 'lst99',
      markdown: '- Bir\n- İki ^lst99\n  - Alt\n- Üç\n'
    })
  })

  it('alıntıda son satıra kimlik ekler', () => {
    const md = '> Satır A\n> Satır B\n\nSonraki\n'
    const res = addBlockId(md, 0, 'q99')
    expect(res).toEqual({
      id: 'q99',
      markdown: '> Satır A\n> Satır B ^q99\n\nSonraki\n'
    })
  })

  it('bloğun zaten kimliği varsa mevcut kimliği döndürür ve metne dokunmaz', () => {
    const md = 'Paragraf ^mevcut\n\nDiğer\n'
    const res = addBlockId(md, 0, 'yeni')
    expect(res).toEqual({ id: 'mevcut', markdown: md })
  })

  it('kimlik verilmezse otomatik kısa kimlik üretir', () => {
    const md = 'Tek paragraf\n'
    const res = addBlockId(md, 0)
    expect(res.id).toMatch(/^[a-z0-9]{6}$/)
    expect(res.markdown).toBe(`Tek paragraf ^${res.id}\n`)
  })
})

describe('Markdown gidiş-dönüş (round-trip)', () => {
  it('blok kimliği ekleri ve blok bağlantıları parse/serialize sonrası aynen korunur', () => {
    const md = [
      'Birinci paragraf ^p1',
      '',
      '- Madde bir ^l1',
      '  - Alt madde',
      '',
      '> Alıntı metni ^q1',
      '',
      'Bkz. [[Not#^p1]]',
      '',
      '![[Not#^l1]]',
      ''
    ].join('\n')
    expect(docToMarkdown(markdownToDoc(md))).toBe(md)
  })
})
