'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Loader2, Play, Square, X } from 'lucide-react';
import type { StudyCategorySummary } from '@/lib/study/dashboard-service';
import { type StudyTimerTarget, useStudyTimerStore } from '@/store/useStudyTimerStore';
import type { StudySessionDto } from '@/types/study';

const LAST_CATEGORY_STORAGE_KEY = 'lifeos_study_last_category_id';

function readStoredCategoryId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(LAST_CATEGORY_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveStoredCategoryId(categoryId: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_CATEGORY_STORAGE_KEY, categoryId);
  } catch {
    // Ignore storage errors
  }
}

function StudyTimerStarterModalContent({
  target,
  categories,
  activeSession,
  isLoaded,
  onClose,
  onStart,
}: {
  target: StudyTimerTarget;
  categories: StudyCategorySummary[];
  activeSession: StudySessionDto | null;
  isLoaded: boolean;
  onClose: () => void;
  onStart: (
    categoryId: string,
    options?: { stopActiveFirst?: boolean }
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const activeCategories = useMemo(
    () => categories.filter((c) => !c.is_archived),
    [categories]
  );

  const [pickedCategoryId, setPickedCategoryId] = useState<string>(() => readStoredCategoryId());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  const effectiveCategoryId = useMemo(() => {
    if (pickedCategoryId && activeCategories.some((c) => c.id === pickedCategoryId)) {
      return pickedCategoryId;
    }
    return activeCategories[0]?.id ?? '';
  }, [pickedCategoryId, activeCategories]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveCategoryId) {
      setError('カテゴリを選択してください。');
      return;
    }

    setSubmitting(true);
    setError(null);
    saveStoredCategoryId(effectiveCategoryId);

    try {
      const result = await onStart(effectiveCategoryId, {
        stopActiveFirst: activeSession !== null,
      });
      if (!result.ok) {
        setError(result.error);
      }
    } catch {
      setError('通信エラーが発生しました。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="study-starter-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <span className="inline-block rounded-full bg-emerald-50 dark:bg-emerald-900/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              {target.entityType === 'task' ? 'Task から計測開始' : 'Project から計測開始'}
            </span>
            <h2
              id="study-starter-modal-title"
              className="text-lg font-bold text-neutral-900 dark:text-white break-words"
            >
              {target.entityTitle}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="閉じる"
            className="p-1.5 rounded-xl text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {activeSession && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              現在「<strong>{activeSession.category_name}</strong>
              」が計測中です。このまま開始すると現在の計測を自動停止してから新しく開始します。
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-3 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {!isLoaded && activeCategories.length === 0 ? (
          <div className="py-6 flex justify-center text-neutral-400">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : activeCategories.length === 0 ? (
          <div className="space-y-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 p-4 text-xs text-neutral-600 dark:text-neutral-400">
            <p>利用可能な Study カテゴリがありません。先にカテゴリを作成してください。</p>
            <Link
              href="/study"
              onClick={onClose}
              className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              /study（Manage タブ）を開く
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="study-starter-category"
                className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300"
              >
                Study カテゴリ
              </label>
              <select
                id="study-starter-category"
                value={effectiveCategoryId}
                onChange={(e) => setPickedCategoryId(e.target.value)}
                disabled={submitting}
                className="w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
              >
                {activeCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={submitting || !effectiveCategoryId}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-colors disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : activeSession ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
                {activeSession ? '今の計測を停止して開始' : '計測を開始'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function StudyTimerStarterModal() {
  const modalTarget = useStudyTimerStore((s) => s.modalTarget);
  const categories = useStudyTimerStore((s) => s.categories);
  const activeSession = useStudyTimerStore((s) => s.activeSession);
  const isLoaded = useStudyTimerStore((s) => s.isLoaded);
  const closeStartModal = useStudyTimerStore((s) => s.closeStartModal);
  const startForTarget = useStudyTimerStore((s) => s.startForTarget);

  if (!modalTarget) return null;

  return (
    <StudyTimerStarterModalContent
      key={`${modalTarget.entityType}:${modalTarget.entityId}`}
      target={modalTarget}
      categories={categories}
      activeSession={activeSession}
      isLoaded={isLoaded}
      onClose={closeStartModal}
      onStart={startForTarget}
    />
  );
}
