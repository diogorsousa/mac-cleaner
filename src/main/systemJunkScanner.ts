/**
 * Scans 8 macOS system junk categories: user caches, purgeable space, system caches,
 * system logs, browser caches, user logs, screenshots/screen recordings, and Downloads.
 *
 * System-managed entries (purgeable space, `/Library/Caches`, `/Library/Logs`) are
 * marked `deletable: false` so users can inspect them safely without root privileges.
 */
import { execFile } from 'child_process'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { promisify } from 'util'
import { getPathSizeBytes, mapWithConcurrency } from './appsScanner'

const execFileAsync = promisify(execFile)

export type JunkCategoryId =
  | 'user-caches'
  | 'purgeable'
  | 'system-caches'
  | 'system-logs'
  | 'browser-caches'
  | 'user-logs'
  | 'screenshots'
  | 'downloads'

export interface JunkEntry {
  name: string
  path: string
  sizeBytes: number
  isDirectory: boolean
  deletable: boolean
}

export interface JunkCategoryGroup {
  id: JunkCategoryId
  label: string
  totalSizeBytes: number
  deletable: boolean
  note?: string
  entries: JunkEntry[]
}

const BROWSER_CACHE_RELATIVES = [
  'Google/Chrome',
  'com.apple.Safari',
  'Microsoft Edge',
  'BraveSoftware/Brave-Browser',
  'Firefox',
  'company.thebrowser.Browser',
  'com.operasoftware.Opera',
  'Arc'
]

const SCREENSHOT_NAME_RE =
  /^(screenshot|screen shot|screen recording|captura de ecrã|captura de ecra|captura de tela|gravação de ecrã|gravacao de ecra|gravação de tela|gravacao de tela)/i
const SCREENSHOT_EXT_RE = /\.(png|jpe?g|heic|tiff?|mov|mp4|m4v)$/i

async function listDirectoryEntries(
  dirPath: string,
  options: {
    deletable: boolean
    excludePaths?: Set<string>
    excludeNames?: Set<string>
  }
): Promise<JunkEntry[]> {
  let dirents
  try {
    dirents = await fs.readdir(dirPath, { withFileTypes: true })
  } catch {
    return []
  }

  const candidates = dirents
    .filter((entry) => {
      if (entry.name.startsWith('.')) return false
      if (options.excludeNames?.has(entry.name)) return false
      const fullPath = path.join(dirPath, entry.name)
      if (options.excludePaths?.has(fullPath)) return false
      return true
    })
    .map((entry) => ({
      name: entry.name,
      path: path.join(dirPath, entry.name),
      isDirectory: entry.isDirectory()
    }))

  const sized = await mapWithConcurrency(candidates, 8, async (item) => ({
    ...item,
    sizeBytes: await getPathSizeBytes(item.path),
    deletable: options.deletable
  }))

  return sized.filter((e) => e.sizeBytes > 0).sort((a, b) => b.sizeBytes - a.sizeBytes)
}

async function getPurgeableSpaceBytes(): Promise<number> {
  try {
    const { stdout } = await execFileAsync('/usr/sbin/diskutil', ['info', '/'], {
      timeout: 6000
    })
    // Matches lines like: "Purgeable Space: 1.8 GB (1812345678 Bytes)"
    const match = stdout.match(/Purgeable Space:.*?\((\d+)\s*Bytes\)/i)
    if (match) {
      const bytes = Number.parseInt(match[1], 10)
      return Number.isFinite(bytes) && bytes > 0 ? bytes : 0
    }
    return 0
  } catch {
    return 0
  }
}

async function getBrowserCacheEntries(userCachesRoot: string): Promise<{
  entries: JunkEntry[]
  excludedTopNames: Set<string>
}> {
  const entries: JunkEntry[] = []
  const excludedTopNames = new Set<string>()

  const found: { name: string; path: string; isDirectory: boolean }[] = []

  for (const rel of BROWSER_CACHE_RELATIVES) {
    const fullPath = path.join(userCachesRoot, rel)
    try {
      const stat = await fs.stat(fullPath)
      if (stat.isDirectory() || stat.isFile()) {
        const displayName = rel.includes('/') ? rel.split('/').pop() ?? rel : rel
        found.push({
          name: displayName,
          path: fullPath,
          isDirectory: stat.isDirectory()
        })
        excludedTopNames.add(rel.split('/')[0])
      }
    } catch {
      // Browser cache not present
    }
  }

  const sized = await mapWithConcurrency(found, 6, async (item) => ({
    ...item,
    sizeBytes: await getPathSizeBytes(item.path),
    deletable: true
  }))

  for (const item of sized) {
    if (item.sizeBytes > 0) entries.push(item)
  }

  entries.sort((a, b) => b.sizeBytes - a.sizeBytes)
  return { entries, excludedTopNames }
}

