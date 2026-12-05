import { describe, it, expect } from 'vitest'
import { splitSlides } from '@core/slides'

describe('splitSlides', () => {
  it('yatay çizgilerden (---) slaytlara böler', () => {
    const md = '# Giriş\n\nİlk slayt\n\n---\n\n# Yöntem\n\nİkinci slayt\n\n----\n\n# Sonuç\n\nÜçüncü slayt\n'
    expect(splitSlides(md)).toEqual([
      { markdown: '# Giriş\n\nİlk slayt', notes: '' },
      { markdown: '# Yöntem\n\nİkinci slayt', notes: '' },
      { markdown: '# Sonuç\n\nÜçüncü slayt', notes: '' }
    ])
  })

  it('boş satırsız --- ve boşluklu - - - ayraçlarını da tanır; baştaki/sondaki boş dilimleri atlar', () => {
    const md = '---\nBirinci\n---\nİkinci\n- - -\nÜçüncü\n---\n'
    expect(splitSlides(md).map((s) => s.markdown)).toEqual(['Birinci', 'İkinci', 'Üçüncü'])
  })

  it('yatay çizgi yoksa H1 ve H2 başlıklarından böler; H3 ve #etiket bölmez', () => {
    const md = [
      'Önsöz paragrafı',
      '',
      '# Birinci Bölüm',
      'Metin A',
      '### Alt Başlık',
      '#fizik etiketi başlık değildir',
      '',
      '## İkinci Bölüm',
      'Metin B'
    ].join('\n')
    expect(splitSlides(md)).toEqual([
      { markdown: 'Önsöz paragrafı', notes: '' },
      { markdown: '# Birinci Bölüm\nMetin A\n### Alt Başlık\n#fizik etiketi başlık değildir', notes: '' },
      { markdown: '## İkinci Bölüm\nMetin B', notes: '' }
    ])
  })

  it('yatay çizgi varken H1 ve H2 başlıklarından ayrıca bölmez', () => {
    const md = '# Başlık 1\n## Alt 1\n\n---\n\n# Başlık 2\n## Alt 2'
    expect(splitSlides(md).map((s) => s.markdown)).toEqual(['# Başlık 1\n## Alt 1', '# Başlık 2\n## Alt 2'])
  })

  it('kod çitleri (``` ve ~~~) içindeki ---, başlık ve Note: satırlarını yok sayar', () => {
    const md = [
      '# Kod Örneği',
      '',
      '```yaml',
      '---',
      '# Yorum başlığı',
      'Note: bu kodun parçasıdır',
      '---',
      '```',
      '',
      '~~~markdown',
      '## Sahte Başlık',
      '---',
      '~~~',
      '',
      '---',
      '',
      '# İkinci Slayt'
    ].join('\n')
    const slides = splitSlides(md)
    expect(slides).toHaveLength(2)
    expect(slides[0]!.markdown).toContain('Note: bu kodun parçasıdır')
    expect(slides[0]!.notes).toBe('')
    expect(slides[1]!.markdown).toBe('# İkinci Slayt')
  })

  it('dört tırnaklı çitin içindeki üç tırnaklı çiti erken kapatmaz', () => {
    const md = '````md\n```\n---\n```\n````\n\n---\n\nİkinci'
    const slides = splitSlides(md)
    expect(slides).toHaveLength(2)
    expect(slides[0]!.markdown).toContain('---')
    expect(slides[1]!.markdown).toBe('İkinci')
  })

  it('YAML frontmatter bloğunu hem --- hem de H1/H2 modunda yok sayar', () => {
    const withHr = '---\nid: 01TEST\ntitle: Sunum\ntags:\n  - ders\n---\n\nSlayt A\n\n---\n\nSlayt B\n'
    expect(splitSlides(withHr).map((s) => s.markdown)).toEqual(['Slayt A', 'Slayt B'])

    const withHeadings = '---\nid: 01TEST\nmarp: true\n---\n\n# Bölüm 1\nİçerik 1\n\n## Bölüm 2\nİçerik 2\n'
    expect(splitSlides(withHeadings).map((s) => s.markdown)).toEqual(['# Bölüm 1\nİçerik 1', '## Bölüm 2\nİçerik 2'])
  })

  it('Note: satırından sonrasını slayttan gizler ve konuşmacı notuna ayırır', () => {
    const md = [
      '# Teorem',
      '',
      'Görünür formül: $a^2 + b^2 = c^2$',
      '',
      'Note:',
      'Burada tahtada üçgeni çiz.',
      'İkinci hatırlatma.',
      '',
      '---',
      '',
      '# Kanıt',
      '',
      'Adım 1',
      'Note: Tek satırlık başlangıç',
      'Adım 2 notu'
    ].join('\n')
    expect(splitSlides(md)).toEqual([
      {
        markdown: '# Teorem\n\nGörünür formül: $a^2 + b^2 = c^2$',
        notes: 'Burada tahtada üçgeni çiz.\nİkinci hatırlatma.'
      },
      {
        markdown: '# Kanıt\n\nAdım 1',
        notes: 'Tek satırlık başlangıç\nAdım 2 notu'
      }
    ])
  })

  it('ayraç ve başlık yoksa tek slayt döner; boş metinde boş dizi döner; CRLF destekler', () => {
    expect(splitSlides('')).toEqual([])
    expect(splitSlides('   \n\n  ')).toEqual([])
    expect(splitSlides('Tek paragraf not')).toEqual([{ markdown: 'Tek paragraf not', notes: '' }])
    expect(splitSlides('Bir\r\n---\r\nİki\r\n').map((s) => s.markdown)).toEqual(['Bir', 'İki'])
  })
})
