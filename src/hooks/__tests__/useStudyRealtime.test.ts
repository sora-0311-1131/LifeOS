import { describe, expect, it } from 'vitest';
import { createStudyRealtimeChannelName } from '../useStudyRealtime';

describe('createStudyRealtimeChannelName', () => {
  it('returns distinct channel names for concurrent subscribers', () => {
    const first = createStudyRealtimeChannelName();
    const second = createStudyRealtimeChannelName();
    const third = createStudyRealtimeChannelName();

    expect(first).toMatch(/^study-sessions-realtime-\d+$/);
    expect(second).toMatch(/^study-sessions-realtime-\d+$/);
    expect(third).toMatch(/^study-sessions-realtime-\d+$/);
    expect(new Set([first, second, third]).size).toBe(3);
  });
});
