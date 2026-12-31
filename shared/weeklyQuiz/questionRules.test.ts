import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyCurriculumPath, emptyDayNotice, stripSolutionSections } from './curriculumSelect.ts'
import {
  optionShapeProblem,
  parseModelJson,
  refersToMissingMaterial,
  validateDraftQuestion,
} from './questionRules.ts'
import { isWeeklyQuizStaff, stripAnswersForStudent } from './access.ts'

const valid = {
  prompt: 'A Terraform plan shows a replacement. What should you check first?',
  options: [
    { id: 'opt-1', text: 'The lock table' },
    { id: 'opt-2', text: 'Force-new attributes' },
    { id: 'opt-3', text: 'The AWS region name' },
    { id: 'opt-4', text: 'The provider version pin' },
  ],
  correctOptionId: 'opt-2',
  explanations: {
    'opt-1': 'Locks stop concurrent applies.',
    'opt-2': 'Force-new attributes replace the resource.',
    'opt-3': 'Region stays the same unless changed.',
    'opt-4': 'A pin change does not by itself replace resources.',
  },
  sourceFile: 'Week07/Day1-TF_Intro/lessons/plan.md',
  day: 'day01',
  topic: 'plan',
}

test('a complete draft is accepted', () => {
  const result = validateDraftQuestion(valid)
  assert.equal(result.ok, true)
})

test('recall kinds are flagged for the 20 percent cap', () => {
  const result = validateDraftQuestion({ ...valid, kind: 'recall' })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.question.flags.includes('simple-recall'), true)
})

