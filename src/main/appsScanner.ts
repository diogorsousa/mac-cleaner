/**
 * Discovers installed user/global macOS `.app` bundles (excluding `/System/`)
 * and maps each app to its associated support folders in `~/Library` and `~/.<app>`.
 *
 * Icons are converted from `.icns` via `/usr/bin/sips` in an isolated subprocess
 * to avoid AppKit main-thread crashes caused by concurrent `app.getFileIcon()` calls.
 */
import { execFile } from 'child_process'
import crypto from 'crypto'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

export type LibraryCategory =
  | 'Library'
  | 'Home'
  | 'Application Support'
  | 'Caches'
  | 'Preferences'
  | 'Logs'
  | 'Saved Application State'
  | 'Containers'
  | 'Group Containers'
  | 'HTTPStorages'
  | 'WebKit'
  | 'Application Scripts'
  | 'LaunchAgents'

export interface LibraryEntry {
  category: LibraryCategory
  name: string
  path: string
  sizeBytes: number
  isDirectory: boolean
}

export interface ScannedApp {
  name: string
  bundleId: string | null
  version: string | null
  path: string
  iconDataUrl: string | null
  appSizeBytes: number
  librarySizeBytes: number
  totalSizeBytes: number
  libraryEntries: LibraryEntry[]
}

export const LIBRARY_CATEGORIES: { category: LibraryCategory; matchByName: boolean }[] = [
  { category: 'Application Support', matchByName: true },
  { category: 'Caches', matchByName: true },
  { category: 'Preferences', matchByName: false },
  { category: 'Logs', matchByName: true },
  { category: 'Saved Application State', matchByName: false },
  { category: 'Containers', matchByName: false },
  { category: 'Group Containers', matchByName: false },
  { category: 'HTTPStorages', matchByName: false },
  { category: 'WebKit', matchByName: true },
  { category: 'Application Scripts', matchByName: false },
  { category: 'LaunchAgents', matchByName: false }
]

const GENERIC_NAMES = new Set([
  'app',
  'apps',
  'cloud',
  'code',
  'core',
  'data',
  'desktop',
  'dev',
  'drive',
  'files',
  'google',
  'apple',
  'microsoft',
  'adobe',
  'home',
  'mail',
  'maps',
  'music',
  'news',
  'notes',
  'photos',
  'pro',
  'studio',
  'system',
  'test',
  'tools',
  'utils',
  'video'
])

const PROTECTED_LIBRARY_ROOT_DIRS = new Set([
  'accessibility',
  'accounts',
  'application scripts',
  'application support',
  'assistants',
  'audio',
  'autosave information',
  'biome',
  'caches',
  'calendars',
  'colors',
  'colorpickers',
  'compositions',
  'contacts',
  'containers',
  'cookies',
  'coredata',
  'dictionaries',
  'favorites',
  'fontcollections',
  'fonts',
  'frontboard',
  'group containers',
  'homekit',
  'httpstorages',
  'identityservices',
  'input methods',
  'internet plug-ins',
  'itunes',
  'keychains',
  'languageModeling',
  'launchagents',
  'logs',
  'mail',
  'messages',
  'metadata',
  'mobile documents',
  'passes',
  'personalizationportrait',
  'photos',
  'preferencepanes',
  'preferences',
  'printers',
  'pub sub',
  'safari',
  'saved application state',
  'screen savers',
  'scripts',
  'services',
  'sharing',
  'shortcuts',
  'sounds',
  'spelling',
  'stagedextensions',
  'suggestions',
  'syncedpreferences',
  'trial',
  'voices',
  'weather',
  'webkit'
].map((s) => s.toLowerCase()))

const PROTECTED_HOME_DOTDIRS = new Set([
  '.trash',
  '.ssh',
  '.gnupg',
  '.config',
  '.cache',
  '.local',
  '.npm',
  '.nvm',
  '.yarn',
  '.pnpm-store',
  '.cargo',
  '.rustup',
  '.pyenv',
  '.rbenv',
  '.homebrew',
  '.oh-my-zsh',
  '.cups',
  '.CFUserTextEncoding'
].map((s) => s.toLowerCase()))

