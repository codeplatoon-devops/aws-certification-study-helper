import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  DEFAULT_CLASS_SOURCE,
  PARAMEDIC_SOURCE,
  chapterOfSource,
  contentLooksKeyed,
  isExcludedPath,
  listCoursePackFiles,
  matchesAllowlist,
  parseSourceArg,
  resolveSourceDir,
} from './coursePackAllowlist.mjs'

const ALLOWLIST = {
  include: [
    'official-docs/**/*.txt',
    'official-knowledge.md',
    'week05/**/*.md',
    'week06/**/*.md',
  ],
  exclude: ['**/labs/**', '**/*practice_exam*', '**/*.csv'],
}

test('parseSourceArg reads --source and COURSE_PACK_SOURCE', () => {
  assert.deepEqual(parseSourceArg(['node', 'ingest', '--source', 'study-materials'], {}), {
    argvSource: 'study-materials',
    envSource: '',
  })
  assert.deepEqual(
    parseSourceArg(['node', 'ingest'], { COURSE_PACK_SOURCE: 'course-context/frozen' }),
    { argvSource: '', envSource: 'course-context/frozen' },
  )
})

test('resolveSourceDir prefers --source, then env, then study-materials; never Paramedic', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'course-pack-src-'))
  await fs.mkdir(path.join(root, DEFAULT_CLASS_SOURCE))
  await fs.mkdir(path.join(root, PARAMEDIC_SOURCE))
  await fs.mkdir(path.join(root, 'custom-pack'))

  const fromFlag = await resolveSourceDir({
    cwd: root,
    argvSource: 'custom-pack',
    envSource: DEFAULT_CLASS_SOURCE,
  })
  assert.equal(fromFlag, path.join(root, 'custom-pack'))

  const fromEnv = await resolveSourceDir({
    cwd: root,
    argvSource: '',
    envSource: 'custom-pack',
  })
  assert.equal(fromEnv, path.join(root, 'custom-pack'))

  const fromDefault = await resolveSourceDir({ cwd: root })
  assert.equal(fromDefault, path.join(root, DEFAULT_CLASS_SOURCE))
  assert.notEqual(fromDefault, path.join(root, PARAMEDIC_SOURCE))

  const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'course-pack-empty-'))
  await fs.mkdir(path.join(empty, PARAMEDIC_SOURCE))
  await assert.rejects(() => resolveSourceDir({ cwd: empty }), /Paramedic Book/)
})

test('allowlist keeps week lessons and official docs; drops labs, csv, and practice exams', () => {
  assert.equal(matchesAllowlist('week05/Day01/lessons/1-what_is_cloud_computing.md', ALLOWLIST), true)
  assert.equal(matchesAllowlist('week05/README.md', ALLOWLIST), true)
  assert.equal(matchesAllowlist('official-docs/iam.txt', ALLOWLIST), true)
  assert.equal(matchesAllowlist('official-knowledge.md', ALLOWLIST), true)
  assert.equal(matchesAllowlist('week05/Day01/labs/lab01-project/practice_exam_1.md', ALLOWLIST), false)
  assert.equal(matchesAllowlist('week06/Day01/labs/README.md', ALLOWLIST), false)
  assert.equal(matchesAllowlist('resources/ccp-questions/domain1.csv', ALLOWLIST), false)
  assert.equal(matchesAllowlist('Module03-Backend/Week07/lessons/1.md', ALLOWLIST), false)
  assert.equal(isExcludedPath('docs/index.md'), true)
  assert.equal(isExcludedPath('notes/answer-key.md'), true)
})

test('contentLooksKeyed flags answer-key bodies', () => {
  assert.equal(contentLooksKeyed('IAM roles use temporary credentials.'), false)
  assert.equal(contentLooksKeyed('correct_choices: B'), true)
  assert.equal(contentLooksKeyed('See the answer key after submit.'), true)
})

test('listCoursePackFiles walks recursively and applies allowlist plus key exclusion', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'course-pack-list-'))
  const write = async (rel, body) => {
    const full = path.join(root, rel)
    await fs.mkdir(path.dirname(full), { recursive: true })
    await fs.writeFile(full, body)
  }
  await write('week05/Day01/lessons/1-cloud.md', '# Cloud\nRegions contain Availability Zones.\n')
  await write('week05/Day01/labs/practice_exam_1.md', '# Practice\nTake ExamPro.\n')
  await write('week05/bank.csv', 'question,correct_answer\nWhat is IAM?,roles\n')
  await write('official-docs/iam.txt', 'IAM users, groups, roles, and policies.\n')
  await write('official-knowledge.md', 'Least privilege.\n')
  await write('week06/Day01/lessons/keyed.md', 'Pick one.\ncorrect_answer: A\n')
  await write('notes/random.md', 'Should stay out of the class allowlist.\n')

  const listed = await listCoursePackFiles(root, { allowlist: ALLOWLIST })
  const rels = listed.map((f) => f.relPath)
  assert.deepEqual(rels, [
    'official-docs/iam.txt',
    'official-knowledge.md',
    'week05/Day01/lessons/1-cloud.md',
    'week06/Day01/lessons/keyed.md',
  ])
  const keyed = await fs.readFile(path.join(root, 'week06/Day01/lessons/keyed.md'), 'utf8')
  assert.equal(contentLooksKeyed(keyed), true)
})

test('chapterOfSource maps Week 05/06 folders and Chapter names', () => {
  assert.equal(chapterOfSource('week05/Day01/lessons/1-cloud.md'), 5)
  assert.equal(chapterOfSource('Week06-Cert/lessons/1-ai.md'), 6)
  assert.equal(chapterOfSource('Chapter 12 Slides.pdf'), 12)
  assert.equal(chapterOfSource('official-docs/iam.txt'), null)
})
