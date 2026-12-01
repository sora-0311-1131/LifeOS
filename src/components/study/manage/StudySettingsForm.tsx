'use client';

import React, { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { buildSettingsPatchPayload, type StudySettingsDraft } from '@/lib/study/manage-payloads';
import type { UnivPeriod } from '@/types/study';
import {
  apiErrorMessage,
  FeedbackBanner,
  type FeedbackMessage,
  readJsonObject,
} from './manage-api';

interface StudySettingsFormProps {
  settings: StudySettingsDraft;
  onMutated: () => Promise<void>;
}

const HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

interface EditablePeriod extends UnivPeriod {
  lockedKey: boolean;
}

function parseIntInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : null;
}

export default function StudySettingsForm({ settings, onMutated }: StudySettingsFormProps) {
  const [dayBoundaryHour, setDayBoundaryHour] = useState(() => String(settings.day_boundary_hour));
  const [streakMinMinutes, setStreakMinMinutes] = useState(() =>
    String(settings.streak_min_minutes)
  );
  const [goalWeekdayMin, setGoalWeekdayMin] = useState(() =>
    String(settings.daily_goal_weekday_min)
  );
  const [goalWeekendMin, setGoalWeekendMin] = useState(() =>
    String(settings.daily_goal_weekend_min)
  );
  const [longWarnMin, setLongWarnMin] = useState(() => String(settings.long_session_warn_min));
  const [periods, setPeriods] = useState<EditablePeriod[]>(() =>
    settings.univ_periods.map((p) => ({ ...p, lockedKey: true }))
  );

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const updatePeriod = (index: number, field: keyof UnivPeriod, value: string) => {
    setPeriods((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  };

  const addPeriod = () => {
    setPeriods((prev) => {
      const existingKeys = new Set(prev.map((p) => p.key.trim()));
      let idx = prev.length + 1;
      while (existingKeys.has(`period_custom_${idx}`)) {
        idx += 1;
      }
      return [
        ...prev,
        {
          key: `period_custom_${idx}`,
          label: '新規時限',
          start: '18:00',
          end: '19:30',
          lockedKey: false,
        },
      ];
    });
  };

  const removePeriod = (index: number) => {
    setPeriods((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const boundary = parseIntInput(dayBoundaryHour);
    const streakMin = parseIntInput(streakMinMinutes);
    const weekday = parseIntInput(goalWeekdayMin);
    const weekend = parseIntInput(goalWeekendMin);
    const warn = parseIntInput(longWarnMin);

    if (boundary === null || boundary < 0 || boundary > 6) {
      setFeedback({ type: 'error', text: '1日の日付境界は 0〜6 の整数（時）で指定してください。' });
      return;
    }
    if (streakMin === null || streakMin < 0 || streakMin > 1440) {
      setFeedback({ type: 'error', text: 'Streak 最低時間は 0〜1440 分で指定してください。' });
      return;
    }
    if (weekday === null || weekday < 1 || weekday > 1440) {
      setFeedback({ type: 'error', text: '平日の目標時間は 1〜1440 分で指定してください。' });
      return;
    }
    if (weekend === null || weekend < 1 || weekend > 1440) {
      setFeedback({ type: 'error', text: '休日目標時間は 1〜1440 分で指定してください。' });
      return;
    }
    if (warn === null || warn < 1 || warn > 2880) {
      setFeedback({ type: 'error', text: '長時間警告しきい値は 1〜2880 分で指定してください。' });
      return;
    }

    if (periods.length === 0 || periods.length > 24) {
      setFeedback({ type: 'error', text: '大学時限は 1〜24 件で登録してください。' });
      return;
    }

    const seenKeys = new Set<string>();
    const cleanedPeriods: UnivPeriod[] = [];
    for (let i = 0; i < periods.length; i += 1) {
      const p = periods[i];
      const key = p.key.trim();
      const label = p.label.trim();
      const start = p.start.trim();
      const end = p.end.trim();
      if (!key || !label) {
        setFeedback({
          type: 'error',
          text: `時限 ${i + 1} 行目の key と表示名を入力してください。`,
        });
        return;
      }
      if (seenKeys.has(key)) {
        setFeedback({ type: 'error', text: `時限 key「${key}」が重複しています。` });
        return;
      }
      if (!HM_RE.test(start) || !HM_RE.test(end)) {
        setFeedback({
          type: 'error',
          text: `時限「${label}」の時刻は HH:MM 形式で入力してください。`,
        });
        return;
      }
      if (start === end) {
        setFeedback({
          type: 'error',
          text: `時限「${label}」の開始時刻と終了時刻は異なる値にしてください。`,
        });
        return;
      }
      seenKeys.add(key);
      cleanedPeriods.push({ key, label, start, end });
    }

    const payload = buildSettingsPatchPayload(settings, {
      day_boundary_hour: boundary,
      streak_min_minutes: streakMin,
      daily_goal_weekday_min: weekday,
      daily_goal_weekend_min: weekend,
      long_session_warn_min: warn,
      univ_periods: cleanedPeriods,
    });

    if (!payload) {
      setFeedback({ type: 'ok', text: '変更はありません。' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/study/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: apiErrorMessage(res, json, '設定の更新に失敗しました'),
        });
        return;
      }
      setFeedback({ type: 'ok', text: 'Study 設定を保存しました。' });
      await onMutated();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <FeedbackBanner feedback={feedback} />

      <section className="space-y-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
        <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
          集計・目標・警告設定
        </h3>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>1日の日付境界 (JST 0〜6時)</span>
            <input
              type="number"
              min={0}
              max={6}
              value={dayBoundaryHour}
              onChange={(e) => setDayBoundaryHour(e.target.value)}
              className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>Streak 達成最低時間 (分)</span>
            <input
              type="number"
              min={0}
              max={1440}
              value={streakMinMinutes}
              onChange={(e) => setStreakMinMinutes(e.target.value)}
              className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>長時間警告しきい値 (分)</span>
            <input
              type="number"
              min={1}
              max={2880}
              value={longWarnMin}
              onChange={(e) => setLongWarnMin(e.target.value)}
              className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>平日の目標時間 (分)</span>
            <input
              type="number"
              min={1}
              max={1440}
              value={goalWeekdayMin}
              onChange={(e) => setGoalWeekdayMin(e.target.value)}
              className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>土日祝の目標時間 (分)</span>
            <input
              type="number"
              min={1}
              max={1440}
              value={goalWeekendMin}
              onChange={(e) => setGoalWeekendMin(e.target.value)}
              className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
              大学時限レンジ (JST)
            </h3>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              日跨ぎ（例: 23:00 〜 04:00）も指定できます。既存の key を変更すると過去セッションの Analytics ラベルが key のままになるためご注意ください。
            </p>
          </div>
          <button
            type="button"
            onClick={addPeriod}
            className="inline-flex h-9 sm:h-8 items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 px-3 text-xs font-medium text-neutral-700 dark:text-neutral-300 transition hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <Plus className="h-3.5 w-3.5" />
            行を追加
          </button>
        </div>

        <div className="space-y-3 sm:space-y-2.5">
          {periods.map((period, idx) => (
            <div
              key={idx}
              className="grid grid-cols-2 sm:grid-cols-12 items-center gap-2 rounded-xl border border-neutral-100 dark:border-neutral-800/80 bg-neutral-50/50 dark:bg-neutral-950/30 p-2.5 sm:border-0 sm:bg-transparent sm:dark:bg-transparent sm:p-0"
            >
              <input
                type="text"
                value={period.key}
                disabled={period.lockedKey}
                onChange={(e) => updatePeriod(idx, 'key', e.target.value)}
                placeholder="key"
                aria-label="時限キー"
                title={
                  period.lockedKey
                    ? '過去セッションの Analytics ラベルを維持するため既存キーは変更できません'
                    : undefined
                }
                className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2.5 font-mono text-xs sm:col-span-3 disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <input
                type="text"
                value={period.label}
                onChange={(e) => updatePeriod(idx, 'label', e.target.value)}
                placeholder="表示名"
                aria-label="時限表示名"
                className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2.5 text-sm sm:col-span-3"
              />
              <input
                type="time"
                value={period.start}
                onChange={(e) => updatePeriod(idx, 'start', e.target.value)}
                aria-label="開始時刻"
                className="h-10 sm:h-9 w-full min-w-0 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2.5 font-mono text-xs sm:col-span-2"
              />
              <span className="hidden text-center text-xs text-neutral-400 sm:col-span-1 sm:block">
                〜
              </span>
              <input
                type="time"
                value={period.end}
                onChange={(e) => updatePeriod(idx, 'end', e.target.value)}
                aria-label="終了時刻"
                className="h-10 sm:h-9 w-full min-w-0 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2.5 font-mono text-xs sm:col-span-2"
              />
              <button
                type="button"
                disabled={periods.length <= 1}
                onClick={() => removePeriod(idx)}
                aria-label="行を削除"
                className="col-span-2 sm:col-span-1 inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-red-200 dark:border-red-900/50 text-xs text-red-600 dark:text-red-400 transition hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="sm:hidden">この行を削除</span>
              </button>
            </div>
          ))}
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-10 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-5 text-sm font-semibold text-white transition disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          設定を保存
        </button>
      </div>
    </form>
  );
}
