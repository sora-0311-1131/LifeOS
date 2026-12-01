import React from 'react';

export interface FeedbackMessage {
  type: 'ok' | 'error';
  text: string;
}

export async function readJsonObject(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function apiErrorMessage(
  res: Response,
  json: Record<string, unknown> | null,
  fallback: string
): string {
  if (res.status === 401) {
    return 'セッションの有効期限が切れました。ページを再読み込みするか、再ログインしてください。';
  }
  return typeof json?.error === 'string' && json.error
    ? json.error
    : `${fallback}（HTTP ${res.status}）`;
}

export function FeedbackBanner({ feedback }: { feedback: FeedbackMessage | null }) {
  if (!feedback) return null;
  return (
    <div
      role="status"
      className={`rounded-xl border px-4 py-3 text-sm font-medium ${
        feedback.type === 'ok'
          ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300'
          : 'border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300'
      }`}
    >
      {feedback.text}
    </div>
  );
}
