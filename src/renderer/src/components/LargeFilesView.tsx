import { useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Disc,
  FileArchive,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  File,
  FolderOpen,
  HardDrive,
  Loader2,
  ScanSearch
} from 'lucide-react'
import type { LargeFileGroup, LargeFileType } from '../../../preload/index'
import { formatBytes } from './AppsView'

type SortMode = 'size' | 'name'

const MIN_SIZE_OPTIONS = [
  { label: 'Mín. 50 MB', value: 50 * 1024 * 1024 },
  { label: 'Mín. 100 MB', value: 100 * 1024 * 1024 },
  { label: 'Mín. 250 MB', value: 250 * 1024 * 1024 },
  { label: 'Mín. 500 MB', value: 500 * 1024 * 1024 },
  { label: 'Mín. 1 GB', value: 1024 * 1024 * 1024 }
]

const TYPE_ICON: Record<LargeFileType, typeof File> = {
  Vídeos: FileVideo,
  Imagens: FileImage,
  Áudio: FileAudio,
  Arquivos: FileArchive,
  Instaladores: Disc,
  Documentos: FileText,
  Outros: File
}

interface LargeFilesViewProps {
  groups: LargeFileGroup[] | null
  isScanning: boolean
  error: string | null
  minSizeBytes: number
  selectedPaths: Set<string>
  feedback: { type: 'success' | 'error'; message: string } | null
  onMinSizeChange: (bytes: number) => void
  onScan: (minSizeOverride?: number) => void
  onSelectedPathsChange: (next: Set<string>) => void
}

export default function LargeFilesView({
  groups,
  isScanning,
  error,
  minSizeBytes,
  selectedPaths,
  feedback,
  onMinSizeChange,
  onScan,
  onSelectedPathsChange
}: LargeFilesViewProps) {
  const [sortMode, setSortMode] = useState<SortMode>('size')
  const [expandedType, setExpandedType] = useState<LargeFileType | null>(null)

  const sortedGroups = useMemo(() => {
    if (!groups) return []
    const copy = groups.map((g) => ({
      ...g,
      files:
        sortMode === 'size'
          ? [...g.files].sort((a, b) => b.sizeBytes - a.sizeBytes)
          : [...g.files].sort((a, b) => a.name.localeCompare(b.name))
    }))
    if (sortMode === 'size') {
      copy.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
    } else {
      copy.sort((a, b) => a.type.localeCompare(b.type))
    }
    return copy
  }, [groups, sortMode])

  const allPaths = useMemo(() => {
    if (!groups) return []
    return groups.flatMap((g) => g.files.map((f) => f.path))
  }, [groups])

  const allSelected = allPaths.length > 0 && allPaths.every((p) => selectedPaths.has(p))

  const toggleAll = (): void => {
    if (allSelected) {
      onSelectedPathsChange(new Set())
    } else {
      onSelectedPathsChange(new Set(allPaths))
    }
  }

  const toggleGroup = (group: LargeFileGroup): void => {
    const groupPaths = group.files.map((f) => f.path)
    const isFull = groupPaths.every((p) => selectedPaths.has(p))
    const next = new Set(selectedPaths)
    if (isFull) {
      for (const p of groupPaths) next.delete(p)
    } else {
      for (const p of groupPaths) next.add(p)
    }
    onSelectedPathsChange(next)
  }

  const toggleFile = (filePath: string): void => {
    const next = new Set(selectedPaths)
    if (next.has(filePath)) {
      next.delete(filePath)
    } else {
      next.add(filePath)
    }
    onSelectedPathsChange(next)
  }

  if (isScanning && !groups) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <Loader2 size={22} className="spin" />
        </div>
        <div className="empty-state-title">A procurar ficheiros grandes…</div>
        <div className="empty-state-desc">
          A analisar a pasta pessoal e a agrupar os ficheiros encontrados por tipo.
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
        <div className="empty-state-title">Não foi possível concluir a análise</div>
        <div className="empty-state-desc">{error}</div>
        <button type="button" className="btn btn-primary" onClick={() => onScan()}>
          Tentar novamente
        </button>
      </div>
    )
  }

  if (!groups) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <HardDrive size={22} />
        </div>
        <div className="empty-state-title">Encontrar ficheiros grandes</div>
        <div className="empty-state-desc">
          Procura ficheiros pesados na sua pasta pessoal e organiza-os por tipo (Vídeos, Imagens,
          Arquivos, Instaladores, Documentos, Áudio e Outros).
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onScan()}>
          <ScanSearch size={14} strokeWidth={2} />
          Analisar Ficheiros Grandes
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

      <div className="leftovers-controls">
        <div className="controls-left">
          {sortedGroups.length > 0 && (
            <button type="button" className="btn" onClick={toggleAll}>
              {allSelected ? 'Desmarcar Todos' : 'Selecionar Todos'}
            </button>
          )}
          <select
            className="macos-select"
            value={minSizeBytes}
            aria-label="Tamanho mínimo"
            onChange={(e) => {
              const nextSize = Number(e.target.value)
              onMinSizeChange(nextSize)
              onScan(nextSize)
            }}
          >
            {MIN_SIZE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <label className="sort-control">
          <select
            className="macos-select"
            value={sortMode}
            aria-label="Ordenar ficheiros grandes"
            onChange={(e) => setSortMode(e.target.value as SortMode)}
          >
            <option value="size">Ordenar por Tamanho</option>
            <option value="name">Ordenar por Nome</option>
          </select>
        </label>
      </div>

      <div className="grouped-list">
        {sortedGroups.length === 0 ? (
          <div className="list-empty">
            Nenhum ficheiro encontrado acima de {formatBytes(minSizeBytes)}.
          </div>
        ) : (
          sortedGroups.map((group) => {
            const Icon = TYPE_ICON[group.type]
            const isExpanded = expandedType === group.type
            const groupPaths = group.files.map((f) => f.path)
            const selectedCount = groupPaths.filter((p) => selectedPaths.has(p)).length
            const isFull = selectedCount === groupPaths.length
            const isPartial = selectedCount > 0 && !isFull

            return (
              <div key={group.type} className="app-row-group">
                <div className={`app-row ${isExpanded ? 'expanded' : ''}`}>
                  <label
                    className="checkbox-wrap"
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Selecionar ${group.type}`}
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
                    onClick={() => setExpandedType(isExpanded ? null : group.type)}
                  >
                    <div className="app-row-left">
                      <div className="icon-badge">
                        <Icon size={15} />
                      </div>
                      <div className="app-row-info">
                        <div className="app-row-title">{group.type}</div>
                        <div className="app-row-sub">
                          {group.files.length}{' '}
                          {group.files.length === 1 ? 'ficheiro' : 'ficheiros'}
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
                    {group.files.map((file) => (
                      <div key={file.path} className="summary-row">
                        <div className="detail-row-left">
                          <input
                            type="checkbox"
                            className="macos-checkbox"
                            checked={selectedPaths.has(file.path)}
                            aria-label={`Selecionar ${file.name}`}
                            onChange={() => toggleFile(file.path)}
                          />
                          <Icon size={13} className="detail-icon" />
                          <div className="file-meta">
                            <span className="detail-path" title={file.path}>
                              {file.name}
                            </span>
                            <span className="file-dir">{file.displayPath}</span>
                          </div>
                        </div>
                        <div className="detail-row-right">
                          <span className="detail-size">{formatBytes(file.sizeBytes)}</span>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Mostrar no Finder"
                            onClick={() => window.api.showInFolder(file.path)}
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
