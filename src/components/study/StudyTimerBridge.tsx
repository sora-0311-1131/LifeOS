'use client';

import React, { useCallback, useEffect, useRef } from 'react';
import { useStudyRealtime } from '@/hooks/useStudyRealtime';
import { useStudyTimerStore } from '@/store/useStudyTimerStore';
import StudyTimerStarterModal from './StudyTimerStarterModal';

const REALTIME_REFETCH_DEBOUNCE_MS = 400;

export default function StudyTimerBridge() {
  const fetchTotals = useStudyTimerStore((s) => s.fetchTotals);
  const realtimeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => void fetchTotals(), 0);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchTotals();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fetchTotals]);

  useStudyRealtime(
    useCallback(() => {
      if (realtimeTimerRef.current !== null) {
        window.clearTimeout(realtimeTimerRef.current);
      }
      realtimeTimerRef.current = window.setTimeout(() => {
        realtimeTimerRef.current = null;
        void fetchTotals();
      }, REALTIME_REFETCH_DEBOUNCE_MS);
    }, [fetchTotals])
  );

  useEffect(
    () => () => {
      if (realtimeTimerRef.current !== null) {
        window.clearTimeout(realtimeTimerRef.current);
      }
    },
    []
  );

  return <StudyTimerStarterModal />;
}
