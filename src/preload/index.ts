/**
 * Context-isolated preload bridge exposing a minimal, typed `window.api` surface
 * to the renderer process without enabling Node integration.
 */
import { contextBridge, ipcRenderer } from 'electron'
import type { ScannedApp, LibraryEntry, LibraryCategory } from '../main/appsScanner'
import type { LeftoverGroup } from '../main/leftoversScanner'
import type {
  LargeFileGroup,
  LargeFileItem,
  LargeFileType,
  LargeFilesScanOptions
} from '../main/largeFilesScanner'
import type { JunkCategoryGroup, JunkCategoryId, JunkEntry } from '../main/systemJunkScanner'
import type { DiskEntry, DiskProgress, FullDiskScanResult } from '../main/diskScanner'

export type {
  ScannedApp,
  LibraryEntry,
  LibraryCategory,
  LeftoverGroup,
  LargeFileGroup,
  LargeFileItem,
  LargeFileType,
  LargeFilesScanOptions,
  JunkCategoryGroup,
  JunkCategoryId,
  JunkEntry,
  DiskEntry,
  DiskProgress,
  FullDiskScanResult
}

export interface SystemInfo {
  platform: string
  arch: string
  hostname: string
  osVersion: string
  totalMemoryGB: number
  freeMemoryGB: number
  cpuModel: string
  isDarkMode: boolean
}

export interface DeleteItemsResult {
  cancelled: boolean
  removedPaths: string[]
  failed: { path: string; error: string }[]
}

const api = {
  getSystemInfo: (): Promise<SystemInfo> => ipcRenderer.invoke('system:info'),
  scanApplications: (): Promise<ScannedApp[]> => ipcRenderer.invoke('apps:scan'),
  scanLeftovers: (): Promise<LeftoverGroup[]> => ipcRenderer.invoke('leftovers:scan'),
  scanLargeFiles: (options?: LargeFilesScanOptions): Promise<LargeFileGroup[]> =>
    ipcRenderer.invoke('largeFiles:scan', options),
  scanSystemJunk: (): Promise<JunkCategoryGroup[]> => ipcRenderer.invoke('junk:scan'),
  scanFullDisk: (): Promise<FullDiskScanResult> => ipcRenderer.invoke('disk:scanFull'),
  onDiskProgress: (callback: (progress: DiskProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: DiskProgress): void =>
      callback(progress)
    ipcRenderer.on('disk:progress', listener)
    return () => ipcRenderer.removeListener('disk:progress', listener)
  },
  openDiskPath: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('disk:openPath', targetPath),
  showInFolder: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('shell:showInFolder', targetPath),
  openFolder: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('shell:openFolder', targetPath),
  deleteItems: (payload: {
    paths: string[]
    moveToTrash: boolean
    label?: string
  }): Promise<DeleteItemsResult> => ipcRenderer.invoke('items:delete', payload),
  onThemeChanged: (callback: (isDark: boolean) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, isDark: boolean): void => callback(isDark)
    ipcRenderer.on('theme:changed', listener)
    return () => ipcRenderer.removeListener('theme:changed', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
