// Obsidian JSON Canvas v1 (jsoncanvas.org) saf ayrıştırma, normalizasyon, serileştirme ve geometri yardımcıları

export type CanvasSide = 'top' | 'right' | 'bottom' | 'left'
export type CanvasEnd = 'none' | 'arrow'

export interface CanvasNodeBase {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  color?: string
  [key: string]: unknown
}

export interface CanvasTextNode extends CanvasNodeBase {
  type: 'text'
  text: string
}

export interface CanvasFileNode extends CanvasNodeBase {
  type: 'file'
  file: string
  subpath?: string
}

export interface CanvasLinkNode extends CanvasNodeBase {
  type: 'link'
  url: string
}

export interface CanvasGroupNode extends CanvasNodeBase {
  type: 'group'
  label?: string
  background?: string
  backgroundStyle?: string
}

export type CanvasNode = CanvasTextNode | CanvasFileNode | CanvasLinkNode | CanvasGroupNode | CanvasNodeBase

export interface CanvasEdge {
  id: string
  fromNode: string
  fromSide?: CanvasSide
  fromEnd?: CanvasEnd
  toNode: string
  toSide?: CanvasSide
  toEnd?: CanvasEnd
  color?: string
  label?: string
  [key: string]: unknown
}

export interface CanvasData {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  [key: string]: unknown
}

/** Obsidian JSON Canvas v1 hazır renk paleti ("1".."6") */
export const OBSIDIAN_COLORS: Record<'1' | '2' | '3' | '4' | '5' | '6', string> = {
  '1': '#fb464c',
  '2': '#e9973f',
  '3': '#e0de71',
  '4': '#44cf6e',
  '5': '#53dfdd',
  '6': '#a882ff'
}

const SIDES = new Set<string>(['top', 'right', 'bottom', 'left'])
const ENDS = new Set<string>(['none', 'arrow'])
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : fallback
}
const sideOf = (v: unknown): CanvasSide | undefined => (typeof v === 'string' && SIDES.has(v) ? (v as CanvasSide) : undefined)
const endOf = (v: unknown): CanvasEnd | undefined => (typeof v === 'string' && ENDS.has(v) ? (v as CanvasEnd) : undefined)

export function emptyCanvas(): CanvasData {
  return { nodes: [], edges: [] }
}

/** JSON Canvas metnini ayrıştırır; boş metin boş tuval, bozuk JSON null döner */
export function parseCanvas(raw: string): CanvasData | null {
  if (!raw.trim()) return emptyCanvas()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isObj(parsed)) return null
  return normalizeCanvas(parsed)
}

function normalizeNode(raw: Record<string, unknown>, index: number): CanvasNode {
  const id = typeof raw['id'] === 'string' && raw['id'] ? raw['id'] : `node-${index}`
  const type = typeof raw['type'] === 'string' && raw['type'] ? raw['type'] : 'text'
  const x = num(raw['x'], 0)
  const y = num(raw['y'], 0)
  const width = Math.max(40, num(raw['width'], 260))
  const height = Math.max(40, num(raw['height'], 140))

  // Bilinmeyen alanlar gidiş-dönüş (round-trip) için korunur
  const base: CanvasNodeBase = { ...raw, id, type, x, y, width, height }
  if (typeof raw['color'] === 'string' && raw['color']) base.color = raw['color']
  else delete base.color

  if (type === 'text') {
    const text = typeof raw['text'] === 'string' ? raw['text'] : raw['text'] !== undefined && raw['text'] !== null ? String(raw['text']) : ''
    return { ...base, type: 'text', text }
  }
  if (type === 'file') {
    const file = typeof raw['file'] === 'string' ? raw['file'] : ''
    const out: CanvasFileNode = { ...base, type: 'file', file }
    if (typeof raw['subpath'] === 'string' && raw['subpath']) out.subpath = raw['subpath']
    else delete out.subpath
    return out
  }
  if (type === 'link') {
    const url = typeof raw['url'] === 'string' ? raw['url'] : ''
    return { ...base, type: 'link', url }
  }
  if (type === 'group') {
    const out: CanvasGroupNode = { ...base, type: 'group' }
    if (typeof raw['label'] === 'string') out.label = raw['label']
    if (typeof raw['background'] === 'string') out.background = raw['background']
    if (typeof raw['backgroundStyle'] === 'string') out.backgroundStyle = raw['backgroundStyle']
    return out
  }
  return base
}

