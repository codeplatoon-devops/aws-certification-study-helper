/**
 * Source-dir, recursive listing, allowlist, and answer-key exclusion for
 * course-pack ingest. Keep the Paramedic Book path unused unless --source
 * names it explicitly.
 */
import fs from 'node:fs/promises'
import path from 'node:path'

export const DEFAULT_CLASS_SOURCE = 'study-materials'
export const PARAMEDIC_SOURCE = 'Paramedic Book'
export const TEXT_EXTS = new Set(['.md', '.txt', '.pdf', '.docx', '.pptx'])

const SKIP_DIR_NAMES = new Set(['.git', 'node_modules', '.amplify'])

const KEY_PATH_RES = [
  /\.csv$/i,
  /practice[_-]?exam/i,
  /exam[_-]?reflection/i,
  /answer[_-]?keys?/i,
  /Q&A_lookup/i,
  /correct_choices/i,
  /skill[_-]?builder/i,
  /instructor[_-]?labs?/i,
  /challenge[_-]?solutions?/i,
]

const KEY_CONTENT_RE =
  /\b(correct_choices|correct_answer|answer\s*keys?)\b/i

export function parseSourceArg(argv, env = process.env) {
  const idx = argv.indexOf('--source')
  const argvSource = idx >= 0 ? String(argv[idx + 1] || '').trim() : ''
  const envSource = String(env.COURSE_PACK_SOURCE || '').trim()
  return { argvSource, envSource }
}

export async function resolveSourceDir({
  cwd,
  argvSource = '',
  envSource = '',
} = {}) {
  const root = cwd || process.cwd()
  if (argvSource) return path.resolve(root, argvSource)
  if (envSource) return path.resolve(root, envSource)
  const classDir = path.resolve(root, DEFAULT_CLASS_SOURCE)
  try {
    const st = await fs.stat(classDir)
    if (st.isDirectory()) return classDir
  } catch {
    // fall through
  }
  throw new Error(
    `Pass --source <dir> or set COURSE_PACK_SOURCE. Default is ${DEFAULT_CLASS_SOURCE}/ when that directory exists. The ${PARAMEDIC_SOURCE}/ path is unused.`,
  )
}

export function globToRegExp(glob) {
  const normalized = glob.replace(/\\/g, '/')
  let out = '^'
  for (let i = 0; i < normalized.length; i += 1) {
    const c = normalized[i]
    if (c === '*' && normalized[i + 1] === '*') {
      const after = normalized[i + 2]
      if (after === '/') {
        out += '(?:.*/)?'
        i += 2
      } else {
        out += '.*'
        i += 1
      }
    } else if (c === '*') {
      out += '[^/]*'
    } else if (c === '?') {
      out += '[^/]'
    } else if ('+.^$()[]{}|'.includes(c)) {
      out += `\\${c}`
    } else {
      out += c
    }
  }
  out += '$'
  return new RegExp(out, 'i')
}

export function pathMatchesGlob(relPath, glob) {
  const n = relPath.replace(/\\/g, '/').replace(/^\.\//, '')
  return globToRegExp(glob).test(n)
}

export function isExcludedPath(relPath) {
  const n = relPath.replace(/\\/g, '/').replace(/^\.\//, '')
  const parts = n.split('/').filter(Boolean)
  if (parts.some((p) => p === 'labs' || p === 'docs' || p === '.git')) return true
  return KEY_PATH_RES.some((re) => re.test(n))
}

export function contentLooksKeyed(text) {
  return KEY_CONTENT_RE.test(String(text || ''))
}

export function matchesAllowlist(relPath, allowlist) {
  const n = relPath.replace(/\\/g, '/').replace(/^\.\//, '')
  if (isExcludedPath(n)) return false
  if (!allowlist) return true
  if ((allowlist.exclude || []).some((g) => pathMatchesGlob(n, g))) return false
  const include = allowlist.include || []
  if (include.length === 0) return true
  return include.some((g) => pathMatchesGlob(n, g))
}

export async function loadAllowlist(filePath) {
  if (!filePath) return null
  const raw = await fs.readFile(filePath, 'utf8')
  const parsed = JSON.parse(raw)
  return {
    include: Array.isArray(parsed.include) ? parsed.include : [],
    exclude: Array.isArray(parsed.exclude) ? parsed.exclude : [],
  }
}

export async function listCoursePackFiles(sourceDir, { allowlist = null } = {}) {
  const found = []

  async function walk(dir, relBase) {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIR_NAMES.has(entry.name)) continue
        if (isExcludedPath(`${rel}/`)) continue
        await walk(full, rel)
        continue
      }
      if (!entry.isFile()) continue
      const ext = path.extname(entry.name).toLowerCase()
      if (!TEXT_EXTS.has(ext)) continue
      if (!matchesAllowlist(rel, allowlist)) continue
      found.push({ relPath: rel.replace(/\\/g, '/'), fullPath: full, ext })
    }
  }

  await walk(sourceDir, '')
  found.sort((a, b) => a.relPath.localeCompare(b.relPath))
  return found
}

export function chapterOfSource(relPath) {
  const name = String(relPath || '')
  const chapter = name.match(/Chapter\s+(\d+)/i)
  if (chapter) return Number(chapter[1])
  const week = name.match(/Week\s*0?(\d+)/i) || name.match(/(?:^|\/)week0?(\d+)(?:\/|$)/i)
  if (week) return Number(week[1])
  return null
}
