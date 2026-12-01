'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, RefreshCw, SlidersHorizontal, Tag } from 'lucide-react';
import type { StudySettingsDraft } from '@/lib/study/manage-payloads';
import type {
  StudyCategoryRow,
  StudySessionDto,
  StudySpotRow,
  UnregisteredWifiSsidItem,
} from '@/types/study';
import CategoriesManager from './manage/CategoriesManager';
import SpotsManager from './manage/SpotsManager';
import StudySettingsForm from './manage/StudySettingsForm';
import { apiErrorMessage, readJsonObject } from './manage/manage-api';

interface ManageTabProps {
  settings: StudySettingsDraft;
  ltMasked: boolean;
  refreshTick: number;
  onRefreshDashboard: () => Promise<boolean>;
}

type ManageSubTab = 'categories' | 'spots' | 'settings';

export default function ManageTab({
  settings,
  ltMasked,
  refreshTick,
  onRefreshDashboard,
}: ManageTabProps) {
  const [subTab, setSubTab] = useState<ManageSubTab>('categories');
  const [categories, setCategories] = useState<StudyCategoryRow[]>([]);
  const [spots, setSpots] = useState<StudySpotRow[]>([]);
  const [unregisteredWifiSsids, setUnregisteredWifiSsids] = useState<UnregisteredWifiSsidItem[]>(
    []
  );
  const [unregisteredSessions, setUnregisteredSessions] = useState<StudySessionDto[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const inFlightRef = useRef<AbortController | null>(null);

  const fetchManageData = useCallback(async () => {
    inFlightRef.current?.abort();
    const controller = new AbortController();
    inFlightRef.current = controller;

    try {
      const [catRes, spotRes, sessRes] = await Promise.all([
        fetch('/api/study/categories', { cache: 'no-store', signal: controller.signal }),
        fetch('/api/study/spots', { cache: 'no-store', signal: controller.signal }),
        fetch('/api/study/sessions?unregistered_spot=true&limit=100', {
          cache: 'no-store',
          signal: controller.signal,
        }),
      ]);

      if (!catRes.ok) {
        const json = await readJsonObject(catRes);
        throw new Error(apiErrorMessage(catRes, json, 'カテゴリの読み込みに失敗しました'));
      }
      if (!spotRes.ok) {
        const json = await readJsonObject(spotRes);
        throw new Error(apiErrorMessage(spotRes, json, 'スポットの読み込みに失敗しました'));
      }
      if (!sessRes.ok) {
        const json = await readJsonObject(sessRes);
        throw new Error(
          apiErrorMessage(sessRes, json, '未登録スポットセッションの読み込みに失敗しました')
        );
      }

      const [catJson, spotJson, sessJson] = await Promise.all([
        catRes.json() as Promise<{ categories: StudyCategoryRow[] }>,
        spotRes.json() as Promise<{
          spots: StudySpotRow[];
          unregistered_wifi_ssids: UnregisteredWifiSsidItem[];
        }>,
        sessRes.json() as Promise<{ sessions: StudySessionDto[] }>,
      ]);

      if (controller.signal.aborted) return;

      setCategories(catJson.categories ?? []);
      setSpots(spotJson.spots ?? []);
      setUnregisteredWifiSsids(spotJson.unregistered_wifi_ssids ?? []);
      setUnregisteredSessions(sessJson.sessions ?? []);
      setLoaded(true);
      setError(null);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) return;
      setError(
        err instanceof Error && err.message ? err.message : '管理データの読み込みに失敗しました。'
      );
    } finally {
      if (inFlightRef.current === controller) {
        inFlightRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchManageData(), 0);
    return () => {
      window.clearTimeout(timer);
      inFlightRef.current?.abort();
      inFlightRef.current = null;
    };
  }, [fetchManageData, refreshTick, retryCount]);

  const handleMutated = useCallback(async () => {
    const ok = await onRefreshDashboard();
    if (!ok) {
      await fetchManageData();
    }
  }, [onRefreshDashboard, fetchManageData]);

  const isInitialLoading = !loaded && error === null;

  return (
    <div className="space-y-6">
      {/* Sub-tab navigation */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-2 shadow-sm">
        <button
          type="button"
          onClick={() => setSubTab('categories')}
          aria-pressed={subTab === 'categories'}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
            subTab === 'categories'
              ? 'bg-blue-600 text-white'
              : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
        >
          <Tag className="w-3.5 h-3.5" />
          カテゴリ ({categories.length})
        </button>

        <button
          type="button"
          onClick={() => setSubTab('spots')}
          aria-pressed={subTab === 'spots'}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
            subTab === 'spots'
              ? 'bg-blue-600 text-white'
              : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          スポット ({spots.length})
        </button>

        <button
          type="button"
          onClick={() => setSubTab('settings')}
          aria-pressed={subTab === 'settings'}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
            subTab === 'settings'
              ? 'bg-blue-600 text-white'
              : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Study 設定
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setRetryCount((c) => c + 1);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-neutral-900 border border-red-200 dark:border-red-800"
          >
            <RefreshCw className="w-3 h-3" />
            再試行
          </button>
        </div>
      )}

      {isInitialLoading && subTab !== 'settings' ? (
        <div className="py-16 flex justify-center text-neutral-400">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : subTab === 'categories' ? (
        <CategoriesManager categories={categories} onMutated={handleMutated} />
      ) : subTab === 'spots' ? (
        <SpotsManager
          spots={spots}
          unregisteredSessions={unregisteredSessions}
          unregisteredWifiSsids={unregisteredWifiSsids}
          ltMasked={ltMasked}
          onMutated={handleMutated}
        />
      ) : (
        <StudySettingsForm
          key={JSON.stringify(settings)}
          settings={settings}
          onMutated={handleMutated}
        />
      )}
    </div>
  );
}
