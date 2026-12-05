import { describe, it, expect } from 'vitest'
import { parsePropertyInput, propertyKind, propertyKeyError, formatComplex, defaultValueFor } from '../../../src/core/properties'

describe('propertyKind', () => {
  it('değerden türü çıkarır', () => {
    expect(propertyKind('metin')).toBe('text')
    expect(propertyKind(null)).toBe('text')
    expect(propertyKind(3.5)).toBe('number')
    expect(propertyKind(true)).toBe('checkbox')
    expect(propertyKind(['a', 'b'])).toBe('list')
    expect(propertyKind([])).toBe('list')
    expect(propertyKind('2026-12-05')).toBe('date')
    expect(propertyKind({ rol: null })).toBe('complex')
    expect(propertyKind([{ a: 1 }])).toBe('complex')
  })
})

describe('parsePropertyInput', () => {
  it('girilen metni türe göre çevirir', () => {
    expect(parsePropertyInput('text', '  merhaba ')).toBe('merhaba')
    expect(parsePropertyInput('text', '   ')).toBeNull()
    expect(parsePropertyInput('number', '42')).toBe(42)
    expect(parsePropertyInput('number', 'abc')).toBeNull()
    expect(parsePropertyInput('list', 'a, b ,, c')).toEqual(['a', 'b', 'c'])
    expect(parsePropertyInput('date', '2026-12-05')).toBe('2026-12-05')
    expect(parsePropertyInput('date', '')).toBeNull()
  })
})

describe('propertyKeyError', () => {
  it('geçersiz, ayrılmış ya da var olan anahtarı reddeder', () => {
    expect(propertyKeyError('', [])).toBe('empty')
    expect(propertyKeyError('a:b', [])).toBe('invalid')
    expect(propertyKeyError('id', [])).toBe('reserved')
    expect(propertyKeyError('Tags', [])).toBe('reserved')
    expect(propertyKeyError('durum', ['durum'])).toBe('exists')
    expect(propertyKeyError('durum', [])).toBeNull()
  })
})

describe('yardımcılar', () => {
  it('karmaşık değer okunur metne çevrilir', () => {
    expect(formatComplex({ rol: null, kurum: 'İSÜ' })).toBe('rol: —, kurum: İSÜ')
  })
  it('yeni özellik için tür varsayılanı', () => {
    expect(defaultValueFor('checkbox')).toBe(false)
    expect(defaultValueFor('list')).toEqual([])
    expect(defaultValueFor('text')).toBeNull()
  })
})