function normalizeEdge(raw: Record<string, unknown>, index: number): CanvasEdge | null {
  const fromNode = typeof raw['fromNode'] === 'string' ? raw['fromNode'] : ''
  const toNode = typeof raw['toNode'] === 'string' ? raw['toNode'] : ''
  if (!fromNode || !toNode) return null
  const id = typeof raw['id'] === 'string' && raw['id'] ? raw['id'] : `edge-${index}`

  // Bilinmeyen alanlar korunur
  const out: CanvasEdge = { ...raw, id, fromNode, toNode }
  const fromSide = sideOf(raw['fromSide'])
  const toSide = sideOf(raw['toSide'])
  const fromEnd = endOf(raw['fromEnd'])
  const toEnd = endOf(raw['toEnd'])
  if (fromSide) out.fromSide = fromSide
  else delete out.fromSide
  if (toSide) out.toSide = toSide
  else delete out.toSide
  if (fromEnd) out.fromEnd = fromEnd
  else delete out.fromEnd
  if (toEnd) out.toEnd = toEnd
  else delete out.toEnd
  if (typeof raw['color'] === 'string' && raw['color']) out.color = raw['color']
  else delete out.color
  if (typeof raw['label'] === 'string' && raw['label']) out.label = raw['label']
  else delete out.label
  return out
}

/** Ham nesneyi geçerli JSON Canvas v1 yapısına dönüştürür; bilinmeyen alanları korur */
export function normalizeCanvas(raw: Record<string, unknown>): CanvasData {
  const rawNodes = Array.isArray(raw['nodes']) ? raw['nodes'] : []
  const rawEdges = Array.isArray(raw['edges']) ? raw['edges'] : []
  const nodes: CanvasNode[] = []
  for (let i = 0; i < rawNodes.length; i++) {
    const n = rawNodes[i]
    if (isObj(n)) nodes.push(normalizeNode(n, i))
  }
  const edges: CanvasEdge[] = []
  for (let i = 0; i < rawEdges.length; i++) {
    const e = rawEdges[i]
    if (isObj(e)) {
      const norm = normalizeEdge(e, i)
      if (norm) edges.push(norm)
    }
  }
  return { ...raw, nodes, edges }
}

/** Tuval verisini Obsidian uyumlu biçimli JSON metnine serileştirir */
export function serializeCanvas(data: CanvasData): string {
  return JSON.stringify(data, null, 2) + '\n'
}

/** Obsidian renk kodunu ("1".."6") veya hex rengi CSS hex değerine çözümler */
export function resolveCanvasColor(color?: string): string | null {
  if (!color) return null
  if (color in OBSIDIAN_COLORS) return OBSIDIAN_COLORS[color as keyof typeof OBSIDIAN_COLORS]
  if (HEX_COLOR.test(color)) return color
  return null
}

/** Düğümün belirtilen kenarındaki bağlantı noktası koordinatı */
export function nodeAnchor(node: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>, side: CanvasSide): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: node.x + node.width / 2, y: node.y }
    case 'right':
      return { x: node.x + node.width, y: node.y + node.height / 2 }
    case 'bottom':
      return { x: node.x + node.width / 2, y: node.y + node.height }
    case 'left':
      return { x: node.x, y: node.y + node.height / 2 }
  }
}

