'use client';

import React, { useEffect } from 'react';
import { AlertTriangle, Clock, EyeOff, MapPin, X } from 'lucide-react';
import { formatDurationHm, formatDurationHms, formatJstTimeHm } from '@/lib/study/format';
import type { StudySessionDto } from '@/types/study';

interface StudyTimerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSession: StudySessionDto | null;
  elapsedSec: number;
  todayTotalSec: number;
  todayGoalMin: number;
  longSessionWarning: boolean;
  ltMasked: boolean;
}

export default function StudyTimerModal({
  isOpen,
  onClose,
  activeSession,
  elapsedSec,
  todayTotalSec,
  todayGoalMin,
  longSessionWarning,
  ltMasked,
}: StudyTimerModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const goalPct =
    todayGoalMin > 0 ? Math.min(100, Math.round((todayTotalSec / (todayGoalMin * 60)) * 100)) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Study Timer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-8 sm:p-12 shadow-2xl space-y-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span
              className={`h-3 w-3 rounded-full ${
                activeSession
                  ? 'bg-emerald-500 animate-pulse'
                  : 'bg-neutral-300 dark:bg-neutral-700'
              }`}
            />
            <span className="text-sm font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              {activeSession ? 'Studying Now' : 'Timer Idle'}
            </span>
            {ltMasked && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
                <EyeOff className="w-3 h-3" />
                LT マスク中
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
            aria-label="Close timer modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="text-center space-y-4 py-4">
          {activeSession ? (
            <>
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: activeSession.category_color }}
                />
                <span className="text-sm font-bold text-neutral-900 dark:text-white">
                  {activeSession.category_name}
                </span>
              </div>

              <div className="font-mono text-6xl sm:text-7xl font-extrabold tracking-tight text-neutral-900 dark:text-white tabular-nums">
                {formatDurationHms(elapsedSec)}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-neutral-500 dark:text-neutral-400">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-4 h-4" />
                  開始 {formatJstTimeHm(activeSession.started_at)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-4 h-4" />
                  {activeSession.location_label}
                </span>
              </div>

              {!ltMasked && activeSession.memo && (
                <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-md mx-auto">
                  {activeSession.memo}
                </p>
              )}

              {longSessionWarning && (
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  長時間計測が続いています。停止し忘れがないか確認してください。
                </div>
              )}
            </>
          ) : (
            <>
              <div className="font-mono text-6xl sm:text-7xl font-extrabold tracking-tight text-neutral-300 dark:text-neutral-700 tabular-nums">
                00:00:00
              </div>
              <p className="text-sm text-neutral-500">
                現在計測中のセッションはありません。NFC タグまたは Overview タブから開始できます。
              </p>
            </>
          )}
        </div>

        <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-neutral-500 dark:text-neutral-400">
            <span>今日の累計: {formatDurationHm(todayTotalSec)}</span>
            <span>
              目標 {Math.round(todayGoalMin / 60 * 10) / 10}h ({goalPct}%)
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
              style={{ width: `${goalPct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
