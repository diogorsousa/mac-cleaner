/**
 * Scans the user's home directory for files above a configurable size threshold
 * and groups them by category (Videos, Images, Audio, Archives, Installers, Documents, Other).
 *
 * Skips `~/Library`, hidden system/toolchain directories, symlinks, and package bundles.
 */
import fs from 'fs/promises'
import os from 'os'
import path from 'path'

export type LargeFileType =
  | 'Videos'
  | 'Images'
  | 'Audio'
  | 'Archives'
  | 'Installers'
  | 'Documents'
  | 'Other'

export interface LargeFileItem {
  name: string
  path: string
  displayPath: string
  sizeBytes: number
  modifiedAt: number
  type: LargeFileType
}

export interface LargeFileGroup {
  type: LargeFileType
  totalSizeBytes: number
  files: LargeFileItem[]
}

export interface LargeFilesScanOptions {
  minSizeBytes?: number
  includeDownloads?: boolean
}

const DEFAULT_MIN_SIZE_BYTES = 50 * 1024 * 1024 // 50 MB
const MAX_DEPTH = 8

const SKIP_DIR_NAMES = new Set([
  'Library',
  '.Trash',
  'node_modules',
  '.git',
  '.cache',
  '.npm',
  '.nvm',
  '.yarn',
  '.pnpm-store',
  '.cargo',
  '.rustup',
  '.pyenv',
  '.rbenv',
  '.local',
  '.config',
  '.ssh',
  '.gnupg',
  '.gradle',
  '.android',
  '.docker',
  'Photos Library.photoslibrary',
  'Photo Booth Library.photolibrary',
  'Music Library.musiclibrary',
  'TV Library.tvlibrary'
])

const SKIP_PACKAGE_EXTS = ['.app', '.photoslibrary', '.photolibrary', '.xcodeproj', '.xcworkspace', '.bundle', '.framework']

const EXT_TO_TYPE: Record<string, LargeFileType> = {
  // Videos
  '.mp4': 'Videos',
  '.mov': 'Videos',
  '.mkv': 'Videos',
  '.avi': 'Videos',
  '.webm': 'Videos',
  '.m4v': 'Videos',
  '.wmv': 'Videos',
  '.flv': 'Videos',
  '.mpg': 'Videos',
  '.mpeg': 'Videos',
  // Images
  '.jpg': 'Images',
  '.jpeg': 'Images',
  '.png': 'Images',
  '.gif': 'Images',
  '.webp': 'Images',
  '.heic': 'Images',
  '.heif': 'Images',
  '.tiff': 'Images',
  '.tif': 'Images',
  '.bmp': 'Images',
  '.raw': 'Images',
  '.cr2': 'Images',
  '.nef': 'Images',
  '.arw': 'Images',
  '.dng': 'Images',
  '.psd': 'Images',
  '.ai': 'Images',
  '.svg': 'Images',
  // Audio
  '.mp3': 'Audio',
  '.wav': 'Audio',
  '.flac': 'Audio',
  '.aac': 'Audio',
  '.m4a': 'Audio',
  '.ogg': 'Audio',
  '.aiff': 'Audio',
  '.aif': 'Audio',
  '.wma': 'Audio',
  // Archives
  '.zip': 'Archives',
  '.rar': 'Archives',
  '.7z': 'Archives',
  '.tar': 'Archives',
  '.gz': 'Archives',
  '.bz2': 'Archives',
  '.xz': 'Archives',
  '.tgz': 'Archives',
  '.zst': 'Archives',
  // Installers & disk images
  '.dmg': 'Installers',
  '.pkg': 'Installers',
  '.iso': 'Installers',
  '.img': 'Installers',
  '.xip': 'Installers',
  '.ipsw': 'Installers',
  // Documents
  '.pdf': 'Documents',
  '.doc': 'Documents',
  '.docx': 'Documents',
  '.xls': 'Documents',
  '.xlsx': 'Documents',
  '.ppt': 'Documents',
  '.pptx': 'Documents',
  '.pages': 'Documents',
  '.numbers': 'Documents',
  '.key': 'Documents',
  '.csv': 'Documents',
  '.txt': 'Documents',
  '.md': 'Documents',
  '.rtf': 'Documents',
  '.epub': 'Documents'
}

function classifyFile(fileName: string): LargeFileType {
  const ext = path.extname(fileName).toLowerCase()
  return EXT_TO_TYPE[ext] ?? 'Other'
}

function toDisplayPath(fullPath: string, homeDir: string): string {
  const dir = path.dirname(fullPath)
  if (dir === homeDir) return '~'
  if (dir.startsWith(`${homeDir}${path.sep}`)) {
    return `~${dir.slice(homeDir.length)}`
  }
  return dir
}

export async function scanLargeFiles(
  options: LargeFilesScanOptions = {}
): Promise<LargeFileGroup[]> {
  const homeDir = os.homedir()
  const minSizeBytes = options.minSizeBytes ?? DEFAULT_MIN_SIZE_BYTES
  const includeDownloads = options.includeDownloads ?? true

  const results: LargeFileItem[] = []

  async function walk(dirPath: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH) return

    let dirents
    try {
      dirents = await fs.readdir(dirPath, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of dirents) {
      if (entry.name.startsWith('.')) continue
      if (entry.isSymbolicLink()) continue

      const fullPath = path.join(dirPath, entry.name)

      if (entry.isDirectory()) {
        if (SKIP_DIR_NAMES.has(entry.name)) continue
        if (!includeDownloads && dirPath === homeDir && entry.name === 'Downloads') continue
        const lower = entry.name.toLowerCase()
        if (SKIP_PACKAGE_EXTS.some((ext) => lower.endsWith(ext))) continue
        await walk(fullPath, depth + 1)
      } else if (entry.isFile()) {
        try {
          const stat = await fs.stat(fullPath)
          if (stat.size >= minSizeBytes) {
            results.push({
              name: entry.name,
              path: fullPath,
              displayPath: toDisplayPath(fullPath, homeDir),
              sizeBytes: stat.size,
              modifiedAt: stat.mtimeMs,
              type: classifyFile(entry.name)
            })
          }
        } catch {
          // ignore unreadable files
        }
      }
    }
  }

  await walk(homeDir, 0)

  const groupMap = new Map<LargeFileType, LargeFileItem[]>()
  for (const item of results) {
    const list = groupMap.get(item.type)
    if (list) {
      list.push(item)
    } else {
      groupMap.set(item.type, [item])
    }
  }

  return Array.from(groupMap.entries())
    .map(([type, files]) => {
      files.sort((a, b) => b.sizeBytes - a.sizeBytes)
      return {
        type,
        totalSizeBytes: files.reduce((sum, f) => sum + f.sizeBytes, 0),
        files
      }
    })
    .sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
}

/** Restricts large-file reveal/delete operations to non-hidden user folders outside `~/Library`. */
export function isAllowedLargeFilePath(targetPath: string): boolean {
  if (typeof targetPath !== 'string' || !targetPath) return false
  const resolved = path.resolve(targetPath)
  const homeDir = os.homedir()
  if (!resolved.startsWith(`${homeDir}${path.sep}`)) return false

  const relative = resolved.slice(homeDir.length + 1)
  const topSegment = relative.split(path.sep)[0]
  if (!topSegment || topSegment.startsWith('.')) return false
  if (topSegment === 'Library') return false

  return true
}
