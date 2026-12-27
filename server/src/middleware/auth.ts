import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    },
    env.jwtSecret,
    { expiresIn: '7d' }
  );
}

function parseBearer(req: Request): AuthUser | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret) as {
      sub: string;
      email: string;
      name: string;
      role: 'fan' | 'admin';
    };
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role === 'admin' ? 'admin' : 'fan'
    };
  } catch {
    return null;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = parseBearer(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Provide a valid Bearer token.' });
    return;
  }
  req.user = user;
  next();
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const user = parseBearer(req);
  if (user) req.user = user;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const user = req.user ?? parseBearer(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Admin role required for this action.' });
    return;
  }
  req.user = user;
  next();
}

// Sliding-window rate limiter: max 5 messages per 10 seconds per user (M5)
const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX_MESSAGES = 5;
const chatBuckets = new Map<string, number[]>();

export function checkChatRateLimit(userId: string): {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
} {
  const now = Date.now();
  const existing = chatBuckets.get(userId) ?? [];
  const fresh = existing.filter((ts) => now - ts < CHAT_WINDOW_MS);

  if (fresh.length >= CHAT_MAX_MESSAGES) {
    chatBuckets.set(userId, fresh);
    const oldest = fresh[0];
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(250, CHAT_WINDOW_MS - (now - oldest))
    };
  }

  fresh.push(now);
  chatBuckets.set(userId, fresh);
  return {
    allowed: true,
    remaining: Math.max(0, CHAT_MAX_MESSAGES - fresh.length),
    retryAfterMs: 0
  };
}

export function resetChatRateLimitForTests(): void {
  chatBuckets.clear();
}
