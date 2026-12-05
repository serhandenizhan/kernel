import { describe, it, expect } from 'vitest'
import { buildPrompt, extractCitations } from '@core/ai/prompt'
import type { RetrievedChunk } from '@core/ai/retrieve'

describe('buildPrompt', () => {
  const chunks: RetrievedChunk[] = [
    {
      pageId: '1',
      title: 'İstatistik',
      path: 'İstatistik.md',
      heading: 'Bayes Teoremi',
      text: 'Koşullu olasılık hesabıdır.',
      tokens: 10,
      score: 2.5
    }
  ]

  it('sistem yönergesinde yalnızca notlardan yanıt, kaynak gösterimi ve "notlarında bulamadım" kuralı bulunur', () => {
    const prompt = buildPrompt('Bayes nedir?', chunks)
    expect(prompt.system).toContain('[[')
    expect(prompt.system.toLocaleLowerCase('tr')).toContain('notlarında bulamadım')
    expect(prompt.messages).toHaveLength(1)
    expect(prompt.messages[0]!.role).toBe('user')
    expect(prompt.messages[0]!.content).toContain('İstatistik')
    expect(prompt.messages[0]!.content).toContain('Bayes Teoremi')
    expect(prompt.messages[0]!.content).toContain('Koşullu olasılık hesabıdır.')
    expect(prompt.messages[0]!.content).toContain('Bayes nedir?')
  })

  it('parça yoksa bile geçerli bir istem üretir', () => {
    const prompt = buildPrompt('Bilinmeyen konu?', [])
    expect(prompt.messages[0]!.content).toContain('Bilinmeyen konu?')
  })
})

describe('extractCitations', () => {
  it('yanıt metnindeki [[Not]] atıflarını parçalar', () => {
    const parts = extractCitations('Bu bilgi [[İstatistik]] ve [[Olasılık#Bayes|Bayes]] notlarında geçer.')
    expect(parts).toEqual([
      { type: 'text', value: 'Bu bilgi ' },
      { type: 'citation', target: 'İstatistik', label: 'İstatistik' },
      { type: 'text', value: ' ve ' },
      { type: 'citation', target: 'Olasılık#Bayes', label: 'Bayes' },
      { type: 'text', value: ' notlarında geçer.' }
    ])
  })
})
