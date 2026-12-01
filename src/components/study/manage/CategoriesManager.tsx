'use client';

import React, { useState } from 'react';
import { Archive, ArchiveRestore, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { isValidHexColor } from '@/lib/study/admin-validation';
import { buildCategoryPatchPayload } from '@/lib/study/manage-payloads';
import type { StudyCategoryRow } from '@/types/study';
import {
  apiErrorMessage,
  FeedbackBanner,
  type FeedbackMessage,
  readJsonObject,
} from './manage-api';

interface CategoriesManagerProps {
  categories: StudyCategoryRow[];
  onMutated: () => Promise<void>;
}

const PRESET_COLORS = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#EF4444',
  '#6B7280',
];

export default function CategoriesManager({ categories, onMutated }: CategoriesManagerProps) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#3B82F6');
  const [newSortOrder, setNewSortOrder] = useState(() =>
    String((categories[categories.length - 1]?.sort_order ?? 0) + 1)
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('#3B82F6');
  const [editSortOrder, setEditSortOrder] = useState('0');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    const trimmedOrder = newSortOrder.trim();
    const sortOrder = trimmedOrder ? Number(trimmedOrder) : Number.NaN;
    if (!name) {
      setFeedback({ type: 'error', text: 'カテゴリ名を入力してください。' });
      return;
    }
    if (!isValidHexColor(newColor)) {
      setFeedback({ type: 'error', text: 'カラーは #RRGGBB 形式で入力してください。' });
      return;
    }
    if (!Number.isInteger(sortOrder)) {
      setFeedback({ type: 'error', text: '並び順は整数で入力してください。' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/study/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, color: newColor, sort_order: sortOrder }),
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: apiErrorMessage(res, json, 'カテゴリの作成に失敗しました'),
        });
        return;
      }
      setNewName('');
      setNewSortOrder(String(sortOrder + 1));
      setFeedback({ type: 'ok', text: `カテゴリ「${name}」を追加しました。` });
      await onMutated();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusy(false);
    }
  };

  const startEditing = (cat: StudyCategoryRow) => {
    setDeletingId(null);
    setEditingId(cat.id);
    setEditName(cat.name);
    setEditColor(cat.color);
    setEditSortOrder(String(cat.sort_order));
  };

  const handleSaveEdit = async (cat: StudyCategoryRow) => {
    const name = editName.trim();
    const trimmedOrder = editSortOrder.trim();
    const sortOrder = trimmedOrder ? Number(trimmedOrder) : Number.NaN;
    if (!name) {
      setFeedback({ type: 'error', text: 'カテゴリ名を入力してください。' });
      return;
    }
    if (!isValidHexColor(editColor)) {
      setFeedback({ type: 'error', text: 'カラーは #RRGGBB 形式で入力してください。' });
      return;
    }
    if (!Number.isInteger(sortOrder)) {
      setFeedback({ type: 'error', text: '並び順は整数で入力してください。' });
      return;
    }

    const payload = buildCategoryPatchPayload(cat, {
      name,
      color: editColor,
      sort_order: sortOrder,
    });
    if (!payload) {
      setEditingId(null);
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/study/categories', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: apiErrorMessage(res, json, 'カテゴリの更新に失敗しました'),
        });
        return;
      }
      setEditingId(null);
      setFeedback({ type: 'ok', text: 'カテゴリを更新しました。' });
      await onMutated();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleArchive = async (cat: StudyCategoryRow) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/study/categories', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cat.id, is_archived: !cat.is_archived }),
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: apiErrorMessage(res, json, 'アーカイブ状態の更新に失敗しました'),
        });
        return;
      }
      setFeedback({
        type: 'ok',
        text: !cat.is_archived
          ? `「${cat.name}」をアーカイブしました（過去ログは保持されます）。`
          : `「${cat.name}」を復元しました。`,
      });
      await onMutated();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (cat: StudyCategoryRow) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/study/categories?id=${encodeURIComponent(cat.id)}`, {
        method: 'DELETE',
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        if (res.status === 409) {
          setFeedback({
            type: 'error',
            text: `「${cat.name}」は過去の学習セッションから参照されているため削除できません。代わりに「アーカイブ」をご利用ください。`,
          });
        } else {
          setFeedback({
            type: 'error',
            text: apiErrorMessage(res, json, 'カテゴリの削除に失敗しました'),
          });
        }
        setDeletingId(null);
        return;
      }
      setDeletingId(null);
      setFeedback({ type: 'ok', text: `「${cat.name}」を削除しました。` });
      await onMutated();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <FeedbackBanner feedback={feedback} />

      {/* Create form */}
      <form
        onSubmit={handleCreate}
        className="space-y-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm"
      >
        <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
          新しいカテゴリを追加
        </h3>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400 sm:col-span-2">
            <span>カテゴリ名</span>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="例: 競プロ (AtCoder)"
              className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>カラー</span>
            <div className="flex h-10 sm:h-9 items-center gap-2">
              <input
                type="color"
                value={isValidHexColor(newColor) ? newColor : '#3B82F6'}
                onChange={(e) => setNewColor(e.target.value)}
                aria-label="カテゴリカラーピッカー"
                className="h-10 sm:h-9 w-12 cursor-pointer rounded-lg border border-neutral-200 dark:border-neutral-700 bg-transparent p-0.5"
              />
              <input
                type="text"
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                pattern="^#[0-9A-Fa-f]{6}$"
                aria-label="カテゴリカラーコード"
                className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2 font-mono text-xs text-neutral-900 dark:text-neutral-100"
              />
            </div>
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>並び順</span>
            <input
              type="number"
              step={1}
              value={newSortOrder}
              onChange={(e) => setNewSortOrder(e.target.value)}
              className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-1.5">
            {PRESET_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setNewColor(hex)}
                aria-label={`カラー ${hex}`}
                className={`h-6 w-6 sm:h-5 sm:w-5 rounded-full border transition ${
                  newColor.toLowerCase() === hex.toLowerCase()
                    ? 'scale-110 border-neutral-900 dark:border-white ring-2 ring-neutral-400'
                    : 'border-transparent'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={busy || !newName.trim()}
            className="inline-flex h-10 sm:h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 text-xs font-semibold text-white transition disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            追加する
          </button>
        </div>
      </form>

      {/* Categories list */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
        <div className="border-b border-neutral-200 dark:border-neutral-800 px-5 py-3.5 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
            カテゴリ一覧 ({categories.length})
          </h3>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            過去ログがあるカテゴリは削除の代わりにアーカイブを使用します
          </span>
        </div>

        {categories.length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            カテゴリがまだ登録されていません。上のフォームから追加してください。
          </div>
        ) : (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {categories.map((cat) => {
              const isEditing = editingId === cat.id;
              const isDeleting = deletingId === cat.id;
              return (
                <li key={cat.id} className="p-4">
                  {isEditing ? (
                    <div className="grid gap-3 sm:grid-cols-4">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        aria-label="カテゴリ名編集"
                        className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm sm:col-span-2"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={isValidHexColor(editColor) ? editColor : '#3B82F6'}
                          onChange={(e) => setEditColor(e.target.value)}
                          aria-label="カラーピッカー編集"
                          className="h-10 sm:h-9 w-12 cursor-pointer rounded-lg border border-neutral-200 dark:border-neutral-700 bg-transparent p-0.5"
                        />
                        <input
                          type="text"
                          value={editColor}
                          onChange={(e) => setEditColor(e.target.value)}
                          aria-label="カラーコード編集"
                          className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2 font-mono text-xs"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step={1}
                          value={editSortOrder}
                          onChange={(e) => setEditSortOrder(e.target.value)}
                          aria-label="並び順編集"
                          className="h-10 sm:h-9 w-24 sm:w-20 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="キャンセル"
                          className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-700"
                        >
                          <X className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveEdit(cat)}
                          aria-label="保存"
                          className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                          <Save className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2.5 sm:gap-3">
                        <span
                          className="h-4 w-4 shrink-0 rounded-full"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span
                          className={`text-sm font-semibold ${
                            cat.is_archived
                              ? 'text-neutral-400 line-through'
                              : 'text-neutral-900 dark:text-white'
                          }`}
                        >
                          {cat.name}
                        </span>
                        <span className="rounded-md bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                          order: {cat.sort_order}
                        </span>
                        {cat.is_archived && (
                          <span className="rounded-full bg-neutral-200 dark:bg-neutral-800 px-2 py-0.5 text-[11px] text-neutral-600 dark:text-neutral-400">
                            アーカイブ済み
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditing(cat)}
                          aria-label="編集"
                          className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 transition hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleArchive(cat)}
                          title={cat.is_archived ? 'アーカイブ解除' : 'アーカイブ'}
                          className="inline-flex h-9 sm:h-8 items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 px-2.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 transition hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50"
                        >
                          {cat.is_archived ? (
                            <>
                              <ArchiveRestore className="h-3.5 w-3.5" />
                              復元
                            </>
                          ) : (
                            <>
                              <Archive className="h-3.5 w-3.5" />
                              アーカイブ
                            </>
                          )}
                        </button>
                        {isDeleting ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDelete(cat)}
                              className="inline-flex h-9 sm:h-8 items-center rounded-xl bg-red-600 hover:bg-red-500 px-2.5 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              削除確定
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setDeletingId(null)}
                              className="inline-flex h-9 sm:h-8 items-center rounded-xl border border-neutral-200 dark:border-neutral-700 px-2.5 text-xs font-medium text-neutral-600 dark:text-neutral-300"
                            >
                              戻る
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setEditingId(null);
                              setDeletingId(cat.id);
                            }}
                            aria-label="削除"
                            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 transition hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
