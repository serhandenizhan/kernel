import { describe, expect, it } from 'vitest'
import { defaultView, parseView, serializeView } from '@core/views/spec'
import { calendarGrid, filterRows, groupRows, queryViewRows, sortRows, type ViewRow } from '@core/views/query'

const SAMPLE_ROWS: ViewRow[] = [
  {
    id: '1',
    title: 'Görev A',
    path: 'Projeler/Görev A.md',
    tags: ['acil', 'iş'],
    properties: { durum: 'Yapılacak', oncelik: 2, tamam: false, tarih: '2026-12-05' },
    created: '2026-12-01T10:00:00Z',
    updated: '2026-12-02T10:00:00Z'
  },
  {
    id: '2',
    title: 'Görev B',
    path: 'Projeler/Görev B.md',
    tags: ['iş'],
    properties: { durum: 'Devam', oncelik: 1, tamam: false, tarih: '2026-12-10' },
    created: '2026-12-02T10:00:00Z',
    updated: '2026-12-03T10:00:00Z'
  },
  {
    id: '3',
    title: 'Görev C',
    path: 'Projeler/Alt/Görev C.md',
    tags: ['kişisel'],
    properties: { durum: 'Bitti', oncelik: 3, tamam: true, tarih: '2026-12-05' },
    created: '2026-12-03T10:00:00Z',
    updated: '2026-12-04T10:00:00Z'
  },
  {
    id: '4',
    title: 'Başka Klasör',
    path: 'Notlar/Başka Klasör.md',
    tags: ['acil'],
    properties: { durum: 'Yapılacak' },
    created: '2026-12-04T10:00:00Z',
    updated: '2026-12-04T10:00:00Z'
  }
]

describe('views/spec', () => {
  it('geçerli JSON yapılandırmasını ayrıştırır ve serileştirir', () => {
    const raw = JSON.stringify({
      source: { folder: 'Projeler' },
      layout: 'table',
      columns: ['durum', 'oncelik'],
      sort: { field: 'oncelik', dir: 'asc' }
    })
    const res = parseView(raw)
    expect('spec' in res).toBe(true)
    if (!('spec' in res)) return
    expect(res.spec.source.folder).toBe('Projeler')
    expect(res.spec.layout).toBe('table')
    expect(res.spec.columns).toEqual(['durum', 'oncelik'])
    expect(res.spec.sort).toEqual({ field: 'oncelik', dir: 'asc' })

    const again = parseView(serializeView(res.spec))
    expect(again).toEqual(res)
  })

  it('geçerli YAML yapılandırmasını ayrıştırır', () => {
    const yaml = `
source:
  tag: "#iş"
layout: board
groupBy: durum
columns:
  - durum
  - tarih
`
    const res = parseView(yaml)
    expect('spec' in res).toBe(true)
    if (!('spec' in res)) return
    expect(res.spec.source.tag).toBe('iş')
    expect(res.spec.layout).toBe('board')
    expect(res.spec.groupBy).toBe('durum')
    expect(res.spec.columns).toEqual(['durum', 'tarih'])
  })

  it('bozuk sözdizimi veya geçersiz düzen için hata döndürür', () => {
    expect('error' in parseView('{ bozuk: [')).toBe(true)
    expect('error' in parseView('sadece metin')).toBe(true)
    expect('error' in parseView('layout: bilinmeyen')).toBe(true)
    expect('error' in parseView('')).toBe(true)
  })

  it('varsayılan görünüm geçerli bir tablo yapılandırması üretir', () => {
    const def = defaultView()
    expect(def.layout).toBe('table')
    const parsed = parseView(serializeView(def))
    expect('spec' in parsed).toBe(true)
  })
})

describe('views/query', () => {
  it('klasör ve etiket kaynağına göre satırları süzer', () => {
    const byFolder = queryViewRows(SAMPLE_ROWS, { source: { folder: 'Projeler' }, layout: 'table', columns: [] })
    expect(byFolder.map((r) => r.id)).toEqual(['1', '2', '3'])

    const byTag = queryViewRows(SAMPLE_ROWS, { source: { tag: 'acil' }, layout: 'table', columns: [] })
    expect(byTag.map((r) => r.id)).toEqual(['4', '1'])

    const both = queryViewRows(SAMPLE_ROWS, { source: { folder: 'Projeler', tag: 'acil' }, layout: 'table', columns: [] })
    expect(both.map((r) => r.id)).toEqual(['1'])
  })

  it('filtre uygular (eq, neq, contains, empty, notEmpty)', () => {
    expect(filterRows(SAMPLE_ROWS, [{ field: 'durum', op: 'eq', value: 'Yapılacak' }]).map((r) => r.id)).toEqual(['1', '4'])
    expect(filterRows(SAMPLE_ROWS, [{ field: 'durum', op: 'neq', value: 'Yapılacak' }]).map((r) => r.id)).toEqual(['2', '3'])
    expect(filterRows(SAMPLE_ROWS, [{ field: 'tags', op: 'contains', value: 'acil' }]).map((r) => r.id)).toEqual(['1', '4'])
    expect(filterRows(SAMPLE_ROWS, [{ field: 'tarih', op: 'empty' }]).map((r) => r.id)).toEqual(['4'])
    expect(filterRows(SAMPLE_ROWS, [{ field: 'tarih', op: 'notEmpty' }]).map((r) => r.id)).toEqual(['1', '2', '3'])
  })

  it('sayısal ve metin sıralaması yapar, boş değerleri sona atar', () => {
    const asc = sortRows(SAMPLE_ROWS, { field: 'oncelik', dir: 'asc' })
    expect(asc.map((r) => r.id)).toEqual(['2', '1', '3', '4'])

    const desc = sortRows(SAMPLE_ROWS, { field: 'oncelik', dir: 'desc' })
    expect(desc.map((r) => r.id)).toEqual(['3', '1', '2', '4'])
  })

  it('panoda özellik değerine göre gruplar', () => {
    const groups = groupRows(SAMPLE_ROWS, 'durum')
    expect(groups.map((g) => [g.key, g.rows.map((r) => r.id)])).toEqual([
      ['Yapılacak', ['1', '4']],
      ['Devam', ['2']],
      ['Bitti', ['3']]
    ])
  })

  it('takvim ızgarasını pazartesi başlangıçlı oluşturur ve tarihleri yerleştirir', () => {
    const grid = calendarGrid(2026, 12, SAMPLE_ROWS, 'tarih')
    expect(grid.length).toBeGreaterThanOrEqual(35)
    expect(grid.length % 7).toBe(0)
    // 2026-12-05 iki not içerir (Görev A ve Görev C)
    const dec5 = grid.find((c) => c.date === '2026-12-05')
    expect(dec5?.inMonth).toBe(true)
    expect(dec5?.rows.map((r) => r.id)).toEqual(['1', '3'])

    const dec10 = grid.find((c) => c.date === '2026-12-10')
    expect(dec10?.rows.map((r) => r.id)).toEqual(['2'])
  })
})
