import { useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  ScanSearch,
  ScrollText,
  Trash2
} from 'lucide-react'
import type { JunkCategoryGroup, JunkCategoryId } from '../../../preload/index'
import { formatBytes } from './AppsView'

type SortMode = 'size' | 'name'

const CATEGORY_ICON: Record<JunkCategoryId, typeof Trash2> = {
  'user-caches': Database,
  purgeable: HardDrive,
  'system-caches': Database,
  'system-logs': ScrollText,
  'browser-caches': Globe,
  'user-logs': ScrollText,
  screenshots: ImageIcon,
  downloads: Download
}

interface SystemJunkViewProps {
  groups: JunkCategoryGroup[] | null
  isScanning: boolean
  error: string | null
  selectedPaths: Set<string>
  feedback: { type: 'success' | 'error'; message: string } | null
  onScan: () => void
  onSelectedPathsChange: (next: Set<string>) => void
}

export default function SystemJunkView({
  groups,
  isScanning,
  error,
  selectedPaths,
  feedback,
  onScan,
  onSelectedPathsChange
}: SystemJunkViewProps) {
  const [sortMode, setSortMode] = useState<SortMode>('size')
  const [expandedId, setExpandedId] = useState<JunkCategoryId | null>(null)

  const sortedGroups = useMemo(() => {
    if (!groups) return []
    const copy = [...groups]
    if (sortMode === 'size') {
      copy.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
    } else {
      copy.sort((a, b) => a.label.localeCompare(b.label))
    }
    return copy
  }, [groups, sortMode])

  const totalBytes = useMemo(
    () => (groups ? groups.reduce((sum, g) => sum + g.totalSizeBytes, 0) : 0),
    [groups]
  )

  const deletablePaths = useMemo(() => {
    if (!groups) return []
    return groups
      .filter((g) => g.deletable)
      .flatMap((g) => g.entries.filter((e) => e.deletable).map((e) => e.path))
  }, [groups])

  const allSelected =
    deletablePaths.length > 0 && deletablePaths.every((p) => selectedPaths.has(p))

  const toggleAll = (): void => {
    if (allSelected) {
      onSelectedPathsChange(new Set())
    } else {
      onSelectedPathsChange(new Set(deletablePaths))
    }
  }

  const toggleGroup = (group: JunkCategoryGroup): void => {
    if (!group.deletable || group.entries.length === 0) return
    const groupPaths = group.entries.filter((e) => e.deletable).map((e) => e.path)
    const isFull = groupPaths.every((p) => selectedPaths.has(p))
    const next = new Set(selectedPaths)
    if (isFull) {
      for (const p of groupPaths) next.delete(p)
    } else {
      for (const p of groupPaths) next.add(p)
    }
    onSelectedPathsChange(next)
  }

  const toggleEntry = (entryPath: string): void => {
    const next = new Set(selectedPaths)
    if (next.has(entryPath)) {
      next.delete(entryPath)
    } else {
      next.add(entryPath)
    }
    onSelectedPathsChange(next)
  }

  if (isScanning && !groups) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <Loader2 size={22} className="spin" />
        </div>
        <div className="empty-state-title">A analisar lixo do sistema…</div>
        <div className="empty-state-desc">
          A verificar caches, registos, espaço purgável, capturas de ecrã e downloads.
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <Trash2 size={22} />
        </div>
        <div className="empty-state-title">Não foi possível concluir a análise</div>
        <div className="empty-state-desc">{error}</div>
        <button type="button" className="btn btn-primary" onClick={onScan}>
          Tentar novamente
        </button>
      </div>
    )
  }

  if (!groups) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <Trash2 size={22} />
        </div>
        <div className="empty-state-title">Analisar lixo do sistema</div>
        <div className="empty-state-desc">
          Encontra caches de utilizador e navegadores, registos, capturas de ecrã, downloads e
          espaço purgável do macOS.
        </div>
        <button type="button" className="btn btn-primary" onClick={onScan}>
          <ScanSearch size={14} strokeWidth={2} />
          Analisar Lixo
        </button>
      </div>
    )
  }

  return (
    <>
      <div className="junk-summary">
        <span className="junk-summary-label">Encontrou Lixo</span>
        <span className="junk-summary-value">{formatBytes(totalBytes)}</span>
      </div>

      {feedback && (
        <div className={`feedback-banner ${feedback.type}`}>
          {feedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="leftovers-controls">
        {deletablePaths.length > 0 ? (
          <button type="button" className="btn" onClick={toggleAll}>
            {allSelected ? 'Desmarcar Todos' : 'Selecionar Todos'}
          </button>
        ) : (
          <span />
        )}

        <label className="sort-control">
          <select
            className="macos-select"
            value={sortMode}
            aria-label="Ordenar lixo do sistema"
            onChange={(e) => setSortMode(e.target.value as SortMode)}
          >
            <option value="size">Ordenar por Tamanho</option>
            <option value="name">Ordenar por Nome</option>
          </select>
        </label>
      </div>

      <div className="grouped-list">
        {sortedGroups.map((group) => {
          const Icon = CATEGORY_ICON[group.id]
          const hasEntries = group.entries.length > 0
          const isExpanded = hasEntries && expandedId === group.id
          const groupPaths = group.deletable
            ? group.entries.filter((e) => e.deletable).map((e) => e.path)
            : []
          const selectedCount = groupPaths.filter((p) => selectedPaths.has(p)).length
          const isFull = groupPaths.length > 0 && selectedCount === groupPaths.length
          const isPartial = selectedCount > 0 && !isFull

          return (
            <div key={group.id} className="app-row-group">
              <div className={`app-row ${isExpanded ? 'expanded' : ''}`}>
                <label
                  className="checkbox-wrap"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Selecionar ${group.label}`}
                  title={group.note}
                >
                  <input
                    type="checkbox"
                    className="macos-checkbox"
                    checked={isFull}
                    disabled={!group.deletable || groupPaths.length === 0}
                    ref={(el) => {
                      if (el) el.indeterminate = isPartial
                    }}
                    onChange={() => toggleGroup(group)}
                  />
                </label>

                <button
                  type="button"
                  className="app-row-trigger"
                  disabled={!hasEntries}
                  onClick={() => hasEntries && setExpandedId(isExpanded ? null : group.id)}
                >
                  <div className="app-row-left">
                    <div className={`icon-badge ${!group.deletable ? 'muted-badge' : ''}`}>
                      <Icon size={15} />
                    </div>
                    <div className="app-row-info">
                      <div className="app-row-title">{group.label}</div>
                      {group.note && <div className="app-row-sub">{group.note}</div>}
                    </div>
                  </div>

                  <div className="leftover-right">
                    <span className="size-value">{formatBytes(group.totalSizeBytes)}</span>
                    <span className="chevron">
                      {!hasEntries ? (
                        <span className="chevron-spacer" />
                      ) : isExpanded ? (
                        <ChevronDown size={14} />
                      ) : (
                        <ChevronRight size={14} />
                      )}
                    </span>
                  </div>
                </button>
              </div>

              {isExpanded && (
                <div className="app-details">
                  {group.entries.map((entry) => (
                    <div key={entry.path} className="summary-row">
                      <div className="detail-row-left">
                        <input
                          type="checkbox"
                          className="macos-checkbox"
                          checked={selectedPaths.has(entry.path)}
                          disabled={!entry.deletable}
                          aria-label={`Selecionar ${entry.name}`}
                          onChange={() => toggleEntry(entry.path)}
                        />
                        {entry.isDirectory ? (
                          <Folder size={13} className="detail-icon" />
                        ) : (
                          <FileText size={13} className="detail-icon" />
                        )}
                        <span className="detail-path" title={entry.path}>
                          {entry.name}
                        </span>
                      </div>
                      <div className="detail-row-right">
                        <span className="detail-size">{formatBytes(entry.sizeBytes)}</span>
                        <button
                          type="button"
                          className="icon-btn"
                          title={entry.isDirectory ? 'Abrir pasta no Finder' : 'Mostrar no Finder'}
                          onClick={() =>
                            entry.isDirectory
                              ? window.api.openFolder(entry.path)
                              : window.api.showInFolder(entry.path)
                          }
                        >
                          <FolderOpen size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