const NESTED_SCAN_CATEGORIES = new Set<LibraryCategory>([
  'Application Support',
  'Caches',
  'Logs'
])

function compactToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Runs an async worker over `items` with at most `limit` operations in flight. */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let index = 0

  async function run(): Promise<void> {
    while (index < items.length) {
      const current = index++
      results[current] = await worker(items[current])
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()))
  return results
}

interface RawPlistInfo {
  CFBundleDisplayName?: string
  CFBundleName?: string
  CFBundleIdentifier?: string
  CFBundleShortVersionString?: string
  CFBundleVersion?: string
  CFBundleIconFile?: string
  CFBundleIconName?: string
}

/** Extracts display name, bundle identifier, version, and icon filename from Info.plist. */
export async function readAppInfo(appPath: string): Promise<{
  name: string
  bundleId: string | null
  version: string | null
  iconFile: string | null
}> {
  const fallbackName = path.basename(appPath, '.app')
  const plistPath = path.join(appPath, 'Contents', 'Info.plist')

  try {
    const { stdout } = await execFileAsync('plutil', ['-convert', 'json', '-o', '-', plistPath], {
      maxBuffer: 2 * 1024 * 1024
    })
    const info = JSON.parse(stdout) as RawPlistInfo
    const rawIcon =
      (typeof info.CFBundleIconFile === 'string' && info.CFBundleIconFile) ||
      (typeof info.CFBundleIconName === 'string' && info.CFBundleIconName) ||
      null

    return {
      name: info.CFBundleDisplayName || info.CFBundleName || fallbackName,
      bundleId: typeof info.CFBundleIdentifier === 'string' ? info.CFBundleIdentifier : null,
      version:
        (typeof info.CFBundleShortVersionString === 'string' && info.CFBundleShortVersionString) ||
        (typeof info.CFBundleVersion === 'string' && info.CFBundleVersion) ||
        null,
      iconFile: rawIcon
    }
  } catch {
    return { name: fallbackName, bundleId: null, version: null, iconFile: null }
  }
}

async function resolveIcnsPath(appPath: string, iconFile: string | null): Promise<string | null> {
  if (!iconFile) return null
  const resourcesDir = path.join(appPath, 'Contents', 'Resources')
  const candidates = iconFile.endsWith('.icns')
    ? [iconFile]
    : [`${iconFile}.icns`, iconFile]

  for (const name of candidates) {
    const candidatePath = path.join(resourcesDir, name)
    try {
      const stat = await fs.stat(candidatePath)
      if (stat.isFile()) return candidatePath
    } catch {
      // try next candidate
    }
  }
  return null
}

/** Converts a bundle `.icns` icon into a 64x64 PNG data URL using macOS `sips`. */
async function getAppIconDataUrl(appPath: string, iconFile: string | null): Promise<string | null> {
  const icnsPath = await resolveIcnsPath(appPath, iconFile)
  if (!icnsPath) return null

  const tmpPng = path.join(os.tmpdir(), `mac-cleaner-icon-${crypto.randomUUID()}.png`)
  try {
    await execFileAsync(
      '/usr/bin/sips',
      ['-s', 'format', 'png', '-z', '64', '64', icnsPath, '--out', tmpPng],
      { timeout: 5000 }
    )
    const buffer = await fs.readFile(tmpPng)
    return `data:image/png;base64,${buffer.toString('base64')}`
  } catch {
    return null
  } finally {
    await fs.unlink(tmpPng).catch(() => {})
  }
}

