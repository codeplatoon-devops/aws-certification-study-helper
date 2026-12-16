import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  copyTutorMessage,
  decideTutorSend,
  formatMessageStamp,
  lockChatComposer,
  readChatDraft,
  restoreChatDraft,
  transcriptStillOpen,
} from './tutorSendGate.ts'

test('decideTutorSend ignores a blank prompt', () => {
  assert.deepEqual(decideTutorSend('   ', false, false), { action: 'ignore' })
})

test('decideTutorSend restores a prompt typed while a reply is in flight', () => {
  assert.deepEqual(decideTutorSend('  What is a VPC? ', true, false), {
    action: 'restore',
    text: 'What is a VPC?',
  })
})

test('decideTutorSend restores a prompt while materials are still loading', () => {
  assert.deepEqual(decideTutorSend('What is IAM?', false, true), {
    action: 'restore',
    text: 'What is IAM?',
  })
})

test('decideTutorSend sends when the tutor is idle', () => {
  assert.deepEqual(decideTutorSend('What is a VPC?', false, false), {
    action: 'send',
    text: 'What is a VPC?',
  })
})

test('transcriptStillOpen is false after the student leaves that conversation', () => {
  assert.equal(transcriptStillOpen(2, 2), true)
  assert.equal(transcriptStillOpen(2, 3), false)
})

test('restoreChatDraft writes the prompt back into the composer', () => {
  let eventType = ''
  const area = {
    innerText: '',
    dispatchEvent(event: Event) {
      eventType = event.type
      return true
    },
  }
  const root = {
    querySelector(selector: string) {
      return selector === '.e-chat-textarea' ? area : null
    },
  }
  assert.equal(
    restoreChatDraft(root as unknown as ParentNode, 'What is a VPC?'),
    true,
  )
  assert.equal(area.innerText, 'What is a VPC?')
  assert.equal(eventType, 'input')
})

test('restoreChatDraft reports a missing composer', () => {
  assert.equal(restoreChatDraft(null, 'hello'), false)
})

test('readChatDraft returns the current composer text', () => {
  const area = { innerText: '  What is a VPC?  ' }
  const root = {
    querySelector(selector: string) {
      return selector === '.e-chat-textarea' ? area : null
    },
  }
  assert.equal(readChatDraft(root as unknown as ParentNode), 'What is a VPC?')
  assert.equal(readChatDraft(null), '')
})

test('lockChatComposer disables editing and unlocks it again', () => {
  const attrs = new Map<string, string>()
  const area = {
    setAttribute(name: string, value: string) {
      attrs.set(name, value)
    },
    removeAttribute(name: string) {
      attrs.delete(name)
    },
  }
  const root = {
    querySelector() {
      return area
    },
  }
  lockChatComposer(root as unknown as ParentNode, true)
  assert.equal(attrs.get('contenteditable'), 'false')
  assert.equal(attrs.get('aria-disabled'), 'true')
  lockChatComposer(root as unknown as ParentNode, false)
  assert.equal(attrs.get('contenteditable'), 'true')
  assert.equal(attrs.has('aria-disabled'), false)
})

test('copyTutorMessage reports a clipboard failure and skips a blank message', async () => {
  assert.equal(await copyTutorMessage('   ', async () => {}), 'empty')
  assert.equal(
    await copyTutorMessage('What is a VPC?', async () => {
      throw new Error('denied')
    }),
    'failed',
  )
  let copied = ''
  assert.equal(
    await copyTutorMessage('What is a VPC?', async (value) => {
      copied = value
    }),
    'copied',
  )
  assert.equal(copied, 'What is a VPC?')
})

test('formatMessageStamp skips an invalid timestamp', () => {
  assert.equal(formatMessageStamp('not-a-date'), null)
  assert.equal(formatMessageStamp(''), null)
  assert.equal(formatMessageStamp(null), null)
  const stamp = formatMessageStamp('2026-12-12T20:00:00.000Z')
  assert.equal(typeof stamp, 'string')
  assert.ok(stamp)
})
