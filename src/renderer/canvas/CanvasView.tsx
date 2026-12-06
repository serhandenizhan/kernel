import { markdownToDoc } from '@core/markdown/parse'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react'
import type { TreeNode } from '@shared/types'
import {
  edgePath,
  emptyCanvas,
  fitViewport,
  nearestSide,
  nodeAnchor,
  OBSIDIAN_COLORS,
  parseCanvas,
  resolveCanvasColor,
  serializeCanvas,
  type CanvasData,
  type CanvasEdge,
  type CanvasNode,
  type CanvasSide
} from '@core/canvas'
import { kernel } from '../lib/kernel'
import { useT } from '../lib/i18n'
import { modKey } from '../lib/platform'
import { useStore } from '../state/store'
import { extraFlushes } from '../editor/Editor'
import { Icon } from '../assets/icons'
import { CanvasFileCard, FilePreviewBody } from './CanvasFileCard'
import { CanvasNotePicker } from './CanvasNotePicker'

const SIDES: CanvasSide[] = ['top', 'right', 'bottom', 'left']
const MIN_ZOOM = 0.15
const MAX_ZOOM = 2.5
const HISTORY_LIMIT = 50
const AUTOSAVE_MS = 450

function genId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

function nodeInRect(n: CanvasNode, x1: number, y1: number, x2: number, y2: number): boolean {
  return n.x < x2 && x1 < n.x + n.width && n.y < y2 && y1 < n.y + n.height
}

function findTreeNode(nodes: TreeNode[], id: string): TreeNode | null {
  for (const n of nodes) {
    if (n.id === id) return n
    const c = findTreeNode(n.children, id)
    if (c) return c
  }
  return null
}

type SaveStatus = 'saved' | 'saving' | 'error'

type Interaction =
  | { kind: 'pan'; startX: number; startY: number; origX: number; origY: number }
  | { kind: 'marquee'; startX: number; startY: number; curX: number; curY: number }
  | { kind: 'move'; startX: number; startY: number; origPos: Map<string, { x: number; y: number }>; snapshot: CanvasData; moved: boolean }
  | { kind: 'resize'; id: string; startX: number; startY: number; origW: number; origH: number; minW: number; minH: number; snapshot: CanvasData; resized: boolean }
  | { kind: 'connect'; fromNode: string; fromSide: CanvasSide; curX: number; curY: number }

