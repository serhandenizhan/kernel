import { describe, it, expect } from 'vitest'
import { findBlockById, listBlocks } from '@core/blocks'

const md = 'giriş\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n^tbl\n\n```js\nx()\n\ny()\n```\n\n^kod\n\nson ^p1\n'

describe('ayrı satırdaki blok kimliği', () => {
  it('önceki tabloyu ya da kod bloğunu döndürür', () => {
    expect(findBlockById(md, 'tbl')).toBe('| a | b |\n| - | - |\n| 1 | 2 |\n')
    expect(findBlockById(md, 'kod')).toBe('```js\nx()\n\ny()\n```\n')
  })
  it('listBlocks metin bloklarını kimlikleriyle sıralar', () => {
    expect(listBlocks('# Başlık\n\nbir ^a1\n\n- iki\n\n```\nkod\n```\n')).toEqual([
      { line: 2, text: 'bir', id: 'a1' },
      { line: 4, text: 'iki', id: null }
    ])
  })
})