test('command-name prompts are treated as simple recall', () => {
  const result = validateDraftQuestion({
    ...valid,
    prompt: 'Which Terraform command should you run first when starting a new project?',
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.question.flags.includes('simple-recall'), true)
  const apply = validateDraftQuestion({
    ...valid,
    prompt: 'You have planned a Terraform configuration. What is the correct command to apply this configuration?',
  })
  assert.equal(apply.ok, true)
  if (apply.ok) assert.equal(apply.question.flags.includes('simple-recall'), true)
  const sequence = validateDraftQuestion({
    ...valid,
    prompt: 'What command sequence should you use to manage the AWS resources in this project?',
  })
  assert.equal(sequence.ok, true)
  if (sequence.ok) assert.equal(sequence.question.flags.includes('simple-recall'), true)
})

test('CLI command and resource-type prompts are treated as simple recall', () => {
  const cli = validateDraftQuestion({
    ...valid,
    prompt: 'Which of the following AWS CLI commands is correct for listing Transcribe jobs?',
  })
  assert.equal(cli.ok, true)
  if (cli.ok) assert.equal(cli.question.flags.includes('simple-recall'), true)
  const resourceType = validateDraftQuestion({
    ...valid,
    prompt: 'You are using Terraform to deploy a Lambda function with a function URL. Which resource type should you use?',
  })
  assert.equal(resourceType.ok, true)
  if (resourceType.ok) assert.equal(resourceType.question.flags.includes('simple-recall'), true)
  const verify = validateDraftQuestion({
    ...valid,
    prompt: 'You are installing Terraform. Which of the following commands should you use to verify the installation?',
  })
  assert.equal(verify.ok, true)
  if (verify.ok) assert.equal(verify.question.flags.includes('simple-recall'), true)
})

test('purpose and meta-argument prompts are treated as simple recall', () => {
  const purpose = validateDraftQuestion({
    ...valid,
    prompt: "What is the purpose of the 'output' block in Terraform?",
  })
  assert.equal(purpose.ok, true)
  if (purpose.ok) assert.equal(purpose.question.flags.includes('simple-recall'), true)
  const meta = validateDraftQuestion({
    ...valid,
    prompt: 'Which Terraform meta-argument should you use to create three identical vocabularies?',
  })
  assert.equal(meta.ok, true)
  if (meta.ok) assert.equal(meta.question.flags.includes('simple-recall'), true)
  const sequence = validateDraftQuestion({
    ...valid,
    prompt: 'What command sequence should you use to manage the AWS resources in this configuration?',
  })
  assert.equal(sequence.ok, true)
  if (sequence.ok) assert.equal(sequence.question.flags.includes('simple-recall'), true)
})

test('a stem that points at a configuration it does not show refers to missing material', () => {
  assert.equal(
    refersToMissingMaterial(
      'Given the provided Terraform configuration, predict the output of the Lambda function URL.',
    ),
    true,
  )
})

test('a stem that says a configuration was given without showing it refers to missing material', () => {
  for (const prompt of [
    'You are given a Terraform configuration that deploys a Lambda function. Which IAM role is required?',
    'Given the Terraform configuration for deploying Lambda functions, identify the Lambda function that starts jobs.',
    'Debug a Terraform configuration to ensure a Lambda function is correctly configured to interact with Transcribe.',
    'Predict the output of a Terraform apply command that deploys a Lambda function connected to Transcribe.',
  ]) {
    assert.equal(refersToMissingMaterial(prompt), true, prompt)
  }
})

test('a stem that names a snippet or a scenario without showing one refers to missing material', () => {
  for (const prompt of [
    'Given an AWS Lambda function code snippet, identify the action performed based on the query parameters.',
    'Given a scenario, determine the appropriate AWS Transcribe resource to use in Terraform for customizing transcription.',
  ]) {
    assert.equal(refersToMissingMaterial(prompt), true, prompt)
  }
})

test('a stem that describes its scenario or shows its snippet has its material', () => {
  for (const prompt of [
    'Given a scenario where another team owns the security group, which approach reads it without managing it?',
    'Given the Lambda handler code snippet below, what does the function return?\n```python\ndef handler(event, context):\n    return {"message": "ok"}\n```',
    'Given the provided Terraform configuration, what does authorization_type = "NONE" do?\nresource "aws_lambda_function_url" "file_ops" { authorization_type = "NONE" }',
  ]) {
    assert.equal(refersToMissingMaterial(prompt), false, prompt)
  }
})

test('a condition stated with "given that" is not missing material', () => {
  assert.equal(
    refersToMissingMaterial(
      'Given that the launch configuration sets the instance type to t3.micro, what does the next plan show?',
    ),
    false,
  )
})

test('inline code introduced by a colon counts as material the stem shows', () => {
  for (const prompt of [
    'A workflow file has the following configuration: `on: push` and `runs-on: ubuntu-latest`. When does it run?',
    'You run the following code: `print(len(items))`. What is printed for an empty list?',
  ]) {
    assert.equal(refersToMissingMaterial(prompt), false, prompt)
  }
})

test('a name in backticks is not material the stem shows', () => {
  assert.equal(
    refersToMissingMaterial(
      'Given the provided configuration, what is the purpose of the `user_data` block in the launch template?',
    ),
    true,
  )
})

test('validating a draft does not judge whether the stem shows its material', () => {
  const result = validateDraftQuestion({
    ...valid,
    prompt: 'Given the provided Terraform configuration, what happens next?',
  })
  assert.equal(result.ok, true)
})

test('options of similar length have no shape problem', () => {
  assert.equal(optionShapeProblem(valid.options, 'opt-2'), null)
})

test('a correct answer far longer than every other option is a shape problem', () => {
  const options = [
    { id: 'opt-1', text: 'Error: Missing required argument "ami" for resource aws_instance' },
    {
      id: 'opt-2',
      text: 'aws_instance.appserver: Creation complete after 10s. Apply complete! Resources: 1 added, 0 changed, 0 destroyed.',
    },
    { id: 'opt-3', text: 'Error: Invalid AMI ID "ami-09d56f8956ab235b3" for resource aws_instance' },
    { id: 'opt-4', text: 'No changes. Your infrastructure matches the configuration.' },
  ]
  assert.equal(
    optionShapeProblem(options, 'opt-2'),
    'correct answer is clearly longer than the other options',
  )
  assert.equal(optionShapeProblem(options, 'opt-1'), null)
})

test('among short options, a correct answer half again as long as the rest is a shape problem', () => {
  const options = [
    { id: 'opt-1', text: 'The lock table' },
    { id: 'opt-2', text: 'Force-new attributes on the subnet' },
    { id: 'opt-3', text: 'The region label' },
    { id: 'opt-4', text: 'The provider pin' },
  ]
  assert.equal(
    optionShapeProblem(options, 'opt-2'),
    'correct answer is clearly longer than the other options',
  )
})

test('a correct answer that is the only multi-line option is a shape problem', () => {
  const options = [
    { id: 'opt-1', text: 'Error: Missing required argument "ami"' },
    { id: 'opt-2', text: 'Plan: 1 to add,\n0 to change, 0 to destroy.' },
    { id: 'opt-3', text: 'No changes. Your infrastructure matches.' },
    { id: 'opt-4', text: 'Error: Invalid AMI ID for aws_instance' },
  ]
  assert.equal(optionShapeProblem(options, 'opt-2'), 'correct answer is the only multi-line option')
  const twoMultiLine = options.map((option) =>
    option.id === 'opt-3' ? { ...option, text: 'No changes.\nYour infrastructure matches.' } : option,
  )
  assert.equal(optionShapeProblem(twoMultiLine, 'opt-2'), null)
})

const outputOptions = [
  { id: 'opt-1', text: 'output "names" { value = aws_s3_bucket.this[*].bucket }' },
  { id: 'opt-2', text: 'output "names" { value = values(aws_s3_bucket.this)[*].bucket }' },
  { id: 'opt-3', text: 'output "names" { value = aws_s3_bucket.this.bucket }' },
  { id: 'opt-4', text: 'output "names" { value = aws_s3_bucket.this[0].bucket }' },
]
const outputExplanations = {
  'opt-1': 'A splat does not work on a for_each map.',
  'opt-2': 'values() turns the map into a list first.',
  'opt-3': 'A for_each resource has no single bucket.',
  'opt-4': 'A for_each resource is keyed by name, not by number.',
}

test('a stem that prints the correct option is flagged for staff', () => {
  const result = validateDraftQuestion({
    ...valid,
    prompt:
      'main.tf ends with this block:\n\noutput "names" {\n  value = values(aws_s3_bucket.this)[*].bucket\n}\n\nWhich output block lists every bucket name?',
    options: outputOptions,
    explanations: outputExplanations,
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.question.flags.includes('answer-in-stem'), true)
})

test('a stem that prints the correct option is flagged when the options differ only in punctuation', () => {
  const result = validateDraftQuestion({
    ...valid,
    prompt:
      'A lab file contains:\n\n```hcl\nresource "aws_network_interface_sg_attachment" "example" {\n  network_interface_id = aws_instance.alex_ec2.network_interface_ids[0]\n}\n```\n\nWhat is the correct way to reference the instance?',
    options: [
      { id: 'opt-1', text: '`aws_instance["alex_ec2"].network_interface_ids[0]`' },
      { id: 'opt-2', text: '`aws_instance.alex_ec2.network_interface_ids[0]`' },
      { id: 'opt-3', text: '`aws_instance("alex_ec2").network_interface_ids[0]`' },
      { id: 'opt-4', text: '`aws_instance.alex_ec2["network_interface_ids"][0]`' },
    ],
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.question.flags.includes('answer-in-stem'), true)
})

test('a stem that prints a quoted value is flagged whichever quotation marks the option uses', () => {
  const result = validateDraftQuestion({
    ...valid,
    prompt:
      'A provider block reads:\n\n```hcl\nprovider "aws" {\n  region = "us-east-1"\n}\n```\n\nWhere are the resources created?',
    options: [
      { id: 'opt-1', text: 'us-west-1' },
      { id: 'opt-2', text: "'us-east-1'" },
      { id: 'opt-3', text: 'us-west-2' },
      { id: 'opt-4', text: 'us-east-2' },
    ],
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.question.flags.includes('answer-in-stem'), true)
})

test('a stem that lists the correct value among other options is not flagged', () => {
  const result = validateDraftQuestion({
    ...valid,
    prompt:
      "The variable block defaults to 't2.micro', terraform.tfvars sets 't2.large', and the command line passes 't2.nano'. Which value does Terraform use?",
    options: [
      { id: 'opt-1', text: 't2.micro' },
      { id: 'opt-2', text: 't2.nano' },
      { id: 'opt-3', text: 't2.large' },
      { id: 'opt-4', text: 't2.small' },
    ],
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.question.flags.includes('answer-in-stem'), false)
})

test('a stem that does not print the correct option is not flagged', () => {
  const result = validateDraftQuestion({
    ...valid,
    prompt:
      'Buckets are created with for_each over a map of names. Which output block lists every bucket name?',
    options: outputOptions,
    explanations: outputExplanations,
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.question.flags.includes('answer-in-stem'), false)
})

test('a stem that shows every option is not flagged', () => {
  const result = validateDraftQuestion({
    ...valid,
    prompt: `A reviewer sees these four blocks in one file:\n${outputOptions
      .map((option) => option.text)
      .join('\n')}\nWhich one lists every bucket name?`,
    options: outputOptions,
    explanations: outputExplanations,
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.equal(result.question.flags.includes('answer-in-stem'), false)
})

test('all of the above is rejected', () => {
  const result = validateDraftQuestion({
    ...valid,
    options: [
      ...valid.options.slice(0, 3),
      { id: 'opt-4', text: 'All of the above' },
    ],
  })
  assert.equal(result.ok, false)
})

test('model JSON can be fenced', () => {
  const parsed = parseModelJson('```json\n{"questions":[]}\n```') as { questions: unknown[] }
  assert.deepEqual(parsed.questions, [])
})

test('model JSON can use unquoted keys', () => {
  const parsed = parseModelJson('{questions:[]}') as { questions: unknown[] }
  assert.deepEqual(parsed.questions, [])
})

test('model JSON can use single-quoted keys and trailing commas', () => {
  const parsed = parseModelJson("```json\n{'questions':[{'prompt':'It\\'s a plan',}],}\n```") as {
    questions: Array<{ prompt: string }>
  }
  assert.equal(parsed.questions[0].prompt, "It's a plan")
})

test('JSON stems that include a Terraform fence still parse', () => {
  const parsed = parseModelJson(`{
  "questions": [
    {
      "prompt": "You have the following Terraform configuration:\\n\`\`\`terraform\\n{\\n  count  = 3\\n  bucket = \\"transcribe\\"\\n}\\n\`\`\`\\nHow many buckets are created?"
    }
  ]
}`) as { questions: Array<{ prompt: string }> }
  assert.match(parsed.questions[0].prompt, /count  = 3/)
})

test('a reply that cannot be parsed is reported without quoting it', () => {
  for (const reply of ['{"questions":[{"prompt": ZQX}]}', 'ZQX is not JSON', '{"questions": [ZQX']) {
    assert.throws(
      () => parseModelJson(reply),
      (error: Error) => error.message === 'model reply was not JSON',
      reply,
    )
  }
})

test('solution files stay out of the quiz corpus', () => {
  const skipped = classifyCurriculumPath('Day1/solutions/answer.md', 'day01')
  assert.equal(skipped.included, false)
  const kept = classifyCurriculumPath('Day1/lessons/intro.md', 'day01')
  assert.equal(kept.included, true)
  assert.equal(classifyCurriculumPath('Day4/labs/week7-solution.md', 'Day4').included, false)
  assert.equal(classifyCurriculumPath('Day1/instructor.md', 'Day1').included, false)
  assert.equal(classifyCurriculumPath('README.md', 'root').included, false)
})

test('a trailing solution section is stripped', () => {
  const stripped = stripSolutionSections('Lab brief\n\n### Solution\nuse the lock table\n')
  assert.equal(stripped.includes('lock table'), false)
  assert.match(stripped, /Lab brief/)
})

test('an empty Day 4 folder is reported', () => {
  assert.equal(emptyDayNotice('day04-pm', []), 'day04-pm has no files')
})

test('a Student holding bank-reviewers cannot staff the quiz', () => {
  assert.equal(
    isWeeklyQuizStaff({
      groups: ['bank-reviewers'],
      claims: { 'custom:userType': 'Student' },
    }),
    false,
  )
  assert.equal(isWeeklyQuizStaff({ groups: ['bank-reviewers'] }), true)
})

test('students never receive the key before submit', () => {
  const stripped = stripAnswersForStudent({
    id: 'q1',
    prompt: 'x',
    correctOptionId: 'opt-1',
    explanations: { 'opt-1': 'because' },
  })
  assert.equal('correctOptionId' in stripped, false)
  assert.equal('explanations' in stripped, false)
})

test('JSON repair leaves text inside strings alone', () => {
  const stem = 'Given { env: "dev", tier: 2, } and the “prod” tag'
  const parsed = parseModelJson(`{questions:[{"prompt":${JSON.stringify(stem)},}],}`)
  assert.deepEqual(parsed, { questions: [{ prompt: stem }] })
  assert.deepEqual(parseModelJson('{“a”: 1}'), { a: 1 })
})