/** Computes disk usage in bytes via `du -sk`, falling back to `lstat` for single files. */
export async function getPathSizeBytes(targetPath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync('du', ['-sk', targetPath], {
      timeout: 15000
    })
    const kb = Number.parseInt(stdout.trim().split(/\s+/)[0], 10)
    return Number.isFinite(kb) ? kb * 1024 : 0
  } catch {
    try {
      const stat = await fs.lstat(targetPath)
      return stat.isFile() ? stat.size : 0
    } catch {
      return 0
    }
  }
}

interface IndexedLibraryItem {
  category: LibraryCategory
  matchByName: boolean
  name: string
  lowerName: string
  compactName: string
  path: string
  isDirectory: boolean
}

async function indexLibraryFolders(): Promise<IndexedLibraryItem[]> {
  const homeDir = os.homedir()
  const libraryRoot = path.join(homeDir, 'Library')
  const items: IndexedLibraryItem[] = []

  // 1. Standard ~/Library/<category> folders (plus 1 nested vendor level for App Support/Caches/Logs)
  await Promise.all(
    LIBRARY_CATEGORIES.map(async ({ category, matchByName }) => {
      const dirPath = path.join(libraryRoot, category)
      try {
        const dirents = await fs.readdir(dirPath, { withFileTypes: true })
        for (const entry of dirents) {
          if (entry.name.startsWith('.')) continue
          const entryPath = path.join(dirPath, entry.name)
          items.push({
            category,
            matchByName,
            name: entry.name,
            lowerName: entry.name.toLowerCase(),
            compactName: compactToken(entry.name),
            path: entryPath,
            isDirectory: entry.isDirectory()
          })

          // Index 1 level deeper inside vendor folders (e.g. Google/AndroidStudio2026.2.2, JetBrains/WebStorm*)
          if (entry.isDirectory() && NESTED_SCAN_CATEGORIES.has(category)) {
            try {
              const subEntries = await fs.readdir(entryPath, { withFileTypes: true })
              for (const sub of subEntries) {
                if (sub.name.startsWith('.')) continue
                items.push({
                  category,
                  matchByName: true,
                  name: sub.name,
                  lowerName: sub.name.toLowerCase(),
                  compactName: compactToken(sub.name),
                  path: path.join(entryPath, sub.name),
                  isDirectory: sub.isDirectory()
                })
              }
            } catch {
              // ignore unreadable subfolder
            }
          }
        }
      } catch {
        // Folder may not exist or lack permission (e.g. TCC)
      }
    })
  )

  // 2. Non-system folders directly at ~/Library/<AppName> (e.g. ~/Library/Android)
  try {
    const rootDirents = await fs.readdir(libraryRoot, { withFileTypes: true })
    for (const entry of rootDirents) {
      if (entry.name.startsWith('.') || !entry.isDirectory()) continue
      const lower = entry.name.toLowerCase()
      if (PROTECTED_LIBRARY_ROOT_DIRS.has(lower)) continue
      items.push({
        category: 'Library',
        matchByName: true,
        name: entry.name,
        lowerName: lower,
        compactName: compactToken(entry.name),
        path: path.join(libraryRoot, entry.name),
        isDirectory: true
      })
    }
  } catch {
    // ignore
  }

  // 3. App dot-directories directly at ~/.<app> (e.g. ~/.android, ~/.vscode, ~/.cursor)
  try {
    const homeDirents = await fs.readdir(homeDir, { withFileTypes: true })
    for (const entry of homeDirents) {
      if (!entry.name.startsWith('.') || !entry.isDirectory()) continue
      const lower = entry.name.toLowerCase()
      if (lower === '.' || lower === '..' || PROTECTED_HOME_DOTDIRS.has(lower)) continue
      const stripped = entry.name.slice(1)
      if (stripped.length < 4) continue
      items.push({
        category: 'Home',
        matchByName: true,
        name: entry.name,
        lowerName: stripped.toLowerCase(),
        compactName: compactToken(stripped),
        path: path.join(homeDir, entry.name),
        isDirectory: true
      })
    }
  } catch {
    // ignore
  }

  return items
}

