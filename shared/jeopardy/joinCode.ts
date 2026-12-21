import { randomInt } from 'node:crypto'
import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH } from './constants.ts'

export function generateJoinCode(
  random: () => number = () => randomInt(0, JOIN_CODE_ALPHABET.length),
): string {
  let code = ''
  for (let i = 0; i < JOIN_CODE_LENGTH; i += 1) {
    code += JOIN_CODE_ALPHABET[random() % JOIN_CODE_ALPHABET.length]
  }
  return code
}

export function normalizeJoinCode(raw: string): string {
  return raw.trim().toUpperCase()
}