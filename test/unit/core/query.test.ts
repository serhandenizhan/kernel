import { describe, expect, it } from 'vitest'
import { evaluateQuery, formatQueryValue, parseQuery, type QueryRecord } from '@core/query'

const RECORDS: QueryRecord[] = [
  {
    id: 'p1',
    title: 'Proje Alfa',
    path: 'Projeler/Proje Alfa.md',
    tags: ['proje', 'proje/aktif', 'önemli'],
    properties: { durum: 'aktif', tarih: '2026-03-10', oncelik: 1, tamamlandi: false },
    created: '2026-01-05T09:00:00.000Z',
    updated: '2026-03-10T14:00:00.000Z',
    links: ['Merkez', 'p4']
  },
  {
    id: 'p2',
    title: 'Proje Beta',
    path: 'Projeler/Proje Beta.md',
    tags: ['proje', 'taslak'],
    properties: { durum: 'beklemede', tarih: '2026-01-15', oncelik: 3, tamamlandi: false },
    created: '2025-12-20T09:00:00.000Z',
    updated: '2026-01-20T10:00:00.000Z',
    links: ['Merkez']
  },
  {
    id: 'p3',
    title: 'Eski Not',
    path: 'Arşiv/Eski Not.md',
    tags: ['proje', 'arşiv'],
    properties: { durum: 'aktif', tarih: '2025-11-01', oncelik: 2, tamamlandi: true },
    created: '2025-11-01T09:00:00.000Z',
    updated: '2025-11-02T09:00:00.000Z',
    links: []
  },
  {
    id: 'p4',
    title: 'Merkez',
    path: 'Merkez.md',
    tags: ['indeks'],
    properties: { durum: 'aktif', notlar: ['hızlı', 'güncel'] },
    created: '2026-02-01T08:00:00.000Z',
    updated: '2026-04-01T12:00:00.000Z',
    links: [],
    aliases: ['Ana Merkez']
  },
  {
    id: 'p5',
    title: 'Klasör Dışı',
    path: 'Projeler2/Diğer.md',
    tags: ['genel'],
    properties: {},
    created: '2026-04-02T08:00:00.000Z',
    updated: '2026-04-02T08:00:00.000Z',
    links: ['Ana Merkez']
  }
]

