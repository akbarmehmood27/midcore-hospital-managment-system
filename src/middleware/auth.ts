import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/password.ts';
import { db } from '../db/index.ts';
import { doctors, users } from '../db/schema.ts';
import type { UserRole } from '../types/hms.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  fullName: string;
  email: string;
  role: UserRole;
  phone: string | null;
  isActive: boolean;
  doctorProfileId: number | null;
}

export interface AuthRequest extends Request {
  currentUser?: AuthenticatedUser;
}

async function loadUserByUid(uid: string): Promise<AuthenticatedUser | null> {
  const rows = await db
    .select({
      id: users.id,
      uid: users.uid,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
      phone: users.phone,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.uid, uid))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  let doctorProfileId: number | null = null;
  if (row.role === 'doctor') {
    const docRows = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(eq(doctors.userId, row.id))
      .limit(1);
    doctorProfileId = docRows[0]?.id ?? null;
  }

  return {
    id: row.id,
    uid: row.uid,
    fullName: row.fullName,
    email: row.email,
    role: row.role as UserRole,
    phone: row.phone,
    isActive: row.isActive,
    doctorProfileId,
  };
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    let uid: string | null = null;

    if (token.startsWith('hms.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
        return;
      }
      uid = payload.uid;
    } else {
      const decoded = await adminAuth.verifyIdToken(token);
      uid = decoded.uid;
    }

    const user = await loadUserByUid(uid);
    if (!user) {
      res.status(401).json({ error: 'Account not found. Please sign in again.' });
      return;
    }
    if (!user.isActive) {
      res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
      return;
    }

    req.currentUser = user;
    next();
  } catch (error) {
    console.error('Authentication verification failed:', error);
    res.status(401).json({ error: 'Invalid authentication credentials.' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.currentUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}
