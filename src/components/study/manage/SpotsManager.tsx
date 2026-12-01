'use client';

import React, { useRef, useState } from 'react';
import {
  EyeOff,
  Link2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { formatSpotDisplayLabel } from '@/lib/study/analytics-view';
import { formatJstDateHm } from '@/lib/study/format';
import { appendWifiSsid, buildSpotPatchPayload } from '@/lib/study/manage-payloads';
import type {
  SpotGroup,
  StudySessionDto,
  StudySpotRow,
  UnregisteredWifiSsidItem,
} from '@/types/study';
import {
  apiErrorMessage,
  FeedbackBanner,
  type FeedbackMessage,
  readJsonObject,
} from './manage-api';

interface SpotsManagerProps {
  spots: StudySpotRow[];
  unregisteredSessions: StudySessionDto[];
  unregisteredWifiSsids: UnregisteredWifiSsidItem[];
  ltMasked: boolean;
  onMutated: () => Promise<void>;
}

const SPOT_GROUPS: SpotGroup[] = ['Home', 'Univ', 'Cafe', 'Other'];

function parseRadius(radStr: string): { ok: true; radius: number } | { ok: false; error: string } {
  const trimmed = radStr.trim();
  if (!trimmed) {
    return { ok: false, error: '判定半径を入力してください。' };
  }
  const radius = Number(trimmed);
  if (!Number.isInteger(radius) || radius < 1 || radius > 50_000) {
    return { ok: false, error: '判定半径は 1〜50000 の整数 (m) で入力してください。' };
  }
  return { ok: true, radius };
}

function parseSpotFields(
  latStr: string,
  lngStr: string,
  radStr: string
): { ok: true; lat: number; lng: number; radius: number } | { ok: false; error: string } {
  const lat = Number(latStr.trim());
  const lng = Number(lngStr.trim());
  if (!latStr.trim() || !lngStr.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, error: '緯度・経度を数値で入力してください。' };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return {
      ok: false,
      error: '緯度は -90〜90、経度は -180〜180 の範囲で入力してください。',
    };
  }
  const radResult = parseRadius(radStr);
  if (!radResult.ok) return radResult;
  return { ok: true, lat, lng, radius: radResult.radius };
}

