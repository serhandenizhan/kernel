import { describe, it, expect } from 'vitest'
import { chunkNote, estimateTokens, retrieveRelevantChunks, tokenizeTr, type NoteInput } from '@core/ai/retrieve'

describe('tokenizeTr', () => {
  it('Türkçe büyük/küçük harf ve aksanları katlar', () => {
    expect(tokenizeTr('IŞIK Ağacı Özdeğerler')).toEqual(['isik', 'agaci', 'ozdegerler'])
  })

  it('noktalama ve boşlukları temizler', () => {
    expect(tokenizeTr('Lineer-cebir: A·v = λv!')).toEqual(['lineer', 'cebir', 'a', 'v', 'λv'])
  })
})

describe('chunkNote', () => {
  it('notu başlıklara göre parçalara böler', () => {
    const note: NoteInput = {
      id: 'n1',
      title: 'Lineer Cebir',
      path: 'Dersler/Lineer Cebir.md',
      markdown: [
        'Giriş paragrafı.',
        '',
        '# Özdeğerler',
        'Özdeğer tanımı burada yer alır.',
        '',
        '## Örnek',
        'A matrisi için hesaplama.'
      ].join('\n')
    }
    const chunks = chunkNote(note)
    expect(chunks).toHaveLength(3)
    expect(chunks[0]!.heading).toBeNull()
    expect(chunks[0]!.text).toContain('Giriş paragrafı.')
    expect(chunks[1]!.heading).toBe('Özdeğerler')
    expect(chunks[1]!.text).toContain('Özdeğer tanımı')
    expect(chunks[2]!.heading).toBe('Örnek')
    expect(chunks[2]!.text).toContain('A matrisi')
  })

  it('kod bloğu içindeki # satırlarını başlık saymaz', () => {
    const note: NoteInput = {
      id: 'n2',
      title: 'Python',
      path: 'Python.md',
      markdown: ['# Kurulum', '```bash', '# bu bir yorumdur', 'pip install numpy', '```'].join('\n')
    }
    const chunks = chunkNote(note)
    expect(chunks).toHaveLength(1)
    expect(chunks[0]!.heading).toBe('Kurulum')
    expect(chunks[0]!.text).toContain('# bu bir yorumdur')
  })

  it('çok uzun bölümleri paragraf sınırından bölerek bütçe içinde tutar', () => {
    const p1 = 'Birinci paragraf. '.repeat(30).trim()
    const p2 = 'İkinci paragraf. '.repeat(30).trim()
    const note: NoteInput = {
      id: 'n3',
      title: 'Uzun Not',
      path: 'Uzun Not.md',
      markdown: `# Bölüm\n${p1}\n\n${p2}`
    }
    const chunks = chunkNote(note, 600)
    expect(chunks.length).toBeGreaterThanOrEqual(2)
    expect(chunks.every((c) => c.heading === 'Bölüm')).toBe(true)
  })
})

describe('retrieveRelevantChunks', () => {
  const notes: NoteInput[] = [
    {
      id: '1',
      title: 'İstatistik',
      path: 'İstatistik.md',
      markdown: '# Bayes Teoremi\nKoşullu olasılık ve sonsal dağılım hesabı.'
    },
    {
      id: '2',
      title: 'Yemek Tarifleri',
      path: 'Yemek Tarifleri.md',
      markdown: '# Mercimek Çorbası\nKırmızı mercimek, soğan ve havuç ile yapılır.'
    },
    {
      id: '3',
      title: 'Olasılık',
      path: 'Olasılık.md',
      markdown: '# Temel Kavramlar\nÖrnek uzay ve olaylar.\n\n# Koşullu Olasılık\nBayes kuralı ile güncellenir.'
    }
  ]

  it('BM25 ile ilgili parçaları Türkçe katlamayla üstte getirir', () => {
    const hits = retrieveRelevantChunks(notes, 'KOSULLU OLASILIK BAYES', { topK: 5, tokenBudget: 2000 })
    expect(hits.length).toBeGreaterThanOrEqual(2)
    expect(hits.map((h) => h.title)).not.toContain('Yemek Tarifleri')
    expect(hits[0]!.score).toBeGreaterThan(0)
  })

  it('topK ve tokenBudget sınırlarına uyar', () => {
    const hits = retrieveRelevantChunks(notes, 'olasılık bayes', { topK: 1, tokenBudget: 2000 })
    expect(hits).toHaveLength(1)

    const smallBudget = estimateTokens(hits[0]!.text) - 1
    const bounded = retrieveRelevantChunks(notes, 'olasılık bayes', { topK: 5, tokenBudget: Math.max(1, smallBudget) })
    expect(bounded.reduce((sum, c) => sum + c.tokens, 0)).toBeLessThanOrEqual(Math.max(1, smallBudget))
  })

  it('boş sorguda veya eşleşme yoksa boş dizi döner', () => {
    expect(retrieveRelevantChunks(notes, '   ')).toEqual([])
    expect(retrieveRelevantChunks(notes, 'kuantum mekaniği')).toEqual([])
  })
})
