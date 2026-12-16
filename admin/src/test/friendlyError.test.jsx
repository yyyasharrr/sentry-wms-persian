/**
 * V-021: tests for the friendly-error helper.
 */

import { describe, it, expect } from 'vitest';
import { friendlyError } from '../utils/friendlyError.js';
import { T } from '../i18n.js';

describe('friendlyError', () => {
  it('maps known error codes to user-friendly strings', () => {
    expect(friendlyError({ error: 'validation_error' })).toBe(
      T('One or more fields have invalid values.')
    );
    expect(friendlyError({ error: 'Invalid username or password' })).toBe(
      T('Wrong username or password.')
    );
    expect(friendlyError({ error: 'CSRF token missing or invalid' })).toBe(
      T('Your session is out of sync. Refresh the page and try again.')
    );
  });

  it('returns fallback for unknown error codes', () => {
    expect(friendlyError({ error: 'some_internal_code' })).toBe(
      T('Something went wrong. Please try again.')
    );
  });

  it('never echoes raw backend error strings', () => {
    const leakyPayload = {
      error: 'UNIQUE_CONSTRAINT_VIOLATION on users_username_key',
      stack: 'Traceback: /app/routes/admin_users.py line 42',
    };
    const result = friendlyError(leakyPayload);
    expect(result).not.toContain('UNIQUE_CONSTRAINT_VIOLATION');
    expect(result).not.toContain('Traceback');
    expect(result).not.toContain('admin_users.py');
  });

  it('uses the custom fallback when provided', () => {
    expect(friendlyError({ error: 'mystery' }, T('Could not save item.'))).toBe(
      T('Could not save item.')
    );
  });

  it('handles null/non-object payloads safely', () => {
    expect(friendlyError(null)).toBe(T('Something went wrong. Please try again.'));
    expect(friendlyError(undefined)).toBe(T('Something went wrong. Please try again.'));
    expect(friendlyError('some string')).toBe(T('Something went wrong. Please try again.'));
  });

  it('handles payload with no error field', () => {
    expect(friendlyError({})).toBe(T('Something went wrong. Please try again.'));
  });
});
