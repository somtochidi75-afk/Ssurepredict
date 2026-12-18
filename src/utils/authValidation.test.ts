import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePasswordStrength,
  validateEmailAddress,
  validateOtpCode,
  normalizeDisplayNameKey,
  maskEmailForHint,
  hashEmailForLookup,
} from './authValidation.ts';

describe('authValidation', () => {
  it('enforces >= 8 chars, at least one letter, and at least one number on password', () => {
    assert.equal(validatePasswordStrength('abc123').valid, false);
    assert.equal(validatePasswordStrength('abcdefgh').valid, false);
    assert.equal(validatePasswordStrength('12345678').valid, false);

    const ok = validatePasswordStrength('Goal2026!');
    assert.equal(ok.valid, true);
    assert.equal(ok.errors.length, 0);
    assert.deepEqual(ok.checks, { minLength: true, hasLetter: true, hasNumber: true });
  });

  it('validates email addresses cleanly', () => {
    assert.equal(validateEmailAddress('User.Name+1@gmail.com'), true);
    assert.equal(validateEmailAddress('bad-email'), false);
    assert.equal(validateEmailAddress('missing@domain'), false);
  });

  it('validates 6-digit OTP codes', () => {
    assert.equal(validateOtpCode('123456'), true);
    assert.equal(validateOtpCode(' 098765 '), true);
    assert.equal(validateOtpCode('12345'), false);
    assert.equal(validateOtpCode('12345a'), false);
  });

  it('normalizes display names for unique lookup keys', () => {
    assert.equal(normalizeDisplayNameKey('  Victor Osimhen! '), 'victor_osimhen');
    assert.equal(normalizeDisplayNameKey('VICTOR   OSIMHEN'), 'victor_osimhen');
    assert.ok(/^[a-z0-9_]+$/.test(normalizeDisplayNameKey('Player #9 / Pro')));
  });

  it('masks emails and produces deterministic case-insensitive SHA-256 hashes', async () => {
    assert.equal(maskEmailForHint('victor@gmail.com'), 'vi***@gmail.com');
    const h1 = await hashEmailForLookup('Victor@Gmail.com');
    const h2 = await hashEmailForLookup('  victor@gmail.com  ');
    assert.equal(h1, h2);
    assert.equal(h1.length, 64);
    assert.ok(/^[a-f0-9]{64}$/.test(h1));
  });
});
