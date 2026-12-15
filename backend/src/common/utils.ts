import { createHash, createHmac, timingSafeEqual } from 'crypto';

/** 15000 -> "15 000" (espace insécable évité pour compatibilité SMS/USSD). */
export function formatFcfa(n: number): string {
  return Math.trunc(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export const pad = (n: number | bigint, width: number) => n.toString().padStart(width, '0');

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function hmacSha256(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function safeEqual(a: string, b: string): boolean {
  return safeEqualHex(a, b);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Début du jour UTC (Dakar = UTC+0) pour une date YYYY-MM-DD ou un Date. */
export function dayStartUtc(d?: string | Date): Date {
  const base = d ? new Date(d) : new Date();
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

/** Normalise un numéro : "77 100 00 01" / "+221 77 100 00 01" -> "+221771000001". */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;
  if (digits.startsWith('221')) return `+${digits}`;
  return `+221${digits}`;
}

export function maskPhone(p: string): string {
  return p.length > 6 ? `${p.slice(0, 6)}****${p.slice(-2)}` : p;
}

/**
 * Adresse IP du client telle qu'Express la calcule selon le réglage « trust proxy » (TRUST_PROXY).
 * L'en-tête X-Forwarded-For n'est jamais lu directement : un client pourrait y écrire n'importe quoi.
 */
export function clientIp(req: { ip?: string; socket?: { remoteAddress?: string } }): string | undefined {
  return req.ip ?? req.socket?.remoteAddress;
}
