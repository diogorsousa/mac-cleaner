import { useEffect, useMemo, useState } from 'react'
import {
  Sparkles,
  Trash2,
  Database,
  AppWindow,
  PackageX,
  HardDrive,
  FolderTree,
  Settings,
  ChevronRight,
  ScanSearch,
  Loader2
} from 'lucide-react'
import type {
  DiskProgress,
  FullDiskScanResult,
  JunkCategoryGroup,
  LargeFileGroup,
  LeftoverGroup,
  ScannedApp
} from '../../preload/index'
import AppsView, { formatBytes, targetKey } from './components/AppsView'
import LeftoversView from './components/LeftoversView'
import LargeFilesView from './components/LargeFilesView'
import SystemJunkView from './components/SystemJunkView'
import DiskAnalyzerView from './components/DiskAnalyzerView'

type SectionId =
  | 'overview'
  | 'junk'
  | 'caches'
  | 'apps'
  | 'leftovers'
  | 'large-files'
  | 'disk-analyzer'
  | 'settings'

interface NavItem {
  id: SectionId
  label: string
  icon: typeof Sparkles
}

const MAIN_NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Limpeza',
    items: [
      { id: 'overview', label: 'Visão Geral', icon: Sparkles },
      { id: 'junk', label: 'Lixo do Sistema', icon: Trash2 },
      { id: 'caches', label: 'Caches', icon: Database }
    ]
  },
  {
    group: 'Armazenamento',
    items: [
      { id: 'disk-analyzer', label: 'Analisar', icon: FolderTree },
      { id: 'apps', label: 'Aplicações', icon: AppWindow },
      { id: 'leftovers', label: 'Restos', icon: PackageX },
      { id: 'large-files', label: 'Arquivos Grandes', icon: HardDrive }
    ]
  }
]

const SECTION_META: Record<SectionId, { title: string; subtitle: string }> = {
  overview: {
    title: 'Visão Geral',
    subtitle: 'Resumo do sistema e ponto de partida para a limpeza do Mac.'
  },
  junk: {
    title: 'Lixo do Sistema',
    subtitle: 'Logs antigos, ficheiros temporários e resíduos de aplicações.'
  },
  caches: {
    title: 'Caches',
    subtitle: 'Caches de utilizador, navegadores e ferramentas de desenvolvimento.'
  },
  apps: {
    title: 'Aplicações',
    subtitle: 'Inspecione e remova aplicações juntamente com os seus ficheiros de suporte.'
  },
  leftovers: {
    title: 'Restos',
    subtitle: 'Ficheiros deixados para trás por aplicações já removidas.'
  },
  'large-files': {
    title: 'Arquivos Grandes',
    subtitle: 'Encontre ficheiros pesados esquecidos no disco.'
  },
  'disk-analyzer': {
    title: 'Analisar',
    subtitle: 'Explore o uso de espaço no disco numa árvore navegável.'
  },
  settings: {
    title: 'Configurações',
    subtitle: 'Preferências gerais da aplicação.'
  }
}

