import { useMemo, useState } from 'react'
import {
  AppWindow,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Loader2,
  ScanSearch,
  Search,
  AlertCircle,
  CheckCircle2
} from 'lucide-react'
import type { ScannedApp } from '../../../preload/index'

export type SelectionTarget =
  | { kind: 'app'; appPath: string }
  | { kind: 'library'; appPath: string }

export const targetKey = (t: SelectionTarget): string => `${t.kind}::${t.appPath}`

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** exp
  return `${value >= 10 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`
}

interface AppsViewProps {
  apps: ScannedApp[] | null
  isScanning: boolean
  error: string | null
  selected: Set<string>
  removedAppPaths: Set<string>
  feedback: { type: 'success' | 'error'; message: string } | null
  onScan: () => void
  onSelectedChange: (next: Set<string>) => void
}

export default function AppsView({
  apps,
  isScanning,
  error,
  selected,
  removedAppPaths,
  feedback,
  onScan,
  onSelectedChange
}: AppsViewProps) {
  const [query, setQuery] = useState('')
  const [sortMode, setSortMode] = useState<'size' | 'name'>('size')
  const [expandedPath, setExpandedPath] = useState<string | null>(null)

  const filteredApps = useMemo(() => {
    if (!apps) return []
    const q = query.trim().toLowerCase()
    const base = !q
      ? [...apps]
      : apps.filter(
          (app) =>
            app.name.toLowerCase().includes(q) ||
            (app.bundleId?.toLowerCase().includes(q) ?? false) ||
            app.libraryEntries.some(
              (entry) =>
                entry.name.toLowerCase().includes(q) || entry.category.toLowerCase().includes(q)
            )
        )
    if (sortMode === 'size') {
      base.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
    } else {
      base.sort((a, b) => a.name.localeCompare(b.name))
    }
    return base
  }, [apps, query, sortMode])

  const toggleTarget = (target: SelectionTarget): void => {
    const key = targetKey(target)
    const next = new Set(selected)
    if (next.has(key)) {
      next.delete(key)
    } else {
      next.add(key)
    }
    onSelectedChange(next)
  }

  const toggleWholeApp = (app: ScannedApp): void => {
    const appKey = targetKey({ kind: 'app', appPath: app.path })
    const libKey = targetKey({ kind: 'library', appPath: app.path })
    const hasApp = !removedAppPaths.has(app.path)
    const hasLib = app.libraryEntries.length > 0
    const allSelected = (!hasApp || selected.has(appKey)) && (!hasLib || selected.has(libKey))

    const next = new Set(selected)
    if (allSelected) {
      next.delete(appKey)
      next.delete(libKey)
    } else {
      if (hasApp) next.add(appKey)
      if (hasLib) next.add(libKey)
    }
    onSelectedChange(next)
  }

  if (isScanning && !apps) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <Loader2 size={22} className="spin" />
        </div>
        <div className="empty-state-title">Scanning applications and ~/Library…</div>
        <div className="empty-state-desc">
          Reading metadata from your app folders and calculating the size of associated support
          directories in ~/Library.
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <AppWindow size={22} />
        </div>
        <div className="empty-state-title">Could not complete the scan</div>
        <div className="empty-state-desc">{error}</div>
        <button type="button" className="btn btn-primary" onClick={onScan}>
          Try Again
        </button>
      </div>
    )
  }

  if (!apps) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon">
          <ScanSearch size={22} />
        </div>
        <div className="empty-state-title">Scan installed applications</div>
        <div className="empty-state-desc">
          Inspects <code>/Applications</code>, <code>~/Applications</code>, and user folders, then
          maps associated support files in <code>~/Library</code>.
        </div>
        <button type="button" className="btn btn-primary" onClick={onScan}>
          <ScanSearch size={14} strokeWidth={2} />
          Scan Applications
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

      <div className="search-row">
        <div className="search-field">
          <Search size={14} className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder="Filter by name, bundle ID, or folder…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <label className="sort-control">
          <select
            className="macos-select"
            value={sortMode}
            aria-label="Sort applications"
            onChange={(e) => setSortMode(e.target.value as 'size' | 'name')}
          >
            <option value="size">Sort by Size</option>
            <option value="name">Sort by Name</option>
          </select>
        </label>
      </div>

      <div className="grouped-list">
        {filteredApps.length === 0 ? (
          <div className="list-empty">No applications match your filter.</div>
        ) : (
          filteredApps.map((app) => {
            const isExpanded = expandedPath === app.path
            const hasApp = !removedAppPaths.has(app.path)
            const hasLib = app.libraryEntries.length > 0
            const appSelected =
              hasApp && selected.has(targetKey({ kind: 'app', appPath: app.path }))
            const libSelected =
              hasLib && selected.has(targetKey({ kind: 'library', appPath: app.path }))
            const allSelected =
              (hasApp || hasLib) && (!hasApp || appSelected) && (!hasLib || libSelected)
            const someSelected = (appSelected || libSelected) && !allSelected

            return (
              <div key={app.path} className="app-row-group">
                <div className={`app-row ${isExpanded ? 'expanded' : ''}`}>
                  <label
                    className="checkbox-wrap"
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Select ${app.name}`}
                  >
                    <input
                      type="checkbox"
                      className="macos-checkbox"
                      checked={allSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someSelected
                      }}
                      onChange={() => toggleWholeApp(app)}
                    />
                  </label>

                  <button
                    type="button"
                    className="app-row-trigger"
                    onClick={() => setExpandedPath(isExpanded ? null : app.path)}
                  >
                    <div className="app-row-left">
                      <span className="chevron">
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </span>
                      {app.iconDataUrl ? (
                        <img src={app.iconDataUrl} alt="" className="app-icon" draggable={false} />
                      ) : (
                        <div className="icon-badge">
                          <AppWindow size={15} />
                        </div>
                      )}
                      <div className="app-row-info">
                        <div className="app-row-title">
                          {app.name}
                          {app.version && <span className="app-version">v{app.version}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="app-row-sizes">
                      <div className="size-col">
                        <span className="size-value">{formatBytes(app.totalSizeBytes)}</span>
                        <span className="size-breakdown">
                          App {formatBytes(app.appSizeBytes)} · Lib{' '}
                          {formatBytes(app.librarySizeBytes)}
                        </span>
                      </div>
                    </div>
                  </button>
                </div>

                {isExpanded && (
                  <div className="app-details">
                    <div className="summary-row">
                      <div className="detail-row-left">
                        <input
                          type="checkbox"
                          className="macos-checkbox"
                          checked={appSelected}
                          disabled={!hasApp}
                          aria-label={`Select ${app.name} app`}
                          onChange={() => toggleTarget({ kind: 'app', appPath: app.path })}
                        />
                        <AppWindow size={13} className="detail-icon" />
                        <span className="detail-category">Application</span>
                        {!hasApp && <span className="badge badge-category">Removed</span>}
                      </div>
                      <div className="detail-row-right">
                        <span className="detail-size">{formatBytes(app.appSizeBytes)}</span>
                        {hasApp && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Reveal in Finder"
                            onClick={() => window.api.showInFolder(app.path)}
                          >
                            <FolderOpen size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="summary-row">
                      <div className="detail-row-left">
                        <input
                          type="checkbox"
                          className="macos-checkbox"
                          checked={libSelected}
                          disabled={!hasLib}
                          aria-label={`Select Library data for ${app.name}`}
                          onChange={() => toggleTarget({ kind: 'library', appPath: app.path })}
                        />
                        <Folder size={13} className="detail-icon" />
                        <span className="detail-category">Library</span>
                        {app.libraryEntries.length === 0 && (
                          <span className="badge badge-category">No files</span>
                        )}
                      </div>
                      <div className="detail-row-right">
                        <span className="detail-size">{formatBytes(app.librarySizeBytes)}</span>
                        {app.libraryEntries.length > 0 && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Open folder in Finder"
                            onClick={() => {
                              const primaryDir = app.libraryEntries.find((e) => e.isDirectory)
                              window.api.openFolder(primaryDir?.path ?? app.libraryEntries[0].path)
                            }}
                          >
                            <FolderOpen size={13} />
                          </button>
                        )}
                      </div>
                    </div>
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
