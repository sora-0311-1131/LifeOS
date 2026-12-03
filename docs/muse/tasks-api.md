# Muse 連携：タスク読み取り API の仕様

AI アシスタント「Muse」が、毎朝のブリーフで LifeOS の未完了タスクを読み、カレンダーの空き時間に割り振るための **読み取り専用 API** です。
Step の分け方と検証項目は [`workflow.md`](./workflow.md)、進捗は [`../status.md`](../status.md) を見てください。

---

## 1. スコープ

- 作るのは `GET /api/muse/tasks` の 1 本だけ。**書き込み（POST / PATCH など）は作らない。**
- 認証には既存の Personal API Token（`api_tokens`）を使う。そのために、トークンに新しい scope `tasks:read` を追加し、`/settings` で scope を選んで発行できるようにする。
- **DB のスキーマは変えない**（列の追加・マイグレーションなし）。依存パッケージも増やさない。

---

## 2. DB の実際の構造（2026-12-03 に本番 DB で確認）

`tasks` テーブルを作ったマイグレーションはリポジトリにないので、本番 DB（`LifeOS`）の構造を正とする。

| 列 | 型 | 備考 |
| :--- | :--- | :--- |
| `id` | uuid | PK |
| `title` | text | NOT NULL |
| `deadline` | date | 期限（日付のみ、時刻なし）。null 可 |
| `priority` | text | 値は `P0` / `P1` / `P2` / null。**`P0` が最優先**（画面の表記は `P0: High` / `P1: Medium` / `P2: Low`。型は `src/types/index.ts` の `Priority`） |
| `status` | text | 本番の値は `todo` / `in-progress` / `done`。アプリの型（`ExtendedStatus`）には `pending`（保留）もあるが、2026-12-03 時点で使っている行はない。NOT NULL。DB の既定値は `'To Do'` だが、使っている行はない。CHECK 制約はない |
| `notes` | text | **API では返さない** |
| `project_id` / `goal_id` | uuid | null 可。`projects(id)` / `goals(id)` への外部キー |
| `period_id` | uuid | NOT NULL。`periods(id)` への外部キー |
| `user_id` | uuid | 既定値 `auth.uid()`。null の行はない |

- 見積もり時間の列（`estimated_minutes` など）は **ない**。
- 関連テーブルの名前の列：`projects.title` / `goals.title` / `periods.name`（ほかに `periods.start_date` / `periods.end_date`、どちらも date）。
- RLS：`authenticated` に `auth.uid() = user_id` の行だけ許可。`anon` には権限なし（[`../operations.md`](../operations.md) §1）。

---

## 3. 認証

- ヘッダー `Authorization: Bearer <token>` だけで受ける（**Bearer 専用**。Cookie のログイン状態では通さない）。
- トークンは既存の `resolveStudyAuth(request, { requiredScope: 'tasks:read' })`（`src/lib/study/auth.ts`）で検証する。生のトークンは保存せず、SHA-256 のハッシュで `api_tokens.token_hash` と照合する。失効済み（`revoked_at` あり）は拒否する。
- scope に `tasks:read`（または `*`）がないトークンは拒否する。**iOS ショートカット用の `study:write` のトークンではタスクを読めない。**
- 「どのユーザーのタスクか」はトークンの `user_id` で決まる。`MUSE_USER_ID` のような環境変数は使わない。

| 状況 | ステータス | 本文 |
| :--- | :---: | :--- |
| Authorization ヘッダーなし・形式が不正・トークンが不一致 / 失効 | 401 | `{"error":"Unauthorized"}` |
| トークンは有効だが `tasks:read` がない | 403 | `{"error":"Forbidden"}` |

- 401 の理由（ヘッダーなし / 不一致 / 失効）は本文で区別しない。

---

## 4. データの取得

- サーバー側で Service Role のクライアント（`createAdminClient()`、`server-only`）を使う。Muse はログインした状態を持たず、RLS が効くクライアントでは 0 件になるため。既存の Study API の Bearer レーンと同じ方式（[`../operations.md`](../operations.md) §3）。
- **必ず `.eq('user_id', <トークンの user_id>)` で絞り込む。**
- `service_role` には `tasks` / `projects` / `goals` / `periods` の SELECT が必要（`supabase/migrations/20261203100000_grant_select_planning_tables_to_service_role.sql`、2026-12-03 に本番へ適用）。これがないと 500 になる。
- 完了済みを除く：`status <> 'done'`（`todo` / `in-progress` / `pending` などが残る）。
- **`pending`（保留）は除外せずに返す。** 割り振るか、保留中として触れるだけにするかは Muse の側で `status` を見て判断する。
- **全 Period** の未完了タスクを返す（今の Period に絞らない。Period の期間を返すので、Muse の側で判断できる）。
- 並び順：
  1. `deadline` の昇順（期限なしは最後）
  2. `priority` の昇順（`P0` → `P1` → `P2`、null は最後）
  3. `title` の昇順
