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
  | 'Vídeos'
  | 'Imagens'
  | 'Áudio'
  | 'Arquivos'
  | 'Instaladores'
  | 'Documentos'
  | 'Outros'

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
  // Vídeos
  '.mp4': 'Vídeos',
  '.mov': 'Vídeos',
  '.mkv': 'Vídeos',
  '.avi': 'Vídeos',
  '.webm': 'Vídeos',
  '.m4v': 'Vídeos',
  '.wmv': 'Vídeos',
  '.flv': 'Vídeos',
  '.mpg': 'Vídeos',
  '.mpeg': 'Vídeos',
  // Imagens
  '.jpg': 'Imagens',
  '.jpeg': 'Imagens',
  '.png': 'Imagens',
  '.gif': 'Imagens',
  '.webp': 'Imagens',
  '.heic': 'Imagens',
  '.heif': 'Imagens',
  '.tiff': 'Imagens',
  '.tif': 'Imagens',
  '.bmp': 'Imagens',
  '.raw': 'Imagens',
  '.cr2': 'Imagens',
  '.nef': 'Imagens',
  '.arw': 'Imagens',
  '.dng': 'Imagens',
  '.psd': 'Imagens',
  '.ai': 'Imagens',
  '.svg': 'Imagens',
  // Áudio
  '.mp3': 'Áudio',
  '.wav': 'Áudio',
  '.flac': 'Áudio',
  '.aac': 'Áudio',
  '.m4a': 'Áudio',
  '.ogg': 'Áudio',
  '.aiff': 'Áudio',
  '.aif': 'Áudio',
  '.wma': 'Áudio',
  // Arquivos (compactados)
  '.zip': 'Arquivos',
  '.rar': 'Arquivos',
  '.7z': 'Arquivos',
  '.tar': 'Arquivos',
  '.gz': 'Arquivos',
  '.bz2': 'Arquivos',
  '.xz': 'Arquivos',
  '.tgz': 'Arquivos',
  '.zst': 'Arquivos',
  // Instaladores e imagens de disco
  '.dmg': 'Instaladores',
  '.pkg': 'Instaladores',
  '.iso': 'Instaladores',
  '.img': 'Instaladores',
  '.xip': 'Instaladores',
  '.ipsw': 'Instaladores',
  // Documentos
  '.pdf': 'Documentos',
  '.doc': 'Documentos',
  '.docx': 'Documentos',
  '.xls': 'Documentos',
  '.xlsx': 'Documentos',
  '.ppt': 'Documentos',
  '.pptx': 'Documentos',
  '.pages': 'Documentos',
  '.numbers': 'Documentos',
  '.key': 'Documentos',
  '.csv': 'Documentos',
  '.txt': 'Documentos',
  '.md': 'Documentos',
  '.rtf': 'Documentos',
  '.epub': 'Documentos'
}

function classifyFile(fileName: string): LargeFileType {
  const ext = path.extname(fileName).toLowerCase()
  return EXT_TO_TYPE[ext] ?? 'Outros'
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
