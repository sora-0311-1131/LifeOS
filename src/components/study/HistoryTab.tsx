'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  EyeOff,
  FolderKanban,
  ListTodo,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Save,
  Target,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type { StudyCategorySummary } from '@/lib/study/dashboard-service';
import { isoToJstDatetimeLocal, jstDatetimeLocalToIso } from '@/lib/study/datetime-local';
import {
  formatDurationHm,
  formatJstDateHm,
  formatJstTimeHm,
  formatWeatherLabel,
} from '@/lib/study/format';
import { buildSessionPatchPayload } from '@/lib/study/session-edit';
import { useDashboardStore } from '@/store/useDashboardStore';
import type { StudySessionDto, StudySpotRow, UnivPeriod } from '@/types/study';

type HistoryFilter = 'all' | 'needs_review' | 'unregistered_spot';

interface HistoryTabProps {
  categories: StudyCategorySummary[];
  univPeriods: UnivPeriod[];
  ltMasked: boolean;
  refreshTick: number;
  onRefreshDashboard: () => Promise<boolean>;
}

const PAGE_LIMIT = 50;

export default function HistoryTab({
  categories,
  univPeriods,
  ltMasked,
  refreshTick,
  onRefreshDashboard,
}: HistoryTabProps) {
  const goals = useDashboardStore((s) => s.state.goals);
  const projects = useDashboardStore((s) => s.state.projects);
  const tasks = useDashboardStore((s) => s.state.tasks);

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.is_archived),
    [categories]
  );

  const periodLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of univPeriods) {
      map.set(p.key, p.label);
    }
    return map;
  }, [univPeriods]);

  const goalTitleMap = useMemo(() => new Map(goals.map((g) => [g.id, g.title])), [goals]);
  const projectTitleMap = useMemo(() => new Map(projects.map((p) => [p.id, p.title])), [projects]);
  const taskTitleMap = useMemo(() => new Map(tasks.map((t) => [t.id, t.title])), [tasks]);

  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [sessions, setSessions] = useState<StudySessionDto[]>([]);
  const [spots, setSpots] = useState<StudySpotRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Add manual session state
  const [showAddForm, setShowAddForm] = useState(false);
  const [addCategoryId, setAddCategoryId] = useState('');
  const [addSpotId, setAddSpotId] = useState('');
  const [addStartLocal, setAddStartLocal] = useState('');
  const [addEndLocal, setAddEndLocal] = useState('');
  const [addGoalId, setAddGoalId] = useState('');
  const [addProjectId, setAddProjectId] = useState('');
  const [addTaskId, setAddTaskId] = useState('');
  const [addMemo, setAddMemo] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editSpotId, setEditSpotId] = useState('');
  const [editStartLocal, setEditStartLocal] = useState('');
  const [editEndLocal, setEditEndLocal] = useState('');
  const [editGoalId, setEditGoalId] = useState('');
  const [editProjectId, setEditProjectId] = useState('');
  const [editTaskId, setEditTaskId] = useState('');
  const [editMemo, setEditMemo] = useState('');
  const [editNeedsReview, setEditNeedsReview] = useState(false);

  const inFlightRef = useRef<AbortController | null>(null);

  const buildSessionsUrl = useCallback(
    (offset: number) => {
      const params = new URLSearchParams({
        limit: String(PAGE_LIMIT),
        offset: String(offset),
      });
      if (filter === 'needs_review') params.set('needs_review', 'true');
      if (filter === 'unregistered_spot') params.set('unregistered_spot', 'true');
      if (categoryFilter) params.set('category_id', categoryFilter);
      return `/api/study/sessions?${params.toString()}`;
    },
    [filter, categoryFilter]
  );

  const loadSessions = useCallback(async () => {
    inFlightRef.current?.abort();
    const controller = new AbortController();
    inFlightRef.current = controller;

    setIsLoading(true);
    try {
      const [sessionsRes, spotsRes] = await Promise.all([
        fetch(buildSessionsUrl(0), { cache: 'no-store', signal: controller.signal }),
        fetch('/api/study/spots', { cache: 'no-store', signal: controller.signal }),
      ]);
      if (!sessionsRes.ok) {
        throw new Error(`HTTP ${sessionsRes.status}`);
      }
      const sessionsJson = (await sessionsRes.json()) as {
        sessions?: StudySessionDto[];
        has_more?: boolean;
      };
      if (controller.signal.aborted) return;
      setSessions(sessionsJson.sessions ?? []);
      setHasMore(Boolean(sessionsJson.has_more));

      if (spotsRes.ok) {
        const spotsJson = (await spotsRes.json()) as { spots?: StudySpotRow[] };
        if (!controller.signal.aborted) {
          setSpots(spotsJson.spots ?? []);
        }
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) return;
      setFeedback({ type: 'error', text: 'セッション履歴の読み込みに失敗しました。' });
    } finally {
      if (inFlightRef.current === controller) {
        inFlightRef.current = null;
        setIsLoading(false);
      }
    }
  }, [buildSessionsUrl]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSessions(), 0);
    return () => {
      window.clearTimeout(timer);
      inFlightRef.current?.abort();
      inFlightRef.current = null;
    };
  }, [loadSessions, refreshTick]);

  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    try {
      const res = await fetch(buildSessionsUrl(sessions.length), { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        sessions?: StudySessionDto[];
        has_more?: boolean;
      };
      const next = json.sessions ?? [];
      setSessions((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const merged = [...prev];
        for (const item of next) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setHasMore(Boolean(json.has_more));
    } catch {
      setFeedback({ type: 'error', text: '追加読み込みに失敗しました。' });
    } finally {
      setIsLoadingMore(false);
    }
  };

  const refreshAfterMutation = useCallback(async () => {
    const dashboardUpdated = await onRefreshDashboard();
    if (!dashboardUpdated) {
      await loadSessions();
    }
  }, [onRefreshDashboard, loadSessions]);

  const visibleSessions = sessions;

  const handleAddProjectChange = (nextProjectId: string) => {
    setAddProjectId(nextProjectId);
    if (nextProjectId) {
      const proj = projects.find((p) => p.id === nextProjectId);
      if (proj?.goalId) setAddGoalId(proj.goalId);
      if (addTaskId) {
        const task = tasks.find((t) => t.id === addTaskId);
        if (task && task.projectId !== nextProjectId) setAddTaskId('');
      }
    }
  };

  const handleAddTaskChange = (nextTaskId: string) => {
    setAddTaskId(nextTaskId);
    if (nextTaskId) {
      const task = tasks.find((t) => t.id === nextTaskId);
      if (task?.projectId) setAddProjectId(task.projectId);
      if (task?.goalId) setAddGoalId(task.goalId);
    }
  };

  const handleEditProjectChange = (nextProjectId: string) => {
    setEditProjectId(nextProjectId);
    if (nextProjectId) {
      const proj = projects.find((p) => p.id === nextProjectId);
      if (proj?.goalId) setEditGoalId(proj.goalId);
      if (editTaskId) {
        const task = tasks.find((t) => t.id === editTaskId);
        if (task && task.projectId !== nextProjectId) setEditTaskId('');
      }
    }
  };

  const handleEditTaskChange = (nextTaskId: string) => {
    setEditTaskId(nextTaskId);
    if (nextTaskId) {
      const task = tasks.find((t) => t.id === nextTaskId);
      if (task?.projectId) setEditProjectId(task.projectId);
      if (task?.goalId) setEditGoalId(task.goalId);
    }
  };

  const handleAddSession = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const startedIso = jstDatetimeLocalToIso(addStartLocal);
    const endedIso = jstDatetimeLocalToIso(addEndLocal);
    if (!startedIso || !endedIso) {
      setFeedback({ type: 'error', text: '開始・終了時刻を正しく入力してください。' });
      return;
    }

    const effectiveCatId = addCategoryId || activeCategories[0]?.id;
    if (!effectiveCatId) {
      setFeedback({ type: 'error', text: 'カテゴリを選択してください。' });
      return;
    }

    setIsAdding(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/study/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category_id: effectiveCatId,
          spot_id: addSpotId || null,
          goal_id: addGoalId || null,
          project_id: addProjectId || null,
          task_id: addTaskId || null,
          started_at: startedIso,
          ended_at: endedIso,
          memo: addMemo.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error ?? '手動セッションの追加に失敗しました。' });
        return;
      }

      setShowAddForm(false);
      setAddStartLocal('');
      setAddEndLocal('');
      setAddGoalId('');
      setAddProjectId('');
      setAddTaskId('');
      setAddMemo('');
      setFeedback({ type: 'ok', text: '手動セッションを追加しました。' });
      await refreshAfterMutation();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setIsAdding(false);
    }
  };

  const startEditing = (s: StudySessionDto) => {
    setEditingId(s.id);
    setConfirmDeleteId(null);
    setEditCategoryId(s.category_id);
    setEditSpotId(s.spot_id ?? '');
    setEditStartLocal(isoToJstDatetimeLocal(s.started_at));
    setEditEndLocal(isoToJstDatetimeLocal(s.ended_at));
    setEditGoalId(s.goal_id ?? '');
    setEditProjectId(s.project_id ?? '');
    setEditTaskId(s.task_id ?? '');
    setEditMemo(s.memo ?? '');
    setEditNeedsReview(s.needs_review);
  };

  const handleSaveEdit = async (session: StudySessionDto) => {
    const patchRes = buildSessionPatchPayload(
      session,
      {
        category_id: editCategoryId,
        spot_id: editSpotId,
        start_local: editStartLocal,
        end_local: editEndLocal,
        goal_id: editGoalId,
        project_id: editProjectId,
        task_id: editTaskId,
        memo: editMemo,
        needs_review: editNeedsReview,
      },
      { ltMasked }
    );

    if (!patchRes.ok) {
      setFeedback({ type: 'error', text: patchRes.error });
      return;
    }

    if (Object.keys(patchRes.payload).length === 0) {
      setEditingId(null);
      return;
    }

    setBusyId(session.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/study/sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patchRes.payload),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error ?? 'セッションの更新に失敗しました。' });
        return;
      }

      setEditingId(null);
      setFeedback({ type: 'ok', text: 'セッションを更新しました。' });
      await refreshAfterMutation();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveReview = async (id: string) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/study/sessions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ needs_review: false }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error ?? '更新に失敗しました。' });
        return;
      }
      setFeedback({ type: 'ok', text: '要確認フラグを解除しました。' });
      await refreshAfterMutation();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/study/sessions/${id}`, { method: 'DELETE' });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.error ?? '削除に失敗しました。' });
        return;
      }
      setConfirmDeleteId(null);
      setFeedback({ type: 'ok', text: 'セッションを削除しました。' });
      await refreshAfterMutation();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusyId(null);
    }
  };

  const addTasksForProject = useMemo(() => {
    if (!addProjectId) return tasks;
    return tasks.filter((t) => t.projectId === addProjectId);
  }, [tasks, addProjectId]);

  const editTasksForProject = useMemo(() => {
    if (!editProjectId) return tasks;
    return tasks.filter((t) => t.projectId === editProjectId);
  }, [tasks, editProjectId]);

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300'
              : 'border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-1">
            {(
              [
                { key: 'all', label: 'すべて' },
                { key: 'needs_review', label: '要確認' },
                { key: 'unregistered_spot', label: '未登録スポット' },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilter(item.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  filter === item.key
                    ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="カテゴリ絞り込み"
            className="px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-medium text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="">すべてのカテゴリ</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
                {cat.is_archived ? '（アーカイブ）' : ''}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
        >
          <Plus className="w-4 h-4" />
          手動セッションを追加
        </button>
      </div>

      {/* Add Manual Session Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSession}
          className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
              手動セッションを追加
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="space-y-1 text-xs font-medium text-neutral-500">
              <span>カテゴリ *</span>
              <select
                value={addCategoryId || activeCategories[0]?.id || ''}
                onChange={(e) => setAddCategoryId(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
              >
                {activeCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium text-neutral-500">
              <span>スポット（任意）</span>
              <select
                value={addSpotId}
                onChange={(e) => setAddSpotId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
              >
                <option value="">Other（未選択）</option>
                {spots.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium text-neutral-500">
              <span>開始時刻 (JST) *</span>
              <input
                type="datetime-local"
                value={addStartLocal}
                onChange={(e) => setAddStartLocal(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
              />
            </label>

            <label className="space-y-1 text-xs font-medium text-neutral-500">
              <span>終了時刻 (JST) *</span>
              <input
                type="datetime-local"
                value={addEndLocal}
                onChange={(e) => setAddEndLocal(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={addGoalId}
              onChange={(e) => setAddGoalId(e.target.value)}
              aria-label="Goal 紐付け"
              className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
            >
              <option value="">Goal 紐付けなし</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </select>

            <select
              value={addProjectId}
              onChange={(e) => handleAddProjectChange(e.target.value)}
              aria-label="Project 紐付け"
              className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
            >
              <option value="">Project 紐付けなし</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>

            <select
              value={addTaskId}
              onChange={(e) => handleAddTaskChange(e.target.value)}
              aria-label="Task 紐付け"
              className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
            >
              <option value="">Task 紐付けなし</option>
              {addTasksForProject.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={addMemo}
              onChange={(e) => setAddMemo(e.target.value)}
              maxLength={200}
              placeholder="メモ（任意）"
              className="flex-1 px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white placeholder-neutral-400"
            />
            <button
              type="submit"
              disabled={isAdding}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {isAdding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              追加する
            </button>
          </div>
        </form>
      )}

      {/* Sessions List */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="py-16 flex justify-center text-neutral-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : visibleSessions.length === 0 ? (
          <p className="p-8 text-center text-sm text-neutral-500">
            該当するセッション履歴はありません。
          </p>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {visibleSessions.map((session) => {
              const isEditing = editingId === session.id;
              const isBusy = busyId === session.id;
              const linkedGoalTitle = session.goal_id ? goalTitleMap.get(session.goal_id) : null;
              const linkedProjectTitle = session.project_id
                ? projectTitleMap.get(session.project_id)
                : null;
              const linkedTaskTitle = session.task_id ? taskTitleMap.get(session.task_id) : null;
              const periodLabel = session.univ_period
                ? periodLabelMap.get(session.univ_period) ?? session.univ_period
                : null;

              if (isEditing) {
                return (
                  <div key={session.id} className="p-5 bg-neutral-50/70 dark:bg-neutral-950/60 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <label className="space-y-1 text-xs font-medium text-neutral-500">
                        <span>カテゴリ</span>
                        <select
                          value={editCategoryId}
                          onChange={(e) => setEditCategoryId(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                        >
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                              {cat.is_archived ? '（アーカイブ）' : ''}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs font-medium text-neutral-500">
                        <span>スポット</span>
                        <select
                          value={editSpotId}
                          onChange={(e) => setEditSpotId(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                        >
                          <option value="">Other（未設定）</option>
                          {spots.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs font-medium text-neutral-500">
                        <span>開始時刻 (JST)</span>
                        <input
                          type="datetime-local"
                          value={editStartLocal}
                          onChange={(e) => setEditStartLocal(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                        />
                      </label>

                      <label className="space-y-1 text-xs font-medium text-neutral-500">
                        <span>終了時刻 (JST / 空で計測中)</span>
                        <input
                          type="datetime-local"
                          value={editEndLocal}
                          onChange={(e) => setEditEndLocal(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                        />
                      </label>
                    </div>

                    {/* Layer 2 Retroactive Plan x Actual Binding */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <select
                        value={editGoalId}
                        onChange={(e) => setEditGoalId(e.target.value)}
                        aria-label="事後紐付け Goal"
                        className="px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                      >
                        <option value="">Goal 紐付けなし</option>
                        {goals.map((g) => (
                          <option key={g.id} value={g.id}>
                            Goal: {g.title}
                          </option>
                        ))}
                      </select>

                      <select
                        value={editProjectId}
                        onChange={(e) => handleEditProjectChange(e.target.value)}
                        aria-label="事後紐付け Project"
                        className="px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                      >
                        <option value="">Project 紐付けなし</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            Project: {p.title}
                          </option>
                        ))}
                      </select>

                      <select
                        value={editTaskId}
                        onChange={(e) => handleEditTaskChange(e.target.value)}
                        aria-label="事後紐付け Task"
                        className="px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                      >
                        <option value="">Task 紐付けなし</option>
                        {editTasksForProject.map((t) => (
                          <option key={t.id} value={t.id}>
                            Task: {t.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-1 flex-col sm:flex-row sm:items-center gap-3">
                        {ltMasked ? (
                          <div className="flex-1 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                            <EyeOff className="w-3.5 h-3.5 shrink-0" />
                            LT マスク中のためメモは非表示・編集不可（そのまま維持されます）
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={editMemo}
                            onChange={(e) => setEditMemo(e.target.value)}
                            maxLength={200}
                            placeholder="メモ"
                            className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                          />
                        )}
                        <label className="inline-flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300 select-none">
                          <input
                            type="checkbox"
                            checked={editNeedsReview}
                            onChange={(e) => setEditNeedsReview(e.target.checked)}
                            className="rounded border-neutral-300"
                          />
                          要確認フラグ
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveEdit(session)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          保存
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setEditingId(null)}
                          className="px-3 py-2 rounded-xl text-xs font-medium text-neutral-500 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 transition-colors"
                        >
                          キャンセル
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={session.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30 transition-colors"
                >
                  <div className="space-y-2 min-w-0 flex-1">
                    {/* Top Row: Category + Duration + Badges */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: session.category_color }}
                      />
                      <span className="font-bold text-sm text-neutral-900 dark:text-white">
                        {session.category_name}
                      </span>
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200">
                        {session.ended_at === null
                          ? '計測中'
                          : formatDurationHm(session.duration_sec ?? 0)}
                      </span>
                      {periodLabel && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400">
                          {periodLabel}
                        </span>
                      )}
                      {session.needs_review && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300">
                          <AlertCircle className="w-3 h-3" />
                          要確認
                        </span>
                      )}
                    </div>

                    {/* Metadata Row: Time + Location + Weather */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
                      <span className="font-mono">
                        {formatJstDateHm(session.started_at)}
                        {session.ended_at ? ` – ${formatJstTimeHm(session.ended_at)}` : ' – 進行中'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {session.location_label}
                      </span>
                      {(session.weather_code !== null || session.temperature_c !== null) && (
                        <span className="inline-flex items-center gap-1">
                          <Cloud className="w-3.5 h-3.5" />
                          {formatWeatherLabel(session.weather_code)}
                          {session.temperature_c !== null && ` ${Math.round(session.temperature_c)}°C`}
                        </span>
                      )}
                    </div>

                    {/* Plan x Actual Binding Badges */}
                    {(linkedGoalTitle || linkedProjectTitle || linkedTaskTitle) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {linkedGoalTitle && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 text-[11px] font-medium">
                            <Target className="w-3 h-3" />
                            {linkedGoalTitle}
                          </span>
                        )}
                        {linkedProjectTitle && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 text-[11px] font-medium">
                            <FolderKanban className="w-3 h-3" />
                            {linkedProjectTitle}
                          </span>
                        )}
                        {linkedTaskTitle && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 text-[11px] font-medium">
                            <ListTodo className="w-3 h-3" />
                            {linkedTaskTitle}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Private Context (Masked when LT Mask is ON) */}
                    {ltMasked ? (
                      (session.memo ||
                        session.wifi_ssid ||
                        (session.latitude !== null && session.longitude !== null)) && (
                        <div className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                          <EyeOff className="w-3 h-3" />
                          メモ・Wi-Fi・座標は LT マスク中
                        </div>
                      )
                    ) : (
                      <div className="space-y-1">
                        {session.memo && (
                          <p className="text-xs text-neutral-700 dark:text-neutral-300">
                            {session.memo}
                          </p>
                        )}
                        {(session.wifi_ssid ||
                          (session.latitude !== null && session.longitude !== null)) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-400 font-mono">
                            {session.wifi_ssid && (
                              <span className="inline-flex items-center gap-1">
                                <Wifi className="w-3 h-3" />
                                {session.wifi_ssid}
                              </span>
                            )}
                            {session.latitude !== null && session.longitude !== null && (
                              <span>
                                {session.latitude.toFixed(4)}, {session.longitude.toFixed(4)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 self-start shrink-0">
                    {session.needs_review && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleResolveReview(session.id)}
                        title="要確認フラグを解除"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        確認済み
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => startEditing(session)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                      title="編集・Project / Task 紐付け"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      編集
                    </button>

                    {confirmDeleteId === session.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(session.id)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-500 text-white transition-colors"
                        >
                          削除する
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 rounded-lg text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          中止
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(session.id)}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                        aria-label="Delete session"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {hasMore && !isLoading && (
          <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 flex justify-center">
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => void handleLoadMore()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors disabled:opacity-60"
            >
              {isLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              さらに読み込む
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
