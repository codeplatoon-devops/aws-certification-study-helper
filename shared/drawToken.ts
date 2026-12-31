/**
 * Draw-token HMAC. Imported by the bank Lambda and Node tests only.
 * The browser bundle must not load this file: it uses node:crypto.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { DRAW_TTL_MS } from './bankReview.ts'

type DrawClaims = { owner: string; exp: number; ids: string[] }

function signPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

/** Binds a practice draw to one signed-in student. The secret stays on the Lambda. */
export function signDrawToken(input: {
  owner: string
  ids: string[]
  now: number
  secret: string
}): string {
  const claims: DrawClaims = {
    owner: input.owner,
    exp: input.now + DRAW_TTL_MS,
    ids: [...new Set(input.ids.map((id) => id.trim()).filter(Boolean))].sort(),
  }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${payload}.${signPayload(payload, input.secret)}`
}

export function verifyDrawToken(
  token: string,
  owner: string,
  now: number,
  secret: string,
  options?: { allowExpired?: boolean },
): { ok: true; ids: string[] } | { ok: false; reason: string } {
  const [payload, sig] = token.split('.')
  if (!payload || !sig || !secret) return { ok: false, reason: 'draw token is missing' }
  const expected = signPayload(payload, secret)
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { ok: false, reason: 'draw token is not valid' }
  }
  let claims: DrawClaims
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as DrawClaims
  } catch {
    return { ok: false, reason: 'draw token is not valid' }
  }
  if (claims.owner !== owner) return { ok: false, reason: 'draw token is for a different student' }
  if (!Number.isFinite(claims.exp) || (!options?.allowExpired && claims.exp < now)) {
    return { ok: false, reason: 'draw token expired' }
  }
  if (!Array.isArray(claims.ids) || claims.ids.length === 0) {
    return { ok: false, reason: 'draw token has no questions' }
  }
  if (claims.ids.length > 65) {
    return { ok: false, reason: 'draw token has too many questions' }
  }
  return { ok: true, ids: claims.ids.map(String) }
}
