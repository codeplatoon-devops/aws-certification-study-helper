/**
 * List includable weekly-quiz files from a local AICO checkout.
 * Usage:
 *   node --experimental-strip-types scripts/list-weekly-quiz-files.ts \
 *     --source /path/to/aico --weeks 7,11,16,18
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { classifyCurriculumPath } from '../shared/weeklyQuiz/curriculumSelect.ts'

function arg(name: string, fallback?: string): string {
  const index = process.argv.indexOf(name)
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1]
  if (fallback) return fallback
  throw new Error(`${name} is required`)
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

const source = arg('--source')
const weeks = arg('--weeks', '7,11,16,18')
  .split(',')
  .map((value) => Number(value.trim()))
const yaml = readFileSync(join(source, 'curriculum-navigation/config/curriculum.yaml'), 'utf8')
const moduleDirs = [
  'Module01-Systems',
  'Module02-IaC',
  'Module03-CICD',
  'Module04-Sagemaker',
  'Module05-Bedrock',
  'Module06-Capstone',
]

for (const week of weeks) {
  const weekDirMatch = yaml.match(new RegExp(`- id: ${week}\\n    directory: ([^\\n]+)`))
  if (!weekDirMatch) throw new Error(`Week ${week} is missing from curriculum.yaml`)
  const weekDirName = weekDirMatch[1].trim()
  const weekRoot = moduleDirs
    .map((moduleDir) => join(source, moduleDir, weekDirName))
    .find((candidate) => {
      try {
        return statSync(candidate).isDirectory()
      } catch {
        return false
      }
    })
  if (!weekRoot) throw new Error(`Could not find ${weekDirName}`)
  const dayDirs = readdirSync(weekRoot).filter((name) => statSync(join(weekRoot, name)).isDirectory())
  const files = []
  for (const dayDir of dayDirs) {
    for (const file of walk(join(weekRoot, dayDir))) {
      const relativePath = `${dayDir}/${relative(join(weekRoot, dayDir), file)}`
      files.push(classifyCurriculumPath(relativePath, dayDir))
    }
  }
  const included = files.filter((file) => file.included)
  const skipped = files.filter((file) => !file.included)
  console.log(
    JSON.stringify({
      week,
      weekDirName,
      days: [...new Set(files.map((file) => file.day))],
      included: included.length,
      skipped: skipped.length,
      skippedSample: skipped.slice(0, 8),
    }),
  )
}
