import type {
  DeleteItemsResult,
  DiskProgress,
  FullDiskScanResult,
  JunkCategoryGroup,
  LargeFileGroup,
  LargeFilesScanOptions,
  LeftoverGroup,
  SystemInfo,
  ScannedApp
} from './index'

export interface ElectronAPI {
  getSystemInfo: () => Promise<SystemInfo>
  scanApplications: () => Promise<ScannedApp[]>
  scanLeftovers: () => Promise<LeftoverGroup[]>
  scanLargeFiles: (options?: LargeFilesScanOptions) => Promise<LargeFileGroup[]>
  scanSystemJunk: () => Promise<JunkCategoryGroup[]>
  scanFullDisk: () => Promise<FullDiskScanResult>
  onDiskProgress: (callback: (progress: DiskProgress) => void) => () => void
  openDiskPath: (targetPath: string) => Promise<boolean>
  showInFolder: (targetPath: string) => Promise<boolean>
  openFolder: (targetPath: string) => Promise<boolean>
  deleteItems: (payload: {
    paths: string[]
    moveToTrash: boolean
    label?: string
  }) => Promise<DeleteItemsResult>
  onThemeChanged: (callback: (isDark: boolean) => void) => () => void
}

declare global {
  interface Window {
    api: ElectronAPI
  }
}
