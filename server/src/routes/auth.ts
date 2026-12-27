import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User.js';
import { requireAuth, signToken } from '../middleware/auth.js';

export const authRouter = Router();

const signupSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(6).max(100),
  name: z.string().trim().min(1).max(60)
});

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(100)
});

authRouter.post('/signup', async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid signup payload.', details: parsed.error.flatten() });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  const exists = await User.exists({ email });
  if (exists) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  // Server-enforced role: public signup ALWAYS creates 'fan' (ignores any client-supplied role)
  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const created = await User.create({
    email,
    passwordHash,
    name: parsed.data.name,
    role: 'fan'
  });

  const user = {
    id: created._id.toString(),
    email: created.email,
    name: created.name,
    role: 'fan' as const
  };
  const token = signToken(user);
  res.status(201).json({ token, user });
});

authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  const found = await User.findOne({ email });
  if (!found) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const ok = await bcrypt.compare(parsed.data.password, found.passwordHash);
  if (!ok) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const user = {
    id: found._id.toString(),
    email: found.email,
    name: found.name,
    role: (found.role === 'admin' ? 'admin' : 'fan') as 'fan' | 'admin'
  };
  const token = signToken(user);
  res.json({ token, user });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});
