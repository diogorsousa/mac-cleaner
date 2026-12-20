/**
 * Streaming full-disk analyzer that indexes directory sizes across `/` in one pass.
 *
 * Emits incremental progress events over IPC and skips `/System` and pseudo-filesystems
 * so APFS firmlinks do not double-count `/Users` or slow down the scan.
 */
import { spawn } from 'child_process'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import readline from 'readline'

export interface DiskEntry {
  name: string
  path: string
  isDirectory: boolean
  sizeBytes: number
  percent: number
}

export interface DiskProgress {
  currentPath: string
  scannedDirs: number
  completedRoots: number
  totalRoots: number
  percent: number
}

export interface FullDiskScanResult {
  rootPath: string
  diskTotalBytes: number
  diskFreeBytes: number
  tree: Record<string, DiskEntry[]>
}

const SKIP_ROOT_NAMES = new Set(['dev', 'net', 'home', 'Volumes', '.vol', 'cores', 'System'])
const SKIP_PREFIXES = ['/System/Volumes', '/dev/', '/Volumes/']
const MAX_DU_DEPTH = 5
const MAX_CHILDREN_PER_DIR = 50

let cachedFullScan: FullDiskScanResult | null = null

async function getDiskCapacity(targetPath: string): Promise<{ total: number; free: number }> {
  try {
    const stats = await fs.statfs(targetPath)
    return {
      total: stats.bsize * stats.blocks,
      free: stats.bsize * stats.bavail
    }
  } catch {
    return { total: 0, free: 0 }
  }
}

function runDuStream(
  targetPath: string,
  onEntry: (entryPath: string, sizeBytes: number) => void
): Promise<void> {
  return new Promise((resolve) => {
    // `-x` prevents crossing mount points (so `/System` never absorbs `/System/Volumes/Data`,
    // which holds `/Users`, `/Applications`, `/Library`, etc.)
    const child = spawn('du', ['-k', '-x', '-d', String(MAX_DU_DEPTH), targetPath], {
      stdio: ['ignore', 'pipe', 'ignore']
    })

    const rl = readline.createInterface({ input: child.stdout })
    rl.on('line', (line) => {
      const tabIdx = line.indexOf('\t')
      if (tabIdx <= 0) return
      const kb = Number.parseInt(line.slice(0, tabIdx).trim(), 10)
      const entryPath = line.slice(tabIdx + 1).trim()
      if (!Number.isFinite(kb) || kb <= 0 || !entryPath) return
      if (SKIP_PREFIXES.some((prefix) => entryPath === prefix || entryPath.startsWith(`${prefix}/`))) {
        return
      }
      onEntry(entryPath, kb * 1024)
    })

    const finish = (): void => {
      rl.close()
      resolve()
    }

    child.on('close', finish)
    child.on('error', finish)
  })
}

/** Scans all editable root directories under `/` and returns a pre-indexed tree for instant navigation. */
export async function scanFullDisk(
  onProgress?: (progress: DiskProgress) => void
): Promise<FullDiskScanResult> {
  const rootPath = '/'
  let dirents
  try {
    dirents = await fs.readdir(rootPath, { withFileTypes: true })
  } catch {
    const capacity = await getDiskCapacity(rootPath)
    return {
      rootPath,
      diskTotalBytes: capacity.total,
      diskFreeBytes: capacity.free,
      tree: { '/': [] }
    }
  }

  const topDirs: string[] = []
  const topFiles: { name: string; path: string; sizeBytes: number }[] = []

  for (const entry of dirents) {
    if (entry.isSymbolicLink()) continue
    if (SKIP_ROOT_NAMES.has(entry.name)) continue
    const fullPath = path.join(rootPath, entry.name)
    if (entry.isDirectory()) {
      topDirs.push(fullPath)
    } else if (entry.isFile()) {
      try {
        const stat = await fs.lstat(fullPath)
        if (stat.size > 0) {
          topFiles.push({ name: entry.name, path: fullPath, sizeBytes: stat.size })
        }
      } catch {
        // ignore unreadable root file
      }
    }
  }

  const dirSizes = new Map<string, number>()
  let scannedDirs = 0
  let completedRoots = 0
  const totalRoots = topDirs.length
  let lastEmit = 0

  const emitProgress = (currentPath: string, force = false): void => {
    if (!onProgress) return
    const now = Date.now()
    if (!force && now - lastEmit < 120) return
    lastEmit = now
    const percent = totalRoots > 0 ? Math.min(99, Math.round((completedRoots / totalRoots) * 100)) : 100
    onProgress({
      currentPath,
      scannedDirs,
      completedRoots,
      totalRoots,
      percent
    })
  }

  emitProgress('/', true)

  // Run with concurrency 3 so disk I/O stays fast and progress updates smoothly
  const concurrency = 3
  let index = 0
  const capacityPromise = getDiskCapacity(rootPath)

  async function worker(): Promise<void> {
    while (index < topDirs.length) {
      const current = topDirs[index++]
      emitProgress(current, true)
      await runDuStream(current, (entryPath, sizeBytes) => {
        dirSizes.set(entryPath, sizeBytes)
        scannedDirs += 1
        emitProgress(entryPath)
      })
      completedRoots += 1
      emitProgress(current, true)
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, topDirs.length) }, () => worker()))

  // Build parent -> children map from all discovered directories
  const childrenMap = new Map<string, DiskEntry[]>()

  const pushChild = (parent: string, entry: Omit<DiskEntry, 'percent'>): void => {
    let list = childrenMap.get(parent)
    if (!list) {
      list = []
      childrenMap.set(parent, list)
    }
    list.push({ ...entry, percent: 0 })
  }

  for (const [entryPath, sizeBytes] of dirSizes.entries()) {
    if (entryPath === '/' || sizeBytes <= 0) continue
    const parent = path.dirname(entryPath)
    pushChild(parent, {
      name: path.basename(entryPath),
      path: entryPath,
      isDirectory: true,
      sizeBytes
    })
  }

  for (const file of topFiles) {
    pushChild('/', {
      name: file.name,
      path: file.path,
      isDirectory: false,
      sizeBytes: file.sizeBytes
    })
  }

  // Sort, compute percentages, and cap children per folder for snappy serialization
  const tree: Record<string, DiskEntry[]> = {}
  for (const [parentPath, list] of childrenMap.entries()) {
    list.sort((a, b) => b.sizeBytes - a.sizeBytes)
    const total = list.reduce((sum, item) => sum + item.sizeBytes, 0)
    tree[parentPath] = list.slice(0, MAX_CHILDREN_PER_DIR).map((item) => ({
      ...item,
      percent: total > 0 ? (item.sizeBytes / total) * 100 : 0
    }))
  }

  if (!tree['/']) {
    tree['/'] = []
  }

  const capacity = await capacityPromise
  const result: FullDiskScanResult = {
    rootPath,
    diskTotalBytes: capacity.total,
    diskFreeBytes: capacity.free,
    tree
  }

  cachedFullScan = result
  onProgress?.({
    currentPath: '/',
    scannedDirs,
    completedRoots: totalRoots,
    totalRoots,
    percent: 100
  })

  return result
}

export function getCachedFullDiskScan(): FullDiskScanResult | null {
  return cachedFullScan
}

export function getQuickDiskRoots(): { label: string; path: string }[] {
  const homeDir = os.homedir()
  return [
    { label: 'Disco (/)', path: '/' },
    { label: 'Pasta Pessoal', path: homeDir },
    { label: 'Aplicações', path: '/Applications' },
    { label: 'Library', path: path.join(homeDir, 'Library') }
  ]
}
