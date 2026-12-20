/**
 * Detects orphaned `~/Library` entries left behind by uninstalled apps.
 *
 * Uses Spotlight (`mdfind`) alongside standard app directories to build a comprehensive
 * index of installed bundles (excluding `~/.Trash`, `/Volumes/`, and `/tmp`), and skips
 * Apple system identifiers plus shared vendor infrastructure (updaters, crash reporters).
 */
import { execFile } from 'child_process'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { promisify } from 'util'
import {
  LIBRARY_CATEGORIES,
  findAppBundles,
  getPathSizeBytes,
  mapWithConcurrency,
  readAppInfo,
  type LibraryEntry
} from './appsScanner'

const execFileAsync = promisify(execFile)

export interface LeftoverGroup {
  id: string
  totalSizeBytes: number
  entries: LibraryEntry[]
}

const REVERSE_DNS_PREFIX =
  /^(?:[A-Z0-9]{10}\.)?(?:group\.)?(com|org|net|io|dev|app|co|me|ai|tv|cc|edu|gov|de|uk|fr|pt|es|eu|ch|nl|se|jp|cn|ru|br)\.[a-z0-9-]+(?:\.[a-z0-9-]+)+/i

const TRAILING_EXT = /\.(plist|savedstate|binarycookies|lockfile|lssharedfilelist|sfl2?|helper)$/i

const IGNORED_PREFIXES = [
  'com.apple.',
  'group.com.apple.',
  'system.',
  'apple.',
  'loginwindow',
  'com.electron.',
  'org.chromium.'
]

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function normalizeBundleId(entryName: string): string | null {
  const cleaned = entryName.replace(TRAILING_EXT, '').trim()
  const lower = cleaned.toLowerCase()

  if (IGNORED_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return null
  }

  const match = cleaned.match(REVERSE_DNS_PREFIX)
  if (!match) return null

  let candidate = match[0]
  // Strip optional 10-char Apple Team ID prefix (e.g. UBF8T346G9.com.microsoft.Word)
  candidate = candidate.replace(/^[A-Z0-9]{10}\./, '')
  // Strip optional group. prefix (e.g. group.com.company.app)
  candidate = candidate.replace(/^group\./i, '')

  const lowerCandidate = candidate.toLowerCase()
  if (IGNORED_PREFIXES.some((prefix) => lowerCandidate.startsWith(prefix))) {
    return null
  }

  // Collapse sub-helpers like com.vendor.app.ShipIt or com.vendor.app.helper to 3-segment root if longer
  const parts = candidate.split('.')
  if (parts.length > 3) {
    return parts.slice(0, 3).join('.')
  }

  return candidate
}

function isOwnedByInstalledApp(
  entryLowerName: string,
  candidateLowerId: string,
  installedBundleIds: string[],
  installedVendorTokens: Map<string, Set<string>>,
  installedNames: Set<string>
): boolean {
  const strippedEntry = entryLowerName
    .replace(/^[a-z0-9]{10}\./, '')
    .replace(/^group\./, '')
    .replace(TRAILING_EXT, '')

  for (const bid of installedBundleIds) {
    if (
      candidateLowerId === bid ||
      candidateLowerId.startsWith(`${bid}.`) ||
      candidateLowerId.startsWith(`${bid}-`) ||
      bid.startsWith(`${candidateLowerId}.`) ||
      strippedEntry === bid ||
      strippedEntry.startsWith(`${bid}.`) ||
      strippedEntry.startsWith(`${bid}-`) ||
      entryLowerName === bid ||
      entryLowerName.startsWith(`${bid}.`) ||
      entryLowerName.startsWith(`${bid}-`) ||
      entryLowerName.endsWith(`.${bid}`) ||
      entryLowerName.includes(`.${bid}.`)
    ) {
      return true
    }
  }

  // Vendor-level fuzzy check: e.g. com.google.Chrome vs com.google.Chrome-updater
  const segments = candidateLowerId.split('.')
  if (segments.length >= 3) {
    const vendor = `${segments[0]}.${segments[1]}`
    const productToken = normalizeToken(segments[2])
    const vendorProducts = installedVendorTokens.get(vendor)
    if (vendorProducts && productToken.length >= 4) {
      for (const installedToken of vendorProducts) {
        if (
          productToken === installedToken ||
          productToken.startsWith(installedToken) ||
          installedToken.startsWith(productToken)
        ) {
          return true
        }
      }
    }

    // Known shared vendor infrastructure (updaters, crash reporters, helpers) when vendor has installed apps
    if (
      vendorProducts &&
      /^(updater|autoupdate|softwareupdate|keystone|crashpad|crashreporter|shared|helper|agent|daemon|launcher|sync|signin)$/.test(
        productToken
      )
    ) {
      return true
    }
  }

  // Check if the final segment matches an installed app's normalized name
  const lastSeg = segments[segments.length - 1]
  const lastToken = lastSeg ? normalizeToken(lastSeg) : ''
  if (lastToken.length >= 5 && installedNames.has(lastToken)) {
    return true
  }

  return false
}

