import { describe, expect, it } from 'vitest';
import {
  API_TOKEN_SCOPES,
  DEFAULT_API_TOKEN_SCOPES,
  isApiTokenScope,
  parseRequestedScopes,
  toggleScope,
} from '../scopes';

describe('API_TOKEN_SCOPES', () => {
  it('includes tasks:read alongside the existing study scopes', () => {
    expect(API_TOKEN_SCOPES).toEqual(['study:write', 'study:read', 'tasks:read']);
  });

  it('defaults to study:write only', () => {
    expect(DEFAULT_API_TOKEN_SCOPES).toEqual(['study:write']);
  });
});

describe('isApiTokenScope', () => {
  it.each(['study:write', 'study:read', 'tasks:read'])('accepts %s', (scope) => {
    expect(isApiTokenScope(scope)).toBe(true);
  });

  it.each([['*'], ['tasks:write'], ['TASKS:READ'], [''], [1], [null], [undefined]])(
    'rejects %j',
    (value) => {
      expect(isApiTokenScope(value)).toBe(false);
    }
  );
});

describe('parseRequestedScopes', () => {
  it('returns the default scopes when scopes are omitted', () => {
    expect(parseRequestedScopes(undefined)).toEqual({ ok: true, scopes: ['study:write'] });
  });

  it('returns a fresh array for the default (not the shared constant)', () => {
    const result = parseRequestedScopes(undefined);
    expect(result.ok && result.scopes).not.toBe(DEFAULT_API_TOKEN_SCOPES);
  });

  it('accepts tasks:read alone', () => {
    expect(parseRequestedScopes(['tasks:read'])).toEqual({ ok: true, scopes: ['tasks:read'] });
  });

  it('accepts a combination of allowed scopes', () => {
    expect(parseRequestedScopes(['study:write', 'tasks:read'])).toEqual({
      ok: true,
      scopes: ['study:write', 'tasks:read'],
    });
  });

  it('de-duplicates scopes while preserving order', () => {
    expect(parseRequestedScopes(['tasks:read', 'study:read', 'tasks:read'])).toEqual({
      ok: true,
      scopes: ['tasks:read', 'study:read'],
    });
  });

  it('rejects an empty array', () => {
    expect(parseRequestedScopes([])).toEqual({ ok: false });
  });

  it.each([
    ['unknown scope', ['tasks:write']],
    ['wildcard scope', ['*']],
    ['mixed valid and unknown', ['tasks:read', 'admin']],
    ['non-string entry', ['tasks:read', 1]],
    ['null entry', [null]],
  ])('rejects %s', (_label, raw) => {
    expect(parseRequestedScopes(raw)).toEqual({ ok: false });
  });

  it.each([
    ['string', 'tasks:read'],
    ['null', null],
    ['object', { scopes: ['tasks:read'] }],
    ['number', 1],
  ])('rejects a non-array value (%s)', (_label, raw) => {
    expect(parseRequestedScopes(raw)).toEqual({ ok: false });
  });
});

describe('toggleScope', () => {
  it('adds an unselected scope', () => {
    expect(toggleScope(['study:write'], 'tasks:read')).toEqual(['study:write', 'tasks:read']);
  });

  it('removes a selected scope', () => {
    expect(toggleScope(['study:write', 'tasks:read'], 'study:write')).toEqual(['tasks:read']);
  });

  it('can remove the last scope (the UI blocks issuing with none)', () => {
    expect(toggleScope(['study:write'], 'study:write')).toEqual([]);
  });

  it('keeps the canonical order regardless of click order', () => {
    expect(toggleScope(['tasks:read'], 'study:write')).toEqual(['study:write', 'tasks:read']);
  });

  it('does not mutate the input array', () => {
    const current = ['study:write'] as const;
    const next = toggleScope(current, 'tasks:read');
    expect(current).toEqual(['study:write']);
    expect(next).not.toBe(current);
  });

  it('produces values that parseRequestedScopes accepts as-is', () => {
    const selected = toggleScope(toggleScope([], 'tasks:read'), 'study:read');
    expect(parseRequestedScopes(selected)).toEqual({ ok: true, scopes: selected });
  });
});
