import { NextRequest } from 'next/server'
import { verifyToken } from '@/lib/firebase-admin'
import { getUserByFirebaseUid, updateUserEmailFromFirebase, upsertUser } from '@/lib/db'

export async function getUser(req: NextRequest) {
  const token = req.cookies.get('fb_token')?.value
  if (!token) return null
  const decoded = await verifyToken(token)
  if (!decoded) return null

  let user = await getUserByFirebaseUid(decoded.uid)
  if (!user) {
    user = await upsertUser(decoded.uid, decoded.email)
  } else if (decoded.email && (user.email || '').trim().toLowerCase() !== decoded.email.trim().toLowerCase()) {
    user = await updateUserEmailFromFirebase(user.id, decoded.email)
  }
  return user
}
