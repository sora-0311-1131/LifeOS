import { create } from 'zustand';
import { apiErrorMessage, readJsonObject } from '@/components/study/manage/manage-api';
import type { StudyCategorySummary } from '@/lib/study/dashboard-service';
import type { EntityStudyTotal, StudyEntityTotalsResponse } from '@/lib/study/entity-totals-service';
import type { StudySessionDto } from '@/types/study';

export interface StudyTimerTarget {
  entityType: 'task' | 'project';
  entityId: string;
  entityTitle: string;
  goalId: string | null;
  projectId: string | null;
  taskId: string | null;
}

interface StudyTimerStoreState {
  byTask: Record<string, EntityStudyTotal>;
  byProject: Record<string, EntityStudyTotal>;
  byGoal: Record<string, EntityStudyTotal>;
  activeSession: StudySessionDto | null;
  categories: StudyCategorySummary[];
  isLoaded: boolean;
  modalTarget: StudyTimerTarget | null;
  fetchTotals: () => Promise<boolean>;
  openStartModal: (target: StudyTimerTarget) => void;
  closeStartModal: () => void;
  startForTarget: (
    categoryId: string,
    options?: { stopActiveFirst?: boolean }
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  stopActiveSession: () => Promise<{ ok: true } | { ok: false; error: string }>;
}

let inFlightController: AbortController | null = null;

export const useStudyTimerStore = create<StudyTimerStoreState>((set, get) => ({
  byTask: {},
  byProject: {},
  byGoal: {},
  activeSession: null,
  categories: [],
  isLoaded: false,
  modalTarget: null,

  fetchTotals: async () => {
    inFlightController?.abort();
    const controller = new AbortController();
    inFlightController = controller;

    try {
      const res = await fetch('/api/study/entity-totals', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        return false;
      }
      const data = (await res.json()) as StudyEntityTotalsResponse;
      if (controller.signal.aborted) return false;

      set({
        byTask: data.by_task ?? {},
        byProject: data.by_project ?? {},
        byGoal: data.by_goal ?? {},
        activeSession: data.active_session ?? null,
        categories: data.categories ?? [],
        isLoaded: true,
      });
      return true;
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) {
        return false;
      }
      return false;
    } finally {
      if (inFlightController === controller) {
        inFlightController = null;
      }
    }
  },

  openStartModal: (target) => {
    set({ modalTarget: target });
  },

  closeStartModal: () => {
    set({ modalTarget: null });
  },

  startForTarget: async (categoryId, options) => {
    const target = get().modalTarget;
    if (!target) {
      return { ok: false, error: '開始対象が選択されていません。' };
    }

    if (options?.stopActiveFirst) {
      const stopRes = await fetch('/api/study/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!stopRes.ok && stopRes.status !== 404) {
        const stopJson = await readJsonObject(stopRes);
        void get().fetchTotals();
        return {
          ok: false,
          error: apiErrorMessage(stopRes, stopJson, '現在の計測を停止できませんでした'),
        };
      }
    }

    const startRes = await fetch('/api/study/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category_id: categoryId,
        goal_id: target.goalId,
        project_id: target.projectId,
        task_id: target.taskId,
      }),
    });
    const startJson = await readJsonObject(startRes);
    if (!startRes.ok) {
      if (startRes.status === 409) {
        void get().fetchTotals();
      }
      return {
        ok: false,
        error: apiErrorMessage(startRes, startJson, '計測の開始に失敗しました'),
      };
    }

    set({ modalTarget: null });
    await get().fetchTotals();
    return { ok: true };
  },

  stopActiveSession: async () => {
    const res = await fetch('/api/study/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const json = await readJsonObject(res);
    if (!res.ok) {
      void get().fetchTotals();
      return {
        ok: false,
        error: apiErrorMessage(res, json, '計測の停止に失敗しました'),
      };
    }
    await get().fetchTotals();
    return { ok: true };
  },
}));
