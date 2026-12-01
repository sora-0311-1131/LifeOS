'use client';

import { useEffect, useRef, useState } from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import type { StudySessionRow } from '@/types/study';
import { createClient } from '@/utils/supabase/client';

export type StudyRealtimeStatus = 'connecting' | 'subscribed' | 'error';

let nextChannelSeq = 0;

/**
 * Generates a unique Realtime channel name per hook instance so multiple
 * mounted subscribers (e.g. root StudyTimerBridge + /study or StudyTodayCard)
 * never collide on a shared Supabase client channel or close each other's stream.
 */
export function createStudyRealtimeChannelName(): string {
  nextChannelSeq += 1;
  return `study-sessions-realtime-${nextChannelSeq}`;
}

export interface StudySessionChangeEvent {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  newRow: Partial<StudySessionRow> | null;
  /** Present on DELETE / UPDATE (DELETE payload only includes primary key by default). */
  oldId: string | null;
}

/**
 * Subscribes to `public.study_sessions` changes via Supabase Realtime under `authenticated` RLS.
 * Triggers `onChange` whenever a session is inserted, updated, or deleted (e.g. from NFC / iOS Shortcuts).
 */
export function useStudyRealtime(
  onChange: (event: StudySessionChangeEvent) => void
): StudyRealtimeStatus {
  const [status, setStatus] = useState<StudyRealtimeStatus>('connecting');
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const supabase = createClient();

    const channel = supabase
      .channel(createStudyRealtimeChannelName())
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'study_sessions' },
        (payload: RealtimePostgresChangesPayload<StudySessionRow>) => {
          const eventType = payload.eventType;
          const newRow =
            payload.new && Object.keys(payload.new).length > 0
              ? (payload.new as Partial<StudySessionRow>)
              : null;
          const oldId =
            payload.old && 'id' in payload.old && typeof payload.old.id === 'string'
              ? payload.old.id
              : null;

          onChangeRef.current({ eventType, newRow, oldId });
        }
      )
      .subscribe((channelStatus) => {
        if (channelStatus === 'SUBSCRIBED') {
          setStatus('subscribed');
        } else if (
          channelStatus === 'CHANNEL_ERROR' ||
          channelStatus === 'TIMED_OUT'
        ) {
          setStatus('error');
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  return status;
}
