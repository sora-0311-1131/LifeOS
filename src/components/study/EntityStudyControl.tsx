'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Loader2, Play, Square } from 'lucide-react';
import { formatDurationHm, formatDurationHms } from '@/lib/study/format';
import { useStudyTimerStore } from '@/store/useStudyTimerStore';

interface EntityStudyControlProps {
  entityType: 'task' | 'project';
  entityId: string;
  entityTitle: string;
  goalId: string | null;
  projectId: string | null;
  taskId: string | null;
  variant?: 'compact' | 'detail';
}

export default function EntityStudyControl({
  entityType,
  entityId,
  entityTitle,
  goalId,
  projectId,
  taskId,
  variant = 'compact',
}: EntityStudyControlProps) {
  const totalEntry = useStudyTimerStore((s) =>
    entityType === 'task' ? s.byTask[entityId] : s.byProject[entityId]
  );
  const activeSession = useStudyTimerStore((s) => s.activeSession);
  const openStartModal = useStudyTimerStore((s) => s.openStartModal);
  const stopActiveSession = useStudyTimerStore((s) => s.stopActiveSession);

  const isEntityActive =
    entityType === 'task'
      ? activeSession?.task_id === entityId
      : activeSession?.project_id === entityId;

  const activeStartedAt = isEntityActive ? activeSession?.started_at ?? null : null;

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string | null>(null);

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

  const baseTotalSec = totalEntry?.total_sec ?? 0;
  const sessionCount = totalEntry?.session_count ?? 0;
  const liveTotalSec = baseTotalSec + activeElapsedSec;

  const handleStartClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setStopError(null);
    openStartModal({
      entityType,
      entityId,
      entityTitle,
      goalId,
      projectId,
      taskId,
    });
  };

  const handleStopClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setStopping(true);
    setStopError(null);
    try {
      const res = await stopActiveSession();
      if (!res.ok) {
        setStopError(res.error);
      }
    } catch {
      setStopError('停止に失敗しました。');
    } finally {
      setStopping(false);
    }
  };

  if (variant === 'detail') {
    return (
      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/80 px-2.5 py-1 text-xs font-medium text-neutral-700 dark:text-neutral-300"
          title="これまでの累計学習時間"
        >
          <Clock className="w-3.5 h-3.5 text-emerald-500" />
          <span className="font-mono font-semibold tabular-nums">
            累計 {formatDurationHm(liveTotalSec)}
          </span>
          {sessionCount > 0 && (
            <span className="text-[11px] text-neutral-400">({sessionCount}回)</span>
          )}
        </span>

        {isEntityActive ? (
          <div className="inline-flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/30 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              {activeSession?.category_name} · {formatDurationHms(activeElapsedSec)}
            </span>
            <button
              type="button"
              disabled={stopping}
              onClick={(e) => void handleStopClick(e)}
              className="inline-flex items-center gap-1 rounded-lg bg-red-600 hover:bg-red-500 px-3 py-1 text-xs font-semibold text-white transition-colors disabled:opacity-60"
            >
              {stopping ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Square className="w-3.5 h-3.5 fill-current" />
              )}
              停止
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleStartClick}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-xs font-semibold text-white transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            計測開始
          </button>
        )}

        {stopError && (
          <span className="text-xs font-medium text-red-600 dark:text-red-400">{stopError}</span>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      {isEntityActive ? (
        <>
          <span
            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/30 px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300"
            title={`計測中（累計 ${formatDurationHm(liveTotalSec)}）`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            {formatDurationHms(activeElapsedSec)}
          </span>
          <button
            type="button"
            disabled={stopping}
            onClick={(e) => void handleStopClick(e)}
            title={stopError ?? '計測を停止'}
            aria-label="計測を停止"
            className="inline-flex items-center justify-center p-1.5 rounded-md bg-red-600 hover:bg-red-500 text-white transition-colors disabled:opacity-60"
          >
            {stopping ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Square className="w-3.5 h-3.5 fill-current" />
            )}
          </button>
        </>
      ) : (
        <>
          {baseTotalSec > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-md bg-neutral-100 dark:bg-neutral-800 px-2 py-1 font-mono text-[11px] font-medium tabular-nums text-neutral-600 dark:text-neutral-300"
              title={`累計学習時間 (${sessionCount}回)`}
            >
              <Clock className="w-3 h-3 text-emerald-500" />
              {formatDurationHm(baseTotalSec)}
            </span>
          )}
          <button
            type="button"
            onClick={handleStartClick}
            title="Study タイマーを開始"
            aria-label="Study タイマーを開始"
            className="inline-flex items-center justify-center p-1.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
          </button>
        </>
      )}
    </div>
  );
}
