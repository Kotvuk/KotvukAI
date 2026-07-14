import { NextRequest } from 'next/server'
import { adminAuth, verifyToken } from '@/lib/firebase-admin'
import { getUserByFirebaseUid, type User } from '@/lib/db'
import { EXACT_ADMIN_EMAIL, hasBearerSecret, isExactAdminEmail, normalizeEmail } from '@/lib/admin-identity'

export { EXACT_ADMIN_EMAIL, hasBearerSecret, isExactAdminEmail, normalizeEmail } from '@/lib/admin-identity'

export async function requireExactAdmin(req: NextRequest): Promise<User | null> {
  const token = req.cookies.get('fb_token')?.value
  if (!token) return null
  const decoded = await verifyToken(token)
  if (!decoded || !decoded.emailVerified || !isExactAdminEmail(decoded.email)) return null
  return getUserByFirebaseUid(decoded.uid)
}

export async function getExactAdminUser(): Promise<User | null> {
  const firebaseUser = await adminAuth.getUserByEmail(EXACT_ADMIN_EMAIL)
  if (!firebaseUser.emailVerified || !isExactAdminEmail(firebaseUser.email)) return null
  return getUserByFirebaseUid(firebaseUser.uid)
}
