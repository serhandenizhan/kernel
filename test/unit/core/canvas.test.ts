import { describe, expect, it } from 'vitest'
import {
  canvasNoteRefs,
  edgePath,
  emptyCanvas,
  fitViewport,
  nodeAnchor,
  normalizeCanvas,
  OBSIDIAN_COLORS,
  parseCanvas,
  resolveCanvasColor,
  serializeCanvas
} from '../../../src/core/canvas'

describe('core/canvas', () => {
  it('boş metni boş tuval olarak çözümler', () => {
    expect(parseCanvas('')).toEqual({ nodes: [], edges: [] })
    expect(parseCanvas('   \n  ')).toEqual({ nodes: [], edges: [] })
  })

  it('geçersiz JSON veya nesne olmayan kök için null döner', () => {
    expect(parseCanvas('{bozuk')).toBeNull()
    expect(parseCanvas('[]')).toBeNull()
    expect(parseCanvas('"metin"')).toBeNull()
    expect(parseCanvas('null')).toBeNull()
  })

  it('bilinen düğüm türlerini ve kenarları normalleştirir', () => {
    const raw = JSON.stringify({
      nodes: [
        { id: 't1', type: 'text', x: 10, y: 20, width: 250, height: 120, text: 'Merhaba', color: '1' },
        { id: 'f1', type: 'file', x: 300, y: 20, width: 280, height: 200, file: 'Notlar/Giriş.md', subpath: '#Özet' },
        { id: 'l1', type: 'link', x: 10, y: 200, width: 220, height: 100, url: 'https://jsoncanvas.org' },
        { id: 'g1', type: 'group', x: -20, y: -20, width: 650, height: 400, label: 'Grup', color: '#4f7cff' }
      ],
      edges: [
        { id: 'e1', fromNode: 't1', fromSide: 'right', toNode: 'f1', toSide: 'left', toEnd: 'arrow', label: 'bağlı' }
      ]
    })
    const parsed = parseCanvas(raw)
    expect(parsed).not.toBeNull()
    expect(parsed!.nodes).toHaveLength(4)
    expect(parsed!.edges).toHaveLength(1)
    expect(parsed!.nodes[1]).toMatchObject({ id: 'f1', type: 'file', file: 'Notlar/Giriş.md', subpath: '#Özet' })
    expect(parsed!.edges[0]).toMatchObject({ id: 'e1', fromSide: 'right', toSide: 'left', toEnd: 'arrow', label: 'bağlı' })
  })

  it('bilinmeyen kök, düğüm ve kenar alanlarını kayıpsız gidiş-dönüş (round-trip) korur', () => {
    const input = {
      customRoot: { version: 9, author: 'obsidian' },
      nodes: [
        {
          id: 'n1',
          type: 'text',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          text: 'Test',
          styleAttributes: { border: 'dashed' },
          unknownProp: [1, 2, 3]
        },
        {
          id: 'n2',
          type: 'customPluginNode',
          x: 300,
          y: 0,
          width: 200,
          height: 100,
          payload: { foo: 'bar' }
        }
      ],
      edges: [
        {
          id: 'e1',
          fromNode: 'n1',
          fromSide: 'right',
          toNode: 'n2',
          toSide: 'left',
          extraEdgeMeta: 'keep-me'
        }
      ]
    }
    const parsed = parseCanvas(JSON.stringify(input))!
    const serialized = serializeCanvas(parsed)
    const reparsed = JSON.parse(serialized)
    expect(reparsed.customRoot).toEqual({ version: 9, author: 'obsidian' })
    expect(reparsed.nodes[0].styleAttributes).toEqual({ border: 'dashed' })
    expect(reparsed.nodes[0].unknownProp).toEqual([1, 2, 3])
    expect(reparsed.nodes[1]).toMatchObject({ id: 'n2', type: 'customPluginNode', payload: { foo: 'bar' } })
    expect(reparsed.edges[0].extraEdgeMeta).toBe('keep-me')
  })

  it('eksik veya bozuk sayısal boyutları güvenli varsayılanlara çeker', () => {
    const c = normalizeCanvas({
      nodes: [{ id: 'a', type: 'text', x: 'bad', y: null, width: 5, height: -10, text: 123 }]
    })
    expect(c.nodes[0]).toMatchObject({ id: 'a', type: 'text', x: 0, y: 0, width: 40, height: 40, text: '123' })
  })

  it('Obsidian renk kodlarını ve hex renkleri çözümler', () => {
    expect(resolveCanvasColor('1')).toBe(OBSIDIAN_COLORS['1'])
    expect(resolveCanvasColor('6')).toBe(OBSIDIAN_COLORS['6'])
    expect(resolveCanvasColor('#4F7CFF')).toBe('#4F7CFF')
    expect(resolveCanvasColor('#abc')).toBe('#abc')
    expect(resolveCanvasColor('invalid')).toBeNull()
    expect(resolveCanvasColor(undefined)).toBeNull()
  })

  it('düğüm kenar bağlantı noktalarını doğru hesaplar', () => {
    const node = { id: '1', type: 'text' as const, x: 100, y: 200, width: 200, height: 100, text: '' }
    expect(nodeAnchor(node, 'top')).toEqual({ x: 200, y: 200 })
    expect(nodeAnchor(node, 'right')).toEqual({ x: 300, y: 250 })
    expect(nodeAnchor(node, 'bottom')).toEqual({ x: 200, y: 300 })
    expect(nodeAnchor(node, 'left')).toEqual({ x: 100, y: 250 })
  })

  it('kenar yolu ve etiket orta noktasını üretir', () => {
    const res = edgePath({ x: 100, y: 50 }, 'right', { x: 300, y: 150 }, 'left')
    expect(res.d).toMatch(/^M 100 50 C /)
    expect(res.labelPos.x).toBe(200)
    expect(res.labelPos.y).toBe(100)
  })

  it('fitViewport tüm düğümleri ekrana sığdırır', () => {
    expect(fitViewport([], 800, 600)).toEqual({ x: 0, y: 0, zoom: 1 })
    const nodes = [
      { id: '1', type: 'text' as const, x: 0, y: 0, width: 400, height: 200, text: '' },
      { id: '2', type: 'text' as const, x: 600, y: 300, width: 200, height: 100, text: '' }
    ]
    const vp = fitViewport(nodes, 1000, 600, 40)
    expect(vp.zoom).toBeGreaterThan(0.2)
    expect(vp.zoom).toBeLessThanOrEqual(1)
  })

  it('canvasNoteRefs dosya düğümlerinden not hedeflerini çıkarır', () => {
    const c = emptyCanvas()
    c.nodes.push(
      { id: '1', type: 'file', x: 0, y: 0, width: 200, height: 100, file: 'Ders/Lineer.md', subpath: '#Tanım' },
      { id: '2', type: 'file', x: 0, y: 0, width: 200, height: 100, file: 'Ders/Lineer.md' },
      { id: '3', type: 'text', x: 0, y: 0, width: 200, height: 100, text: 'Not' }
    )
    expect(canvasNoteRefs(c)).toEqual(['Ders/Lineer'])
  })
})
