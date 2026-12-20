/**
 * Main Electron process for Mac Cleaner.
 *
 * Configures a native macOS window (hiddenInset titlebar + sidebar vibrancy),
 * builds the platform menu bar, and registers sandboxed IPC handlers for
 * scanning, revealing/opening paths in Finder, and safely removing items.
 */
import { app, shell, BrowserWindow, ipcMain, Menu, nativeTheme, dialog } from 'electron'
import path, { join } from 'path'
import fs from 'fs/promises'
import os from 'os'
import { isAllowedDeletePath, isAllowedRevealPath, scanApplications } from './appsScanner'
import { scanLeftovers } from './leftoversScanner'
import { isAllowedLargeFilePath, scanLargeFiles, type LargeFilesScanOptions } from './largeFilesScanner'
import { isAllowedJunkPath, isAllowedJunkRevealPath, scanSystemJunk } from './systemJunkScanner'
import { scanFullDisk } from './diskScanner'

const isMac = process.platform === 'darwin'

/** Returns basic OS/hardware metadata and current macOS dark-mode state. */
function getSystemInfo() {
  return {
    platform: process.platform,
    arch: process.arch,
    hostname: os.hostname(),
    osVersion: os.release(),
    totalMemoryGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    freeMemoryGB: Number((os.freemem() / 1024 ** 3).toFixed(1)),
    cpuModel: os.cpus()[0]?.model ?? 'Apple Silicon',
    isDarkMode: nativeTheme.shouldUseDarkColors
  }
}

/** Builds the native macOS application menu (File, Edit, View, Window). */
function createMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** Creates the main BrowserWindow with native macOS vibrancy and strict security defaults. */
function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1040,
    height: 680,
    minWidth: 820,
    minHeight: 540,
    show: false,
    title: 'Mac Cleaner',
    autoHideMenuBar: !isMac,
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 16, y: 17 } : undefined,
    vibrancy: isMac ? 'sidebar' : undefined,
    visualEffectState: isMac ? 'active' : undefined,
    backgroundColor: isMac ? '#00000000' : '#f5f5f7',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

app.whenReady().then(() => {
  app.setName('Mac Cleaner')

  ipcMain.handle('system:info', () => getSystemInfo())
  ipcMain.handle('apps:scan', () => scanApplications())
  ipcMain.handle('leftovers:scan', () => scanLeftovers())
  ipcMain.handle('largeFiles:scan', (_event, options?: LargeFilesScanOptions) =>
    scanLargeFiles(options)
  )
  ipcMain.handle('junk:scan', () => scanSystemJunk())
  ipcMain.handle('disk:scanFull', (event) =>
    scanFullDisk((progress) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('disk:progress', progress)
      }
    })
  )
  ipcMain.handle('disk:openPath', async (_event, targetPath: string) => {
    if (typeof targetPath !== 'string' || !targetPath) return false
    const resolved = path.resolve(targetPath)
    try {
      const stat = await fs.stat(resolved)
      if (stat.isDirectory()) {
        const err = await shell.openPath(resolved)
        return err === ''
      }
      shell.showItemInFolder(resolved)
      return true
    } catch {
      return false
    }
  })
  ipcMain.handle('shell:showInFolder', (_event, targetPath: string) => {
    if (
      isAllowedRevealPath(targetPath) ||
      isAllowedLargeFilePath(targetPath) ||
      isAllowedJunkRevealPath(targetPath)
    ) {
      shell.showItemInFolder(targetPath)
      return true
    }
    return false
  })
  ipcMain.handle('shell:openFolder', async (_event, targetPath: string) => {
    if (
      !isAllowedRevealPath(targetPath) &&
      !isAllowedLargeFilePath(targetPath) &&
      !isAllowedJunkRevealPath(targetPath)
    ) {
      return false
    }
    try {
      const stat = await fs.stat(targetPath)
      const folderPath = stat.isDirectory() ? targetPath : path.dirname(targetPath)
      if (
        !isAllowedRevealPath(folderPath) &&
        !isAllowedLargeFilePath(folderPath) &&
        !isAllowedJunkRevealPath(folderPath)
      ) {
        return false
      }
      const err = await shell.openPath(folderPath)
      return err === ''
    } catch {
      return false
    }
  })

  ipcMain.handle(
    'items:delete',
    async (
      event,
      payload: { paths: string[]; moveToTrash: boolean; label?: string }
    ): Promise<{
      cancelled: boolean
      removedPaths: string[]
      failed: { path: string; error: string }[]
    }> => {
      const uniquePaths = Array.from(new Set(payload.paths))
      const validPaths = uniquePaths.filter(
        (p) => isAllowedDeletePath(p) || isAllowedLargeFilePath(p) || isAllowedJunkPath(p)
      )
      if (validPaths.length === 0) {
        return { cancelled: false, removedPaths: [], failed: [] }
      }

      const win = BrowserWindow.fromWebContents(event.sender)
      const actionLabel = payload.moveToTrash ? 'Mover para o Lixo' : 'Eliminar permanentemente'
      const detail = payload.moveToTrash
        ? `Os itens selecionados serão movidos para o Lixo do macOS e podem ser recuperados mais tarde.`
        : `Esta ação não pode ser desfeita. Os itens selecionados serão apagados definitivamente do disco.`

      const confirmOptions: Electron.MessageBoxOptions = {
        type: 'warning',
        buttons: ['Cancelar', actionLabel],
        defaultId: 1,
        cancelId: 0,
        title: actionLabel,
        message: payload.label
          ? `${actionLabel} (${payload.label})?`
          : `${actionLabel} ${validPaths.length} ${validPaths.length === 1 ? 'item' : 'itens'}?`,
        detail
      }

      const { response } = win
        ? await dialog.showMessageBox(win, confirmOptions)
        : await dialog.showMessageBox(confirmOptions)

      if (response !== 1) {
        return { cancelled: true, removedPaths: [], failed: [] }
      }

      const removedPaths: string[] = []
      const failed: { path: string; error: string }[] = []

      for (const targetPath of validPaths) {
        try {
          if (payload.moveToTrash) {
            await shell.trashItem(targetPath)
          } else {
            await fs.rm(targetPath, { recursive: true, force: true })
          }
          removedPaths.push(targetPath)
        } catch (err) {
          failed.push({
            path: targetPath,
            error: err instanceof Error ? err.message : 'Erro desconhecido'
          })
        }
      }

      return { cancelled: false, removedPaths, failed }
    }
  )

  createMenu()
  const mainWindow = createWindow()

  nativeTheme.on('updated', () => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('theme:changed', nativeTheme.shouldUseDarkColors)
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (!isMac) {
    app.quit()
  }
})