export default function App() {
  const [active, setActive] = useState<SectionId>('overview')
  const [isDark, setIsDark] = useState(false)
  const [moveToTrash, setMoveToTrash] = useState(true)
  const [scanDownloads, setScanDownloads] = useState(false)
  const [apps, setApps] = useState<ScannedApp[] | null>(null)
  const [isScanningApps, setIsScanningApps] = useState(false)
  const [appsError, setAppsError] = useState<string | null>(null)
  const [selectedApps, setSelectedApps] = useState<Set<string>>(() => new Set())
  const [removedAppPaths, setRemovedAppPaths] = useState<Set<string>>(() => new Set())
  const [isDeletingApps, setIsDeletingApps] = useState(false)
  const [appsFeedback, setAppsFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  const [leftovers, setLeftovers] = useState<LeftoverGroup[] | null>(null)
  const [isScanningLeftovers, setIsScanningLeftovers] = useState(false)
  const [leftoversError, setLeftoversError] = useState<string | null>(null)
  const [selectedLeftoverPaths, setSelectedLeftoverPaths] = useState<Set<string>>(() => new Set())
  const [isDeletingLeftovers, setIsDeletingLeftovers] = useState(false)
  const [leftoversFeedback, setLeftoversFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  const [largeFiles, setLargeFiles] = useState<LargeFileGroup[] | null>(null)
  const [isScanningLargeFiles, setIsScanningLargeFiles] = useState(false)
  const [largeFilesError, setLargeFilesError] = useState<string | null>(null)
  const [largeFilesMinSize, setLargeFilesMinSize] = useState(50 * 1024 * 1024)
  const [selectedLargeFilePaths, setSelectedLargeFilePaths] = useState<Set<string>>(
    () => new Set()
  )
  const [isDeletingLargeFiles, setIsDeletingLargeFiles] = useState(false)
  const [largeFilesFeedback, setLargeFilesFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  const [junkGroups, setJunkGroups] = useState<JunkCategoryGroup[] | null>(null)
  const [isScanningJunk, setIsScanningJunk] = useState(false)
  const [junkError, setJunkError] = useState<string | null>(null)
  const [selectedJunkPaths, setSelectedJunkPaths] = useState<Set<string>>(() => new Set())
  const [isDeletingJunk, setIsDeletingJunk] = useState(false)
  const [junkFeedback, setJunkFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)

  const [diskResult, setDiskResult] = useState<FullDiskScanResult | null>(null)
  const [diskProgress, setDiskProgress] = useState<DiskProgress | null>(null)
  const [isScanningDisk, setIsScanningDisk] = useState(false)
  const [diskError, setDiskError] = useState<string | null>(null)

  const handleScanDisk = async (): Promise<void> => {
    setIsScanningDisk(true)
    setDiskError(null)
    setDiskProgress({ currentPath: '/', scannedDirs: 0, completedRoots: 0, totalRoots: 1, percent: 0 })
    try {
      const result = await window.api.scanFullDisk()
      setDiskResult(result)
    } catch (err) {
      setDiskError(err instanceof Error ? err.message : 'Erro desconhecido ao analisar disco.')
    } finally {
      setIsScanningDisk(false)
    }
  }

  const junkTotalBytes = useMemo(
    () => (junkGroups ? junkGroups.reduce((sum, g) => sum + g.totalSizeBytes, 0) : null),
    [junkGroups]
  )

  const junkSelection = useMemo(() => {
    if (!junkGroups || selectedJunkPaths.size === 0) {
      return { count: 0, bytes: 0, paths: [] as string[] }
    }
    let bytes = 0
    const paths: string[] = []
    for (const group of junkGroups) {
      if (!group.deletable) continue
      for (const entry of group.entries) {
        if (entry.deletable && selectedJunkPaths.has(entry.path)) {
          bytes += entry.sizeBytes
          paths.push(entry.path)
        }
      }
    }
    return { count: paths.length, bytes, paths }
  }, [junkGroups, selectedJunkPaths])

  const handleScanJunk = async (): Promise<void> => {
    setIsScanningJunk(true)
    setJunkError(null)
    setJunkFeedback(null)
    try {
      const result = await window.api.scanSystemJunk()
      setJunkGroups(result)
      setSelectedJunkPaths(new Set())
    } catch (err) {
      setJunkError(
        err instanceof Error ? err.message : 'Erro desconhecido ao analisar lixo do sistema.'
      )
    } finally {
      setIsScanningJunk(false)
    }
  }

  const handleDeleteSelectedJunk = async (): Promise<void> => {
    if (!junkGroups || junkSelection.paths.length === 0) return
    setIsDeletingJunk(true)
    setJunkFeedback(null)

    try {
      const result = await window.api.deleteItems({
        paths: junkSelection.paths,
        moveToTrash,
        label: formatBytes(junkSelection.bytes)
      })

      if (result.cancelled) return

      const removedSet = new Set(result.removedPaths)
      const nextGroups = junkGroups.map((group) => {
        if (!group.deletable) return group
        const remaining = group.entries.filter((e) => !removedSet.has(e.path))
        return {
          ...group,
          entries: remaining,
          totalSizeBytes: remaining.reduce((sum, e) => sum + e.sizeBytes, 0)
        }
      })

      setJunkGroups(nextGroups)
      setSelectedJunkPaths(new Set())

      if (result.failed.length > 0) {
        setJunkFeedback({
          type: 'error',
          message: `Removidos ${result.removedPaths.length} itens, mas ${result.failed.length} falharam.`
        })
      } else {
        setJunkFeedback({
          type: 'success',
          message: moveToTrash
            ? `${result.removedPaths.length} ${result.removedPaths.length === 1 ? 'item movido' : 'itens movidos'} para o Lixo.`
            : `${result.removedPaths.length} ${result.removedPaths.length === 1 ? 'item eliminado' : 'itens eliminados'}.`
        })
      }
    } catch (err) {
      setJunkFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao eliminar lixo selecionado.'
      })
    } finally {
      setIsDeletingJunk(false)
    }
  }

  const largeFilesTotalCount = useMemo(
    () => (largeFiles ? largeFiles.reduce((sum, g) => sum + g.files.length, 0) : null),
    [largeFiles]
  )

  const largeFilesSelection = useMemo(() => {
    if (!largeFiles || selectedLargeFilePaths.size === 0) {
      return { count: 0, bytes: 0, paths: [] as string[] }
    }
    let bytes = 0
    const paths: string[] = []
    for (const group of largeFiles) {
      for (const file of group.files) {
        if (selectedLargeFilePaths.has(file.path)) {
          bytes += file.sizeBytes
          paths.push(file.path)
        }
      }
    }
    return { count: paths.length, bytes, paths }
  }, [largeFiles, selectedLargeFilePaths])

  const handleScanLargeFiles = async (minSizeOverride?: number): Promise<void> => {
    setIsScanningLargeFiles(true)
    setLargeFilesError(null)
    setLargeFilesFeedback(null)
    try {
      const result = await window.api.scanLargeFiles({
        minSizeBytes: minSizeOverride ?? largeFilesMinSize,
        includeDownloads: true
      })
      setLargeFiles(result)
      setSelectedLargeFilePaths(new Set())
    } catch (err) {
      setLargeFilesError(
        err instanceof Error ? err.message : 'Erro desconhecido ao analisar ficheiros grandes.'
      )
    } finally {
      setIsScanningLargeFiles(false)
    }
  }

  const handleDeleteSelectedLargeFiles = async (): Promise<void> => {
    if (!largeFiles || largeFilesSelection.paths.length === 0) return
    setIsDeletingLargeFiles(true)
    setLargeFilesFeedback(null)

    try {
      const result = await window.api.deleteItems({
        paths: largeFilesSelection.paths,
        moveToTrash,
        label: formatBytes(largeFilesSelection.bytes)
      })

      if (result.cancelled) return

      const removedSet = new Set(result.removedPaths)
      const nextGroups: LargeFileGroup[] = []
      for (const group of largeFiles) {
        const remaining = group.files.filter((f) => !removedSet.has(f.path))
        if (remaining.length === 0) continue
        nextGroups.push({
          ...group,
          files: remaining,
          totalSizeBytes: remaining.reduce((sum, f) => sum + f.sizeBytes, 0)
        })
      }

      setLargeFiles(nextGroups)
      setSelectedLargeFilePaths(new Set())

      if (result.failed.length > 0) {
        setLargeFilesFeedback({
          type: 'error',
          message: `Removidos ${result.removedPaths.length} ficheiros, mas ${result.failed.length} falharam.`
        })
      } else {
        setLargeFilesFeedback({
          type: 'success',
          message: moveToTrash
            ? `${result.removedPaths.length} ${result.removedPaths.length === 1 ? 'ficheiro movido' : 'ficheiros movidos'} para o Lixo.`
            : `${result.removedPaths.length} ${result.removedPaths.length === 1 ? 'ficheiro eliminado' : 'ficheiros eliminados'}.`
        })
      }
    } catch (err) {
      setLargeFilesFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao eliminar ficheiros selecionados.'
      })
    } finally {
      setIsDeletingLargeFiles(false)
    }
  }

  const leftoversSelection = useMemo(() => {
    if (!leftovers || selectedLeftoverPaths.size === 0) {
      return { count: 0, bytes: 0, paths: [] as string[] }
    }
    let bytes = 0
    const paths: string[] = []
    for (const group of leftovers) {
      for (const entry of group.entries) {
        if (selectedLeftoverPaths.has(entry.path)) {
          bytes += entry.sizeBytes
          paths.push(entry.path)
        }
      }
    }
    return { count: paths.length, bytes, paths }
  }, [leftovers, selectedLeftoverPaths])

  const handleScanLeftovers = async (): Promise<void> => {
    setIsScanningLeftovers(true)
    setLeftoversError(null)
    setLeftoversFeedback(null)
    try {
      const result = await window.api.scanLeftovers()
      setLeftovers(result)
      setSelectedLeftoverPaths(new Set())
    } catch (err) {
      setLeftoversError(
        err instanceof Error ? err.message : 'Erro desconhecido ao analisar restos.'
      )
    } finally {
      setIsScanningLeftovers(false)
    }
  }

  const handleDeleteSelectedLeftovers = async (): Promise<void> => {
    if (!leftovers || leftoversSelection.paths.length === 0) return
    setIsDeletingLeftovers(true)
    setLeftoversFeedback(null)

    try {
      const result = await window.api.deleteItems({
        paths: leftoversSelection.paths,
        moveToTrash,
        label: formatBytes(leftoversSelection.bytes)
      })

      if (result.cancelled) return

      const removedSet = new Set(result.removedPaths)
      const nextGroups: LeftoverGroup[] = []
      for (const group of leftovers) {
        const remaining = group.entries.filter((e) => !removedSet.has(e.path))
        if (remaining.length === 0) continue
        nextGroups.push({
          ...group,
          entries: remaining,
          totalSizeBytes: remaining.reduce((sum, e) => sum + e.sizeBytes, 0)
        })
      }

      setLeftovers(nextGroups)
      setSelectedLeftoverPaths(new Set())

      if (result.failed.length > 0) {
        setLeftoversFeedback({
          type: 'error',
          message: `Removidos ${result.removedPaths.length} itens, mas ${result.failed.length} falharam (permissões ou em utilização).`
        })
      } else {
        setLeftoversFeedback({
          type: 'success',
          message: moveToTrash
            ? `${result.removedPaths.length} ${result.removedPaths.length === 1 ? 'item movido' : 'itens movidos'} para o Lixo.`
            : `${result.removedPaths.length} ${result.removedPaths.length === 1 ? 'item eliminado' : 'itens eliminados'}.`
        })
      }
    } catch (err) {
      setLeftoversFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao eliminar restos selecionados.'
      })
    } finally {
      setIsDeletingLeftovers(false)
    }
  }

  const appsSelection = useMemo(() => {
    if (!apps || selectedApps.size === 0) {
      return { count: 0, bytes: 0, paths: [] as string[] }
    }
    let bytes = 0
    let count = 0
    const paths: string[] = []

    for (const app of apps) {
      if (
        !removedAppPaths.has(app.path) &&
        selectedApps.has(targetKey({ kind: 'app', appPath: app.path }))
      ) {
        count += 1
        bytes += app.appSizeBytes
        paths.push(app.path)
      }
      if (
        app.libraryEntries.length > 0 &&
        selectedApps.has(targetKey({ kind: 'library', appPath: app.path }))
      ) {
        count += 1
        bytes += app.librarySizeBytes
        for (const entry of app.libraryEntries) {
          paths.push(entry.path)
        }
      }
    }

    return { count, bytes, paths }
  }, [apps, selectedApps, removedAppPaths])

  const handleScanApps = async (): Promise<void> => {
    setIsScanningApps(true)
    setAppsError(null)
    setAppsFeedback(null)
    try {
      const result = await window.api.scanApplications()
      setApps(result)
      setSelectedApps(new Set())
      setRemovedAppPaths(new Set())
    } catch (err) {
      setAppsError(err instanceof Error ? err.message : 'Erro desconhecido ao analisar aplicações.')
    } finally {
      setIsScanningApps(false)
    }
  }

  const handleDeleteSelectedApps = async (): Promise<void> => {
    if (!apps || appsSelection.paths.length === 0) return
    setIsDeletingApps(true)
    setAppsFeedback(null)

    try {
      const result = await window.api.deleteItems({
        paths: appsSelection.paths,
        moveToTrash,
        label: formatBytes(appsSelection.bytes)
      })

      if (result.cancelled) return

      const removedSet = new Set(result.removedPaths)
      const nextApps: ScannedApp[] = []
      const nextRemovedApps = new Set(removedAppPaths)

      for (const app of apps) {
        const appRemoved = removedSet.has(app.path) || removedAppPaths.has(app.path)
        const remainingEntries = app.libraryEntries.filter((e) => !removedSet.has(e.path))
        const remainingLibBytes = remainingEntries.reduce((sum, e) => sum + e.sizeBytes, 0)

        if (appRemoved && remainingEntries.length === 0) {
          nextRemovedApps.delete(app.path)
          continue
        }

        if (appRemoved) {
          nextRemovedApps.add(app.path)
        }

        nextApps.push({
          ...app,
          appSizeBytes: appRemoved ? 0 : app.appSizeBytes,
          libraryEntries: remainingEntries,
          librarySizeBytes: remainingLibBytes,
          totalSizeBytes: (appRemoved ? 0 : app.appSizeBytes) + remainingLibBytes
        })
      }

      setRemovedAppPaths(nextRemovedApps)
      setApps(nextApps)
      setSelectedApps(new Set())

      if (result.failed.length > 0) {
        setAppsFeedback({
          type: 'error',
          message: `Removidos ${result.removedPaths.length} itens, mas ${result.failed.length} falharam (permissões ou app em execução).`
        })
      } else {
        setAppsFeedback({
          type: 'success',
          message: moveToTrash
            ? `${result.removedPaths.length} ${result.removedPaths.length === 1 ? 'item movido' : 'itens movidos'} para o Lixo.`
            : `${result.removedPaths.length} ${result.removedPaths.length === 1 ? 'item eliminado' : 'itens eliminados'}.`
        })
      }
    } catch (err) {
      setAppsFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao eliminar itens selecionados.'
      })
    } finally {
      setIsDeletingApps(false)
    }
  }

  useEffect(() => {
    window.api.getSystemInfo().then((info) => {
      setIsDark(info.isDarkMode)
    })

    // Kick off initial scans automatically on app open
    void handleScanApps()
    void handleScanLeftovers()
    void handleScanLargeFiles()
    void handleScanJunk()

    const unsubscribeTheme = window.api.onThemeChanged((dark) => {
      setIsDark(dark)
    })

    const unsubscribeDisk = window.api.onDiskProgress((progress) => {
      setDiskProgress(progress)
    })

    return () => {
      unsubscribeTheme()
      unsubscribeDisk()
    }
  }, [])

  const meta = SECTION_META[active]
  const isScanningAny =
    isScanningJunk || isScanningApps || isScanningLeftovers || isScanningLargeFiles

  const appsTotalBytes = useMemo(
    () => (apps ? apps.reduce((sum, a) => sum + a.totalSizeBytes, 0) : null),
    [apps]
  )
  const leftoversTotalBytes = useMemo(
    () => (leftovers ? leftovers.reduce((sum, g) => sum + g.totalSizeBytes, 0) : null),
    [leftovers]
  )
  const largeFilesTotalBytes = useMemo(
    () => (largeFiles ? largeFiles.reduce((sum, g) => sum + g.totalSizeBytes, 0) : null),
    [largeFiles]
  )

  const handleScanAll = (): void => {
    void handleScanJunk()
    void handleScanApps()
    void handleScanLeftovers()
    void handleScanLargeFiles()
  }

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Navegação principal">
        <div className="sidebar-drag-region" />

        <nav className="sidebar-nav">
          {MAIN_NAV.map((group) => (
            <div key={group.group}>
              <div className="sidebar-group-label">{group.group}</div>
              <ul className="sidebar-list">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const isItemScanning =
                    (item.id === 'junk' && isScanningJunk) ||
                    (item.id === 'apps' && isScanningApps) ||
                    (item.id === 'leftovers' && isScanningLeftovers) ||
                    (item.id === 'large-files' && isScanningLargeFiles)
                  const count =
                    item.id === 'junk' && junkTotalBytes !== null
                      ? formatBytes(junkTotalBytes)
                      : item.id === 'apps' && apps !== null
                        ? apps.length
                        : item.id === 'leftovers' && leftovers !== null
                          ? leftovers.length
                          : item.id === 'large-files' && largeFilesTotalCount !== null
                            ? largeFilesTotalCount
                            : null
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={`sidebar-item ${active === item.id ? 'active' : ''}`}
                        onClick={() => setActive(item.id)}
                      >
                        <Icon size={15} strokeWidth={1.9} />
                        <span className="sidebar-item-label">{item.label}</span>
                        {isItemScanning ? (
                          <Loader2 size={12} className="spin sidebar-spinner" />
                        ) : (
                          count !== null && <span className="sidebar-count">{count}</span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className={`sidebar-item ${active === 'settings' ? 'active' : ''}`}
            onClick={() => setActive('settings')}
          >
            <Settings size={15} strokeWidth={1.9} />
            <span>Configurações</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        {(() => {
          const isSelectingJunk = active === 'junk' && junkSelection.count > 0
          const isSelectingApps = active === 'apps' && appsSelection.count > 0
          const isSelectingLeftovers = active === 'leftovers' && leftoversSelection.count > 0
          const isSelectingLargeFiles = active === 'large-files' && largeFilesSelection.count > 0
          const isSelecting =
            isSelectingJunk || isSelectingApps || isSelectingLeftovers || isSelectingLargeFiles
          const selCount = isSelectingJunk
            ? junkSelection.count
            : isSelectingApps
              ? appsSelection.count
              : isSelectingLeftovers
                ? leftoversSelection.count
                : largeFilesSelection.count
          const selBytes = isSelectingJunk
            ? junkSelection.bytes
            : isSelectingApps
              ? appsSelection.bytes
              : isSelectingLeftovers
                ? leftoversSelection.bytes
                : largeFilesSelection.bytes
          const isDeleting = isSelectingJunk
            ? isDeletingJunk
            : isSelectingApps
              ? isDeletingApps
              : isSelectingLeftovers
                ? isDeletingLeftovers
                : isDeletingLargeFiles

          const clearSelection = (): void => {
            if (isSelectingJunk) setSelectedJunkPaths(new Set())
            if (isSelectingApps) setSelectedApps(new Set())
            if (isSelectingLeftovers) setSelectedLeftoverPaths(new Set())
            if (isSelectingLargeFiles) setSelectedLargeFilePaths(new Set())
          }

          const triggerDelete = (): void => {
            if (isSelectingJunk) handleDeleteSelectedJunk()
            if (isSelectingApps) handleDeleteSelectedApps()
            if (isSelectingLeftovers) handleDeleteSelectedLeftovers()
            if (isSelectingLargeFiles) handleDeleteSelectedLargeFiles()
          }

          return (
            <header className={`toolbar ${isSelecting ? 'toolbar-selecting' : ''}`}>
              {isSelecting ? (
                <div className="toolbar-selection-title">
                  <span className="toolbar-title">
                    {selCount} {selCount === 1 ? 'item selecionado' : 'itens selecionados'}
                  </span>
                  <span className="toolbar-selection-size">{formatBytes(selBytes)}</span>
                </div>
              ) : (
                <span className="toolbar-title">{meta.title}</span>
              )}
              <div className="toolbar-actions">
                {isSelecting ? (
                  <>
                    <button
                      type="button"
                      className="btn"
                      disabled={isDeleting}
                      onClick={clearSelection}
                    >
                      Limpar
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={isDeleting}
                      onClick={triggerDelete}
                    >
                      {isDeleting ? (
                        <Loader2 size={13} className="spin" />
                      ) : (
                        <Trash2 size={13} strokeWidth={2} />
                      )}
                      {isDeleting
                        ? 'A remover…'
                        : moveToTrash
                          ? 'Mover para o Lixo'
                          : 'Eliminar'}
                    </button>
                  </>
                ) : active === 'overview' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isScanningAny}
                    onClick={handleScanAll}
                  >
                    {isScanningAny ? (
                      <Loader2 size={14} strokeWidth={2} className="spin" />
                    ) : (
                      <ScanSearch size={14} strokeWidth={2} />
                    )}
                    {isScanningAny ? 'A analisar…' : 'Reanalisar'}
                  </button>
                ) : active === 'junk' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isScanningJunk}
                    onClick={handleScanJunk}
                  >
                    {isScanningJunk ? (
                      <Loader2 size={14} strokeWidth={2} className="spin" />
                    ) : (
                      <ScanSearch size={14} strokeWidth={2} />
                    )}
                    {isScanningJunk ? 'A analisar…' : junkGroups ? 'Reanalisar' : 'Analisar'}
                  </button>
                ) : active === 'apps' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isScanningApps}
                    onClick={handleScanApps}
                  >
                    {isScanningApps ? (
                      <Loader2 size={14} strokeWidth={2} className="spin" />
                    ) : (
                      <ScanSearch size={14} strokeWidth={2} />
                    )}
                    {isScanningApps ? 'A analisar…' : apps ? 'Reanalisar' : 'Analisar'}
                  </button>
                ) : active === 'leftovers' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isScanningLeftovers}
                    onClick={handleScanLeftovers}
                  >
                    {isScanningLeftovers ? (
                      <Loader2 size={14} strokeWidth={2} className="spin" />
                    ) : (
                      <ScanSearch size={14} strokeWidth={2} />
                    )}
                    {isScanningLeftovers ? 'A analisar…' : leftovers ? 'Reanalisar' : 'Analisar'}
                  </button>
                ) : active === 'disk-analyzer' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isScanningDisk}
                    onClick={handleScanDisk}
                  >
                    {isScanningDisk ? (
                      <Loader2 size={14} strokeWidth={2} className="spin" />
                    ) : (
                      <ScanSearch size={14} strokeWidth={2} />
                    )}
                    {isScanningDisk ? 'A analisar…' : diskResult ? 'Reanalisar' : 'Analisar'}
                  </button>
                ) : active === 'large-files' ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isScanningLargeFiles}
                    onClick={() => handleScanLargeFiles()}
                  >
                    {isScanningLargeFiles ? (
                      <Loader2 size={14} strokeWidth={2} className="spin" />
                    ) : (
                      <ScanSearch size={14} strokeWidth={2} />
                    )}
                    {isScanningLargeFiles ? 'A analisar…' : largeFiles ? 'Reanalisar' : 'Analisar'}
                  </button>
                ) : (
                  active !== 'settings' && (
                    <button type="button" className="btn btn-primary" disabled>
                      <ScanSearch size={14} strokeWidth={2} />
                      Analisar
                    </button>
                  )
                )}
              </div>
            </header>
          )
        })()}

        <section className="content">
          {active === 'overview' && (
            <div className="overview-grid">
              <button
                type="button"
                className="card overview-card"
                onClick={() => setActive('junk')}
              >
                <div className="overview-card-top">
                  <div className="icon-badge">
                    <Trash2 size={15} />
                  </div>
                  <ChevronRight size={14} className="detail-icon" />
                </div>
                <div className="overview-card-label">Lixo do Sistema</div>
                <div className="overview-card-value">
                  {isScanningJunk ? (
                    <Loader2 size={16} className="spin detail-icon" />
                  ) : junkTotalBytes !== null ? (
                    formatBytes(junkTotalBytes)
                  ) : (
                    '—'
                  )}
                </div>
              </button>

              <button
                type="button"
                className="card overview-card"
                onClick={() => setActive('apps')}
              >
                <div className="overview-card-top">
                  <div className="icon-badge">
                    <AppWindow size={15} />
                  </div>
                  <ChevronRight size={14} className="detail-icon" />
                </div>
                <div className="overview-card-label">Aplicações</div>
                <div className="overview-card-value">
                  {isScanningApps ? (
                    <Loader2 size={16} className="spin detail-icon" />
                  ) : appsTotalBytes !== null ? (
                    formatBytes(appsTotalBytes)
                  ) : (
                    '—'
                  )}
                </div>
                {apps !== null && (
                  <div className="overview-card-meta">
                    {apps.length} {apps.length === 1 ? 'aplicação' : 'aplicações'}
                  </div>
                )}
              </button>

              <button
                type="button"
                className="card overview-card"
                onClick={() => setActive('leftovers')}
              >
                <div className="overview-card-top">
                  <div className="icon-badge orange">
                    <PackageX size={15} />
                  </div>
                  <ChevronRight size={14} className="detail-icon" />
                </div>
                <div className="overview-card-label">Restos</div>
                <div className="overview-card-value">
                  {isScanningLeftovers ? (
                    <Loader2 size={16} className="spin detail-icon" />
                  ) : leftoversTotalBytes !== null ? (
                    formatBytes(leftoversTotalBytes)
                  ) : (
                    '—'
                  )}
                </div>
                {leftovers !== null && (
                  <div className="overview-card-meta">
                    {leftovers.length} {leftovers.length === 1 ? 'resto' : 'restos'}
                  </div>
                )}
              </button>

              <button
                type="button"
                className="card overview-card"
                onClick={() => setActive('large-files')}
              >
                <div className="overview-card-top">
                  <div className="icon-badge green">
                    <HardDrive size={15} />
                  </div>
                  <ChevronRight size={14} className="detail-icon" />
                </div>
                <div className="overview-card-label">Arquivos Grandes</div>
                <div className="overview-card-value">
                  {isScanningLargeFiles ? (
                    <Loader2 size={16} className="spin detail-icon" />
                  ) : largeFilesTotalBytes !== null ? (
                    formatBytes(largeFilesTotalBytes)
                  ) : (
                    '—'
                  )}
                </div>
                {largeFilesTotalCount !== null && (
                  <div className="overview-card-meta">
                    {largeFilesTotalCount}{' '}
                    {largeFilesTotalCount === 1 ? 'ficheiro' : 'ficheiros'}
                  </div>
                )}
              </button>
            </div>
          )}

          {active === 'apps' && (
            <AppsView
              apps={apps}
              isScanning={isScanningApps}
              error={appsError}
              selected={selectedApps}
              removedAppPaths={removedAppPaths}
              feedback={appsFeedback}
              onScan={handleScanApps}
              onSelectedChange={(next) => {
                setAppsFeedback(null)
                setSelectedApps(next)
              }}
            />
          )}

          {active === 'leftovers' && (
            <LeftoversView
              groups={leftovers}
              isScanning={isScanningLeftovers}
              error={leftoversError}
              selectedPaths={selectedLeftoverPaths}
              feedback={leftoversFeedback}
              onScan={handleScanLeftovers}
              onSelectedPathsChange={(next) => {
                setLeftoversFeedback(null)
                setSelectedLeftoverPaths(next)
              }}
            />
          )}

          {active === 'large-files' && (
            <LargeFilesView
              groups={largeFiles}
              isScanning={isScanningLargeFiles}
              error={largeFilesError}
              minSizeBytes={largeFilesMinSize}
              selectedPaths={selectedLargeFilePaths}
              feedback={largeFilesFeedback}
              onMinSizeChange={setLargeFilesMinSize}
              onScan={handleScanLargeFiles}
              onSelectedPathsChange={(next) => {
                setLargeFilesFeedback(null)
                setSelectedLargeFilePaths(next)
              }}
            />
          )}

          {active === 'junk' && (
            <SystemJunkView
              groups={junkGroups}
              isScanning={isScanningJunk}
              error={junkError}
              selectedPaths={selectedJunkPaths}
              feedback={junkFeedback}
              onScan={handleScanJunk}
              onSelectedPathsChange={(next) => {
                setJunkFeedback(null)
                setSelectedJunkPaths(next)
              }}
            />
          )}

          {active === 'disk-analyzer' && (
            <DiskAnalyzerView
              scanResult={diskResult}
              isScanning={isScanningDisk}
              progress={diskProgress}
              error={diskError}
              onStartScan={handleScanDisk}
            />
          )}

          {active !== 'overview' &&
            active !== 'settings' &&
            active !== 'junk' &&
            active !== 'apps' &&
            active !== 'leftovers' &&
            active !== 'large-files' &&
            active !== 'disk-analyzer' && (
            <>
              <div className="page-header">
                <h1 className="page-title">{meta.title}</h1>
                <p className="page-subtitle">{meta.subtitle}</p>
              </div>

              <div className="card empty-state">
                <div className="empty-state-icon">
                  <ScanSearch size={22} />
                </div>
                <div className="empty-state-title">Pronto para implementar</div>
                <div className="empty-state-desc">
                  Esta vista já segue o layout nativo do macOS. O próximo passo é ligar um handler
                  IPC no processo principal para analisar esta categoria.
                </div>
              </div>
            </>
          )}

          {active === 'settings' && (
            <>
              <div className="page-header">
                <h1 className="page-title">{meta.title}</h1>
                <p className="page-subtitle">{meta.subtitle}</p>
              </div>

              <div>
                <div className="section-label">Comportamento</div>
                <div className="grouped-list">
                  <div className="list-row">
                    <div>
                      <div className="list-row-title">Mover para o Lixo em vez de apagar</div>
                      <div className="list-row-desc">
                        Recomendado para permitir recuperar ficheiros acidentalmente removidos.
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={moveToTrash}
                      className={`toggle ${moveToTrash ? 'on' : ''}`}
                      onClick={() => setMoveToTrash((v) => !v)}
                    />
                  </div>

                  <div className="list-row">
                    <div>
                      <div className="list-row-title">Incluir pasta Transferências</div>
                      <div className="list-row-desc">
                        Pesquisar ficheiros grandes em ~/Downloads durante a análise.
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={scanDownloads}
                      className={`toggle ${scanDownloads ? 'on' : ''}`}
                      onClick={() => setScanDownloads((v) => !v)}
                    />
                  </div>
                </div>
              </div>

              <div>
                <div className="section-label">Aparência</div>
                <div className="grouped-list">
                  <div className="list-row">
                    <div>
                      <div className="list-row-title">Tema do sistema</div>
                      <div className="list-row-desc">
                        Segue automaticamente as Definições do Sistema do macOS.
                      </div>
                    </div>
                    <span className="badge">{isDark ? 'Escuro' : 'Claro'}</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  )
}
