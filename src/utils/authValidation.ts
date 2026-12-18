export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
  checks: {
    minLength: boolean;
    hasLetter: boolean;
    hasNumber: boolean;
  };
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  const minLength = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const errors: string[] = [];

  if (!minLength) {
    errors.push('Password must be at least 8 characters long.');
  }
  if (!hasLetter) {
    errors.push('Password must include at least one letter (A-Z or a-z).');
  }
  if (!hasNumber) {
    errors.push('Password must include at least one number (0-9).');
  }

  return {
    valid: minLength && hasLetter && hasNumber,
    errors,
    checks: { minLength, hasLetter, hasNumber },
  };
}

export function validateEmailAddress(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function validateOtpCode(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

export function normalizeDisplayNameKey(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 100);
}

export function maskEmailForHint(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const [local, domain] = trimmed.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export async function hashEmailForLookup(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const bytes = new TextEncoder().encode(normalized);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
