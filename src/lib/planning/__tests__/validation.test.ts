import { describe, expect, it } from 'vitest';
import {
  isValidUuid,
  parseQueryParams,
  parseStatusFilter,
  readJsonObject,
  rejectUnknownFields,
  requireNonEmptyPatch,
  validateDateRange,
  validateDateString,
  validateNotes,
  validatePriority,
  validateStatus,
  validateTitleOrName,
  validateUuidField,
} from '../validation';

function jsonRequest(body: string): Request {
  return new Request('http://localhost/api/planning/tasks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

describe('readJsonObject', () => {
  it('accepts a JSON object', async () => {
    const res = await readJsonObject(jsonRequest('{"title":"Hello"}'));
    expect(res).toEqual({ ok: true, data: { title: 'Hello' } });
  });

  it.each(['', '{invalid', '[]', 'null', '"str"', '123', 'true'])(
    'rejects non-object or invalid JSON payload: %s',
    async (payload) => {
      const res = await readJsonObject(jsonRequest(payload));
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.details).toHaveLength(1);
        expect(res.details[0].field).toBe('body');
      }
    }
  );
});

describe('isValidUuid', () => {
  it.each([
    '00000000-0000-0000-0000-000000000000',
    '123e4567-e89b-12d3-a456-426614174000',
    'ABCDEF12-3456-7890-ABCD-EF1234567890',
  ])('accepts %s', (value) => {
    expect(isValidUuid(value)).toBe(true);
  });

  it.each([
    '',
    'not-a-uuid',
    '123',
    '123e4567-e89b-12d3-a456-42661417400g',
    '123e4567-e89b-12d3-a456-42661417400',
    ' 123e4567-e89b-12d3-a456-426614174000',
    '123e4567-e89b-12d3-a456-426614174000 ',
    null,
    undefined,
    123,
    {},
  ])('rejects %j', (value) => {
    expect(isValidUuid(value)).toBe(false);
  });
});

describe('rejectUnknownFields', () => {
  const allowed = ['title', 'notes'] as const;

  it('returns empty array when all keys are allowed', () => {
    expect(rejectUnknownFields({ title: 'A', notes: null }, allowed)).toEqual([]);
  });

  it('rejects system-managed and unknown fields including __proto__ from JSON.parse', () => {
    const parsed = JSON.parse('{"title":"A","id":"1","user_id":"2","created_at":"x","updated_at":"y","extra":1,"__proto__":{}}');
    const details = rejectUnknownFields(parsed, allowed);

    expect(details.map((d) => d.field)).toEqual([
      'id',
      'user_id',
      'created_at',
      'updated_at',
      'extra',
      '__proto__',
    ]);
  });

  it('accepts a ReadonlySet of allowed fields', () => {
    expect(rejectUnknownFields({ title: 'A', unknown: 1 }, new Set(allowed))).toEqual([
      { field: 'unknown', message: 'Unknown field' },
    ]);
  });
});

describe('validateTitleOrName', () => {
  it('trims valid strings and enforces 1..200 characters after trimming', () => {
    expect(validateTitleOrName('  Write spec  ', 'title')).toEqual({
      ok: true,
      value: 'Write spec',
    });

    const max = 'a'.repeat(200);
    expect(validateTitleOrName(`  ${max}  `, 'name')).toEqual({
      ok: true,
      value: max,
    });
  });

  it.each(['', '   ', '\t\n', 'a'.repeat(201), null, undefined, 123, {}, []])(
    'rejects invalid title/name %j',
    (value) => {
      const res = validateTitleOrName(value, 'title');
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.details[0].field).toBe('title');
      }
    }
  );
});

describe('validateNotes', () => {
  it('accepts null, empty string, and strings up to 10000 characters without trimming', () => {
    expect(validateNotes(null)).toEqual({ ok: true, value: null });
    expect(validateNotes('')).toEqual({ ok: true, value: '' });
    expect(validateNotes('  keep spaces  ')).toEqual({ ok: true, value: '  keep spaces  ' });

    const max = 'n'.repeat(10000);
    expect(validateNotes(max)).toEqual({ ok: true, value: max });
  });

  it.each(['n'.repeat(10001), undefined, 42, {}, []])('rejects invalid notes %j', (value) => {
    const res = validateNotes(value);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details[0].field).toBe('notes');
    }
  });
});

describe('validateDateString', () => {
  it.each(['2026-01-01', '2024-02-29', '2000-02-29', '2026-12-31'])(
    'accepts valid calendar date %s',
    (value) => {
      expect(validateDateString(value, 'date')).toEqual({ ok: true, value });
    }
  );

  it.each([
    '2026-02-30',
    '2025-02-29',
    '1900-02-29',
    '2026-13-01',
    '2026-00-10',
    '2026-04-31',
    '2026-01-00',
    '2026-2-5',
    '2026/02/05',
    '2026-02-05T00:00:00Z',
    '0025-01-01',
    '',
    null,
    undefined,
    20260101,
  ])('rejects invalid date %j when non-nullable', (value) => {
    const res = validateDateString(value, 'deadline');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details[0].field).toBe('deadline');
    }
  });

  it('allows null only when nullable is true', () => {
    expect(validateDateString(null, 'deadline', { nullable: true })).toEqual({
      ok: true,
      value: null,
    });
    expect(validateDateString('2026-02-30', 'deadline', { nullable: true }).ok).toBe(false);
  });
});

