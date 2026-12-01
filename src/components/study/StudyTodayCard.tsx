'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Clock, Flame, Loader2, Square } from 'lucide-react';
import { useStudyRealtime } from '@/hooks/useStudyRealtime';
import type { StudyDashboardResponse } from '@/lib/study/dashboard-service';
import { formatDurationHm, formatDurationHms } from '@/lib/study/format';
import { getLogicalDayBoundsUtc, getOverlapSeconds } from '@/lib/study/time';
import { apiErrorMessage, readJsonObject } from './manage/manage-api';

const REALTIME_REFETCH_DEBOUNCE_MS = 400;

export default function StudyTodayCard() {
  const [dashboard, setDashboard] = useState<StudyDashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const inFlightRef = useRef<AbortController | null>(null);
  const realtimeTimerRef = useRef<number | null>(null);

  const fetchDashboard = useCallback(async () => {
    inFlightRef.current?.abort();
    const controller = new AbortController();
    inFlightRef.current = controller;

    try {
      const res = await fetch('/api/study/dashboard', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        const json = await readJsonObject(res);
        throw new Error(apiErrorMessage(res, json, 'Study データの取得に失敗しました'));
      }
      const json = (await res.json()) as StudyDashboardResponse;
      if (controller.signal.aborted) return;
      setDashboard(json);
      setError(null);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) return;
      setError(
        err instanceof Error && err.message ? err.message : 'Study データの取得に失敗しました。'
      );
    } finally {
      if (inFlightRef.current === controller) {
        inFlightRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => void fetchDashboard(), 0);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchDashboard();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      inFlightRef.current?.abort();
      inFlightRef.current = null;
    };
  }, [fetchDashboard]);

  useStudyRealtime(
    useCallback(() => {
      if (realtimeTimerRef.current !== null) {
        window.clearTimeout(realtimeTimerRef.current);
      }
      realtimeTimerRef.current = window.setTimeout(() => {
        realtimeTimerRef.current = null;
        void fetchDashboard();
      }, REALTIME_REFETCH_DEBOUNCE_MS);
    }, [fetchDashboard])
  );

  useEffect(
    () => () => {
      if (realtimeTimerRef.current !== null) {
        window.clearTimeout(realtimeTimerRef.current);
      }
    },
    []
  );

  const activeStartedAt = dashboard?.active_session?.started_at ?? null;
  useEffect(() => {
    if (!activeStartedAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeStartedAt]);

  const activeElapsedSec = useMemo(() => {
    if (!activeStartedAt) return 0;
    const startMs = new Date(activeStartedAt).getTime();
    if (Number.isNaN(startMs)) return 0;
    return Math.max(0, Math.floor((nowMs - startMs) / 1000));
  }, [activeStartedAt, nowMs]);

  const activeTodaySec = useMemo(() => {
    if (!dashboard?.active_session) return 0;
    const startMs = new Date(dashboard.active_session.started_at).getTime();
    if (Number.isNaN(startMs) || nowMs <= startMs) return 0;
    const bounds = getLogicalDayBoundsUtc(
      dashboard.today.logical_date,
      dashboard.settings.day_boundary_hour
    );
    return getOverlapSeconds(
      startMs,
      nowMs,
      new Date(bounds.startIso).getTime(),
      new Date(bounds.endIso).getTime()
    );
  }, [dashboard, nowMs]);

  const handleStop = async () => {
    setStopping(true);
    setActionError(null);
    try {
      const res = await fetch('/api/study/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        setActionError(apiErrorMessage(res, json, '計測の停止に失敗しました'));
        return;
      }
      await fetchDashboard();
    } catch {
      setActionError('通信エラーが発生しました。');
    } finally {
      setStopping(false);
    }
  };

  const liveTodayTotalSec = (dashboard?.today.completed_sec ?? 0) + activeTodaySec;
  const goalSec = Math.max(60, (dashboard?.today.goal_min ?? 180) * 60);
  const progressPct = Math.min(100, Math.round((liveTodayTotalSec / goalSec) * 100));

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 shadow-sm">
      <div className="flex items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-lg">
            <Clock className="w-5 h-5" />
          </div>
          <h3 className="text-lg font-bold text-neutral-900 dark:text-white">Study Today</h3>
        </div>

        {dashboard && (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
              dashboard.active_session
                ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                dashboard.active_session ? 'bg-emerald-500 animate-pulse' : 'bg-neutral-400'
              }`}
            />
            {dashboard.active_session ? '計測中' : '待機中'}
          </span>
        )}
      </div>

      {dashboard === null && error === null ? (
        <div className="py-8 flex justify-center text-neutral-400">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : error && !dashboard ? (
        <div className="space-y-3">
          <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
          <Link
            href="/study"
            className="block text-center w-full py-2 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-800/50 dark:hover:bg-neutral-800 rounded-xl text-sm font-medium text-neutral-700 dark:text-neutral-300 transition-colors"
          >
            Go to Study
          </Link>
        </div>
      ) : dashboard ? (
        <div className="space-y-4">
          {dashboard.active_session && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-900/20 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: dashboard.active_session.category_color }}
                  />
                  <span className="truncate text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    {dashboard.active_session.category_name}
                  </span>
                </div>
                <div className="font-mono text-2xl font-extrabold tabular-nums text-neutral-900 dark:text-white">
                  {formatDurationHms(activeElapsedSec)}
                </div>
              </div>

              <button
                type="button"
                disabled={stopping}
                onClick={() => void handleStop()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60"
              >
                {stopping ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Square className="w-3.5 h-3.5 fill-current" />
                )}
                停止
              </button>
            </div>
          )}

          {actionError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">{actionError}</p>
          )}

          <div className="flex justify-between items-end gap-4">
            <div>
              <p className="text-sm text-neutral-500">Today&apos;s Study</p>
              <p className="text-3xl font-extrabold mt-1 text-neutral-900 dark:text-white">
                {formatDurationHm(liveTodayTotalSec)}{' '}
                <span className="text-sm text-neutral-400 font-medium">
                  / {formatDurationHm(goalSec)}
                </span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm text-neutral-500 flex items-center justify-end gap-1">
                <Flame className="w-3.5 h-3.5 text-orange-500" />
                Streak
              </p>
              <p className="text-xl font-bold mt-1 text-neutral-900 dark:text-white">
                {dashboard.streak_days}日
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <div className="w-full bg-neutral-100 dark:bg-neutral-800 rounded-full h-2">
              <div
                className="bg-emerald-500 h-2 rounded-full transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
              <span>Daily Goal 達成率</span>
              <span className="font-mono">{progressPct}%</span>
            </div>
          </div>

          <Link
            href="/study"
            className="block text-center w-full py-2 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-800/50 dark:hover:bg-neutral-800 rounded-xl text-sm font-medium text-neutral-700 dark:text-neutral-300 transition-colors"
          >
            Go to Study
          </Link>
        </div>
      ) : null}
    </div>
  );
}
