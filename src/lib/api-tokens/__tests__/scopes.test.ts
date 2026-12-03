import { describe, expect, it } from 'vitest';
import {
  API_TOKEN_SCOPES,
  DEFAULT_API_TOKEN_SCOPES,
  PLANNING_ACTIONS,
  PLANNING_RESOURCE_SCOPES,
  PLANNING_RESOURCES,
  PLANNING_SUMMARY_SCOPES,
  STUDY_SCOPES,
  getRequiredPlanningScopes,
  hasPlanningScope,
  isApiTokenScope,
  parseRequestedScopes,
  planningResourceScope,
  planningSummaryScope,
  toggleScope,
  type PlanningAction,
  type PlanningResource,
} from '../scopes';

describe('API_TOKEN_SCOPES', () => {
  it('includes study scopes, 3 planning summary scopes, and 18 unique per-table scopes', () => {
    expect(STUDY_SCOPES).toEqual(['study:write', 'study:read']);
    expect(PLANNING_SUMMARY_SCOPES).toEqual(['planning:read', 'planning:write', 'planning:delete']);
    expect(PLANNING_RESOURCE_SCOPES).toHaveLength(18);
    expect(API_TOKEN_SCOPES).toHaveLength(23);
    expect(new Set(API_TOKEN_SCOPES).size).toBe(23);
    expect(API_TOKEN_SCOPES).toContain('tasks:read');
    expect(API_TOKEN_SCOPES.filter((s) => s === 'tasks:read')).toHaveLength(1);
    expect(API_TOKEN_SCOPES).toEqual([
      'study:write',
      'study:read',
      'planning:read',
      'planning:write',
      'planning:delete',
      'periods:read',
      'periods:write',
      'periods:delete',
      'goals:read',
      'goals:write',
      'goals:delete',
      'non_goals:read',
      'non_goals:write',
      'non_goals:delete',
      'projects:read',
      'projects:write',
      'projects:delete',
      'tasks:read',
      'tasks:write',
      'tasks:delete',
      'events:read',
      'events:write',
      'events:delete',
    ]);
  });

  it('defaults to study:write only', () => {
    expect(DEFAULT_API_TOKEN_SCOPES).toEqual(['study:write']);
  });
});

