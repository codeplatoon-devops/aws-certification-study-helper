/**
 * Upload one AICO week from a local checkout to the private study bucket.
 * Does not commit lesson text. Usage:
 *   node --experimental-strip-types scripts/upload-weekly-quiz-curriculum.ts \
 *     --week 7 --source "/Users/stephenmckitrick/AICO Foxtrot/aico"
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { CURRICULUM_S3_PREFIX, isFoxtrotQuizWeek } from '../shared/weeklyQuiz/constants.ts'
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

const week = Number(arg('--week'))
const source = arg('--source', '/Users/stephenmckitrick/AICO Foxtrot/aico')
const bucket =
  process.env.CURRICULUM_BUCKET?.trim() ||
  'amplify-awscertifications-studymaterialsbuckete077-5cfmkdpn79pe'
if (!isFoxtrotQuizWeek(week)) throw new Error(`Week ${week} is not a Foxtrot quiz week`)

const yaml = readFileSync(join(source, 'curriculum-navigation/config/curriculum.yaml'), 'utf8')
const weekDirMatch = yaml.match(new RegExp(`- id: ${week}\\n    directory: ([^\\n]+)`))
if (!weekDirMatch) throw new Error(`Week ${week} is missing from curriculum.yaml`)
const weekDirName = weekDirMatch[1].trim()
const moduleDirs = ['Module01-Systems', 'Module02-IaC', 'Module03-CICD', 'Module04-Sagemaker', 'Module05-Bedrock', 'Module06-Capstone']
const weekRoot = moduleDirs
  .map((moduleDir) => join(source, moduleDir, weekDirName))
  .find((candidate) => {
    try {
      return statSync(candidate).isDirectory()
    } catch {
      return false
    }
  })
if (!weekRoot) throw new Error(`Could not find ${weekDirName} in the AICO checkout`)

const dayDirs = readdirSync(weekRoot).filter((name) => statSync(join(weekRoot, name)).isDirectory())
const s3 = new S3Client({ region: 'us-east-1' })
let uploaded = 0
let skipped = 0
for (const dayDir of dayDirs) {
  const files = walk(join(weekRoot, dayDir))
  for (const file of files) {
    const relativePath = `${dayDir}/${relative(join(weekRoot, dayDir), file)}`
    const classified = classifyCurriculumPath(relativePath, dayDir)
    if (!classified.included) {
      skipped += 1
      console.log(JSON.stringify({ event: 'skip', path: relativePath, reason: classified.skipReason }))
      continue
    }
    const key = `${CURRICULUM_S3_PREFIX}foxtrot/week-${String(week).padStart(2, '0')}/${relativePath}`
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: readFileSync(file),
        ContentType: 'text/markdown',
      }),
    )
    uploaded += 1
  }
}
console.log(JSON.stringify({ event: 'uploaded', week, uploaded, skipped, bucket }))
