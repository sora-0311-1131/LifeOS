'use client';

import React, { useEffect, useState } from 'react';
import { CalendarRange, FolderKanban, RefreshCw, Target } from 'lucide-react';
import { apiErrorMessage, readJsonObject } from '@/components/study/manage/manage-api';
import { formatDurationHm } from '@/lib/study/format';
import type { StudyPlanAnalyticsResponse } from '@/lib/study/plan-analytics-service';

interface PlanAnalyticsSectionProps {
  refreshTick: number;
}

function EntityBreakdownCard({
  title,
  icon,
  items,
  barClassName,
  emptyMessage,
}: {
  title: string;
  icon: React.ReactNode;
  items: Array<{ id: string; label: string; total_sec: number; session_count: number }>;
  barClassName: string;
  emptyMessage: string;
}) {
  const nonZero = items.filter((item) => item.total_sec > 0);
  const maxSec = Math.max(1, ...nonZero.map((item) => item.total_sec));

  return (
    <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
        {icon}
        <h3>{title}</h3>
      </div>

      {nonZero.length === 0 ? (
        <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">{emptyMessage}</p>
      ) : (
        <div className="mt-4 space-y-3">
          {nonZero.map((item) => {
            const pct = Math.round((item.total_sec / maxSec) * 100);
            return (
              <div key={item.id} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-neutral-800 dark:text-neutral-200">
                    {item.label}
                  </span>
                  <span className="shrink-0 font-mono text-neutral-500 dark:text-neutral-400">
                    {formatDurationHm(item.total_sec)} ({item.session_count}回)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <div
                    className={`h-full rounded-full ${barClassName}`}
                    style={{ width: `${Math.max(3, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function PlanAnalyticsSection({ refreshTick }: PlanAnalyticsSectionProps) {
  const [data, setData] = useState<StudyPlanAnalyticsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    fetch('/api/study/plan-analytics', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          const json = await readJsonObject(res);
          throw new Error(
            apiErrorMessage(res, json, 'Period / Goal / Project 別集計の読み込みに失敗しました')
          );
        }
        return (await res.json()) as StudyPlanAnalyticsResponse;
      })
      .then((json) => {
        if (controller.signal.aborted) return;
        setData(json);
        setError(null);
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError' || controller.signal.aborted) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Period / Goal / Project 別集計の読み込みに失敗しました。'
        );
      });

    return () => controller.abort();
  }, [refreshTick, retryCount]);

  if (error && !data) {
    return (
      <section className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 p-5 text-sm text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-3">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setRetryCount((c) => c + 1);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-neutral-900 border border-red-200 dark:border-red-800"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          再試行
        </button>
      </section>
    );
  }

  if (data === null) {
    return (
      <div className="space-y-4">
        <div className="h-40 animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
          <div className="h-40 animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
          <div className="h-40 animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
        </div>
      </div>
    );
  }

  const maxPeriodSec = Math.max(1, ...data.periods.map((p) => p.total_sec));

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Period Breakdown */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
            <CalendarRange className="w-4 h-4 text-blue-500" />
            <h3>Period 別学習時間（動的集計）</h3>
          </div>
          <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
            日付境界 {data.day_boundary_hour}:00 JST 基準・Period 期間変更に自動追従
          </span>
        </div>

        {data.periods.length === 0 ? (
          <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">
            Period が登録されていません。/periods 画面で期間を作成すると自動集計されます。
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {data.periods.map((period) => {
              const pct = Math.round((period.total_sec / maxPeriodSec) * 100);
              return (
                <div key={period.period_id} className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                        {period.name}
                      </span>
                      <span className="font-mono text-[11px] text-neutral-400">
                        {period.start_date} 〜 {period.end_date}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-neutral-500 dark:text-neutral-400">
                      {formatDurationHm(period.total_sec)} ({period.session_count}回 /{' '}
                      {period.active_days}日)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                    <div
                      className="h-full rounded-full bg-blue-500"
                      style={{ width: `${period.total_sec > 0 ? Math.max(3, pct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Goal & Project Breakdown */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <EntityBreakdownCard
          title="Goal 別学習時間"
          icon={<Target className="w-4 h-4 text-indigo-500" />}
          items={data.goals.map((g) => ({
            id: g.goal_id,
            label: g.title,
            total_sec: g.total_sec,
            session_count: g.session_count,
          }))}
          barClassName="bg-indigo-500"
          emptyMessage="Goal に紐付いた完了セッションがまだありません。Tasks / Projects 画面の Play ボタンや History タブから紐付けできます。"
        />

        <EntityBreakdownCard
          title="Project 別学習時間"
          icon={<FolderKanban className="w-4 h-4 text-amber-500" />}
          items={data.projects.map((p) => ({
            id: p.project_id,
            label: p.title,
            total_sec: p.total_sec,
            session_count: p.session_count,
          }))}
          barClassName="bg-amber-500"
          emptyMessage="Project に紐付いた完了セッションがまだありません。Tasks / Projects 画面の Play ボタンや History タブから紐付けできます。"
        />
      </div>
    </div>
  );
}
