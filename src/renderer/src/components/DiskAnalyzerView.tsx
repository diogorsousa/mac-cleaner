import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  HardDrive,
  Loader2,
  ScanSearch
} from 'lucide-react'
import type { DiskEntry, DiskProgress, FullDiskScanResult } from '../../../preload/index'
import { formatBytes } from './AppsView'

interface DiskAnalyzerViewProps {
  scanResult: FullDiskScanResult | null
  isScanning: boolean
  progress: DiskProgress | null
  error: string | null
  onStartScan: () => void
}

interface TreemapRect {
  entry: DiskEntry
  x: number
  y: number
  w: number
  h: number
  color: string
}

const TILE_COLORS = [
  '#0a84ff',
  '#30b0c7',
  '#34c759',
  '#ff9f0a',
  '#ff6482',
  '#bf5af2',
  '#5e5ce6',
  '#64d2ff',
  '#ac8e68',
  '#8e8e93'
]

function layoutTreemap(entries: DiskEntry[]): TreemapRect[] {
  const valid = entries.filter((e) => e.sizeBytes > 0)
  if (valid.length === 0) return []

  const rects: TreemapRect[] = []

  function partition(
    items: DiskEntry[],
    x: number,
    y: number,
    w: number,
    h: number,
    colorOffset: number
  ): void {
    if (items.length === 0 || w <= 0 || h <= 0) return
    if (items.length === 1) {
      rects.push({
        entry: items[0],
        x,
        y,
        w,
        h,
        color: TILE_COLORS[colorOffset % TILE_COLORS.length]
      })
      return
    }

    const total = items.reduce((sum, item) => sum + item.sizeBytes, 0)
    if (total <= 0) return

    let acc = 0
    let splitIdx = 1
    for (let i = 0; i < items.length - 1; i++) {
      acc += items[i].sizeBytes
      splitIdx = i + 1
      if (acc >= total * 0.5) break
    }

    const first = items.slice(0, splitIdx)
    const second = items.slice(splitIdx)
    const firstSum = first.reduce((sum, item) => sum + item.sizeBytes, 0)
    const ratio = firstSum / total

    if (w >= h) {
      const w1 = w * ratio
      partition(first, x, y, w1, h, colorOffset)
      partition(second, x + w1, y, w - w1, h, colorOffset + first.length)
    } else {
      const h1 = h * ratio
      partition(first, x, y, w, h1, colorOffset)
      partition(second, x, y + h1, w, h - h1, colorOffset + first.length)
    }
  }

  partition(valid, 0, 0, 100, 100, 0)
  return rects
}

function buildBreadcrumbs(targetPath: string): { label: string; path: string }[] {
  if (targetPath === '/') return [{ label: '/', path: '/' }]
  const parts = targetPath.split('/').filter(Boolean)
  const crumbs: { label: string; path: string }[] = [{ label: '/', path: '/' }]
  let current = ''
  for (const part of parts) {
    current += `/${part}`
    crumbs.push({ label: part, path: current })
  }
  return crumbs
}

function getParentPath(targetPath: string): string | null {
  if (targetPath === '/') return null
  const idx = targetPath.lastIndexOf('/')
  if (idx <= 0) return '/'
  return targetPath.slice(0, idx)
}

