import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/repository.ts';
import { loadServerAuthConfig, resolveConfiguredAdminEmail } from '../../server/authSecurity.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

function getExpectedAdminEmail(): string {
  return resolveConfiguredAdminEmail(loadServerAuthConfig());
}

export async function verifyFirebaseAdminBearer(
  req: AuthRequest
): Promise<DecodedIdToken | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  // Firebase ID tokens are JWTs with 3 dot-separated segments
  if (!token || token.split('.').length !== 3) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const expected = getExpectedAdminEmail();
    if (!expected || !decoded.email_verified || decoded.email?.toLowerCase() !== expected) {
      return null;
    }
    req.user = decoded;
    // Best-effort link authenticated user into PostgreSQL users table
    getOrCreateUser(decoded.uid, decoded.email).catch(() => {});
    return decoded;
  } catch {
    return null;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const decoded = await verifyFirebaseAdminBearer(req);
  if (!decoded) {
    return res.status(401).json({ error: 'Unauthorized: Invalid or missing token' });
  }
  next();
};
