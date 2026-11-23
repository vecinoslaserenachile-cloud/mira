import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { addAuditLog, getSetting, setSetting } from './db.ts';

const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || FALLBACK_SESSION_SECRET;
}

function hashPassword(password: string, existingSalt?: string): string {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const candidateHex = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(candidateHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function safeStringCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function issueSessionToken(role: string): string {
  const exp = Date.now() + 1000 * 60 * 60 * 12; // 12h
  const payload = Buffer.from(JSON.stringify({ role, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): { role: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { role: string; exp: number };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthRequest extends Request {
  analystRole?: string;
}

export async function getAuthStatus(): Promise<{
  env_configured: boolean;
  needs_initial_claim: boolean;
}> {
  const envPasscode = process.env.ADMIN_ACCESS_PASSCODE?.trim();
  if (envPasscode) {
    return { env_configured: true, needs_initial_claim: false };
  }
  const storedHash = await getSetting('admin_password_hash');
  return {
    env_configured: false,
    needs_initial_claim: !storedHash,
  };
}

export async function claimInitialPasscode(passcode: string, ip: string): Promise<{ token: string } | { error: string; status: number }> {
  const envPasscode = process.env.ADMIN_ACCESS_PASSCODE?.trim();
  if (envPasscode) {
    return { error: 'La clave maestra ya está configurada en las variables del servidor.', status: 409 };
  }
  const existing = await getSetting('admin_password_hash');
  if (existing) {
    return { error: 'La clave inicial de analista ya fue reclamada anteriormente.', status: 409 };
  }
  if (!passcode || passcode.trim().length < 6) {
    return { error: 'La clave debe tener al menos 6 caracteres.', status: 400 };
  }
  const hashed = hashPassword(passcode.trim());
  await setSetting('admin_password_hash', hashed);
  await addAuditLog({
    actor_role: 'Administrador',
    action: 'CLAIM_ADMIN_PASSCODE',
    entity_type: 'auth',
    entity_id: 'admin_session',
    details: 'Configuración inicial de clave protegida completada.',
    ip_address: ip,
  });
  return { token: issueSessionToken('Analista Principal') };
}

export async function loginAnalyst(passcode: string, ip: string): Promise<{ token: string; role: string } | { error: string; status: number }> {
  const trimmed = (passcode || '').trim();
  if (!trimmed) {
    return { error: 'Ingresa la clave de acceso.', status: 400 };
  }

  const envPasscode = process.env.ADMIN_ACCESS_PASSCODE?.trim();
  let valid = false;

  if (envPasscode) {
    valid = safeStringCompare(trimmed, envPasscode);
  } else {
    const storedHash = await getSetting('admin_password_hash');
    if (!storedHash) {
      return { error: 'No hay clave configurada aún. Configura la clave inicial primero.', status: 409 };
    }
    valid = verifyPasswordHash(trimmed, storedHash);
  }

  if (!valid) {
    await addAuditLog({
      actor_role: 'Visitante',
      action: 'LOGIN_FAILED',
      entity_type: 'auth',
      entity_id: 'session',
      details: 'Intento de acceso con clave incorrecta.',
      ip_address: ip,
    });
    return { error: 'Clave institucional incorrecta.', status: 401 };
  }

  await addAuditLog({
    actor_role: 'Analista Principal',
    action: 'LOGIN_SUCCESS',
    entity_type: 'auth',
    entity_id: 'session',
    details: 'Inicio de sesión verificado en la consola protegida.',
    ip_address: ip,
  });

  return { token: issueSessionToken('Analista Principal'), role: 'Analista Principal' };
}

export function requireAnalystAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesión protegida requerida para esta operación.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Sesión expirada o inválida. Vuelve a iniciar sesión.' });
    return;
  }
  req.analystRole = session.role;
  next();
}