describe('parseQuery', () => {
  it('LIST ve TABLE sorgularını ayrıştırır', () => {
    const r1 = parseQuery('LIST')
    expect(r1.ok).toBe(true)
    if (r1.ok) {
      expect(r1.query.view).toBe('list')
      expect(r1.query.columns).toEqual([])
    }

    const r2 = parseQuery(`
      // Örnek tablo sorgusu
      TABLE durum AS "Durum", tarih, oncelik
      FROM #proje AND -"Arşiv"
      WHERE durum = "aktif" AND tarih >= 2026-01-01
      SORT tarih DESC, oncelik ASC
      LIMIT 20
    `)
    expect(r2.ok).toBe(true)
    if (r2.ok) {
      expect(r2.query.view).toBe('table')
      expect(r2.query.withoutId).toBe(false)
      expect(r2.query.columns).toEqual([
        { key: 'durum', label: 'Durum' },
        { key: 'tarih', label: 'tarih' },
        { key: 'oncelik', label: 'oncelik' }
      ])
      expect(r2.query.sort).toEqual([
        { field: 'tarih', direction: 'desc' },
        { field: 'oncelik', direction: 'asc' }
      ])
      expect(r2.query.limit).toBe(20)
    }
  })

  it('TABLE WITHOUT ID ve küçük harfli anahtar sözcükleri destekler', () => {
    const r = parseQuery('table without id file.name as "Not", durum limit 5')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.query.withoutId).toBe(true)
      expect(r.query.columns).toEqual([
        { key: 'file.name', label: 'Not' },
        { key: 'durum', label: 'durum' }
      ])
      expect(r.query.limit).toBe(5)
    }
  })

  it('sözdizimi hatalarında satır ve sütun bildirir', () => {
    const empty = parseQuery('   \n  ')
    expect(empty.ok).toBe(false)
    if (!empty.ok && empty.kind === 'error') {
      expect(empty.line).toBe(1)
      expect(empty.column).toBe(1)
    }

    const badView = parseQuery('\nSELECT foo')
    expect(badView.ok).toBe(false)
    if (!badView.ok && badView.kind === 'error') {
      expect(badView.line).toBe(2)
      expect(badView.column).toBe(1)
    }

    const badChar = parseQuery('LIST\nWHERE a @ 1')
    expect(badChar.ok).toBe(false)
    if (!badChar.ok && badChar.kind === 'error') {
      expect(badChar.code).toBe('unexpected_char')
      expect(badChar.line).toBe(2)
      expect(badChar.column).toBe(9)
    }

    const unclosedStr = parseQuery('LIST\nWHERE durum = "aktif')
    expect(unclosedStr.ok).toBe(false)
    if (!unclosedStr.ok && unclosedStr.kind === 'error') {
      expect(unclosedStr.line).toBe(2)
      expect(unclosedStr.column).toBe(15)
    }

    const unclosedLink = parseQuery('LIST\nFROM [[Sayfa')
    expect(unclosedLink.ok).toBe(false)
    if (!unclosedLink.ok && unclosedLink.kind === 'error') {
      expect(unclosedLink.line).toBe(2)
      expect(unclosedLink.column).toBe(6)
    }

    const badLimit = parseQuery('LIST\nLIMIT abc')
    expect(badLimit.ok).toBe(false)
    if (!badLimit.ok && badLimit.kind === 'error') {
      expect(badLimit.line).toBe(2)
      expect(badLimit.column).toBe(7)
    }

    const trailing = parseQuery('LIST\nLIMIT 5\nEXTRA')
    expect(trailing.ok).toBe(false)
    if (!trailing.ok && trailing.kind === 'error') {
      expect(trailing.line).toBe(3)
      expect(trailing.column).toBe(1)
    }
  })

  it('desteklenmeyen Dataview özelliklerini açıkça bildirir', () => {
    const js = parseQuery('dv.list(dv.pages())', 'dataviewjs')
    expect(js).toEqual({ ok: false, kind: 'unsupported', feature: 'dataviewjs', line: 1, column: 1 })

    const task = parseQuery('TASK FROM #proje', 'dataview')
    expect(task.ok).toBe(false)
    if (!task.ok) {
      expect(task.kind).toBe('unsupported')
      if (task.kind === 'unsupported') expect(task.feature).toBe('TASK')
    }

    const groupBy = parseQuery('LIST\nGROUP BY durum', 'dataview')
    expect(groupBy.ok).toBe(false)
    if (!groupBy.ok) {
      expect(groupBy.kind).toBe('unsupported')
      if (groupBy.kind === 'unsupported') {
        expect(groupBy.feature).toBe('GROUP BY')
        expect(groupBy.line).toBe(2)
      }
    }

    const fnCall = parseQuery('LIST\nWHERE contains(tags, "#proje")', 'dataview')
    expect(fnCall.ok).toBe(false)
    if (!fnCall.ok) {
      expect(fnCall.kind).toBe('unsupported')
      if (fnCall.kind === 'unsupported') {
        expect(fnCall.feature).toBe('contains(...)')
        expect(fnCall.line).toBe(2)
      }
    }
  })
})