export default function SpotsManager({
  spots,
  unregisteredSessions,
  unregisteredWifiSsids,
  ltMasked,
  onMutated,
}: SpotsManagerProps) {
  const formRef = useRef<HTMLFormElement | null>(null);

  const [name, setName] = useState('');
  const [spotGroup, setSpotGroup] = useState<SpotGroup>('Univ');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [radiusM, setRadiusM] = useState('50');
  const [wifiSsid, setWifiSsid] = useState('');
  const [autoReapplyOnCreate, setAutoReapplyOnCreate] = useState(true);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editGroup, setEditGroup] = useState<SpotGroup>('Other');
  const [editLat, setEditLat] = useState('');
  const [editLng, setEditLng] = useState('');
  const [editRadius, setEditRadius] = useState('50');
  const [editWifiSsid, setEditWifiSsid] = useState('');

  const [confirmReapplyAllId, setConfirmReapplyAllId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [visibleUnregisteredCount, setVisibleUnregisteredCount] = useState(20);
  const [linkSpotBySsid, setLinkSpotBySsid] = useState<Record<string, string>>({});

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null);

  const callReapply = async (spotId: string, includeAll: boolean): Promise<string> => {
    const res = await fetch(`/api/study/spots/${encodeURIComponent(spotId)}/reapply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ include_all: includeAll }),
    });
    const json = await readJsonObject(res);
    if (!res.ok) {
      const failed = json?.failed_count;
      const detail =
        typeof failed === 'number'
          ? `（評価 ${String(json?.evaluated_count ?? 0)} 件 / 更新 ${String(json?.updated_count ?? 0)} 件 / 失敗 ${failed} 件）`
          : '';
      throw new Error(`${apiErrorMessage(res, json, '再適用に失敗しました')}${detail}`);
    }
    return `評価 ${String(json?.evaluated_count ?? 0)} 件中 ${String(json?.updated_count ?? 0)} 件を更新しました。`;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFeedback({ type: 'error', text: 'スポット名を入力してください。' });
      return;
    }
    const parsed = parseSpotFields(latitude, longitude, radiusM);
    if (!parsed.ok) {
      setFeedback({ type: 'error', text: parsed.error });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/study/spots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          spot_group: spotGroup,
          latitude: parsed.lat,
          longitude: parsed.lng,
          radius_m: parsed.radius,
          wifi_ssid: wifiSsid.trim() || null,
        }),
      });
      const json = await readJsonObject(res);
      const createdSpot = json?.spot as StudySpotRow | undefined;
      if (!res.ok || !createdSpot?.id) {
        setFeedback({
          type: 'error',
          text: apiErrorMessage(res, json, 'スポット作成に失敗しました'),
        });
        return;
      }

      let reapplyMsg = '';
      if (autoReapplyOnCreate) {
        try {
          const summary = await callReapply(createdSpot.id, false);
          reapplyMsg = `（自動再適用: ${summary}）`;
        } catch (err) {
          reapplyMsg = `（スポットは作成されましたが再適用失敗: ${(err as Error).message}）`;
        }
      }

      setName('');
      setLatitude('');
      setLongitude('');
      setRadiusM('50');
      setWifiSsid('');
      setFeedback({
        type: 'ok',
        text: `スポット「${trimmedName}」を登録しました。${reapplyMsg}`,
      });
      await onMutated();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusy(false);
    }
  };

  const startEditing = (spot: StudySpotRow) => {
    setDeletingId(null);
    setConfirmReapplyAllId(null);
    setEditingId(spot.id);
    setEditName(spot.name);
    setEditGroup(spot.spot_group);
    setEditLat(String(spot.latitude));
    setEditLng(String(spot.longitude));
    setEditRadius(String(spot.radius_m));
    setEditWifiSsid(spot.wifi_ssid ?? '');
  };

  const handleSaveEdit = async (spot: StudySpotRow) => {
    const trimmedName = editName.trim();
    if (!ltMasked && !trimmedName) {
      setFeedback({ type: 'error', text: 'スポット名を入力してください。' });
      return;
    }

    let draftLat: number | null = null;
    let draftLng: number | null = null;
    let draftRadius: number;

    if (ltMasked) {
      const rad = parseRadius(editRadius);
      if (!rad.ok) {
        setFeedback({ type: 'error', text: rad.error });
        return;
      }
      draftRadius = rad.radius;
    } else {
      const parsed = parseSpotFields(editLat, editLng, editRadius);
      if (!parsed.ok) {
        setFeedback({ type: 'error', text: parsed.error });
        return;
      }
      draftLat = parsed.lat;
      draftLng = parsed.lng;
      draftRadius = parsed.radius;
    }

    const payload = buildSpotPatchPayload(
      spot,
      {
        name: ltMasked ? '' : trimmedName,
        spot_group: editGroup,
        latitude: draftLat,
        longitude: draftLng,
        radius_m: draftRadius,
        wifi_ssid: ltMasked ? null : editWifiSsid.trim() || null,
      },
      { ltMasked }
    );

    if (!payload) {
      setEditingId(null);
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/study/spots', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: apiErrorMessage(res, json, 'スポット更新に失敗しました'),
        });
        return;
      }
      setEditingId(null);
      setFeedback({
        type: 'ok',
        text: 'スポットを更新しました。必要に応じて再適用を実行してください。',
      });
      await onMutated();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (spot: StudySpotRow, displayLabel: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/study/spots?id=${encodeURIComponent(spot.id)}`, {
        method: 'DELETE',
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: apiErrorMessage(res, json, 'スポットの削除に失敗しました'),
        });
        return;
      }
      setDeletingId(null);
      setFeedback({ type: 'ok', text: `「${displayLabel}」を削除しました。` });
      await onMutated();
    } catch {
      setFeedback({ type: 'error', text: '通信エラーが発生しました。' });
    } finally {
      setBusy(false);
    }
  };

  const handleManualReapply = async (
    spot: StudySpotRow,
    displayLabel: string,
    includeAll: boolean
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const msg = await callReapply(spot.id, includeAll);
      setConfirmReapplyAllId(null);
      setFeedback({ type: 'ok', text: `「${displayLabel}」基準で再適用完了: ${msg}` });
      await onMutated();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const scrollToCreateForm = () => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const prefillFromSession = (s: StudySessionDto) => {
    if (s.latitude !== null && s.longitude !== null) {
      setLatitude(s.latitude.toFixed(6));
      setLongitude(s.longitude.toFixed(6));
    }
    if (s.wifi_ssid) {
      setWifiSsid((prev) => appendWifiSsid(prev, s.wifi_ssid!));
    }
    if (!name.trim()) {
      setName('新スポット');
    }
    scrollToCreateForm();
  };

  const prefillWifiOnly = (ssid: string) => {
    setWifiSsid((prev) => appendWifiSsid(prev, ssid));
    scrollToCreateForm();
  };

  const handleLinkWifiToSpot = async (ssid: string) => {
    const targetSpotId = linkSpotBySsid[ssid] || spots[0]?.id;
    const spot = spots.find((sp) => sp.id === targetSpotId);
    if (!spot) {
      setFeedback({ type: 'error', text: '紐づけ先のスポットを選択してください。' });
      return;
    }

    const nextWifiSsid = appendWifiSsid(spot.wifi_ssid, ssid);

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/study/spots', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: spot.id,
          wifi_ssid: nextWifiSsid,
        }),
      });
      const json = await readJsonObject(res);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: apiErrorMessage(res, json, 'Wi-Fi SSID の紐づけに失敗しました'),
        });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Wi-Fi「${ssid}」をスポット「${spot.name}」に紐づけました。必要に応じて「未登録に再適用」を実行してください。`,
      });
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

      {/* Create spot form */}
      <form
        ref={formRef}
        onSubmit={handleCreate}
        className="space-y-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
              スポットを登録（入れ子時は最小半径優先・Wi-Fi SSID 優先）
            </h3>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              登録したスポットの座標・Wi-Fi SSID に一致するセッションは自動でスポット名が付与されます。
            </p>
          </div>
          {ltMasked && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
              <EyeOff className="w-3 h-3" />
              LT マスク中
            </span>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>表示名</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例: 大学図書館"
              className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>グループ</span>
            <select
              value={spotGroup}
              onChange={(e) => setSpotGroup(e.target.value as SpotGroup)}
              className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2.5 text-sm text-neutral-900 dark:text-neutral-100"
            >
              {SPOT_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>判定半径 (m)</span>
            <input
              type="number"
              min={1}
              max={50000}
              required
              value={radiusM}
              onChange={(e) => setRadiusM(e.target.value)}
              className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>緯度 (Latitude)</span>
            <input
              type="text"
              inputMode="decimal"
              required
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              placeholder="35.026200"
              className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 font-mono text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>経度 (Longitude)</span>
            <input
              type="text"
              inputMode="decimal"
              required
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              placeholder="135.780800"
              className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 font-mono text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span>Wi-Fi SSID（任意・カンマ区切り可）</span>
            <input
              type="text"
              value={wifiSsid}
              onChange={(e) => setWifiSsid(e.target.value)}
              placeholder="例: Home-5G, Home-2.4G"
              className="h-10 sm:h-9 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 font-mono text-sm text-neutral-900 dark:text-neutral-100"
            />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <label className="inline-flex min-h-[36px] items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
            <input
              type="checkbox"
              checked={autoReapplyOnCreate}
              onChange={(e) => setAutoReapplyOnCreate(e.target.checked)}
              className="h-4 w-4 shrink-0 rounded"
            />
            登録と同時に「未登録スポットのセッション」へ自動再適用する
          </label>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-10 sm:h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 text-xs font-semibold text-white transition disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            スポットを登録
          </button>
        </div>
      </form>

      {/* Unregistered Wi-Fi SSIDs */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
        <div className="border-b border-neutral-200 dark:border-neutral-800 px-5 py-3.5">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-neutral-900 dark:text-white">
            <Wifi className="h-4 w-4 text-emerald-500" />
            未登録の Wi-Fi SSID ({unregisteredWifiSsids.length})
          </h3>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            セッションで検出された未紐付けの Wi-Fi 名です。既存スポットへの紐付けや新規登録フォームへの転記ができます。
          </p>
        </div>

        {ltMasked ? (
          <div className="p-6 text-center text-xs text-amber-700 dark:text-amber-300 bg-amber-50/40 dark:bg-amber-900/10">
            LT マスクが ON のため未登録 Wi-Fi SSID を非表示にしています。紐付け・登録を行うには右上の LT マスクを OFF にしてください。
          </div>
        ) : unregisteredWifiSsids.length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            未登録の Wi-Fi SSID はありません。
          </div>
        ) : (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {unregisteredWifiSsids.map((item) => {
              const selectedSpotId = linkSpotBySsid[item.ssid] || spots[0]?.id || '';
              return (
                <li
                  key={item.ssid}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3"
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-neutral-900 dark:text-white">
                        {item.ssid}
                      </span>
                      <span className="rounded bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 font-mono text-[11px] text-neutral-600 dark:text-neutral-300">
                        {item.session_count}回
                      </span>
                    </div>
                    <div className="text-neutral-500 dark:text-neutral-400">
                      最終: {formatJstDateHm(item.last_seen_at)}（@ {item.last_location_label}）
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {spots.length > 0 && (
                      <>
                        <select
                          value={selectedSpotId}
                          onChange={(e) =>
                            setLinkSpotBySsid((prev) => ({
                              ...prev,
                              [item.ssid]: e.target.value,
                            }))
                          }
                          aria-label={`${item.ssid} の紐付け先スポット`}
                          className="h-9 sm:h-8 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2.5 text-xs text-neutral-900 dark:text-neutral-100"
                        >
                          {spots.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleLinkWifiToSpot(item.ssid)}
                          className="inline-flex h-9 sm:h-8 items-center gap-1 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-900/20 px-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 disabled:opacity-50"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          紐付ける
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => prefillWifiOnly(item.ssid)}
                      className="inline-flex h-9 sm:h-8 items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 px-2.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 transition hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    >
                      新規フォームへ転記
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Unregistered coordinate sessions */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
        <div className="border-b border-neutral-200 dark:border-neutral-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
            未登録スポットのセッション ({unregisteredSessions.length})
          </h3>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            外出先などで一時記録された座標や Wi-Fi を 1 クリックで上の登録フォームへ転記できます。
          </p>
        </div>

        {ltMasked ? (
          <div className="p-6 text-center text-xs text-amber-700 dark:text-amber-300 bg-amber-50/40 dark:bg-amber-900/10">
            LT マスクが ON のためセッション座標・Wi-Fi を非表示にしています。逆引き登録を行うには右上の LT マスクを OFF にしてください。
          </div>
        ) : unregisteredSessions.length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            未登録スポットのセッションはありません。
          </div>
        ) : (
          <>
            <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {unregisteredSessions.slice(0, visibleUnregisteredCount).map((s) => (
                <li
                  key={s.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-5 py-3"
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="font-semibold text-neutral-900 dark:text-white">
                      {s.category_name}（{formatJstDateHm(s.started_at)}）
                    </div>
                    <div className="font-mono text-neutral-500 dark:text-neutral-400">
                      {s.latitude !== null && s.longitude !== null
                        ? `${s.latitude.toFixed(6)}, ${s.longitude.toFixed(6)}`
                        : '座標なし'}
                      {s.wifi_ssid && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 text-[11px] text-neutral-600 dark:text-neutral-300">
                          <Wifi className="h-3 w-3" />
                          {s.wifi_ssid}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => prefillFromSession(s)}
                    className="inline-flex h-9 sm:h-8 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-900/20 px-3 text-xs font-semibold text-blue-700 dark:text-blue-300 transition hover:bg-blue-100/70 dark:hover:bg-blue-900/40"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    この座標からスポット登録
                  </button>
                </li>
              ))}
            </ul>
            {unregisteredSessions.length > visibleUnregisteredCount && (
              <div className="border-t border-neutral-200 dark:border-neutral-800 px-5 py-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleUnregisteredCount((c) => c + 20)}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-700 px-4 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 transition hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  さらに表示（残り {unregisteredSessions.length - visibleUnregisteredCount} 件）
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Registered spots list */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
        <div className="border-b border-neutral-200 dark:border-neutral-800 px-5 py-3.5 text-sm font-semibold text-neutral-900 dark:text-white">
          登録済みスポット一覧 ({spots.length})
        </div>

        {spots.length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            まだスポットが登録されていません。
          </div>
        ) : (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {spots.map((spot, idx) => {
              const isEditing = editingId === spot.id;
              const isDeleting = deletingId === spot.id;
              const isConfirmingReapplyAll = confirmReapplyAllId === spot.id;
              const displayLabel = formatSpotDisplayLabel(spot.name, idx, ltMasked);

              return (
                <li key={spot.id} className="p-4">
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="grid gap-3 sm:grid-cols-3">
                        {ltMasked ? (
                          <div className="h-10 sm:h-9 flex items-center rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-900/20 px-3 text-xs font-medium text-amber-800 dark:text-amber-200">
                            {displayLabel}（マスク中は名前編集不可）
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            aria-label="スポット名編集"
                            className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm"
                          />
                        )}
                        <select
                          value={editGroup}
                          onChange={(e) => setEditGroup(e.target.value as SpotGroup)}
                          aria-label="グループ編集"
                          className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-2.5 text-sm"
                        >
                          {SPOT_GROUPS.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={50000}
                          value={editRadius}
                          onChange={(e) => setEditRadius(e.target.value)}
                          aria-label="判定半径編集"
                          className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm"
                        />
                        {ltMasked ? (
                          <div className="sm:col-span-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                            LT マスク中はスポット名・座標・Wi-Fi SSID を非表示・編集ロックしています（保存しても既存の値が維持されます）。
                          </div>
                        ) : (
                          <>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={editLat}
                              onChange={(e) => setEditLat(e.target.value)}
                              aria-label="緯度編集"
                              className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 font-mono text-sm"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={editLng}
                              onChange={(e) => setEditLng(e.target.value)}
                              aria-label="経度編集"
                              className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 font-mono text-sm"
                            />
                            <input
                              type="text"
                              value={editWifiSsid}
                              onChange={(e) => setEditWifiSsid(e.target.value)}
                              placeholder="Wi-Fi SSID（任意・カンマ区切り可）"
                              aria-label="Wi-Fi SSID 編集"
                              className="h-10 sm:h-9 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 px-3 font-mono text-sm"
                            />
                          </>
                        )}
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex h-9 sm:h-8 items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 px-3 text-xs"
                        >
                          <X className="h-3.5 w-3.5" />
                          キャンセル
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveEdit(spot)}
                          className="inline-flex h-9 sm:h-8 items-center gap-1 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          保存
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-neutral-900 dark:text-white">
                            {displayLabel}
                          </span>
                          <span className="rounded-md bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-300">
                            {spot.spot_group}
                          </span>
                          <span className="rounded-md bg-blue-50 dark:bg-blue-900/20 px-2 py-0.5 font-mono text-[11px] text-blue-600 dark:text-blue-400">
                            半径 {spot.radius_m}m
                          </span>
                          {ltMasked ? (
                            spot.wifi_ssid && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-900/20 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                                <Wifi className="h-3 w-3" />
                                非表示（LT マスク中）
                              </span>
                            )
                          ) : (
                            spot.wifi_ssid && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-900/20 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                                <Wifi className="h-3 w-3" />
                                {spot.wifi_ssid}
                              </span>
                            )
                          )}
                        </div>
                        <div className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
                          {ltMasked
                            ? '座標: 非表示（LT マスク中）'
                            : `${spot.latitude.toFixed(6)}, ${spot.longitude.toFixed(6)}`}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleManualReapply(spot, displayLabel, false)}
                          className="inline-flex h-9 sm:h-8 items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 px-2.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 transition hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50"
                        >
                          <RefreshCw className="h-3 w-3" />
                          未登録に再適用
                        </button>

                        {isConfirmingReapplyAll ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleManualReapply(spot, displayLabel, true)}
                              className="inline-flex h-9 sm:h-8 items-center rounded-xl bg-amber-600 hover:bg-amber-500 px-2.5 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              全件再判定を実行
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmReapplyAllId(null)}
                              className="inline-flex h-9 sm:h-8 items-center rounded-xl border border-neutral-200 dark:border-neutral-700 px-2 text-xs text-neutral-600 dark:text-neutral-300"
                            >
                              戻る
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setDeletingId(null);
                              setConfirmReapplyAllId(spot.id);
                            }}
                            className="inline-flex h-9 sm:h-8 items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 px-2.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 transition hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50"
                          >
                            全件再適用
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => startEditing(spot)}
                          aria-label="編集"
                          className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 transition hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>

                        {isDeleting ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDelete(spot, displayLabel)}
                              className="inline-flex h-9 sm:h-8 items-center rounded-xl bg-red-600 hover:bg-red-500 px-2.5 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              削除確定
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setDeletingId(null)}
                              className="inline-flex h-9 sm:h-8 items-center rounded-xl border border-neutral-200 dark:border-neutral-700 px-2 text-xs text-neutral-600 dark:text-neutral-300"
                            >
                              戻る
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setConfirmReapplyAllId(null);
                              setDeletingId(spot.id);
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