describe('validateDateRange', () => {
  it('accepts startDate <= endDate', () => {
    expect(validateDateRange('2026-01-01', '2026-01-01')).toEqual({ ok: true });
    expect(validateDateRange('2026-01-01', '2026-01-31')).toEqual({ ok: true });
  });

  it('rejects startDate > endDate with default or custom field', () => {
    expect(validateDateRange('2026-02-01', '2026-01-31')).toEqual({
      ok: false,
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });

    expect(validateDateRange('2026-02-01', '2026-01-31', 'to')).toEqual({
      ok: false,
      details: [{ field: 'to', message: 'Start date must be on or before end date' }],
    });
  });
});

describe('validatePriority', () => {
  it.each(['P0', 'P1', 'P2', null])('accepts %j', (value) => {
    expect(validatePriority(value)).toEqual({ ok: true, value });
  });

  it.each(['p0', 'P3', 'high', '', undefined, 0, {}])('rejects %j', (value) => {
    const res = validatePriority(value);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details[0].field).toBe('priority');
    }
  });
});

describe('validateStatus', () => {
  it.each(['todo', 'in-progress', 'done'])('accepts %s when allowPending is false', (value) => {
    expect(validateStatus(value, false)).toEqual({ ok: true, value });
  });

  it('rejects pending when allowPending is false', () => {
    const res = validateStatus('pending', false);
    expect(res.ok).toBe(false);
  });

  it.each(['todo', 'in-progress', 'pending', 'done'])(
    'accepts %s when allowPending is true',
    (value) => {
      expect(validateStatus(value, true)).toEqual({ ok: true, value });
    }
  );

  it.each(['To Do', 'completed', '', null, undefined, 1])('rejects %j', (value) => {
    expect(validateStatus(value, true).ok).toBe(false);
    expect(validateStatus(value, false).ok).toBe(false);
  });
});

describe('validateUuidField', () => {
  const valid = '123e4567-e89b-12d3-a456-426614174000';

  it('validates required and nullable UUID fields', () => {
    expect(validateUuidField(valid, 'period_id')).toEqual({ ok: true, value: valid });
    expect(validateUuidField(null, 'period_id').ok).toBe(false);
    expect(validateUuidField(null, 'goal_id', { nullable: true })).toEqual({
      ok: true,
      value: null,
    });
    expect(validateUuidField('bad', 'goal_id', { nullable: true }).ok).toBe(false);
  });
});

describe('requireNonEmptyPatch', () => {
  it('rejects empty {} PATCH body and accepts non-empty body', () => {
    const empty = requireNonEmptyPatch({});
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.details[0].field).toBe('body');
    }

    expect(requireNonEmptyPatch({ title: 'Updated' })).toEqual({ ok: true });
  });
});

describe('parseQueryParams', () => {
  const allowed = ['period_id', 'status'] as const;

  it('parses allowed query params', () => {
    expect(parseQueryParams(new URLSearchParams(''), allowed)).toEqual({
      ok: true,
      params: {},
    });

    expect(
      parseQueryParams(new URLSearchParams('period_id=123&status=todo,done'), allowed)
    ).toEqual({
      ok: true,
      params: { period_id: '123', status: 'todo,done' },
    });
  });

  it('rejects unknown and duplicate query params', () => {
    const unknown = parseQueryParams(new URLSearchParams('foo=1&bar=2&foo=3'), allowed);
    expect(unknown).toEqual({
      ok: false,
      details: [
        { field: 'foo', message: 'Unknown query parameter' },
        { field: 'bar', message: 'Unknown query parameter' },
      ],
    });

    const dup = parseQueryParams(new URLSearchParams('status=todo&status=done'), allowed);
    expect(dup).toEqual({
      ok: false,
      details: [{ field: 'status', message: 'Duplicate query parameter' }],
    });
  });
});

describe('parseStatusFilter', () => {
  it('parses valid comma-separated statuses and deduplicates', () => {
    expect(parseStatusFilter('todo,in-progress,todo', false)).toEqual({
      ok: true,
      value: ['todo', 'in-progress'],
    });
    expect(parseStatusFilter('pending,done', true)).toEqual({
      ok: true,
      value: ['pending', 'done'],
    });
  });

  it('rejects pending when allowPending is false', () => {
    expect(parseStatusFilter('todo,pending', false).ok).toBe(false);
  });

  it.each(['', ',', 'todo,', ',todo', 'todo,,done', 'todo, done', 'todo,unknown'])(
    'rejects malformed status filter %j',
    (raw) => {
      const res = parseStatusFilter(raw, true);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.details[0].field).toBe('status');
      }
    }
  );
});
