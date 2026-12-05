import { describe, it, expect } from 'vitest'
import {
  normalizeTagName,
  parseTypeSchemas,
  validateTypeField,
  mergeTagTypes,
  missingTypeFields,
  formatFieldValue,
  type TagTypeMap
} from '../../../src/core/types'

describe('normalizeTagName', () => {
  it('başındaki # işaretini, boşlukları ve sonda kalan tire/eğik çizgiyi temizler; Türkçe İ küçültülür', () => {
    expect(normalizeTagName(' #Kişi ')).toBe('kişi')
    expect(normalizeTagName('#İŞ/')).toBe('iş')
    expect(normalizeTagName('kitap-')).toBe('kitap')
    expect(normalizeTagName('   ')).toBe('')
  })
})

describe('parseTypeSchemas', () => {
  it('geçerli şemaları okur, geçersiz alanları ve bozuk girdileri ayıklar', () => {
    const parsed = parseTypeSchemas({
      '#Kişi': {
        fields: [
          { key: 'rol', kind: 'text' },
          { key: 'şirket', kind: 'text' },
          { key: 'doğum', kind: 'date' },
          { key: 'id', kind: 'text' }, // ayrılmış anahtar atlanır
          { key: 'rol', kind: 'number' }, // yinelenen anahtar atlanır
          { key: 'puan', kind: 'unknown' } // geçersiz tür atlanır
        ],
        color: '#2563eb',
        icon: '👤'
      },
      boş: { fields: [] }, // alanı, rengi ve ikonu olmayan atlanır
      yalnızRenk: { fields: [], color: '#16a34a' },
      geçersizRenk: { fields: [{ key: 'yıl', kind: 'number' }], color: 'javascript:alert(1)' }
    })

    expect(parsed).toEqual({
      kişi: {
        fields: [
          { key: 'rol', kind: 'text' },
          { key: 'şirket', kind: 'text' },
          { key: 'doğum', kind: 'date' }
        ],
        color: '#2563eb',
        icon: '👤'
      },
      yalnızrenk: {
        fields: [],
        color: '#16a34a'
      },
      geçersizrenk: {
        fields: [{ key: 'yıl', kind: 'number' }]
      }
    })
  })

  it('nesne olmayan kök girdide boş harita döner', () => {
    expect(parseTypeSchemas(null)).toEqual({})
    expect(parseTypeSchemas([])).toEqual({})
    expect(parseTypeSchemas('metin')).toEqual({})
  })
})

describe('validateTypeField', () => {
  it('alan adı ve türünü denetler', () => {
    expect(validateTypeField('', 'text', [])).toBe('empty')
    expect(validateTypeField('a:b', 'text', [])).toBe('invalid')
    expect(validateTypeField('id', 'text', [])).toBe('reserved')
    expect(validateTypeField('rol', 'text', ['rol'])).toBe('exists')
    expect(validateTypeField('rol', 'complex', [])).toBe('invalid-kind')
    expect(validateTypeField('rol', 'text', [])).toBeNull()
    expect(validateTypeField('doğum', 'date', ['rol'])).toBeNull()
  })
})

describe('mergeTagTypes ve missingTypeFields', () => {
  const schemas: TagTypeMap = {
    kişi: {
      fields: [
        { key: 'rol', kind: 'text' },
        { key: 'şirket', kind: 'text' },
        { key: 'doğum', kind: 'date' }
      ],
      color: '#2563eb',
      icon: '👤'
    },
    yazar: {
      fields: [
        { key: 'şirket', kind: 'list' }, // kişi'de zaten var → ilk gelen kazanır
        { key: 'kitaplar', kind: 'list' }
      ],
      color: '#9333ea'
    }
  }

  it('birden çok türü birleştirir; çakışan alanda ilk etiketin tanımı kalır', () => {
    const merged = mergeTagTypes(['KİŞİ', 'yazar', 'tanımsız'], schemas)
    expect(merged.types.map((t) => t.tag)).toEqual(['kişi', 'yazar'])
    expect(merged.fields).toEqual([
      { key: 'rol', kind: 'text', sourceTag: 'kişi' },
      { key: 'şirket', kind: 'text', sourceTag: 'kişi' },
      { key: 'doğum', kind: 'date', sourceTag: 'kişi' },
      { key: 'kitaplar', kind: 'list', sourceTag: 'yazar' }
    ])
  })

  it('notun eksik tür alanlarını döndürür', () => {
    const missing = missingTypeFields(['kişi', 'yazar'], schemas, { rol: 'Mühendis', doğum: null })
    expect(missing).toEqual([
      { key: 'şirket', kind: 'text', sourceTag: 'kişi' },
      { key: 'kitaplar', kind: 'list', sourceTag: 'yazar' }
    ])
  })
})

describe('formatFieldValue', () => {
  it('tablo hücresi için değerleri biçimlendirir', () => {
    expect(formatFieldValue(undefined, 'text')).toBe('—')
    expect(formatFieldValue(null, 'text')).toBe('—')
    expect(formatFieldValue('', 'text')).toBe('—')
    expect(formatFieldValue('Mühendis', 'text')).toBe('Mühendis')
    expect(formatFieldValue(42, 'number')).toBe('42')
    expect(formatFieldValue(true, 'checkbox')).toBe('✓')
    expect(formatFieldValue(false, 'checkbox')).toBe('—')
    expect(formatFieldValue(['a', 'b'], 'list')).toBe('a, b')
    expect(formatFieldValue([], 'list')).toBe('—')
    expect(formatFieldValue({ a: 1 }, 'text')).toBe('a: 1')
  })
})