/** Bir noktaya en yakın düğüm kenarını bulur */
export function nearestSide(node: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>, point: { x: number; y: number }): CanvasSide {
  const sides: CanvasSide[] = ['top', 'right', 'bottom', 'left']
  let best: CanvasSide = 'left'
  let bestDist = Infinity
  for (const s of sides) {
    const a = nodeAnchor(node, s)
    const d = (a.x - point.x) ** 2 + (a.y - point.y) ** 2
    if (d < bestDist) {
      bestDist = d
      best = s
    }
  }
  return best
}

function sideVector(side: CanvasSide): { dx: number; dy: number } {
  switch (side) {
    case 'top':
      return { dx: 0, dy: -1 }
    case 'right':
      return { dx: 1, dy: 0 }
    case 'bottom':
      return { dx: 0, dy: 1 }
    case 'left':
      return { dx: -1, dy: 0 }
  }
}

/** İki bağlantı noktası arasında kübik Bezier SVG yolu ve etiket orta noktasını üretir */
export function edgePath(
  from: { x: number; y: number },
  fromSide: CanvasSide,
  to: { x: number; y: number },
  toSide: CanvasSide
): { d: string; labelPos: { x: number; y: number } } {
  const dist = Math.hypot(to.x - from.x, to.y - from.y)
  const offset = Math.max(40, Math.min(180, dist * 0.45))
  const v1 = sideVector(fromSide)
  const v2 = sideVector(toSide)
  const c1x = from.x + v1.dx * offset
  const c1y = from.y + v1.dy * offset
  const c2x = to.x + v2.dx * offset
  const c2y = to.y + v2.dy * offset
  // t = 0.5 için kübik Bezier orta noktası
  const labelPos = {
    x: 0.125 * from.x + 0.375 * c1x + 0.375 * c2x + 0.125 * to.x,
    y: 0.125 * from.y + 0.375 * c1y + 0.375 * c2y + 0.125 * to.y
  }
  return {
    d: `M ${from.x} ${from.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${to.x} ${to.y}`,
    labelPos
  }
}

/** Tüm düğümleri görünüm alanına sığdıracak pan/zoom değerlerini hesaplar */
export function fitViewport(
  nodes: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>[],
  viewportWidth: number,
  viewportHeight: number,
  padding = 60
): { x: number; y: number; zoom: number } {
  if (!nodes.length || viewportWidth <= 0 || viewportHeight <= 0) return { x: 0, y: 0, zoom: 1 }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + n.width)
    maxY = Math.max(maxY, n.y + n.height)
  }
  const bw = Math.max(1, maxX - minX)
  const bh = Math.max(1, maxY - minY)
  const availW = Math.max(40, viewportWidth - padding * 2)
  const availH = Math.max(40, viewportHeight - padding * 2)
  const zoom = Math.max(0.15, Math.min(1, Math.min(availW / bw, availH / bh)))
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return {
    x: viewportWidth / 2 - cx * zoom,
    y: viewportHeight / 2 - cy * zoom,
    zoom
  }
}

/** Tuvaldeki `file` düğümlerinin referans verdiği not yollarını (.md uzantısız, tekil) döndürür */
export function canvasNoteRefs(data: CanvasData): string[] {
  const seen = new Set<string>()
  for (const n of data.nodes) {
    if (n.type === 'file' && typeof n.file === 'string' && n.file.trim()) {
      seen.add(n.file.trim().replace(/\.md$/i, ''))
    }
  }
  return [...seen]
}

/** Yeniden adlandırma / taşıma: file düğümlerinin yollarını günceller; değişiklik yoksa null */
export function retargetCanvasFiles(raw: string, moves: Map<string, string>): string | null {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isObj(data) || !Array.isArray(data['nodes'])) return null
  let changed = false
  for (const n of data['nodes']) {
    if (!isObj(n) || n['type'] !== 'file' || typeof n['file'] !== 'string') continue
    const next = moves.get(n['file'].normalize('NFC'))
    if (next && next !== n['file']) {
      n['file'] = next
      changed = true
    }
  }
  return changed ? JSON.stringify(data, null, '\t') : null
}