describe('evaluateQuery', () => {
  const run = (src: string) => {
    const parsed = parseQuery(src)
    if (!parsed.ok) throw new Error(`Beklenmeyen ayrıştırma hatası: ${JSON.stringify(parsed)}`)
    return evaluateQuery(parsed.query, RECORDS)
  }

  it('FROM #etiket ile (iç içe etiket ve Türkçe harf duyarsız) filtreler', () => {
    expect(run('LIST FROM #proje').rows.map((r) => r.id)).toEqual(['p1', 'p2', 'p3'])
    expect(run('LIST FROM #PROJE/AKTİF').rows.map((r) => r.id)).toEqual(['p1'])
    expect(run('LIST FROM #indeks OR #taslak').rows.map((r) => r.id)).toEqual(['p2', 'p4'])
    expect(run('LIST FROM #proje AND -#arşiv').rows.map((r) => r.id)).toEqual(['p1', 'p2'])
  })

  it('FROM "Klasör" yalnızca o klasörün altındaki notları eşleştirir', () => {
    expect(run('LIST FROM "Projeler"').rows.map((r) => r.id)).toEqual(['p1', 'p2'])
    expect(run('LIST FROM "Projeler/"').rows.map((r) => r.id)).toEqual(['p1', 'p2'])
  })

  it('FROM [[Sayfa]] geri bağlantıları (başlık ve alias ile) eşleştirir', () => {
    expect(run('LIST FROM [[Merkez]]').rows.map((r) => r.id)).toEqual(['p1', 'p2', 'p5'])
    expect(run('LIST FROM [[Ana Merkez]]').rows.map((r) => r.id)).toEqual(['p1', 'p2', 'p5'])
  })

  it('WHERE karşılaştırmalarını, tarihleri, dizileri ve önceliği doğru değerlendirir', () => {
    expect(run('LIST WHERE durum = "aktif" AND tarih >= 2026-01-01').rows.map((r) => r.id)).toEqual(['p1'])
    expect(run('LIST WHERE durum = "beklemede" OR oncelik = 1').rows.map((r) => r.id)).toEqual(['p1', 'p2'])
    expect(run('LIST WHERE tamamlandi = true').rows.map((r) => r.id)).toEqual(['p3'])
    expect(run('LIST WHERE tamamlandi').rows.map((r) => r.id)).toEqual(['p3'])
    expect(run('LIST WHERE tarih = null').rows.map((r) => r.id)).toEqual(['p4', 'p5'])
    expect(run('LIST WHERE tags CONTAINS #önemli').rows.map((r) => r.id)).toEqual(['p1'])
    expect(run('LIST WHERE notlar CONTAINS "hızlı"').rows.map((r) => r.id)).toEqual(['p4'])
    expect(run('LIST WHERE created >= 2026-01-01').rows.map((r) => r.id)).toEqual(['p1', 'p4', 'p5'])
  })

  it('SORT ve LIMIT sıralamayı doğru yapar, boş değerler sona düşer', () => {
    const asc = run('LIST SORT oncelik ASC')
    expect(asc.rows.map((r) => r.id)).toEqual(['p1', 'p3', 'p2', 'p4', 'p5'])

    const desc = run('LIST SORT oncelik DESC')
    expect(desc.rows.map((r) => r.id)).toEqual(['p2', 'p3', 'p1', 'p4', 'p5'])

    const lim = run('LIST FROM #proje SORT tarih DESC LIMIT 2')
    expect(lim.rows.map((r) => r.id)).toEqual(['p1', 'p2'])
    expect(lim.totalMatched).toBe(3)
  })

  it('TABLE sütunlarını ve yerleşik file.* alanlarını döndürür', () => {
    const res = run('TABLE durum, file.folder AS "Klasör", tags FROM "Projeler" SORT oncelik ASC')
    expect(res.view).toBe('table')
    expect(res.columns).toEqual([
      { key: 'durum', label: 'durum' },
      { key: 'file.folder', label: 'Klasör' },
      { key: 'tags', label: 'tags' }
    ])
    expect(res.rows[0]?.cells).toEqual({
      durum: 'aktif',
      'file.folder': 'Projeler',
      tags: ['proje', 'proje/aktif', 'önemli']
    })
  })

  it('formatQueryValue değerleri okunur metne çevirir', () => {
    expect(formatQueryValue(null)).toBe('—')
    expect(formatQueryValue(undefined)).toBe('—')
    expect(formatQueryValue(true)).toBe('✓')
    expect(formatQueryValue(false)).toBe('✗')
    expect(formatQueryValue(['a', 'b'])).toBe('a, b')
    expect(formatQueryValue('2026-03-10T14:00:00.000Z')).toBe('2026-03-10')
    expect(formatQueryValue(42)).toBe('42')
  })
})
