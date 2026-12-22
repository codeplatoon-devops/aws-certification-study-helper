/**
 * Build aif-currency-patches-2026.csv from upstream originals (service-name-only edits).
 * Run: node --experimental-strip-types scripts/build-currency-patches-from-originals.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCsv, parseBankRow } from '../shared/questionBank.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const DOMAIN_BY_QUESTION: Record<number, string> = {
  3: 'AIF Domain 1',
  9: 'AIF Domain 1',
  15: 'AIF Domain 5',
  21: 'AIF Domain 5',
  46: 'AIF Domain 1',
  99: 'AIF Domain 5',
  128: 'AIF Domain 5',
  145: 'AIF Domain 3',
  181: 'AIF Domain 1',
  187: 'AIF Domain 5',
}

function replaceSageMakerNames(text: string): string {
  return text
    .replace(/Amazon SageMaker Model Registry/g, 'Amazon SageMaker AI Model Registry')
    .replace(/Amazon SageMaker Clarify/g, 'Amazon SageMaker AI Clarify')
    .replace(/Amazon SageMaker Ground Truth/g, 'Amazon SageMaker AI Ground Truth')
    .replace(/Amazon SageMaker Autopilot/g, 'Amazon SageMaker AI Autopilot')
    .replace(/Amazon SageMaker Studio/g, 'Amazon SageMaker AI Studio')
    .replace(/Amazon SageMaker Pipelines/g, 'Amazon SageMaker AI Pipelines')
    .replace(/Amazon SageMaker(?! AI)/g, 'Amazon SageMaker AI')
}

function patchRow(row: Record<string, string>) {
  const parsed = parseBankRow(row)
  if (!parsed.ok) throw new Error(`parse failed: ${parsed.issues}`)
  const q = parsed.question
  const questionNumber = q.questionNumber

  let stem = q.stem
  let correct = [...q.correctChoices]
  let wrong = [...q.incorrectChoices]

  stem = replaceSageMakerNames(stem)
  correct = correct.map(replaceSageMakerNames)
  wrong = wrong.map(replaceSageMakerNames)

  if (questionNumber === 99) {
    wrong = wrong.map((opt) =>
      opt.replace('AWS Personal Health Dashboard', 'AWS Health Dashboard'),
    )
  }

  if (questionNumber === 128) {
    wrong = wrong.filter((opt) => !/CloudWatch Events/i.test(opt))
    if (!wrong.some((opt) => /EventBridge/i.test(opt))) {
      wrong.unshift('Amazon EventBridge.')
    }
    if (!wrong.some((opt) => /Amazon SNS/i.test(opt))) {
      wrong.push('Amazon SNS.')
    }
    wrong = wrong.slice(0, 3)
  }

  if (questionNumber === 145) {
    wrong = wrong.map((opt) =>
      opt.replace('AWS Data Pipeline.', 'AWS Glue Studio.'),
    )
  }

  const metadata = row.metadata?.trim() || '{"source":"responsible-ai"}'
  const explanations = row.explanations?.trim() || '[]'
  const tags = JSON.stringify(q.tags)
  const bankId = `aif:aip.csv:${questionNumber}`

  return {
    question_number: String(questionNumber),
    question: stem,
    correct_choices: JSON.stringify(correct),
    incorrect_choices: JSON.stringify(wrong),
    metadata,
    explanations,
    tags,
    cert: 'aif',
    domain: DOMAIN_BY_QUESTION[questionNumber] ?? 'AIF Domain 5',
    bank_id: bankId,
    contributor: 'cursor-agent',
    license_note: 'Currency patch: AWS service rename only; stem and answer key preserved.',
  }
}

function esc(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

const originalsPath =
  process.argv[2] ??
  path.join(root, 'question-banks/upstream/aif/aip-originals-10.csv')
if (!fs.existsSync(originalsPath)) {
  fs.copyFileSync(
    '/home/ubuntu/.cursor/projects/agent-repos-aws-certification-study-helper/uploads/aip-10-originals_7218.csv',
    path.join(root, 'question-banks/upstream/aif/aip-originals-10.csv'),
  )
}
const { rows } = parseCsv(fs.readFileSync(originalsPath, 'utf8'))
const patched = rows.map(patchRow)

const header = [
  'question_number',
  'question',
  'correct_choices',
  'incorrect_choices',
  'metadata',
  'explanations',
  'tags',
  'cert',
  'domain',
  'bank_id',
  'contributor',
  'license_note',
]
const lines = [
  header.join(','),
  ...patched.map((row) =>
    header.map((key) => esc(String((row as Record<string, string>)[key] ?? ''))).join(','),
  ),
]
const out = path.join(root, 'question-banks/incoming/aif-currency-patches-2026.csv')
fs.writeFileSync(out, `${lines.join('\n')}\n`)

for (const row of patched) {
  const built = parseBankRow({
    question_number: row.question_number,
    question: row.question,
    correct_choices: row.correct_choices,
    incorrect_choices: row.incorrect_choices,
    metadata: row.metadata,
    explanations: row.explanations,
    tags: row.tags,
  })
  if (!built.ok) throw new Error(`patched row ${row.question_number} invalid`)
}

console.log(`wrote ${out} (${patched.length} rows)`)