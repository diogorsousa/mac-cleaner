import { useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  PackageX,
  ScanSearch
} from 'lucide-react'
import type { LeftoverGroup } from '../../../preload/index'
import { formatBytes } from './AppsView'

type SortMode = 'size' | 'name'

interface LeftoversViewProps {
  groups: LeftoverGroup[] | null
  isScanning: boolean
  error: string | null
  selectedPaths: Set<string>
  feedback: { type: 'success' | 'error'; message: string } | null
  onScan: () => void
  onSelectedPathsChange: (next: Set<string>) => void
}

export default function LeftoversView({
  groups,
  isScanning,
  error,
  selectedPaths,
  feedback,
  onScan,
  onSelectedPathsChange
}: LeftoversViewProps) {
  const [sortMode, setSortMode] = useState<SortMode>('size')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const sortedGroups = useMemo(() => {
    if (!groups) return []
    const copy = [...groups]
    if (sortMode === 'size') {
      copy.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
    } else {
      copy.sort((a, b) => a.id.localeCompare(b.id))
    }
    return copy
  }, [groups, sortMode])

  const allPaths = useMemo(() => {
    if (!groups) return []
    return groups.flatMap((g) => g.entries.map((e) => e.path))
  }, [groups])

  const allSelected = allPaths.length > 0 && allPaths.every((p) => selectedPaths.has(p))

  const toggleAll = (): void => {
    if (allSelected) {
      onSelectedPathsChange(new Set())
    } else {
      onSelectedPathsChange(new Set(allPaths))
    }
  }

  const toggleGroup = (group: LeftoverGroup): void => {
    const groupPaths = group.entries.map((e) => e.path)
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
        <div className="empty-state-title">A procurar restos em ~/Library…</div>
        <div className="empty-state-desc">
          A comparar pastas de utilizador com as aplicações atualmente instaladas no Mac.
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <PackageX size={22} />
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
          <PackageX size={22} />
        </div>
        <div className="empty-state-title">Detetar restos de aplicações</div>
        <div className="empty-state-desc">
          Quando remove aplicações movendo-as para o Lixo, ficam restos em <code>~/Library</code>.
          Esta análise ignora ficheiros da Apple e de apps atualmente instaladas.
        </div>
        <button type="button" className="btn btn-primary" onClick={onScan}>
          <ScanSearch size={14} strokeWidth={2} />
          Analisar Restos
        </button>
      </div>
    )
  }

  return (
    <>
      {feedback && (
        <div className={`feedback-banner ${feedback.type}`}>
          {feedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{feedback.message}</span>
        </div>
      )}

      {sortedGroups.length > 0 && (
        <div className="leftovers-controls">
          <button type="button" className="btn" onClick={toggleAll}>
            {allSelected ? 'Desmarcar Todos' : 'Selecionar Todos'}
          </button>

          <label className="sort-control">
            <select
              className="macos-select"
              value={sortMode}
              aria-label="Ordenar restos"
              onChange={(e) => setSortMode(e.target.value as SortMode)}
            >
              <option value="size">Ordenar por Tamanho</option>
              <option value="name">Ordenar por Nome</option>
            </select>
          </label>
        </div>
      )}

      <div className="grouped-list">
        {sortedGroups.length === 0 ? (
          <div className="list-empty">
            Nenhum resto de aplicação detetado em ~/Library. O seu Mac está limpo!
          </div>
        ) : (
          sortedGroups.map((group) => {
            const isExpanded = expandedId === group.id
            const groupPaths = group.entries.map((e) => e.path)
            const selectedCount = groupPaths.filter((p) => selectedPaths.has(p)).length
            const isFull = selectedCount === groupPaths.length
            const isPartial = selectedCount > 0 && !isFull

            return (
              <div key={group.id} className="app-row-group">
                <div className={`app-row ${isExpanded ? 'expanded' : ''}`}>
                  <label
                    className="checkbox-wrap"
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Selecionar ${group.id}`}
                  >
                    <input
                      type="checkbox"
                      className="macos-checkbox"
                      checked={isFull}
                      ref={(el) => {
                        if (el) el.indeterminate = isPartial
                      }}
                      onChange={() => toggleGroup(group)}
                    />
                  </label>

                  <button
                    type="button"
                    className="app-row-trigger"
                    onClick={() => setExpandedId(isExpanded ? null : group.id)}
                  >
                    <div className="app-row-left">
                      <div className="leftover-icon" aria-hidden="true">
                        ?
                      </div>
                      <div className="app-row-info">
                        <div className="app-row-title">{group.id}</div>
                        <div className="app-row-sub">
                          {group.entries.length}{' '}
                          {group.entries.length === 1 ? 'item' : 'itens'} em Library
                        </div>
                      </div>
                    </div>

                    <div className="leftover-right">
                      <span className="size-value">{formatBytes(group.totalSizeBytes)}</span>
                      <span className="chevron">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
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
                            aria-label={`Selecionar ${entry.name}`}
                            onChange={() => toggleEntry(entry.path)}
                          />
                          {entry.isDirectory ? (
                            <Folder size={13} className="detail-icon" />
                          ) : (
                            <FileText size={13} className="detail-icon" />
                          )}
                          <span className="badge badge-category">{entry.category}</span>
                          <span className="detail-path" title={entry.path}>
                            {entry.name}
                          </span>
                        </div>
                        <div className="detail-row-right">
                          <span className="detail-size">{formatBytes(entry.sizeBytes)}</span>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Abrir pasta no Finder"
                            onClick={() => window.api.openFolder(entry.path)}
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
          })
        )}
      </div>
    </>
  )
}