function matchesApp(
  item: IndexedLibraryItem,
  appName: string,
  appFileName: string,
  bundleId: string | null
): boolean {
  const lower = item.lowerName

  if (bundleId) {
    const bid = bundleId.toLowerCase()
    if (
      lower === bid ||
      lower === `${bid}.plist` ||
      lower === `${bid}.savedstate` ||
      lower === `${bid}.binarycookies` ||
      lower.startsWith(`${bid}.`) ||
      lower.startsWith(`${bid}-`) ||
      lower.endsWith(`.${bid}`) ||
      lower.includes(`.${bid}.`)
    ) {
      return true
    }
  }

  if (item.matchByName) {
    const rawNames = [appName, appFileName].map((s) => s.trim().toLowerCase())

    // Exact name match
    for (const candidate of rawNames) {
      if (candidate.length >= 4 && !GENERIC_NAMES.has(candidate) && lower === candidate) {
        return true
      }
    }

    // Compact prefix match for versioned folders (e.g. "Android Studio" -> "AndroidStudio2026.2.2")
    const compactCandidates = Array.from(
      new Set(rawNames.map((s) => compactToken(s)).filter((s) => s.length >= 6 && !GENERIC_NAMES.has(s)))
    )
    for (const compact of compactCandidates) {
      if (item.compactName === compact || item.compactName.startsWith(compact)) {
        return true
      }
    }

    // Distinctive single-word token match for ~/Library/<Name> and ~/.<name> (e.g. ~/Library/Android, ~/.android)
    if (item.category === 'Library' || item.category === 'Home') {
      const tokens = new Set<string>()
      for (const raw of rawNames) {
        for (const word of raw.split(/[^a-z0-9]+/)) {
          if (word.length >= 5 && !GENERIC_NAMES.has(word)) {
            tokens.add(word)
          }
        }
      }
      if (tokens.has(item.compactName)) {
        return true
      }
    }
  }

  return false
}

export async function findAppBundles(
  rootDir: string,
  depth = 0,
  maxDepth = 3
): Promise<string[]> {
  if (depth > maxDepth) return []
  try {
    const dirents = await fs.readdir(rootDir, { withFileTypes: true })
    const results: string[] = []
    for (const entry of dirents) {
      if (entry.name.startsWith('.')) continue
      const fullPath = path.join(rootDir, entry.name)
      if (entry.name.endsWith('.app')) {
        results.push(fullPath)
      } else if (entry.isDirectory()) {
        const nested = await findAppBundles(fullPath, depth + 1, maxDepth)
        results.push(...nested)
      }
    }
    return results
  } catch {
    return []
  }
}

export async function scanApplications(): Promise<ScannedApp[]> {
  const homeDir = os.homedir()
  const appRoots: { dir: string; maxDepth: number }[] = [
    { dir: '/Applications', maxDepth: 3 },
    { dir: path.join(homeDir, 'Applications'), maxDepth: 3 },
    { dir: path.join(homeDir, 'Downloads'), maxDepth: 2 },
    { dir: path.join(homeDir, 'Desktop'), maxDepth: 2 },
    { dir: '/Library/Application Support', maxDepth: 2 }
  ]

  const [bundleLists, libraryIndex] = await Promise.all([
    Promise.all(appRoots.map(({ dir, maxDepth }) => findAppBundles(dir, 0, maxDepth))),
    indexLibraryFolders()
  ])

  const allAppPaths = Array.from(new Set(bundleLists.flat())).filter(
    (p) => !p.startsWith('/System/')
  )
  const sizeCache = new Map<string, Promise<number>>()

  const getCachedSize = (targetPath: string): Promise<number> => {
    const existing = sizeCache.get(targetPath)
    if (existing) return existing
    const promise = getPathSizeBytes(targetPath)
    sizeCache.set(targetPath, promise)
    return promise
  }

  const scanned = await mapWithConcurrency(allAppPaths, 8, async (appPath): Promise<ScannedApp> => {
    const appFileName = path.basename(appPath, '.app')
    const [info, appSizeBytes] = await Promise.all([readAppInfo(appPath), getCachedSize(appPath)])
    const iconDataUrl = await getAppIconDataUrl(appPath, info.iconFile)

    const matchedItems = libraryIndex.filter((item) =>
      matchesApp(item, info.name, appFileName, info.bundleId)
    )

    const libraryEntries: LibraryEntry[] = await mapWithConcurrency(
      matchedItems,
      6,
      async (item): Promise<LibraryEntry> => ({
        category: item.category,
        name: item.name,
        path: item.path,
        sizeBytes: await getCachedSize(item.path),
        isDirectory: item.isDirectory
      })
    )

    libraryEntries.sort((a, b) => b.sizeBytes - a.sizeBytes)
    const librarySizeBytes = libraryEntries.reduce((sum, entry) => sum + entry.sizeBytes, 0)

    return {
      name: info.name,
      bundleId: info.bundleId,
      version: info.version,
      path: appPath,
      iconDataUrl,
      appSizeBytes,
      librarySizeBytes,
      totalSizeBytes: appSizeBytes + librarySizeBytes,
      libraryEntries
    }
  })

  return scanned.sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
}