describe('isApiTokenScope', () => {
  it.each(API_TOKEN_SCOPES)('accepts %s', (scope) => {
    expect(isApiTokenScope(scope)).toBe(true);
  });

  it.each([
    ['*'],
    ['planning:*'],
    ['planning:admin'],
    ['non-goals:read'],
    ['study:delete'],
    ['tasks:admin'],
    ['TASKS:READ'],
    [''],
    [1],
    [null],
    [undefined],
  ])('rejects %j', (value) => {
    expect(isApiTokenScope(value)).toBe(false);
  });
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

  it('accepts planning summary scopes', () => {
    expect(parseRequestedScopes(['planning:read', 'planning:write', 'planning:delete'])).toEqual({
      ok: true,
      scopes: ['planning:read', 'planning:write', 'planning:delete'],
    });
  });

  it('accepts per-table planning scopes across all 6 tables', () => {
    const scopes = [
      'periods:read',
      'goals:write',
      'non_goals:delete',
      'projects:read',
      'tasks:write',
      'events:delete',
    ];
    expect(parseRequestedScopes(scopes)).toEqual({ ok: true, scopes });
  });

  it('accepts a combination of study and planning scopes', () => {
    expect(parseRequestedScopes(['study:write', 'planning:read', 'tasks:write'])).toEqual({
      ok: true,
      scopes: ['study:write', 'planning:read', 'tasks:write'],
    });
  });

  it('de-duplicates scopes while preserving order', () => {
    expect(parseRequestedScopes(['planning:read', 'study:read', 'planning:read'])).toEqual({
      ok: true,
      scopes: ['planning:read', 'study:read'],
    });
  });

  it('rejects an empty array', () => {
    expect(parseRequestedScopes([])).toEqual({ ok: false });
  });

  it.each([
    ['unknown scope', ['tasks:admin']],
    ['hyphenated resource scope', ['non-goals:read']],
    ['wildcard scope', ['*']],
    ['mixed valid and unknown', ['planning:read', 'admin']],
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

  it('adds planning summary and per-table scopes in canonical order', () => {
    const step1 = toggleScope(['study:write'], 'tasks:write');
    const step2 = toggleScope(step1, 'planning:read');
    expect(step2).toEqual(['study:write', 'planning:read', 'tasks:write']);
  });

  it('removes a selected scope', () => {
    expect(toggleScope(['study:write', 'tasks:read'], 'study:write')).toEqual(['tasks:read']);
  });

  it('can remove the last scope (the UI blocks issuing with none)', () => {
    expect(toggleScope(['study:write'], 'study:write')).toEqual([]);
  });

  it('keeps the canonical order regardless of click order', () => {
    expect(toggleScope(['tasks:read'], 'study:write')).toEqual(['study:write', 'tasks:read']);
    expect(toggleScope(['events:delete'], 'planning:delete')).toEqual([
      'planning:delete',
      'events:delete',
    ]);
  });

  it('does not mutate the input array', () => {
    const current = ['study:write'] as const;
    const next = toggleScope(current, 'tasks:read');
    expect(current).toEqual(['study:write']);
    expect(next).not.toBe(current);
  });

  it('produces values that parseRequestedScopes accepts as-is', () => {
    const selected = toggleScope(
      toggleScope(toggleScope([], 'tasks:read'), 'study:read'),
      'planning:write'
    );
    expect(parseRequestedScopes(selected)).toEqual({ ok: true, scopes: selected });
  });
});

describe('planning scope helpers', () => {
  it('builds scope strings and required scope pairs', () => {
    expect(planningResourceScope('non_goals', 'write')).toBe('non_goals:write');
    expect(planningSummaryScope('delete')).toBe('planning:delete');
    expect(getRequiredPlanningScopes('tasks', 'read')).toEqual(['tasks:read', 'planning:read']);
  });
});

describe('hasPlanningScope', () => {
  it('passes for exact per-table scope across all resources and actions', () => {
    for (const resource of PLANNING_RESOURCES) {
      for (const action of PLANNING_ACTIONS) {
        expect(hasPlanningScope([`${resource}:${action}`], resource, action)).toBe(true);
      }
    }
  });

  it('passes for summary scope matching the action across all resources', () => {
    for (const action of PLANNING_ACTIONS) {
      for (const resource of PLANNING_RESOURCES) {
        expect(hasPlanningScope([`planning:${action}`], resource, action)).toBe(true);
      }
    }
  });

  it('passes for wildcard * across all valid resources and actions', () => {
    for (const resource of PLANNING_RESOURCES) {
      for (const action of PLANNING_ACTIONS) {
        expect(hasPlanningScope(['*'], resource, action)).toBe(true);
      }
    }
  });

  it('rejects wrong action for per-table scope (write does not grant read or delete)', () => {
    expect(hasPlanningScope(['tasks:write'], 'tasks', 'read')).toBe(false);
    expect(hasPlanningScope(['tasks:write'], 'tasks', 'delete')).toBe(false);
    expect(hasPlanningScope(['tasks:read'], 'tasks', 'write')).toBe(false);
    expect(hasPlanningScope(['tasks:delete'], 'tasks', 'write')).toBe(false);
  });

  it('rejects wrong action for summary scope', () => {
    expect(hasPlanningScope(['planning:write'], 'tasks', 'read')).toBe(false);
    expect(hasPlanningScope(['planning:read'], 'goals', 'write')).toBe(false);
    expect(hasPlanningScope(['planning:delete'], 'periods', 'read')).toBe(false);
  });

  it('rejects wrong table for per-table scope', () => {
    expect(hasPlanningScope(['tasks:read'], 'projects', 'read')).toBe(false);
    expect(hasPlanningScope(['goals:write'], 'tasks', 'write')).toBe(false);
    expect(hasPlanningScope(['periods:delete'], 'events', 'delete')).toBe(false);
  });

  it('rejects unrelated scopes and empty scopes', () => {
    expect(hasPlanningScope([], 'tasks', 'read')).toBe(false);
    expect(hasPlanningScope(['study:write', 'study:read'], 'tasks', 'read')).toBe(false);
  });

  it('rejects unknown resource or action even when wildcard is present', () => {
    expect(hasPlanningScope(['*'], 'study' as PlanningResource, 'read')).toBe(false);
    expect(hasPlanningScope(['*'], 'tasks', 'admin' as PlanningAction)).toBe(false);
  });
});
