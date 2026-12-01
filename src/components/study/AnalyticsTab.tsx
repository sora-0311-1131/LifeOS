'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  Cloud,
  EyeOff,
  Gauge,
  Loader2,
  MapPin,
  RefreshCw,
  TrendingDown,
} from 'lucide-react';
import type { GroupStatsItem, StudyAnalyticsResponse } from '@/lib/study/analytics-service';
import {
  buildCalendarWeeks,
  formatSpotDisplayLabel,
  getHeatLevel,
  type HeatLevel,
} from '@/lib/study/analytics-view';
import { formatDurationHm } from '@/lib/study/format';
import PlanAnalyticsSection from './PlanAnalyticsSection';

interface AnalyticsTabProps {
  refreshTick: number;
  ltMasked: boolean;
}

const PERIOD_OPTIONS = [30, 90, 365] as const;

const WEEKDAY_LABELS_MON_FIRST: Array<{ dow: number; label: string }> = [
  { dow: 1, label: '月' },
  { dow: 2, label: '火' },
  { dow: 3, label: '水' },
  { dow: 4, label: '木' },
  { dow: 5, label: '金' },
  { dow: 6, label: '土' },
  { dow: 0, label: '日' },
];

const CALENDAR_LEVEL_CLASSES: Record<HeatLevel, string> = {
  0: 'bg-neutral-100 dark:bg-neutral-800/80',
  1: 'bg-emerald-200 dark:bg-emerald-950/90',
  2: 'bg-emerald-400 dark:bg-emerald-700',
  3: 'bg-emerald-500 dark:bg-emerald-500',
  4: 'bg-emerald-600 dark:bg-emerald-400',
};

const HEATMAP_LEVEL_CLASSES: Record<HeatLevel, string> = {
  0: 'bg-neutral-100 dark:bg-neutral-800/70',
  1: 'bg-blue-200 dark:bg-blue-950/90',
  2: 'bg-blue-400 dark:bg-blue-700',
  3: 'bg-blue-500 dark:bg-blue-500',
  4: 'bg-blue-600 dark:bg-blue-400',
};

