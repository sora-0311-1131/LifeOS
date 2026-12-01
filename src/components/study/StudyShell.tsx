'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  BarChart3,
  Clock,
  Eye,
  EyeOff,
  History,
  Loader2,
  Maximize2,
  RefreshCw,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useStudyRealtime } from '@/hooks/useStudyRealtime';
import type {
  CategoryBreakdownItem,
  StudyDashboardResponse,
} from '@/lib/study/dashboard-service';
import { formatDurationHms } from '@/lib/study/format';
import { addDaysToYmd, getLogicalDayBoundsUtc, getOverlapSeconds } from '@/lib/study/time';
import HistoryTab from './HistoryTab';
import OverviewTab from './OverviewTab';
import StudyTimerModal from './StudyTimerModal';

export type StudyTabKey = 'overview' | 'history' | 'analytics' | 'manage';

const STUDY_TABS: Array<{
  key: StudyTabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'overview', label: 'Overview', icon: Clock },
  { key: 'history', label: 'History', icon: History },
  { key: 'analytics', label: 'Analytics', icon: BarChart3 },
  { key: 'manage', label: 'Manage', icon: SlidersHorizontal },
];

const LT_MASK_STORAGE_KEY = 'lifeos_study_lt_mask';
/** Realtime events arriving within this window (e.g. an offline sync batch) share one refetch. */
const REALTIME_REFETCH_DEBOUNCE_MS = 400;
const LT_MASK_CHANGE_EVENT = 'lifeos-study-lt-mask-change';