async function discoverAppPathsWithSpotlight(): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync(
      '/usr/bin/mdfind',
      ["kMDItemContentType == 'com.apple.application-bundle'"],
      { maxBuffer: 10 * 1024 * 1024, timeout: 10000 }
    )
    const homeDir = os.homedir()
    const trashDir = path.join(homeDir, '.Trash')

    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((p) => {
        if (!p || !p.endsWith('.app')) return false
        // Exclude apps in Trash or mounted disk images so removed apps are still detected
        if (p.startsWith(trashDir) || p.includes('/.Trash/')) return false
        if (p.startsWith('/Volumes/')) return false
        if (p.startsWith('/private/tmp/') || p.startsWith('/tmp/')) return false
        return true
      })
  } catch {
    return []
  }
}

async function collectInstalledAppIdentifiers(): Promise<{
  bundleIds: string[]
  vendorTokens: Map<string, Set<string>>
  names: Set<string>
}> {
  const homeDir = os.homedir()
  const roots = [
    '/Applications',
    path.join(homeDir, 'Applications'),
    '/System/Applications',
    '/System/Applications/Utilities',
    '/System/Library/CoreServices'
  ]

  const [bundleLists, spotlightPaths] = await Promise.all([
    Promise.all(roots.map((dir) => findAppBundles(dir))),
    discoverAppPathsWithSpotlight()
  ])

  const allAppPaths = Array.from(new Set([...bundleLists.flat(), ...spotlightPaths]))

  const infos = await mapWithConcurrency(allAppPaths, 12, async (appPath) => {
    const info = await readAppInfo(appPath)
    return {
      bundleId: info.bundleId?.toLowerCase() ?? null,
      name: normalizeToken(info.name),
      fileName: normalizeToken(path.basename(appPath, '.app'))
    }
  })

  const bundleIdSet = new Set<string>()
  const vendorTokens = new Map<string, Set<string>>()
  const names = new Set<string>()

  const addVendorToken = (bid: string, token: string): void => {
    if (!token || token.length < 3) return
    const parts = bid.split('.')
    if (parts.length < 2) return
    const vendor = `${parts[0]}.${parts[1]}`
    let set = vendorTokens.get(vendor)
    if (!set) {
      set = new Set<string>()
      vendorTokens.set(vendor, set)
    }
    set.add(token)
  }

  for (const info of infos) {
    if (info.bundleId) {
      bundleIdSet.add(info.bundleId)
      const parts = info.bundleId.split('.')
      if (parts.length >= 3) {
        addVendorToken(info.bundleId, normalizeToken(parts[2]))
      }
      if (info.name) addVendorToken(info.bundleId, info.name)
      if (info.fileName) addVendorToken(info.bundleId, info.fileName)
    }
    if (info.name.length >= 4) names.add(info.name)
    if (info.fileName.length >= 4) names.add(info.fileName)
  }

  return { bundleIds: Array.from(bundleIdSet), vendorTokens, names }
}

/** Scans standard `~/Library` categories and groups orphaned entries by normalized bundle ID. */
export async function scanLeftovers(): Promise<LeftoverGroup[]> {
  const libraryRoot = path.join(os.homedir(), 'Library')
  const { bundleIds, vendorTokens, names } = await collectInstalledAppIdentifiers()

  const candidateEntries: {
    groupId: string
    groupKey: string
    entry: Omit<LibraryEntry, 'sizeBytes'>
  }[] = []

  await Promise.all(
    LIBRARY_CATEGORIES.map(async ({ category }) => {
      const dirPath = path.join(libraryRoot, category)
      try {
        const dirents = await fs.readdir(dirPath, { withFileTypes: true })
        for (const dirent of dirents) {
          if (dirent.name.startsWith('.')) continue
          const normalized = normalizeBundleId(dirent.name)
          if (!normalized) continue

          const lowerNorm = normalized.toLowerCase()
          const lowerName = dirent.name.toLowerCase()

          if (isOwnedByInstalledApp(lowerName, lowerNorm, bundleIds, vendorTokens, names)) {
            continue
          }

          candidateEntries.push({
            groupId: normalized,
            groupKey: lowerNorm,
            entry: {
              category,
              name: dirent.name,
              path: path.join(dirPath, dirent.name),
              isDirectory: dirent.isDirectory()
            }
          })
        }
      } catch {
        // Folder may not exist or lack permission
      }
    })
  )

  const sized = await mapWithConcurrency(candidateEntries, 8, async (item) => ({
    groupId: item.groupId,
    groupKey: item.groupKey,
    entry: {
      ...item.entry,
      sizeBytes: await getPathSizeBytes(item.entry.path)
    }
  }))

  const groupMap = new Map<string, LeftoverGroup>()
  for (const item of sized) {
    const existing = groupMap.get(item.groupKey)
    if (existing) {
      existing.entries.push(item.entry)
      existing.totalSizeBytes += item.entry.sizeBytes
    } else {
      groupMap.set(item.groupKey, {
        id: item.groupId,
        totalSizeBytes: item.entry.sizeBytes,
        entries: [item.entry]
      })
    }
  }

  return Array.from(groupMap.values())
    .map((group) => ({
      ...group,
      entries: group.entries.sort((a, b) => b.sizeBytes - a.sizeBytes)
    }))
    .sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
}