/** Allowlist check before revealing/opening an app or Library path in Finder. */
export function isAllowedRevealPath(targetPath: string): boolean {
  if (typeof targetPath !== 'string' || !targetPath) return false
  const resolved = path.resolve(targetPath)
  const homeDir = os.homedir()
  const allowedRoots = [
    '/Applications',
    '/Library/Application Support',
    path.join(homeDir, 'Applications'),
    path.join(homeDir, 'Downloads'),
    path.join(homeDir, 'Desktop'),
    path.join(homeDir, 'Library')
  ]
  if (allowedRoots.some((root) => resolved === root || resolved.startsWith(`${root}${path.sep}`))) {
    return true
  }

  // Allow revealing non-protected ~/.<app> dot-directories directly in home
  const base = path.basename(resolved)
  return (
    path.dirname(resolved) === homeDir &&
    base.startsWith('.') &&
    base.length >= 5 &&
    !PROTECTED_HOME_DOTDIRS.has(base.toLowerCase())
  )
}

/** Strict allowlist check ensuring root/system folders can never be deleted. */
export function isAllowedDeletePath(targetPath: string): boolean {
  if (typeof targetPath !== 'string' || !targetPath) return false
  const resolved = path.resolve(targetPath)
  const homeDir = os.homedir()

  // Allow .app bundles inside user/global application folders (including subfolders)
  const appRoots = [
    '/Applications',
    path.join(homeDir, 'Applications'),
    path.join(homeDir, 'Downloads'),
    path.join(homeDir, 'Desktop')
  ]
  for (const root of appRoots) {
    if (resolved.startsWith(`${root}${path.sep}`) && resolved.endsWith('.app')) {
      return true
    }
  }

  // Allow entries inside known ~/Library/<category> folders (never the category folder itself)
  const libraryRoot = path.join(homeDir, 'Library')
  for (const { category } of LIBRARY_CATEGORIES) {
    const categoryDir = path.join(libraryRoot, category)
    if (resolved.startsWith(`${categoryDir}${path.sep}`)) {
      return true
    }
  }

  // Allow non-protected app directories directly at ~/Library/<AppName> (e.g. ~/Library/Android)
  const base = path.basename(resolved)
  if (
    path.dirname(resolved) === libraryRoot &&
    !base.startsWith('.') &&
    !PROTECTED_LIBRARY_ROOT_DIRS.has(base.toLowerCase())
  ) {
    return true
  }

  // Allow non-protected app dot-directories directly at ~/.<app> (e.g. ~/.android)
  if (
    path.dirname(resolved) === homeDir &&
    base.startsWith('.') &&
    base.length >= 5 &&
    !PROTECTED_HOME_DOTDIRS.has(base.toLowerCase())
  ) {
    return true
  }

  return false
}
