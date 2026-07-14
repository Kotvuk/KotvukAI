export const EXACT_ADMIN_EMAIL = 'kotvukai@gmail.com'

export function normalizeEmail(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase()
}

export function isExactAdminEmail(email: string | null | undefined): boolean {
  return normalizeEmail(email) === EXACT_ADMIN_EMAIL
}

export function hasBearerSecret(authorization: string | null, secret: string | undefined): boolean {
  return Boolean(secret && authorization === `Bearer ${secret}`)
}
