import { describe, it, expect } from 'vitest'
import { retargetCanvasFiles } from '@core/canvas'

describe('retargetCanvasFiles', () => {
  it('taşınan dosya yollarını günceller, bilinmeyen alanları korur', () => {
    const raw = JSON.stringify({ nodes: [{ id: '1', type: 'file', file: 'Eski.md', x: 0, y: 0, width: 10, height: 10, ozel: 1 }], edges: [], ek: true })
    const out = retargetCanvasFiles(raw, new Map([['Eski.md', 'Klasör/Yeni.md']]))!
    expect(JSON.parse(out).nodes[0]).toMatchObject({ file: 'Klasör/Yeni.md', ozel: 1 })
    expect(JSON.parse(out).ek).toBe(true)
  })
  it('değişiklik yoksa ya da JSON bozuksa null', () => {
    expect(retargetCanvasFiles('{"nodes":[]}', new Map([['a.md', 'b.md']]))).toBeNull()
    expect(retargetCanvasFiles('{', new Map())).toBeNull()
  })
})