function subscribeLtMask(callback: () => void) {
  window.addEventListener(LT_MASK_CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(LT_MASK_CHANGE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function getLtMaskSnapshot(): boolean {
  try {
    return window.sessionStorage.getItem(LT_MASK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function getLtMaskServerSnapshot(): boolean {
  return false;
}

export default function StudyShell() {
  const [activeTab, setActiveTab] = useState<StudyTabKey>('overview');
  const [dashboard, setDashboard] = useState<StudyDashboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ltMasked = useSyncExternalStore(
    subscribeLtMask,
    getLtMaskSnapshot,
    getLtMaskServerSnapshot
  );
  const [isTimerModalOpen, setIsTimerModalOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [refreshTick, setRefreshTick] = useState(0);

  const toggleLtMask = () => {
    try {
      window.sessionStorage.setItem(LT_MASK_STORAGE_KEY, ltMasked ? '0' : '1');
      window.dispatchEvent(new Event(LT_MASK_CHANGE_EVENT));
    } catch {
      // Ignore storage access errors
    }
  };

  // Only the latest dashboard request may update state: starting a new one aborts the previous,
  // so a slower, older response can never overwrite newer data (e.g. show a stopped session as running).
  const inFlightRef = useRef<AbortController | null>(null);

  const fetchDashboard = useCallback(async (): Promise<boolean> => {
    inFlightRef.current?.abort();
    const controller = new AbortController();
    inFlightRef.current = controller;

    setIsRefreshing(true);
    try {
      const res = await fetch('/api/study/dashboard', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as StudyDashboardResponse;
      if (controller.signal.aborted) return false;
      setDashboard(json);
      setRefreshTick((t) => t + 1);
      setError(null);
      return true;
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) return false;
      setError('Study データの読み込みに失敗しました。');
      return false;
    } finally {
      if (inFlightRef.current === controller) {
        inFlightRef.current = null;
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  // Initial load + refresh on browser tab visibility restore
  useEffect(() => {
    const initialLoad = window.setTimeout(() => void fetchDashboard(), 0);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchDashboard();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearTimeout(initialLoad);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      inFlightRef.current?.abort();
      inFlightRef.current = null;
    };
  }, [fetchDashboard]);

  // Authenticated Realtime subscription on public.study_sessions.
  // Bursts of events (an offline sync can apply up to 100) are coalesced into one refetch.
  const realtimeRefetchTimerRef = useRef<number | null>(null);
  const realtimeStatus = useStudyRealtime(
    useCallback(() => {
      if (realtimeRefetchTimerRef.current !== null) {
        window.clearTimeout(realtimeRefetchTimerRef.current);
      }
      realtimeRefetchTimerRef.current = window.setTimeout(() => {
        realtimeRefetchTimerRef.current = null;
        void fetchDashboard();
      }, REALTIME_REFETCH_DEBOUNCE_MS);
    }, [fetchDashboard])
  );
  useEffect(
    () => () => {
      if (realtimeRefetchTimerRef.current !== null) {
        window.clearTimeout(realtimeRefetchTimerRef.current);
      }
    },
    []
  );

  const closeTimerModal = useCallback(() => setIsTimerModalOpen(false), []);

  // 1-second ticker while a session is active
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

  const { activeTodaySec, activeWeekSec } = useMemo(() => {
    if (!dashboard?.active_session) {
      return { activeTodaySec: 0, activeWeekSec: 0 };
    }
    const startMs = new Date(dashboard.active_session.started_at).getTime();
    if (Number.isNaN(startMs) || nowMs <= startMs) {
      return { activeTodaySec: 0, activeWeekSec: 0 };
    }
    const boundary = dashboard.settings.day_boundary_hour;
    const todayBounds = getLogicalDayBoundsUtc(dashboard.today.logical_date, boundary);
    const weekStartYmd = addDaysToYmd(dashboard.today.logical_date, -6);
    const weekStartBounds = getLogicalDayBoundsUtc(weekStartYmd, boundary);

    const todayStartMs = new Date(todayBounds.startIso).getTime();
    const todayEndMs = new Date(todayBounds.endIso).getTime();
    const weekStartMs = new Date(weekStartBounds.startIso).getTime();

    return {
      activeTodaySec: getOverlapSeconds(startMs, nowMs, todayStartMs, todayEndMs),
      activeWeekSec: getOverlapSeconds(startMs, nowMs, weekStartMs, todayEndMs),
    };
  }, [dashboard, nowMs]);

  const liveTodayTotalSec = (dashboard?.today.completed_sec ?? 0) + activeTodaySec;
  const liveWeekTotalSec = (dashboard?.week.completed_sec ?? 0) + activeWeekSec;

  const mergeActiveCategory = useCallback(
    (baseItems: CategoryBreakdownItem[], extraSec: number): CategoryBreakdownItem[] => {
      const merged = baseItems.map((item) => ({ ...item }));
      if (dashboard?.active_session && extraSec > 0) {
        const existing = merged.find(
          (c) => c.category_id === dashboard.active_session!.category_id
        );
        if (existing) {
          existing.total_sec += extraSec;
        } else {
          merged.push({
            category_id: dashboard.active_session.category_id,
            name: dashboard.active_session.category_name,
            color: dashboard.active_session.category_color,
            total_sec: extraSec,
          });
        }
        merged.sort((a, b) => b.total_sec - a.total_sec);
      }
      return merged;
    },
    [dashboard]
  );

  const liveTodayCategories = useMemo(
    () => (dashboard ? mergeActiveCategory(dashboard.today.categories, activeTodaySec) : []),
    [dashboard, mergeActiveCategory, activeTodaySec]
  );

  const liveWeekCategories = useMemo(
    () => (dashboard ? mergeActiveCategory(dashboard.week.categories, activeWeekSec) : []),
    [dashboard, mergeActiveCategory, activeWeekSec]
  );

  const openTimerModal = useCallback(() => {
    setNowMs(Date.now());
    setIsTimerModalOpen(true);
  }, []);

  return (
    <main className="p-4 sm:p-8 lg:p-10">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <span
                className={`h-3 w-3 rounded-full flex-shrink-0 ${
                  dashboard?.active_session
                    ? 'bg-emerald-500 animate-pulse'
                    : 'bg-neutral-300 dark:bg-neutral-700'
                }`}
                title={dashboard?.active_session ? '計測中' : '停止中'}
              />
              <h1 className="text-3xl font-extrabold tracking-tight text-neutral-900 dark:text-white">
                Study
              </h1>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                  realtimeStatus === 'subscribed'
                    ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300'
                    : realtimeStatus === 'error'
                      ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
                }`}
                title="Supabase Realtime 同期ステータス"
              >
                {realtimeStatus === 'error' ? (
                  <WifiOff className="w-3 h-3" />
                ) : (
                  <Wifi className="w-3 h-3" />
                )}
                {realtimeStatus === 'subscribed'
                  ? 'Live'
                  : realtimeStatus === 'error'
                    ? 'Offline'
                    : 'Connecting'}
              </span>
            </div>
            <p className="text-sm text-neutral-500">
              NFC・iOS ショートカット連携と Plan × Actual 学習トラッカー
            </p>
          </div>

          {/* Right Controls: LT Mask Toggle + Timer Expand + Manual Refresh */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleLtMask}
              aria-pressed={ltMasked}
              title="登壇・画面共有時に自宅座標・Wi-Fi SSID・メモを非表示にします"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                ltMasked
                  ? 'bg-amber-50 dark:bg-amber-900/30 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                  : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800'
              }`}
            >
              {ltMasked ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              LT マスク: {ltMasked ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => {
                setNowMs(Date.now());
                setIsTimerModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors"
            >
              <Maximize2 className="w-4 h-4" />
              {dashboard?.active_session
                ? `タイマー拡大 (${formatDurationHms(activeElapsedSec)})`
                : 'タイマー拡大'}
            </button>

            <button
              type="button"
              onClick={() => void fetchDashboard()}
              disabled={isRefreshing}
              className="p-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors disabled:opacity-60"
              aria-label="Refresh study data"
              title="最新データを再取得"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        {/* 4-Tab Navigation */}
        <nav
          aria-label="Study セクション"
          className="flex items-center gap-1 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 overflow-x-auto"
        >
          {STUDY_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex-1 min-w-[110px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                  isActive
                    ? 'bg-white dark:bg-neutral-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>

        {error && (
          <div className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/50 rounded-2xl text-sm text-red-600 dark:text-red-400 font-medium">
            {error}
          </div>
        )}

        {/* Tab Body */}
        {isLoading ? (
          <div className="py-20 flex justify-center text-neutral-400">
            <Loader2 className="w-7 h-7 animate-spin" />
          </div>
        ) : activeTab === 'overview' && dashboard ? (
          <OverviewTab
            dashboard={dashboard}
            elapsedSec={activeElapsedSec}
            liveTodayTotalSec={liveTodayTotalSec}
            liveWeekTotalSec={liveWeekTotalSec}
            liveTodayCategories={liveTodayCategories}
            liveWeekCategories={liveWeekCategories}
            ltMasked={ltMasked}
            onOpenTimerModal={openTimerModal}
            onRefresh={fetchDashboard}
            onSwitchTab={setActiveTab}
          />
        ) : activeTab === 'history' && dashboard ? (
          <HistoryTab
            categories={dashboard.categories}
            univPeriods={dashboard.settings.univ_periods}
            ltMasked={ltMasked}
            refreshTick={refreshTick}
            onRefreshDashboard={fetchDashboard}
          />
        ) : (
          <section className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 shadow-sm space-y-4">
            {activeTab === 'overview' && (
              <p className="text-sm text-neutral-500">
                Study データを読み込めませんでした。右上の更新ボタンから再試行してください。
              </p>
            )}

            {activeTab === 'history' && (
              <p className="text-sm text-neutral-500">
                Study データを読み込めませんでした。右上の更新ボタンから再試行してください。
              </p>
            )}

            {activeTab === 'analytics' && (
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-neutral-900 dark:text-white">Analytics</h2>
                <p className="text-sm text-neutral-500">
                  Step 13 で草カレンダー・曜日×時間帯ヒートマップ・大学時限別・スポット別・天気/気圧差別分析を実装します。
                </p>
              </div>
            )}

            {activeTab === 'manage' && (
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-neutral-900 dark:text-white">Manage</h2>
                <p className="text-sm text-neutral-500">
                  Step 14 でカテゴリ管理・スポット管理（一括再判定含む）・Study 設定を実装します。
                </p>
              </div>
            )}
          </section>
        )}
      </div>

      <StudyTimerModal
        isOpen={isTimerModalOpen}
        onClose={closeTimerModal}
        activeSession={dashboard?.active_session ?? null}
        elapsedSec={activeElapsedSec}
        todayTotalSec={liveTodayTotalSec}
        todayGoalMin={dashboard?.today.goal_min ?? 180}
        longSessionWarning={dashboard?.long_session_warning ?? false}
        ltMasked={ltMasked}
      />
    </main>
  );
}
