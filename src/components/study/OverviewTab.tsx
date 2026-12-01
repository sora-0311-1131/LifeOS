'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Cloud,
  CloudRain,
  CloudSnow,
  Flame,
  FolderKanban,
  ListTodo,
  Loader2,
  MapPin,
  Maximize2,
  Play,
  Square,
  Sun,
  Target,
  Timer,
} from 'lucide-react';
import type {
  CategoryBreakdownItem,
  StudyDashboardResponse,
} from '@/lib/study/dashboard-service';
import {
  formatDurationHm,
  formatDurationHms,
  formatJstTimeHm,
  formatWeatherLabel,
} from '@/lib/study/format';
import { getWeatherCategory } from '@/lib/study/weather';
import { useDashboardStore } from '@/store/useDashboardStore';
import type { StudySessionDto } from '@/types/study';

interface OverviewTabProps {
  dashboard: StudyDashboardResponse;
  elapsedSec: number;
  liveTodayTotalSec: number;
  liveWeekTotalSec: number;
  liveTodayCategories: CategoryBreakdownItem[];
  liveWeekCategories: CategoryBreakdownItem[];
  ltMasked: boolean;
  onOpenTimerModal: () => void;
  onRefresh: () => Promise<boolean | void>;
  onSwitchTab: (tab: 'history' | 'manage') => void;
}

/** Parses an API response body without throwing on non-JSON error pages (e.g. a 500 HTML page). */
async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function apiErrorMessage(
  res: Response,
  json: Record<string, unknown> | null,
  fallback: string
): string {
  if (res.status === 401) {
    return 'セッションの有効期限が切れました。ページを再読み込みするか、再ログインしてください。';
  }
  return typeof json?.error === 'string' && json.error ? json.error : `${fallback}（HTTP ${res.status}）`;
}

function WeatherBadge({
  weatherCode,
  temperatureC,
}: {
  weatherCode: number | null;
  temperatureC: number | null;
}) {
  if (weatherCode === null && temperatureC === null) return null;
  const cat = getWeatherCategory(weatherCode);
  const Icon =
    cat === 'sunny' ? Sun : cat === 'rainy' ? CloudRain : cat === 'snowy' ? CloudSnow : Cloud;

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-800/80 px-3 py-1 text-xs font-medium text-neutral-700 dark:text-neutral-300">
      <Icon className="h-3.5 w-3.5" />
      <span>{formatWeatherLabel(weatherCode)}</span>
      {temperatureC !== null && <span>{Math.round(temperatureC)}°C</span>}
    </span>
  );
}