export default function DiskAnalyzerView({
  scanResult,
  isScanning,
  progress,
  error,
  onStartScan
}: DiskAnalyzerViewProps) {
  const [currentPath, setCurrentPath] = useState('/')
  const [hovered, setHovered] = useState<DiskEntry | null>(null)

  useEffect(() => {
    if (scanResult) {
      setCurrentPath((prev) => (scanResult.tree[prev] ? prev : '/'))
    }
  }, [scanResult])

  useEffect(() => {
    setHovered(null)
  }, [currentPath, scanResult])

  const entries = useMemo(() => {
    if (!scanResult) return []
    return scanResult.tree[currentPath] ?? []
  }, [scanResult, currentPath])

  const rects = useMemo(() => layoutTreemap(entries), [entries])
  const breadcrumbs = useMemo(() => buildBreadcrumbs(currentPath), [currentPath])
  const parentPath = useMemo(() => getParentPath(currentPath), [currentPath])

  const canDrillInto = (entry: DiskEntry): boolean => {
    if (!entry.isDirectory || !scanResult) return false
    const children = scanResult.tree[entry.path]
    return Boolean(children && children.length > 0)
  }

  const usedBytes =
    scanResult && scanResult.diskTotalBytes > 0
      ? Math.max(0, scanResult.diskTotalBytes - scanResult.diskFreeBytes)
      : 0
  const usedPercent =
    scanResult && scanResult.diskTotalBytes > 0
      ? (usedBytes / scanResult.diskTotalBytes) * 100
      : 0

  if (isScanning) {
    const pct = progress?.percent ?? 0
    return (
      <div className="card disk-progress-card">
        <div className="disk-progress-header">
          <div className="disk-progress-title">
            <Loader2 size={16} className="spin detail-icon" />
            <span>A analisar disco completo…</span>
          </div>
          <span className="disk-progress-percent">{pct}%</span>
        </div>

        <div className="disk-capacity-track disk-progress-track">
          <div className="disk-capacity-fill" style={{ width: `${Math.max(2, pct)}%` }} />
        </div>

        <div className="disk-progress-meta">
          <span className="disk-progress-path" title={progress?.currentPath ?? '/'}>
            {progress?.currentPath ?? '/'}
          </span>
          {progress && (
            <span className="disk-progress-counts">
              {progress.completedRoots}/{progress.totalRoots} raízes ·{' '}
              {progress.scannedDirs.toLocaleString('pt-PT')} pastas
            </span>
          )}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <HardDrive size={22} />
        </div>
        <div className="empty-state-title">Erro ao analisar o disco</div>
        <div className="empty-state-desc">{error}</div>
        <button type="button" className="btn btn-primary" onClick={onStartScan}>
          Tentar novamente
        </button>
      </div>
    )
  }

  if (!scanResult) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <HardDrive size={22} />
        </div>
        <div className="empty-state-title">Analisar disco completo</div>
        <div className="empty-state-desc">
          Executa o scan completo de <code>/</code> uma única vez para navegar instantaneamente no
          treemap.
        </div>
        <button type="button" className="btn btn-primary" onClick={onStartScan}>
          <ScanSearch size={14} strokeWidth={2} />
          Analisar Disco
        </button>
      </div>
    )
  }

  return (
    <>
      {scanResult.diskTotalBytes > 0 && (
        <div className="card disk-capacity-card">
          <div className="disk-capacity-top">
            <div className="breadcrumbs">
              {parentPath && (
                <button
                  type="button"
                  className="icon-btn"
                  title="Subir um nível"
                  onClick={() => setCurrentPath(parentPath)}
                >
                  <ArrowLeft size={13} />
                </button>
              )}
              {breadcrumbs.map((crumb, idx) => (
                <span key={crumb.path} className="breadcrumb-seg">
                  {idx > 0 && <ChevronRight size={12} className="detail-icon" />}
                  <button
                    type="button"
                    className={`breadcrumb-btn ${idx === breadcrumbs.length - 1 ? 'current' : ''}`}
                    disabled={idx === breadcrumbs.length - 1}
                    onClick={() => setCurrentPath(crumb.path)}
                  >
                    {crumb.label}
                  </button>
                </span>
              ))}
            </div>
            <span className="disk-capacity-meta">
              {formatBytes(usedBytes)} / {formatBytes(scanResult.diskTotalBytes)} ·{' '}
              {formatBytes(scanResult.diskFreeBytes)} livres
            </span>
          </div>
          <div className="disk-capacity-track">
            <div
              className="disk-capacity-fill"
              style={{ width: `${Math.min(100, usedPercent)}%` }}
            />
          </div>
        </div>
      )}

      <div className="card treemap-card">
        <div className="treemap-stage" onMouseLeave={() => setHovered(null)}>
          {rects.length === 0 ? (
            <div className="list-empty">Sem subpastas indexadas neste nível.</div>
          ) : (
            rects.map((rect) => {
              const showLabel = rect.w >= 9 && rect.h >= 12
              const showSize = rect.w >= 11 && rect.h >= 20
              const drillable = canDrillInto(rect.entry)
              return (
                <button
                  key={rect.entry.path}
                  type="button"
                  className={`treemap-tile ${hovered?.path === rect.entry.path ? 'active' : ''}`}
                  style={{
                    left: `${rect.x}%`,
                    top: `${rect.y}%`,
                    width: `${rect.w}%`,
                    height: `${rect.h}%`,
                    backgroundColor: rect.color
                  }}
                  title={`${rect.entry.name} — ${formatBytes(rect.entry.sizeBytes)} (${rect.entry.percent.toFixed(1)}%)`}
                  onMouseEnter={() => setHovered(rect.entry)}
                  onClick={() => {
                    if (drillable) {
                      setCurrentPath(rect.entry.path)
                    } else {
                      window.api.openDiskPath(rect.entry.path)
                    }
                  }}
                >
                  {showLabel && (
                    <span className="treemap-tile-name">{rect.entry.name}</span>
                  )}
                  {showSize && (
                    <span className="treemap-tile-size">
                      {formatBytes(rect.entry.sizeBytes)}
                    </span>
                  )}
                </button>
              )
            })
          )}
        </div>

        <div className="treemap-status">
          {hovered ? (
            <>
              <div className="treemap-status-left">
                {hovered.isDirectory ? (
                  <Folder size={13} className="detail-icon" />
                ) : (
                  <File size={13} className="detail-icon" />
                )}
                <span className="treemap-status-name">{hovered.name}</span>
                <span className="treemap-status-meta">
                  {formatBytes(hovered.sizeBytes)} · {hovered.percent.toFixed(1)}%
                </span>
              </div>
              <button
                type="button"
                className="icon-btn"
                title="Abrir no Finder"
                onClick={() => window.api.openDiskPath(hovered.path)}
              >
                <FolderOpen size={13} />
              </button>
            </>
          ) : (
            <span className="treemap-status-hint">
              Passe o rato para inspecionar · Clique numa pasta para navegar instantaneamente
            </span>
          )}
        </div>
      </div>

      {entries.length > 0 && (
        <div className="grouped-list">
          {entries.slice(0, 15).map((entry, idx) => {
            const drillable = canDrillInto(entry)
            return (
              <div key={entry.path} className="summary-row treemap-legend-row">
                <button
                  type="button"
                  className="treemap-legend-btn"
                  disabled={!drillable}
                  onClick={() => drillable && setCurrentPath(entry.path)}
                >
                  <span
                    className="legend-dot"
                    style={{ backgroundColor: TILE_COLORS[idx % TILE_COLORS.length] }}
                  />
                  {entry.isDirectory ? (
                    <Folder size={13} className="detail-icon" />
                  ) : (
                    <File size={13} className="detail-icon" />
                  )}
                  <span className="detail-path">{entry.name}</span>
                </button>
                <div className="detail-row-right">
                  <span className="tree-percent">
                    {entry.percent >= 1 ? `${entry.percent.toFixed(0)}%` : '<1%'}
                  </span>
                  <span className="tree-size">{formatBytes(entry.sizeBytes)}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    title={entry.isDirectory ? 'Abrir pasta no Finder' : 'Mostrar no Finder'}
                    onClick={() => window.api.openDiskPath(entry.path)}
                  >
                    <FolderOpen size={13} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