export function CanvasView({ canvasId, secondary = false }: { canvasId: string; secondary?: boolean }) {
  const t = useT()
  const stageRef = useRef<HTMLDivElement>(null)
  const [title, setTitle] = useState('')
  const [data, setData] = useState<CanvasData>(emptyCanvas)
  const [loadError, setLoadError] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  const [viewport, setViewport] = useState({ x: 80, y: 80, zoom: 1 })
  const [selectedNodes, setSelectedNodes] = useState<Set<string>>(() => new Set())
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [colorInput, setColorInput] = useState('')

  // Geri al / yinele yığınları
  const [past, setPast] = useState<CanvasData[]>([])
  const [future, setFuture] = useState<CanvasData[]>([])

  const [interaction, setInteraction] = useState<Interaction | null>(null)

  const dataRef = useRef(data)
  dataRef.current = data
  const dirtyRef = useRef(false)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const editSnapshotRef = useRef<CanvasData | null>(null)

  const writeNow = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    if (!dirtyRef.current || loadError) return true
    setSaveStatus('saving')
    try {
      await kernel.canvas.write(canvasId, serializeCanvas(dataRef.current))
      dirtyRef.current = false
      setSaveStatus('saved')
      return true
    } catch {
      setSaveStatus('error')
      return false
    }
  }, [canvasId, loadError])

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true
    setSaveStatus('saving')
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      void writeNow()
    }, AUTOSAVE_MS)
  }, [writeNow])

  // Uygulama kapanışında veya tuval değişiminde bekleyen kaydı diske yaz
  useEffect(() => {
    extraFlushes.add(writeNow)
    return () => {
      extraFlushes.delete(writeNow)
      void writeNow()
    }
  }, [writeNow])

  const loadFromDisk = useCallback(async () => {
    try {
      const file = await kernel.canvas.read(canvasId)
      setTitle(file.title)
      const parsed = parseCanvas(file.raw)
      if (!parsed) {
        setLoadError(true)
        setLoaded(true)
        return
      }
      setLoadError(false)
      setData(parsed)
      dirtyRef.current = false
      setSaveStatus('saved')
      setLoaded(true)
    } catch {
      setLoadError(true)
      setLoaded(true)
    }
  }, [canvasId])

  useEffect(() => {
    setLoaded(false)
    setPast([])
    setFuture([])
    setSelectedNodes(new Set())
    setSelectedEdge(null)
    setEditingId(null)
    setEditingEdgeId(null)
    void loadFromDisk()
    const offExt = kernel.events.onPageChangedExternally((id) => {
      if (id === canvasId) void loadFromDisk()
    })
    return () => offExt()
  }, [canvasId, loadFromDisk])

  const commitChange = useCallback(
    (updater: (prev: CanvasData) => CanvasData, recordUndo = true) => {
      setData((prev) => {
        const next = updater(prev)
        if (next === prev) return prev
        if (recordUndo) {
          setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), prev])
          setFuture([])
        }
        return next
      })
      scheduleSave()
    },
    [scheduleSave]
  )

  const undo = useCallback(() => {
    setPast((p) => {
      if (!p.length) return p
      const prev = p[p.length - 1]!
      setFuture((f) => [dataRef.current, ...f].slice(0, HISTORY_LIMIT))
      setData(prev)
      scheduleSave()
      return p.slice(0, -1)
    })
  }, [scheduleSave])

  const redo = useCallback(() => {
    setFuture((f) => {
      if (!f.length) return f
      const next = f[0]!
      setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), dataRef.current])
      setData(next)
      scheduleSave()
      return f.slice(1)
    })
  }, [scheduleSave])

  const deleteSelection = useCallback(() => {
    if (selectedNodes.size === 0 && !selectedEdge) return
    commitChange((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => !selectedNodes.has(n.id)),
      edges: prev.edges.filter((e) => e.id !== selectedEdge && !selectedNodes.has(e.fromNode) && !selectedNodes.has(e.toNode))
    }))
    setSelectedNodes(new Set())
    setSelectedEdge(null)
  }, [selectedNodes, selectedEdge, commitChange])

  // Klavye kısayolları: Cmd+Z, Cmd+Shift+Z, Delete/Backspace
  useEffect(() => {
    if (secondary) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput = target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)
      if (modKey(e) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if (modKey(e) && e.key.toLowerCase() === 'y' && !inInput) {
        e.preventDefault()
        redo()
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !inInput) {
        e.preventDefault()
        deleteSelection()
      }
      // ok tuşları seçili kartları kaydırır (Shift: büyük adım); fareye alternatif
      const step = e.shiftKey ? 50 : 10
      const arrow = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key as string]
      if (arrow && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey && selectedNodes.size > 0) {
        e.preventDefault()
        const [dx, dy] = arrow as [number, number]
        commitChange((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (selectedNodes.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n)) }))
        return
      }
      if (e.key === 'Escape' && !inInput) {
        setSelectedNodes(new Set())
        setSelectedEdge(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [secondary, undo, redo, deleteSelection, selectedNodes, commitChange])

  // Ekran koordinatını tuval dünya koordinatına çevirir
  const toWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = stageRef.current?.getBoundingClientRect()
      if (!rect) return { x: 0, y: 0 }
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom
      }
    },
    [viewport]
  )

  const viewportCenterWorld = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return { x: 100, y: 100 }
    return {
      x: (rect.width / 2 - viewport.x) / viewport.zoom,
      y: (rect.height / 2 - viewport.y) / viewport.zoom
    }
  }, [viewport])

  const addTextNode = useCallback(
    (wx?: number, wy?: number) => {
      const c = wx !== undefined && wy !== undefined ? { x: wx, y: wy } : viewportCenterWorld()
      const id = genId()
      const node: CanvasNode = { id, type: 'text', x: Math.round(c.x - 130), y: Math.round(c.y - 70), width: 260, height: 140, text: '' }
      commitChange((prev) => ({ ...prev, nodes: [...prev.nodes, node] }))
      setSelectedNodes(new Set([id]))
      setSelectedEdge(null)
      setEditingId(id)
    },
    [viewportCenterWorld, commitChange]
  )

  const addFileNode = useCallback(
    (treeNode: TreeNode, wx?: number, wy?: number) => {
      const c = wx !== undefined && wy !== undefined ? { x: wx, y: wy } : viewportCenterWorld()
      const id = genId()
      const node: CanvasNode = { id, type: 'file', x: Math.round(c.x - 150), y: Math.round(c.y - 110), width: 300, height: 220, file: treeNode.path }
      commitChange((prev) => ({ ...prev, nodes: [...prev.nodes, node] }))
      setSelectedNodes(new Set([id]))
      setSelectedEdge(null)
    },
    [viewportCenterWorld, commitChange]
  )

  const addLinkNode = useCallback(() => {
    const c = viewportCenterWorld()
    const id = genId()
    const node: CanvasNode = { id, type: 'link', x: Math.round(c.x - 130), y: Math.round(c.y - 50), width: 260, height: 100, url: 'https://' }
    commitChange((prev) => ({ ...prev, nodes: [...prev.nodes, node] }))
    setSelectedNodes(new Set([id]))
    setSelectedEdge(null)
    setEditingId(id)
  }, [viewportCenterWorld, commitChange])

  const addGroupNode = useCallback(() => {
    const c = viewportCenterWorld()
    const id = genId()
    const node: CanvasNode = { id, type: 'group', x: Math.round(c.x - 220), y: Math.round(c.y - 150), width: 440, height: 300, label: t('canvas.addGroup') }
    commitChange((prev) => ({ ...prev, nodes: [...prev.nodes, node] }))
    setSelectedNodes(new Set([id]))
    setSelectedEdge(null)
  }, [viewportCenterWorld, commitChange, t])

  const zoomBy = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    const cx = clientX !== undefined ? clientX - rect.left : rect.width / 2
    const cy = clientY !== undefined ? clientY - rect.top : rect.height / 2
    setViewport((vp) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, vp.zoom * factor))
      const scale = nextZoom / vp.zoom
      return {
        x: cx - (cx - vp.x) * scale,
        y: cy - (cy - vp.y) * scale,
        zoom: nextZoom
      }
    })
  }, [])

  const handleFit = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    setViewport(fitViewport(dataRef.current.nodes, rect.width, rect.height))
  }, [])

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      const factor = Math.exp(-e.deltaY * 0.005)
      zoomBy(factor, e.clientX, e.clientY)
    } else {
      setViewport((vp) => ({ ...vp, x: vp.x - e.deltaX, y: vp.y - e.deltaY }))
    }
  }

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return
    setEditingId(null)
    setEditingEdgeId(null)
    if (e.shiftKey && e.button === 0) {
      const w = toWorld(e.clientX, e.clientY)
      setInteraction({ kind: 'marquee', startX: w.x, startY: w.y, curX: w.x, curY: w.y })
      return
    }
    setSelectedNodes(new Set())
    setSelectedEdge(null)
    setInteraction({ kind: 'pan', startX: e.clientX, startY: e.clientY, origX: viewport.x, origY: viewport.y })
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction) return
    if (interaction.kind === 'pan') {
      const dx = e.clientX - interaction.startX
      const dy = e.clientY - interaction.startY
      setViewport((vp) => ({ ...vp, x: interaction.origX + dx, y: interaction.origY + dy }))
    } else if (interaction.kind === 'marquee') {
      const w = toWorld(e.clientX, e.clientY)
      setInteraction({ ...interaction, curX: w.x, curY: w.y })
    } else if (interaction.kind === 'move') {
      const dx = (e.clientX - interaction.startX) / viewport.zoom
      const dy = (e.clientY - interaction.startY) / viewport.zoom
      if (!interaction.moved && Math.hypot(dx, dy) > 2) interaction.moved = true
      setData((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          const o = interaction.origPos.get(n.id)
          return o ? { ...n, x: Math.round(o.x + dx), y: Math.round(o.y + dy) } : n
        })
      }))
    } else if (interaction.kind === 'resize') {
      const dx = (e.clientX - interaction.startX) / viewport.zoom
      const dy = (e.clientY - interaction.startY) / viewport.zoom
      if (!interaction.resized && Math.hypot(dx, dy) > 1) interaction.resized = true
      setData((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === interaction.id
            ? { ...n, width: Math.max(interaction.minW, Math.round(interaction.origW + dx)), height: Math.max(interaction.minH, Math.round(interaction.origH + dy)) }
            : n
        )
      }))
    } else if (interaction.kind === 'connect') {
      const w = toWorld(e.clientX, e.clientY)
      setInteraction({ ...interaction, curX: w.x, curY: w.y })
    }
  }

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction) return
    if (interaction.kind === 'marquee') {
      const x1 = Math.min(interaction.startX, interaction.curX)
      const y1 = Math.min(interaction.startY, interaction.curY)
      const x2 = Math.max(interaction.startX, interaction.curX)
      const y2 = Math.max(interaction.startY, interaction.curY)
      const hits = dataRef.current.nodes.filter((n) => nodeInRect(n, x1, y1, x2, y2)).map((n) => n.id)
      setSelectedNodes(new Set(hits))
      setSelectedEdge(null)
    } else if (interaction.kind === 'move' && interaction.moved) {
      setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), interaction.snapshot])
      setFuture([])
      scheduleSave()
    } else if (interaction.kind === 'resize' && interaction.resized) {
      setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), interaction.snapshot])
      setFuture([])
      scheduleSave()
    } else if (interaction.kind === 'connect') {
      const w = toWorld(e.clientX, e.clientY)
      const target = [...dataRef.current.nodes]
        .reverse()
        .find((n) => n.id !== interaction.fromNode && w.x >= n.x - 14 && w.x <= n.x + n.width + 14 && w.y >= n.y - 14 && w.y <= n.y + n.height + 14)
      if (target) {
        const toSide = nearestSide(target, w)
        const edge: CanvasEdge = {
          id: genId(),
          fromNode: interaction.fromNode,
          fromSide: interaction.fromSide,
          toNode: target.id,
          toSide,
          toEnd: 'arrow'
        }
        commitChange((prev) => ({ ...prev, edges: [...prev.edges, edge] }))
        setSelectedEdge(edge.id)
        setSelectedNodes(new Set())
      }
    }
    setInteraction(null)
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    const nodeId = e.dataTransfer.getData('text/plain')
    if (!nodeId) return
    const treeNode = findTreeNode(useStore.getState().tree, nodeId)
    if (!treeNode || treeNode.kind === 'canvas') return
    const w = toWorld(e.clientX, e.clientY)
    addFileNode(treeNode, w.x, w.y)
  }

  const applyColor = (color: string | undefined) => {
    if (selectedEdge) {
      commitChange((prev) => ({
        ...prev,
        edges: prev.edges.map((ed) => {
          if (ed.id !== selectedEdge) return ed
          const next = { ...ed }
          if (color) next.color = color
          else delete next.color
          return next
        })
      }))
      return
    }
    if (selectedNodes.size > 0) {
      commitChange((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (!selectedNodes.has(n.id)) return n
          const next = { ...n }
          if (color) next.color = color
          else delete next.color
          return next
        })
      }))
    }
  }

  // Gruplar altta, kartlar üstte çizilir
  const sortedNodes = useMemo(() => {
    const groups = data.nodes.filter((n) => n.type === 'group')
    const others = data.nodes.filter((n) => n.type !== 'group')
    return [...groups, ...others]
  }, [data.nodes])

  const nodeById = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data.nodes])

  const activeEdge = useMemo(() => data.edges.find((e) => e.id === selectedEdge) ?? null, [data.edges, selectedEdge])

  // Bağlantı sürüklerken geçici önizleme yolu
  const connectPreview = useMemo(() => {
    if (interaction?.kind !== 'connect') return null
    const src = nodeById.get(interaction.fromNode)
    if (!src) return null
    const from = nodeAnchor(src, interaction.fromSide)
    const to = { x: interaction.curX, y: interaction.curY }
    const dx = to.x - from.x
    const dy = to.y - from.y
    const toSide: CanvasSide = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom'
    return edgePath(from, interaction.fromSide, to, toSide)
  }, [interaction, nodeById])

  if (loaded && loadError) {
    return (
      <div className="canvas-error" data-testid="canvas-error">
        <Icon name="alert" size={20} />
        <span>{t('canvas.invalidFile')}</span>
      </div>
    )
  }

  return (
    <div className="canvas-root" data-testid="canvas-view" data-canvas-id={canvasId}>
      <div className="canvas-toolbar glass" data-testid="canvas-toolbar">
        <span className="canvas-title" data-testid="canvas-title">
          {title}
        </span>
        <div className="canvas-sep" />
        <button type="button" className="canvas-btn" data-testid="canvas-add-text" onClick={() => addTextNode()}>
          <Icon name="text" size={14} />
          <span>{t('canvas.addText')}</span>
        </button>
        <button type="button" className="canvas-btn" data-testid="canvas-add-note" onClick={() => setPickerOpen(true)}>
          <Icon name="doc" size={14} />
          <span>{t('canvas.addNote')}</span>
        </button>
        <button type="button" className="canvas-btn" data-testid="canvas-add-link" onClick={addLinkNode}>
          <Icon name="link" size={14} />
          <span>{t('canvas.addLink')}</span>
        </button>
        <button type="button" className="canvas-btn" data-testid="canvas-add-group" onClick={addGroupNode}>
          <Icon name="grid" size={14} />
          <span>{t('canvas.addGroup')}</span>
        </button>
        <div className="canvas-sep" />
        <button type="button" className="canvas-btn icon-only" data-testid="canvas-undo" title={t('canvas.undo')} disabled={past.length === 0} onClick={undo}>
          ↶
        </button>
        <button type="button" className="canvas-btn icon-only" data-testid="canvas-redo" title={t('canvas.redo')} disabled={future.length === 0} onClick={redo}>
          ↷
        </button>
        <div className="canvas-sep" />
        <button type="button" className="canvas-btn icon-only" data-testid="canvas-zoom-out" title={t('canvas.zoomOut')} onClick={() => zoomBy(0.85)}>
          −
        </button>
        <span className="canvas-zoom-pct" data-testid="canvas-zoom-pct">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button type="button" className="canvas-btn icon-only" data-testid="canvas-zoom-in" title={t('canvas.zoomIn')} onClick={() => zoomBy(1.18)}>
          +
        </button>
        <button type="button" className="canvas-btn" data-testid="canvas-fit" onClick={handleFit}>
          {t('canvas.fit')}
        </button>
        <div className="canvas-sep" />
        <span className={`canvas-save-pill ${saveStatus}`} data-testid="canvas-save-status">
          {saveStatus === 'saved' ? t('canvas.saved') : saveStatus === 'saving' ? t('canvas.saving') : t('canvas.saveError')}
        </span>
      </div>

      {(selectedNodes.size > 0 || activeEdge) && (
        <div className="canvas-selbar glass" data-testid="canvas-selbar">
          <div className="canvas-colors">
            <button type="button" className="canvas-swatch clear" title={t('canvas.colorNone')} onClick={() => applyColor(undefined)}>
              ×
            </button>
            {(['1', '2', '3', '4', '5', '6'] as const).map((code) => (
              <button
                key={code}
                type="button"
                className="canvas-swatch"
                data-testid={`canvas-color-${code}`}
                style={{ background: OBSIDIAN_COLORS[code] }}
                title={`${t('canvas.color')} ${code}`}
                onClick={() => applyColor(code)}
              />
            ))}
            <input
              className="canvas-color-hex"
              value={colorInput}
              placeholder={t('canvas.colorHexPlaceholder')}
              onChange={(e) => setColorInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && resolveCanvasColor(colorInput.trim())) {
                  applyColor(colorInput.trim())
                  setColorInput('')
                }
              }}
            />
          </div>
          {activeEdge && (
            <>
              <div className="canvas-sep" />
              <input
                className="canvas-edge-input"
                data-testid="canvas-edge-label-input"
                value={activeEdge.label ?? ''}
                placeholder={t('canvas.edgeLabelPlaceholder')}
                onChange={(e) => {
                  const val = e.target.value
                  commitChange((prev) => ({
                    ...prev,
                    edges: prev.edges.map((ed) => (ed.id === activeEdge.id ? { ...ed, label: val || undefined } : ed))
                  }))
                }}
              />
            </>
          )}
          <div className="canvas-sep" />
          <button type="button" className="canvas-btn danger" data-testid="canvas-delete" onClick={deleteSelection}>
            <Icon name="trash" size={14} />
            <span>{t('canvas.delete')}</span>
          </button>
        </div>
      )}

      <div
        ref={stageRef}
        className="canvas-stage"
        data-testid="canvas-stage"
        onWheel={handleWheel}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={(e) => {
          if (e.target !== stageRef.current && !(e.target as HTMLElement).classList.contains('canvas-world')) return
          const w = toWorld(e.clientX, e.clientY)
          addTextNode(w.x, w.y)
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
      >
        {loaded && data.nodes.length === 0 && <div className="canvas-empty-hint">{t('canvas.emptyHint')}</div>}

        <div
          className="canvas-world"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`
          }}
        >
          <svg className="canvas-edges-svg" width="1" height="1">
            <defs>
              <marker id="canvas-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="currentColor" />
              </marker>
            </defs>
            {data.edges.map((edge) => {
              const fromNode = nodeById.get(edge.fromNode)
              const toNode = nodeById.get(edge.toNode)
              if (!fromNode || !toNode) return null
              const fSide = edge.fromSide ?? 'right'
              const tSide = edge.toSide ?? 'left'
              const p = edgePath(nodeAnchor(fromNode, fSide), fSide, nodeAnchor(toNode, tSide), tSide)
              const color = resolveCanvasColor(edge.color) ?? 'var(--muted)'
              const isSel = selectedEdge === edge.id
              return (
                <g
                  key={edge.id}
                  className={`canvas-edge-group${isSel ? ' selected' : ''}`}
                  data-testid="canvas-edge"
                  data-edge-id={edge.id}
                  style={{ color }}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    setSelectedEdge(edge.id)
                    setSelectedNodes(new Set())
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    setSelectedEdge(edge.id)
                    setEditingEdgeId(edge.id)
                  }}
                >
                  <path d={p.d} className="canvas-edge-hit" fill="none" stroke="transparent" strokeWidth={14} />
                  <path
                    d={p.d}
                    className="canvas-edge-path"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={isSel ? 2.5 : 1.8}
                    markerEnd={edge.toEnd !== 'none' ? 'url(#canvas-arrow)' : undefined}
                    markerStart={edge.fromEnd === 'arrow' ? 'url(#canvas-arrow)' : undefined}
                  />
                </g>
              )
            })}
            {connectPreview && <path d={connectPreview.d} className="canvas-edge-preview" fill="none" stroke="var(--accent)" strokeWidth={2} strokeDasharray="5 4" />}
          </svg>

          {/* Kenar etiketleri */}
          {data.edges.map((edge) => {
            if (!edge.label && editingEdgeId !== edge.id) return null
            const fromNode = nodeById.get(edge.fromNode)
            const toNode = nodeById.get(edge.toNode)
            if (!fromNode || !toNode) return null
            const p = edgePath(nodeAnchor(fromNode, edge.fromSide ?? 'right'), edge.fromSide ?? 'right', nodeAnchor(toNode, edge.toSide ?? 'left'), edge.toSide ?? 'left')
            return (
              <div
                key={`lbl-${edge.id}`}
                className="canvas-edge-label"
                style={{ left: p.labelPos.x, top: p.labelPos.y }}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  setSelectedEdge(edge.id)
                  setSelectedNodes(new Set())
                }}
              >
                {editingEdgeId === edge.id ? (
                  <input
                    className="canvas-edge-inline-input"
                    autoFocus
                    value={edge.label ?? ''}
                    onChange={(e) => {
                      const val = e.target.value
                      commitChange((prev) => ({
                        ...prev,
                        edges: prev.edges.map((ed) => (ed.id === edge.id ? { ...ed, label: val || undefined } : ed))
                      }))
                    }}
                    onBlur={() => setEditingEdgeId(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') setEditingEdgeId(null)
                    }}
                  />
                ) : (
                  edge.label
                )}
              </div>
            )
          })}

          {sortedNodes.map((node) => {
            const isSelected = selectedNodes.has(node.id)
            const isEditing = editingId === node.id
            const resolvedColor = resolveCanvasColor(node.color)
            const style: React.CSSProperties = {
              left: node.x,
              top: node.y,
              width: node.width,
              height: node.height,
              ...(resolvedColor ? ({ '--node-color': resolvedColor } as React.CSSProperties) : {})
            }
            return (
              <div
                key={node.id}
                className={`canvas-node type-${node.type}${isSelected ? ' selected' : ''}${resolvedColor ? ' colored' : ''}`}
                data-testid={`canvas-node-${node.type}`}
                data-node-id={node.id}
                style={style}
                onPointerDown={(e) => {
                  if (e.button !== 0 || isEditing) return
                  e.stopPropagation()
                  let nextSel: Set<string>
                  if (e.shiftKey || modKey(e)) {
                    nextSel = new Set(selectedNodes)
                    if (nextSel.has(node.id)) nextSel.delete(node.id)
                    else nextSel.add(node.id)
                    setSelectedNodes(nextSel)
                  } else if (!selectedNodes.has(node.id)) {
                    nextSel = new Set([node.id])
                    setSelectedNodes(nextSel)
                  } else {
                    nextSel = selectedNodes
                  }
                  setSelectedEdge(null)
                  const origPos = new Map<string, { x: number; y: number }>()
                  for (const n of data.nodes) {
                    if (nextSel.has(n.id)) origPos.set(n.id, { x: n.x, y: n.y })
                  }
                  setInteraction({ kind: 'move', startX: e.clientX, startY: e.clientY, origPos, snapshot: data, moved: false })
                }}
                onDoubleClick={(e) => {
                  if (node.type === 'text' || node.type === 'link' || node.type === 'group') {
                    e.stopPropagation()
                    editSnapshotRef.current = data
                    setEditingId(node.id)
                  }
                }}
              >
                {node.type === 'group' && (
                  <div className="canvas-group-header">
                    {isEditing ? (
                      <input
                        className="canvas-group-input"
                        autoFocus
                        value={String(node['label'] ?? '')}
                        placeholder={t('canvas.groupPlaceholder')}
                        onChange={(e) => {
                          const val = e.target.value
                          setData((prev) => ({
                            ...prev,
                            nodes: prev.nodes.map((n) => (n.id === node.id ? { ...n, label: val } : n))
                          }))
                          scheduleSave()
                        }}
                        onBlur={() => {
                          if (editSnapshotRef.current) {
                            setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), editSnapshotRef.current!])
                            setFuture([])
                            editSnapshotRef.current = null
                          }
                          setEditingId(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur()
                        }}
                      />
                    ) : (
                      <span className="canvas-group-label">{String(node['label'] ?? t('canvas.addGroup'))}</span>
                    )}
                  </div>
                )}

                {node.type === 'text' &&
                  (isEditing ? (
                    <textarea
                      className="canvas-text-editor"
                      data-testid="canvas-text-input"
                      autoFocus
                      value={String(node['text'] ?? '')}
                      placeholder={t('canvas.textPlaceholder')}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const val = e.target.value
                        setData((prev) => ({
                          ...prev,
                          nodes: prev.nodes.map((n) => (n.id === node.id ? { ...n, text: val } : n))
                        }))
                        scheduleSave()
                      }}
                      onBlur={() => {
                        if (editSnapshotRef.current && editSnapshotRef.current !== dataRef.current) {
                          setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), editSnapshotRef.current!])
                          setFuture([])
                        }
                        editSnapshotRef.current = null
                        setEditingId(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur()
                      }}
                    />
                  ) : (
                    <div className="canvas-text-body" data-testid="canvas-text-body">
                      {String(node['text'] ?? '') ? <CanvasMarkdown text={String(node['text'])} /> : <span className="canvas-card-muted">{t('canvas.textPlaceholder')}</span>}
                    </div>
                  ))}

                {node.type === 'file' && <CanvasFileCard file={String(node['file'] ?? '')} subpath={typeof node['subpath'] === 'string' ? node['subpath'] : undefined} />}

                {node.type === 'link' && (
                  <div className="canvas-link-body">
                    {isEditing ? (
                      <input
                        className="canvas-link-input"
                        autoFocus
                        value={String(node['url'] ?? '')}
                        placeholder={t('canvas.linkPlaceholder')}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const val = e.target.value
                          setData((prev) => ({
                            ...prev,
                            nodes: prev.nodes.map((n) => (n.id === node.id ? { ...n, url: val } : n))
                          }))
                          scheduleSave()
                        }}
                        onBlur={() => setEditingId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') setEditingId(null)
                        }}
                      />
                    ) : (
                      <a href={String(node['url'] ?? '')} target="_blank" rel="noreferrer" className="canvas-link-url" onPointerDown={(e) => e.stopPropagation()}>
                        <Icon name="link" size={14} />
                        <span>{String(node['url'] ?? '')}</span>
                      </a>
                    )}
                  </div>
                )}

                {node.type !== 'text' && node.type !== 'file' && node.type !== 'link' && node.type !== 'group' && (
                  <div className="canvas-text-body canvas-card-muted">{node.type}</div>
                )}

                {/* 4 kenar bağlantı tutamaçları */}
                {SIDES.map((side) => (
                  <div
                    key={side}
                    className={`canvas-handle handle-${side}`}
                    data-testid={`canvas-handle-${side}`}
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      const a = nodeAnchor(node, side)
                      setInteraction({ kind: 'connect', fromNode: node.id, fromSide: side, curX: a.x, curY: a.y })
                    }}
                  />
                ))}

                {/* Sağ alt boyutlandırma tutamacı */}
                <div
                  className="canvas-resize-handle"
                  data-testid="canvas-resize-handle"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    setInteraction({
                      kind: 'resize',
                      id: node.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origW: node.width,
                      origH: node.height,
                      minW: node.type === 'group' ? 160 : 120,
                      minH: node.type === 'group' ? 100 : 60,
                      snapshot: data,
                      resized: false
                    })
                  }}
                />
              </div>
            )
          })}

          {interaction?.kind === 'marquee' && (
            <div
              className="canvas-marquee"
              style={{
                left: Math.min(interaction.startX, interaction.curX),
                top: Math.min(interaction.startY, interaction.curY),
                width: Math.abs(interaction.curX - interaction.startX),
                height: Math.abs(interaction.curY - interaction.startY)
              }}
            />
          )}
        </div>
      </div>

      {pickerOpen && (
        <CanvasNotePicker
          onClose={() => setPickerOpen(false)}
          onPick={(n) => {
            setPickerOpen(false)
            addFileNode(n)
          }}
        />
      )}
    </div>
  )
}

/** Metin kartının Markdown önizlemesi (düzenlerken ham metin kutusu açılır) */
function CanvasMarkdown({ text }: { text: string }) {
  const doc = useMemo(() => markdownToDoc(text), [text])
  return <FilePreviewBody doc={doc} />
}