async function getScreenshotEntries(roots: string[]): Promise<JunkEntry[]> {
  const candidates: { name: string; path: string; isDirectory: boolean }[] = []
  const seen = new Set<string>()

  async function walk(dirPath: string, depth: number): Promise<void> {
    if (depth > 1) return
    let dirents
    try {
      dirents = await fs.readdir(dirPath, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of dirents) {
      if (entry.name.startsWith('.')) continue
      const fullPath = path.join(dirPath, entry.name)
      if (entry.isDirectory()) {
        if (entry.name.endsWith('.app') || entry.name === 'node_modules') continue
        await walk(fullPath, depth + 1)
      } else if (
        entry.isFile() &&
        SCREENSHOT_NAME_RE.test(entry.name) &&
        SCREENSHOT_EXT_RE.test(entry.name) &&
        !seen.has(fullPath)
      ) {
        seen.add(fullPath)
        candidates.push({
          name: entry.name,
          path: fullPath,
          isDirectory: false
        })
      }
    }
  }

  await Promise.all(roots.map((dir) => walk(dir, 0)))

  const sized = await mapWithConcurrency(candidates, 8, async (item) => {
    try {
      const stat = await fs.stat(item.path)
      return { ...item, sizeBytes: stat.size, deletable: true }
    } catch {
      return { ...item, sizeBytes: 0, deletable: true }
    }
  })

  return sized.filter((e) => e.sizeBytes > 0).sort((a, b) => b.sizeBytes - a.sizeBytes)
}

function sumBytes(entries: JunkEntry[]): number {
  return entries.reduce((sum, e) => sum + e.sizeBytes, 0)
}

export async function scanSystemJunk(): Promise<JunkCategoryGroup[]> {
  const homeDir = os.homedir()
  const userCachesRoot = path.join(homeDir, 'Library', 'Caches')
  const userLogsRoot = path.join(homeDir, 'Library', 'Logs')
  const downloadsRoot = path.join(homeDir, 'Downloads')
  const desktopRoot = path.join(homeDir, 'Desktop')
  const documentsRoot = path.join(homeDir, 'Documents')

  const [browserResult, screenshots] = await Promise.all([
    getBrowserCacheEntries(userCachesRoot),
    getScreenshotEntries([downloadsRoot, desktopRoot, documentsRoot])
  ])

  const screenshotPaths = new Set(screenshots.map((s) => s.path))

  const [userCaches, purgeableBytes, systemCaches, systemLogs, userLogs, downloads] =
    await Promise.all([
      listDirectoryEntries(userCachesRoot, {
        deletable: true,
        excludeNames: browserResult.excludedTopNames
      }),
      getPurgeableSpaceBytes(),
      listDirectoryEntries('/Library/Caches', { deletable: false }),
      listDirectoryEntries('/Library/Logs', { deletable: false }),
      listDirectoryEntries(userLogsRoot, { deletable: true }),
      listDirectoryEntries(downloadsRoot, {
        deletable: true,
        excludePaths: screenshotPaths
      })
    ])

  const groups: JunkCategoryGroup[] = [
    {
      id: 'user-caches',
      label: 'Ficheiros de Cache do Utilizador',
      totalSizeBytes: sumBytes(userCaches),
      deletable: true,
      entries: userCaches
    },
    {
      id: 'purgeable',
      label: 'Espaço Purgável',
      totalSizeBytes: purgeableBytes,
      deletable: false,
      note: 'Gerido automaticamente pelo macOS',
      entries: []
    },
    {
      id: 'system-caches',
      label: 'Ficheiros de Cache do Sistema',
      totalSizeBytes: sumBytes(systemCaches),
      deletable: false,
      note: 'Requer permissões de sistema',
      entries: systemCaches
    },
    {
      id: 'system-logs',
      label: 'Ficheiros de Registo do Sistema',
      totalSizeBytes: sumBytes(systemLogs),
      deletable: false,
      note: 'Requer permissões de sistema',
      entries: systemLogs
    },
    {
      id: 'browser-caches',
      label: 'Cache do Navegador',
      totalSizeBytes: sumBytes(browserResult.entries),
      deletable: true,
      entries: browserResult.entries
    },
    {
      id: 'user-logs',
      label: 'Ficheiros de Registo de Utilizador',
      totalSizeBytes: sumBytes(userLogs),
      deletable: true,
      entries: userLogs
    },
    {
      id: 'screenshots',
      label: 'Arquivos de Captura de Tela',
      totalSizeBytes: sumBytes(screenshots),
      deletable: true,
      entries: screenshots
    },
    {
      id: 'downloads',
      label: 'Downloads',
      totalSizeBytes: sumBytes(downloads),
      deletable: true,
      entries: downloads
    }
  ]

  return groups.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
}

/** Allowlist check restricting junk deletion to user caches/logs, Downloads, and screenshots. */
export function isAllowedJunkPath(targetPath: string): boolean {
  if (typeof targetPath !== 'string' || !targetPath) return false
  const resolved = path.resolve(targetPath)
  const homeDir = os.homedir()

  const allowedContainers = [
    path.join(homeDir, 'Library', 'Caches'),
    path.join(homeDir, 'Library', 'Logs'),
    path.join(homeDir, 'Downloads')
  ]

  for (const container of allowedContainers) {
    if (resolved.startsWith(`${container}${path.sep}`)) {
      return true
    }
  }

  // Allow screenshot & screen recording files inside ~/Desktop, ~/Downloads, or ~/Documents
  const screenshotRoots = [
    path.join(homeDir, 'Desktop'),
    path.join(homeDir, 'Downloads'),
    path.join(homeDir, 'Documents')
  ]
  const base = path.basename(resolved)
  if (
    screenshotRoots.some((root) => resolved.startsWith(`${root}${path.sep}`)) &&
    SCREENSHOT_NAME_RE.test(base) &&
    SCREENSHOT_EXT_RE.test(base)
  ) {
    return true
  }

  return false
}

export function isAllowedJunkRevealPath(targetPath: string): boolean {
  if (isAllowedJunkPath(targetPath)) return true
  if (typeof targetPath !== 'string' || !targetPath) return false
  const resolved = path.resolve(targetPath)
  return (
    resolved.startsWith(`/Library/Caches${path.sep}`) ||
    resolved.startsWith(`/Library/Logs${path.sep}`)
  )
}