function CategoryBreakdownCard({
  title,
  emptyLabel,
  items,
}: {
  title: string;
  emptyLabel: string;
  items: CategoryBreakdownItem[];
}) {
  const totalSec = items.reduce((sum, item) => sum + item.total_sec, 0);

  return (
    <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-neutral-900 dark:text-white">{title}</h3>
        <span className="shrink-0 font-mono text-xs text-neutral-500 dark:text-neutral-400">
          合計 {formatDurationHm(totalSec)}
        </span>
      </div>

      {items.length === 0 || totalSec === 0 ? (
        <p className="mt-4 text-sm text-neutral-500 dark:text-neutral-400">{emptyLabel}</p>
      ) : (
        <>
          <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
            {items.map((item) => {
              const widthPct = (item.total_sec / totalSec) * 100;
              return (
                <div
                  key={item.category_id}
                  style={{ width: `${widthPct}%`, backgroundColor: item.color }}
                  title={`${item.name}: ${formatDurationHm(item.total_sec)}`}
                />
              );
            })}
          </div>

          <ul className="mt-4 space-y-2.5">
            {items.map((item) => {
              const pct = Math.round((item.total_sec / totalSec) * 100);
              return (
                <li
                  key={item.category_id}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate font-medium text-neutral-800 dark:text-neutral-200">
                      {item.name}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums">
                    <span className="text-neutral-900 dark:text-neutral-100">
                      {formatDurationHm(item.total_sec)}
                    </span>
                    <span className="w-9 text-right text-neutral-500 dark:text-neutral-400">
                      {pct}%
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

export default function OverviewTab({
  dashboard,
  elapsedSec,
  liveTodayTotalSec,
  liveWeekTotalSec,
  liveTodayCategories,
  liveWeekCategories,
  ltMasked,
  onOpenTimerModal,
  onRefresh,
  onSwitchTab,
}: OverviewTabProps) {
  const projects = useDashboardStore((s) => s.state.projects);
  const tasks = useDashboardStore((s) => s.state.tasks);

  const activeCategories = useMemo(
    () => dashboard.categories.filter((c) => !c.is_archived),
    [dashboard.categories]
  );

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [memo, setMemo] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const effectiveCategoryId = useMemo(() => {
    if (selectedCategoryId && activeCategories.some((c) => c.id === selectedCategoryId)) {
      return selectedCategoryId;
    }
    return activeCategories[0]?.id ?? '';
  }, [selectedCategoryId, activeCategories]);

  const openProjects = useMemo(
    () => projects.filter((p) => p.status !== 'done'),
    [projects]
  );

  const filteredTasks = useMemo(() => {
    const openTasks = tasks.filter((t) => t.status !== 'done');
    if (!selectedProjectId) return openTasks;
    return openTasks.filter((t) => t.projectId === selectedProjectId);
  }, [tasks, selectedProjectId]);

  const activeSession: StudySessionDto | null = dashboard.active_session;

  const activeLinkedProject = useMemo(() => {
    if (!activeSession?.project_id) return null;
    return projects.find((p) => p.id === activeSession.project_id) ?? null;
  }, [activeSession, projects]);

  const activeLinkedTask = useMemo(() => {
    if (!activeSession?.task_id) return null;
    return tasks.find((t) => t.id === activeSession.task_id) ?? null;
  }, [activeSession, tasks]);

  const handleProjectChange = (nextProjectId: string) => {
    setSelectedProjectId(nextProjectId);
    if (selectedTaskId) {
      const task = tasks.find((t) => t.id === selectedTaskId);
      if (nextProjectId && task && task.projectId !== nextProjectId) {
        setSelectedTaskId('');
      }
    }
  };

  const handleTaskChange = (nextTaskId: string) => {
    setSelectedTaskId(nextTaskId);
    if (nextTaskId) {
      const task = tasks.find((t) => t.id === nextTaskId);
      if (task?.projectId) {
        setSelectedProjectId(task.projectId);
      }
    }
  };

  const handleStart = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!effectiveCategoryId || isSubmitting) return;

    setActionError(null);
    setActionMessage(null);
    setIsSubmitting(true);

    try {
      const selectedTask = selectedTaskId
        ? tasks.find((t) => t.id === selectedTaskId)
        : undefined;
      const selectedProject = selectedProjectId
        ? projects.find((p) => p.id === selectedProjectId)
        : undefined;
      const resolvedGoalId = selectedTask?.goalId ?? selectedProject?.goalId ?? null;

      const res = await fetch('/api/study/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category_id: effectiveCategoryId,
          goal_id: resolvedGoalId,
          project_id: selectedProjectId || null,
          task_id: selectedTaskId || null,
          memo: memo.trim() || null,
          tag_id: 'web_manual',
        }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setActionError(apiErrorMessage(res, json, '計測の開始に失敗しました。'));
        return;
      }

      setMemo('');
      setActionMessage(`計測を開始しました：${String(json?.category_name ?? '')}`);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '計測の開始に失敗しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStop = async () => {
    if (isSubmitting) return;

    setActionError(null);
    setActionMessage(null);
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/study/stop', { method: 'POST' });
      const json = await readJson(res);
      if (!res.ok) {
        setActionError(apiErrorMessage(res, json, '計測の停止に失敗しました。'));
        return;
      }

      setActionMessage(
        `お疲れ様！${String(json?.category_name ?? '')}を${Number(json?.duration_min ?? 0)}分集中しました`
      );
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '計測の停止に失敗しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isLongSession =
    activeSession !== null &&
    (dashboard.long_session_warning ||
      elapsedSec >= dashboard.settings.long_session_warn_min * 60);

  const goalSec = Math.max(1, dashboard.today.goal_min * 60);
  const progressPct = Math.min(100, Math.round((liveTodayTotalSec / goalSec) * 100));
  const dayTypeLabel =
    dashboard.today.day_type === 'holiday'
      ? '祝日目標'
      : dashboard.today.day_type === 'weekend'
        ? '休日目標'
        : '平日目標';

  return (
    <div className="space-y-6">
      {/* Feedback Banners */}
      {actionError && (
        <div className="p-3.5 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/50 rounded-xl text-sm text-red-600 dark:text-red-400 font-medium">
          {actionError}
        </div>
      )}
      {actionMessage && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-900/50 rounded-xl text-sm text-emerald-700 dark:text-emerald-300 font-medium">
          {actionMessage}
        </div>
      )}

      {/* Timer & Manual Start/Stop Card */}
      <section className="relative overflow-hidden rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 sm:p-6 shadow-sm">
        {activeSession && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-1"
            style={{ backgroundColor: activeSession.category_color }}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {activeSession ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                LIVE FOCUS
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full bg-neutral-100 dark:bg-neutral-800 px-3 py-1 text-xs font-medium text-neutral-600 dark:text-neutral-400">
                <Timer className="h-3.5 w-3.5" />
                STANDBY
              </span>
            )}

            {activeSession && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white"
                style={{ backgroundColor: activeSession.category_color }}
              >
                {activeSession.category_name}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenTimerModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            拡大表示
          </button>
        </div>

        {/* Main Timer Display */}
        <div className="mt-5 flex flex-col items-center justify-center py-2 text-center">
          <div
            className={`font-mono text-5xl sm:text-7xl font-extrabold tracking-tight tabular-nums ${
              activeSession
                ? 'text-neutral-900 dark:text-white'
                : 'text-neutral-300 dark:text-neutral-700'
            }`}
          >
            {activeSession ? formatDurationHms(elapsedSec) : '00:00:00'}
          </div>

          {activeSession ? (
            <div className="mt-4 space-y-3 w-full flex flex-col items-center">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-800/80 px-3 py-1 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  <MapPin className="h-3.5 w-3.5" />
                  {activeSession.location_label}
                </span>
                <WeatherBadge
                  weatherCode={activeSession.weather_code}
                  temperatureC={activeSession.temperature_c}
                />
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  開始 {formatJstTimeHm(activeSession.started_at)} JST
                </span>
              </div>

              {(activeLinkedProject || activeLinkedTask) && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {activeLinkedProject && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 dark:bg-blue-900/20 px-3 py-1 text-xs font-medium text-blue-700 dark:text-blue-300">
                      <FolderKanban className="h-3.5 w-3.5" />
                      {activeLinkedProject.title}
                    </span>
                  )}
                  {activeLinkedTask && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-900/20 px-3 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                      <ListTodo className="h-3.5 w-3.5" />
                      {activeLinkedTask.title}
                    </span>
                  )}
                </div>
              )}

              {!ltMasked && activeSession.memo && (
                <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-lg">
                  {activeSession.memo}
                </p>
              )}

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => void handleStop()}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Square className="w-4 h-4 fill-current" />
                  )}
                  計測を停止
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
              NFC タグにかざすか、下からカテゴリを選んで手動で開始できます
            </p>
          )}
        </div>

        {/* Long Session Warning */}
        {isLongSession && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                計測時間が {Math.round(dashboard.settings.long_session_warn_min / 60)}
                時間を超えています。終了し忘れの場合は History タブから補正できます。
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSwitchTab('history')}
              className="font-semibold underline underline-offset-2 hover:opacity-80"
            >
              History へ →
            </button>
          </div>
        )}

        {/* Manual Start Form (shown when idle) */}
        {!activeSession && (
          <div className="mt-6 pt-5 border-t border-neutral-200 dark:border-neutral-800">
            {activeCategories.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
                <span>利用可能なカテゴリがありません。Manage タブからカテゴリを作成してください。</span>
                <button
                  type="button"
                  onClick={() => onSwitchTab('manage')}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Manage へ →
                </button>
              </div>
            ) : (
              <form onSubmit={handleStart} className="space-y-4">
                {/* Category chips */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    カテゴリを選択
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {activeCategories.map((cat) => {
                      const selected = effectiveCategoryId === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedCategoryId(cat.id)}
                          aria-pressed={selected}
                          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                            selected
                              ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-200 ring-2 ring-blue-500/20'
                              : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color }}
                          />
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Plan x Actual Binding (Project / Task) & Memo */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={selectedProjectId}
                    onChange={(e) => handleProjectChange(e.target.value)}
                    aria-label="紐付ける Project（任意）"
                    className="px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="">Project 紐付けなし（任意）</option>
                    {openProjects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.title}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedTaskId}
                    onChange={(e) => handleTaskChange(e.target.value)}
                    aria-label="紐付ける Task（任意）"
                    className="px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="">Task 紐付けなし（任意）</option>
                    {filteredTasks.map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.title}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                    maxLength={200}
                    placeholder="メモ（任意）"
                    className="px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-900 dark:text-white placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSubmitting || !effectiveCategoryId}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                    計測を開始
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>

      {/* KPI Summary Cards */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {/* Today Total & Daily Goal */}
        <div className="col-span-2 sm:col-span-1 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-neutral-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1.5">
              <Target className="h-3.5 w-3.5 text-blue-500" />
              今日の合計
            </span>
            <span>
              {dayTypeLabel} {formatDurationHm(dashboard.today.goal_min * 60)}
            </span>
          </div>

          <div className="mt-3 flex items-baseline justify-between">
            <span className="font-mono text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
              {formatDurationHm(liveTodayTotalSec)}
            </span>
            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
              {progressPct}%
            </span>
          </div>

          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
            <div
              className="h-full rounded-full bg-blue-500 transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Streak */}
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 shrink-0 text-orange-500" />
              連続達成
            </span>
            <span>{dashboard.settings.streak_min_minutes}分/日</span>
          </div>

          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
              {dashboard.streak_days}
            </span>
            <span className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
              日連続
            </span>
          </div>

          <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
            {liveTodayTotalSec >= dashboard.settings.streak_min_minutes * 60
              ? '今日の基準を達成済み'
              : `あと ${Math.max(
                  1,
                  Math.ceil((dashboard.settings.streak_min_minutes * 60 - liveTodayTotalSec) / 60)
                )}分で達成`}
          </p>
        </div>

        {/* Last 7 days */}
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-medium text-neutral-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              直近7日間
            </span>
            <span className="hidden sm:inline">1日平均</span>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-1">
            <span className="font-mono text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
              {formatDurationHm(liveWeekTotalSec)}
            </span>
            <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
              {formatDurationHm(Math.round(liveWeekTotalSec / 7))}/日
            </span>
          </div>

          <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
            論理日付ベース累計（{dashboard.today.logical_date} 時点）
          </p>
        </div>
      </section>

      {/* Category Breakdown (Today & Last 7 Days) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CategoryBreakdownCard
          title="今日の科目別内訳"
          emptyLabel="まだ今日の記録がありません。"
          items={liveTodayCategories}
        />
        <CategoryBreakdownCard
          title="直近 7 日間の科目別内訳"
          emptyLabel="直近 7 日間の記録がありません。"
          items={liveWeekCategories}
        />
      </div>
    </div>
  );
}