- Project / Goal / Period は外部キーの埋め込みで、名前付きで取得する。
- **埋め込んだ Project / Goal / Period も持ち主を確かめる。** Service Role は埋め込み先でも RLS を無視し、外部キーは同じ持ち主であることを保証しない。そこで各埋め込みの `user_id` も読み、トークンの `user_id` と違えば null にする（`user_id` 自体はレスポンスに含めない）。2026-12-03 時点で、他のユーザーの行を指しているタスクは 0 件。
- 並べ替えはサーバー側（`compareMuseTasks`）で行う。`priority` が `P0` / `P1` / `P2` 以外の値なら null と同じく最後。完全に同じ順位なら `id` 順にして、並びを毎回同じにする。

---

## 5. レスポンス

```json
{
  "tasks": [
    {
      "id": "5b0c…",
      "title": "LT のスライドを仕上げる",
      "status": "todo",
      "deadline": "2026-12-05",
      "priority": "P0",
      "estimated_minutes": null,
      "project": { "id": "…", "title": "…" },
      "goal": { "id": "…", "title": "…" },
      "period": { "id": "…", "name": "…", "start_date": "2026-10-01", "end_date": "2026-12-31" }
    }
  ]
}
```

| フィールド | 型 | 内容 |
| :--- | :--- | :--- |
| `id` | string (uuid) | |
| `title` | string | |
| `status` | string | DB の値そのまま（`todo` / `in-progress` / `pending` など。`done` は含まれない）。`pending` は保留中のタスク |
| `deadline` | string \| null | `YYYY-MM-DD`。期限なしは null |
| `priority` | string \| null | `P0` / `P1` / `P2`。**`P0` が最優先**。未設定は null |
| `estimated_minutes` | null | **常に null。** 見積もり時間の列を将来追加するときのための枠 |
| `project` | object \| null | `{ id, title }`。タスクに Project がなければ null |
| `goal` | object \| null | `{ id, title }`。タスクに Goal がなければ null |
| `period` | object \| null | `{ id, name, start_date, end_date }`。全タスクに必ず付く（他のユーザーの Period を指しているときだけ null） |

- タスクが 0 件なら `{"tasks":[]}`。
- `notes` は返さない。

---

## 6. その他の振る舞い

- **GET 以外**（POST / PUT / PATCH / DELETE）は `405`、ヘッダー `Allow: GET`。
- **すべての応答**（成功・エラーとも）に `Cache-Control: no-store` を付ける。
- **サーバー側のエラー**（DB エラーなど）は `500 {"error":"Internal Server Error"}`。本文にもログにも、トークン・SQL・スタックトレース・キー・環境変数名を出さない（ログは固定の文言と、必要ならエラーの種類だけ）。
- プロキシ（`src/utils/supabase/middleware.ts`）で `/api/muse/*` を「自分で認証するパス」に入れる。入れないと、ログインしていないリクエストが `/login` へリダイレクトされる。Bearer ヘッダーがあるときは、Cookie のセッション更新も飛ばす。

---

## 7. トークンの scope を選べるようにする

- 許可する scope の一覧と入力チェックは `src/lib/api-tokens/scopes.ts`（`API_TOKEN_SCOPES` / `parseRequestedScopes`）にまとめ、`src/app/api/settings/tokens/route.ts` から使う。`server-only` に依存しないので、`/settings` の画面からも同じ一覧を使える。`tasks:read` を足す。scope を指定しないときの既定値は、今と同じ `study:write`。
- `/settings`（`src/components/settings/ApiTokenManager.tsx`）の発行フォームに、scope のチェックボックスを付ける。

| scope | 用途 |
| :--- | :--- |
| `study:write` | 打刻（Start / Stop など）。iOS ショートカット用。**初期状態でチェックあり** |
| `study:read` | Study の読み取り |
| `tasks:read` | タスクの読み取り（Muse 用） |

- 1 つも選んでいないときは発行できない。

---

## 8. 運用

- **トークンはユーザーが自分で発行し、Muse に設定する。** エージェントはトークンを作らず、値を画面・ログ・コミット・PR に出さない。
- Muse 用には `tasks:read` **だけ**のトークンを発行する（打刻の権限を持たせない）。漏れたら `/settings` で失効させ、発行し直す。
- 新しい環境変数は要らない（`SUPABASE_SERVICE_ROLE_KEY` は Study API のためにすでに Vercel にある）。
