// Secrets must come from the environment; there are no built-in fallbacks.
const MIN_SECRET_LENGTH = 32;

function requireSecret(name: string): string {
  const value = process.env[name];
  if (!value || value.length < MIN_SECRET_LENGTH) {
    throw new Error(`${name} must be set in server/.env and be at least ${MIN_SECRET_LENGTH} characters long`);
  }
  return value;
}

export const getJwtSecret = () => requireSecret('JWT_SECRET');
export const getEncryptionSecret = () => requireSecret('ENCRYPTION_KEY');

/** Fail fast at startup instead of on the first request. */
export function assertConfig(): void {
  getJwtSecret();
  getEncryptionSecret();
}
