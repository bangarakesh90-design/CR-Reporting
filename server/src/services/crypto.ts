import crypto from 'crypto';

import { getEncryptionSecret } from './config';

const ALGORITHM = 'aes-256-cbc';

export function deriveKey(raw: string): Buffer {
  // Derive a 32-byte key via SHA-256
  return crypto.createHash('sha256').update(raw).digest();
}

function getKey(): Buffer {
  return deriveKey(getEncryptionSecret());
}

export function encrypt(text: string): string {
  if (!text) return '';
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return iv.toString('hex') + ':' + encrypted.toString('hex');
}

export function decrypt(ciphertext: string): string {
  if (!ciphertext) return '';
  const [ivHex, encHex] = ciphertext.split(':');
  if (!ivHex || !encHex) return '';
  const iv = Buffer.from(ivHex, 'hex');
  const encrypted = Buffer.from(encHex, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}