function CorrelationCardSection<T extends string>({
  title,
  icon,
  items,
  emptyMessage,
  gridClassName = 'grid-cols-2 gap-2.5 sm:gap-3',
}: {
  title: string;
  icon: React.ReactNode;
  items: Array<GroupStatsItem<T>>;
  emptyMessage: string;
  gridClassName?: string;
}) {
  const visibleItems = items.filter((item) => item.session_count > 0);

  return (
    <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
        {icon}
        <h3>{title}</h3>
      </div>

      {visibleItems.length === 0 ? (
        <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">{emptyMessage}</p>
      ) : (
        <div className={`mt-4 grid ${gridClassName}`}>
          {visibleItems.map((item) => (
            <div
              key={item.key}
              className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 p-3 sm:p-3.5"
            >
              <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                {item.label}
              </div>
              <div className="mt-1 font-mono text-base sm:text-lg font-bold tabular-nums text-neutral-900 dark:text-white">
                {formatDurationHm(item.total_sec)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                平均 {formatDurationHm(item.avg_sec)} / {item.session_count}回
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function AnalyticsTab({ refreshTick, ltMasked }: AnalyticsTabProps) {
  const [days, setDays] = useState<(typeof PERIOD_OPTIONS)[number]>(90);
  const [data, setData] = useState<StudyAnalyticsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedDays, setLoadedDays] = useState<number | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedHeatKey, setSelectedHeatKey] = useState<{
    dow: number;
    label: string;
    hour: number;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetch(`/api/study/analytics?days=${days}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401) {
          throw new Error(
            'セッションの有効期限が切れました。ページを再読み込みするか、再ログインしてください。'
          );
        }
        if (!res.ok) {
          throw new Error(`分析データの読み込みに失敗しました（HTTP ${res.status}）。`);
        }
        return (await res.json()) as StudyAnalyticsResponse;
      })
      .then((json) => {
        if (controller.signal.aborted) return;
        setData(json);
        setLoadedDays(days);
        setError(null);
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError' || controller.signal.aborted) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : '分析データの読み込みに失敗しました。'
        );
      });

    return () => controller.abort();
  }, [days, refreshTick, retryCount]);

  const calendarWeeks = useMemo(
    () => (data ? buildCalendarWeeks(data.calendar) : []),
    [data]
  );

  const heatmapLookup = useMemo(() => {
    const map = new Map<string, number>();
    let maxSec = 0;
    for (const cell of data?.weekday_hour_heatmap ?? []) {
      map.set(`${cell.weekday}:${cell.hour}`, cell.total_sec);
      if (cell.total_sec > maxSec) maxSec = cell.total_sec;
    }
    return { map, maxSec };
  }, [data]);

  const selectedDay = useMemo(() => {
    if (!selectedDate || !data) return null;
    return data.calendar.find((day) => day.date === selectedDate) ?? null;
  }, [selectedDate, data]);

  const selectedHeatCell = selectedHeatKey
    ? {
        ...selectedHeatKey,
        sec: heatmapLookup.map.get(`${selectedHeatKey.dow}:${selectedHeatKey.hour}`) ?? 0,
      }
    : null;

  const isInitialLoading = data === null && error === null;
  const isSwitchingPeriod = data !== null && loadedDays !== days && error === null;

  const handleRetry = () => {
    setError(null);
    setRetryCount((c) => c + 1);
  };

  if (error && !data) {
    return (
      <section className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 p-5 text-sm text-red-700 dark:text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span>{error}</span>
        <button
          type="button"
          onClick={handleRetry}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-neutral-900 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-900/40 transition-colors self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          再試行
        </button>
      </section>
    );
  }

  if (isInitialLoading) {
    return (
      <div className="space-y-4">
        <div className="h-16 animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-44 animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-56 animate-pulse rounded-2xl bg-neutral-200 dark:bg-neutral-800" />
      </div>
    );
  }

  if (!data) return null;

  const maxPeriodSec = Math.max(1, ...data.univ_periods.map((p) => p.total_sec));
  const maxSpotSec = Math.max(1, ...data.spots.map((s) => s.total_sec));

  return (
    <div className="space-y-4 sm:space-y-6">
      {error && (
        <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-neutral-900 border border-red-200 dark:border-red-800"
          >
            <RefreshCw className="w-3 h-3" />
            再試行
          </button>
        </div>
      )}

      {/* Period Selector & Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-4 sm:px-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2 sm:gap-3 text-sm">
          <span className="font-semibold text-neutral-900 dark:text-white inline-flex items-center gap-2">
            集計期間: 直近{days}日間
            {isSwitchingPeriod && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" aria-label="読み込み中" />
            )}
          </span>
          <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
            計 {formatDurationHm(data.total_sec)} / {data.total_sessions}セッション
          </span>
        </div>

        <div className="grid grid-cols-3 sm:flex items-center gap-1 rounded-xl bg-neutral-100 dark:bg-neutral-800 p-1">
          {PERIOD_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => {
                setError(null);
                setDays(option);
              }}
              aria-pressed={days === option}
              className={`rounded-lg px-3 py-2 sm:py-1 text-xs font-semibold transition-colors ${
                days === option
                  ? 'bg-white dark:bg-neutral-950 text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              {option}日
            </button>
          ))}
        </div>
      </div>

      {/* 1. 365-day Grass Calendar */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
            <Calendar className="w-4 h-4 text-emerald-500" />
            <h3>年間学習カレンダー（直近365日）</h3>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            <span>少</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                className={`inline-block h-3 w-3 rounded-[3px] ${CALENDAR_LEVEL_CLASSES[lvl]}`}
              />
            ))}
            <span>多</span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto pb-1">
          <div className="inline-flex gap-1">
            {calendarWeeks.map((week, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-1">
                {week.map((day, dIdx) =>
                  day ? (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelectedDate(day.date)}
                      title={`${day.date}: ${formatDurationHm(day.total_sec)} (${day.session_count}件)`}
                      aria-label={`${day.date}: ${formatDurationHm(day.total_sec)} (${day.session_count}件)`}
                      className={`h-3 w-3 rounded-[3px] transition ${CALENDAR_LEVEL_CLASSES[day.level]} ${
                        selectedDay?.date === day.date
                          ? 'ring-2 ring-neutral-900 dark:ring-neutral-100 ring-offset-1 dark:ring-offset-neutral-900'
                          : ''
                      }`}
                    />
                  ) : (
                    <div key={`pad-${wIdx}-${dIdx}`} className="h-3 w-3" />
                  )
                )}
              </div>
            ))}
          </div>
        </div>

        <p className="mt-2.5 text-xs text-neutral-500 dark:text-neutral-400">
          {selectedDay ? (
            <span className="font-mono text-neutral-700 dark:text-neutral-300">
              {selectedDay.date}: {formatDurationHm(selectedDay.total_sec)} ({selectedDay.session_count}件)
            </span>
          ) : (
            <span>セルをタップすると日別の詳細を表示します（横スクロール可）</span>
          )}
        </p>
      </section>

      {/* 2. Weekday x Hour Heatmap */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
          <Clock className="w-4 h-4 text-blue-500" />
          <h3>曜日 × 時間帯ヒートマップ (JST・実時間按分)</h3>
        </div>

        <div className="mt-4 overflow-x-auto pb-1">
          <div className="min-w-[560px] space-y-1.5">
            <div className="grid grid-cols-[28px_repeat(24,minmax(0,1fr))] gap-1 text-center font-mono text-[10px] text-neutral-400">
              <span />
              {Array.from({ length: 24 }, (_, hour) => (
                <span key={hour}>{hour % 3 === 0 ? hour : ''}</span>
              ))}
            </div>

            {WEEKDAY_LABELS_MON_FIRST.map(({ dow, label }) => (
              <div
                key={dow}
                className="grid grid-cols-[28px_repeat(24,minmax(0,1fr))] items-center gap-1"
              >
                <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  {label}
                </span>
                {Array.from({ length: 24 }, (_, hour) => {
                  const sec = heatmapLookup.map.get(`${dow}:${hour}`) ?? 0;
                  const level = getHeatLevel(sec, heatmapLookup.maxSec);
                  const isSelected =
                    selectedHeatKey?.dow === dow && selectedHeatKey?.hour === hour;
                  return (
                    <button
                      key={hour}
                      type="button"
                      onClick={() => setSelectedHeatKey({ dow, label, hour })}
                      title={`${label}曜 ${hour}:00台 — ${formatDurationHm(sec)}`}
                      aria-label={`${label}曜 ${hour}:00台 — ${formatDurationHm(sec)}`}
                      className={`h-5 rounded-[4px] transition ${HEATMAP_LEVEL_CLASSES[level]} ${
                        isSelected
                          ? 'ring-2 ring-neutral-900 dark:ring-neutral-100 ring-offset-1 dark:ring-offset-neutral-900'
                          : ''
                      }`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <p className="mt-2.5 text-xs text-neutral-500 dark:text-neutral-400">
          {selectedHeatCell ? (
            <span className="font-mono text-neutral-700 dark:text-neutral-300">
              {selectedHeatCell.label}曜 {selectedHeatCell.hour}:00台 —{' '}
              {formatDurationHm(selectedHeatCell.sec)}
            </span>
          ) : (
            <span>マスをタップすると時間帯別の累計を表示します（横スクロール可）</span>
          )}
        </p>
      </section>

      {/* 3. University Period & 4. Spot Breakdown */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
            大学時限別 (JST)
          </h3>
          <div className="mt-4 space-y-3">
            {data.univ_periods.map((item) => {
              const pct = Math.round((item.total_sec / maxPeriodSec) * 100);
              return (
                <div key={item.key} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-neutral-700 dark:text-neutral-300">
                      {item.label}
                    </span>
                    <span className="shrink-0 font-mono text-neutral-500 dark:text-neutral-400">
                      {formatDurationHm(item.total_sec)} ({item.session_count}回)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                    <div
                      className="h-full rounded-full bg-indigo-500"
                      style={{ width: `${item.total_sec > 0 ? Math.max(3, pct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
              <MapPin className="w-4 h-4 text-emerald-500" />
              <h3>スポット別集中比較</h3>
            </div>
            {ltMasked && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
                <EyeOff className="w-3 h-3" />
                LT マスク中
              </span>
            )}
          </div>

          {data.spots.length === 0 ? (
            <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">
              この期間のデータがありません。
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {data.spots.map((spot, idx) => {
                const pct = Math.round((spot.total_sec / maxSpotSec) * 100);
                const displayLabel = formatSpotDisplayLabel(spot.label, idx, ltMasked);
                return (
                  <div key={spot.key} className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                        {displayLabel}
                      </span>
                      <span className="font-mono text-neutral-500 dark:text-neutral-400">
                        計 {formatDurationHm(spot.total_sec)} / 平均 {formatDurationHm(spot.avg_sec)}{' '}
                        ({spot.session_count}回)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${Math.max(3, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 5. Weather & Pressure Correlation */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <CorrelationCardSection
          title="天気別の集中傾向"
          icon={<Cloud className="w-4 h-4 text-sky-500" />}
          items={data.weather}
          emptyMessage="天気データ付きのセッションがありません。"
        />

        <CorrelationCardSection
          title="気圧帯別の集中傾向"
          icon={<Gauge className="w-4 h-4 text-amber-500" />}
          items={data.pressure}
          emptyMessage="気圧データ付きのセッションがありません。"
        />
      </div>

      {/* 6. Pressure Change (6h / 3h delta) Correlation */}
      <CorrelationCardSection
        title="気圧変化別の集中傾向（6時間前比 / 3時間前比）"
        icon={<TrendingDown className="w-4 h-4 text-rose-500" />}
        items={data.pressure_trend}
        emptyMessage="気圧変化データ付きのセッションがありません。"
        gridClassName="grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3"
      />

      {/* 7. Plan x Actual: Period / Goal / Project Breakdown */}
      <PlanAnalyticsSection refreshTick={refreshTick} />
    </div>
  );
}
