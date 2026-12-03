# 計画系 API の仕様（読み取り・作成・更新・削除）

LifeOS の計画系データ（Period / Goal / Non-goal / Project / Task / Event）を、外部のツール（Muse など）から **API トークンで読み書きする** ための API です。
Step の分け方と検証項目は [`workflow.md`](./workflow.md)、進捗は [`../status.md`](../status.md) を見てください。

> 読み取り専用の `GET /api/muse/tasks`（[`../muse/tasks-api.md`](../muse/tasks-api.md)）は、この API とは別にそのまま残す。

---

## 1. スコープ

- 対象は計画系の 6 テーブル：`periods` / `goals` / `non_goals` / `projects` / `tasks` / `events`。
- 操作は、一覧・1 件の取得・作成・更新・削除。
- **Study（打刻・セッション）は対象外**（既存の `/api/study/*` が担当）。
- 依存パッケージは増やさない。DB の変更は Step 2 にまとめる（本番への適用はユーザーの承認のうえで行う）。
- 対象外（必要になったら別に検討する）：削除の取り消し API、一括操作、OpenAPI の仕様書、Claude 向けの MCP サーバー、同時編集の衝突検知。

---

## 2. 決まっていること（2026-12-03 にユーザーと合意）

| 項目 | 決定 |
| :--- | :--- |
| 範囲 | 計画系の全部（6 テーブル）の読み取り・作成・更新・削除 |
| scope | **まとめ用**（`planning:read` / `planning:write` / `planning:delete`）と**テーブルごと**（`tasks:write`、`events:delete` など）の両方を使えるようにする |
| URL | `/api/planning/<resource>`。Muse 以外のツールからも使う前提で、Muse の名前を付けない |
| 削除 | **退避してから消す**：消す直前に中身を退避用のテーブルに保存する。画面は今のままで、間違えても戻せる |
| Period の削除 | 中身（Goal / Non-goal / Project / Task）が残っていたら **409 で止める** |
| Project / Goal の削除 | 子の紐づけを外して（null にして）、子は残す |

---

## 3. DB の実際の構造（2026-12-03 に本番 DB で確認）

計画系のテーブルを作ったマイグレーションはリポジトリにないので、本番 DB（`LifeOS`）を正とする。`!` は NOT NULL。

| テーブル | 列 |
| :--- | :--- |
| `periods` | `id` uuid!、`name` text!、`start_date` date!、`end_date` date!、`notes` text、`user_id` uuid |
| `goals` | `id`、`period_id` uuid!、`title` text!、`deadline` date、`priority` text、`notes` text、`status` text!（既定値 `'To Do'`）、`user_id` |
| `non_goals` | `id`、`period_id` uuid!、`title` text!、`notes` text、`user_id` |
| `projects` | `id`、`period_id` uuid!、`goal_id` uuid、`title` text!、`deadline` date、`priority` text、`notes` text、`status` text!（既定値 `'To Do'`）、`user_id` |
| `tasks` | `id`、`period_id` uuid!、`project_id` uuid、`goal_id` uuid、`title` text!、`deadline` date、`priority` text、`notes` text、`status` text!（既定値 `'To Do'`）、`user_id` |
| `events` | `id`、`user_id` uuid!、`title` text!、`date` date!、`notes` text、`created_at` timestamptz、`updated_at` timestamptz |

- 外部キー：`goals` / `non_goals` / `projects` / `tasks` → `periods`、`projects.goal_id` → `goals`、`tasks.project_id` → `projects`、`tasks.goal_id` → `goals`。**どれも削除時の動作（ON DELETE）が決まっていない**ので、子が残っている親を消すと DB がエラーにする。`study_sessions` の `goal_id` / `project_id` / `task_id` だけは `ON DELETE SET NULL`。
- `status` / `priority` に CHECK 制約はない。**DB の既定値 `'To Do'` はアプリが使わない古い値**なので、作成時は API が必ず `todo` を入れる。
- 実際に使われている値：`status` は `todo` / `in-progress` / `pending` / `done`、`priority` は `P0` / `P1` / `P2` / null（`P0` が最優先）。
- 今の画面の削除の動き（`src/store/useDashboardStore.ts`）：Period は中身ごと消す、Project は子のタスクの `project_id` を null にしてから消す。Goal は子の紐づけを外さずに消そうとする（子があると DB のエラーで失敗する）。API はこれに合わせず、§7 のとおりにする。
- 2026-12-03 時点の `service_role` の権限：`tasks` / `projects` / `goals` / `periods` は SELECT のみ。`non_goals` / `events` と、書き込み（INSERT / UPDATE / DELETE）は Step 2 で確かめて足す（[`../operations.md`](../operations.md) §3 の GRANT 確認ルール）。

---

## 4. 認証と scope

- ヘッダー `Authorization: Bearer <token>` だけで受ける（**Bearer 専用**。Cookie のログイン状態では通さない。`/api/muse/tasks` と同じ）。トークンは既存の Personal API Token（`api_tokens`）。
- 「どのユーザーのデータか」はトークンの `user_id` で決まる。

### scope の一覧

| まとめ用 | テーブルごと（6 テーブル × 3 操作 = 18 個） |
| :--- | :--- |
| `planning:read` | `periods:read` / `goals:read` / `non_goals:read` / `projects:read` / `tasks:read` / `events:read` |
| `planning:write` | `periods:write` / `goals:write` / `non_goals:write` / `projects:write` / `tasks:write` / `events:write` |
| `planning:delete` | `periods:delete` / `goals:delete` / `non_goals:delete` / `projects:delete` / `tasks:delete` / `events:delete` |

- **判定**：操作に必要な scope は「`<テーブル>:<操作>`」。トークンが **そのテーブルごとの scope か、同じ操作のまとめ用 scope（または `*`）** を持っていれば通す。例：`PATCH /api/planning/tasks/:id` は `tasks:write` か `planning:write` があれば通る。
- `write` は `read` を含まない。作成・更新の応答で返す行は、書いた本人の行なので `read` がなくても返す。
- 既存の `tasks:read`（Muse が使用中）はこの一覧の 1 つとしてそのまま使える。`GET /api/muse/tasks` も `planning:read` で通るようにする（Step 1）。
- `/settings` の発行画面では、まとめ用の 3 つを上に出し、テーブルごとの 18 個は「詳細」に畳む。既存の `study:write` / `study:read` はそのまま。

| 状況 | ステータス | 本文 |
| :--- | :---: | :--- |
| ヘッダーなし・形式が不正・トークンが不一致 / 失効 | 401 | `{"error":"Unauthorized"}` |
| トークンは有効だが scope が足りない | 403 | `{"error":"Forbidden"}` |

---

## 5. エンドポイント

`<resource>` は `periods` / `goals` / `non-goals` / `projects` / `tasks` / `events`（URL では `non-goals`、scope と DB では `non_goals`）。

| メソッド | パス | 必要な操作 | 成功時 |
| :--- | :--- | :--- | :--- |
| GET | `/api/planning/<resource>` | read | 200 `{ "<resource>": [ ... ] }` |
| GET | `/api/planning/<resource>/:id` | read | 200 `{ "<単数形>": { ... } }` |
| POST | `/api/planning/<resource>` | write | 201 `{ "<単数形>": { ... } }` |
| PATCH | `/api/planning/<resource>/:id` | write | 200 `{ "<単数形>": { ... } }` |
| DELETE | `/api/planning/<resource>/:id` | delete | 200 `{ "deleted": { "id": "...", "archive_id": "..." } }` |

- キーの名前：一覧は複数形（`tasks`、`non_goals`）、1 件は単数形（`task`、`non_goal`）。
- `:id` が uuid の形式でなければ、DB に問い合わせずに **404**（Postgres の `22P02` エラーを 500 にしない）。
- 上の表にないメソッドは `405`、`Allow` ヘッダーに使えるメソッドを入れる。
- **すべての応答**に `Cache-Control: no-store`。

### 一覧の絞り込み（クエリ文字列）

| パラメータ | 使えるリソース | 意味 |
| :--- | :--- | :--- |
| `period_id` | goals / non-goals / projects / tasks | その Period のものだけ |
| `status` | goals / projects / tasks | カンマ区切りで指定した status のものだけ（例：`status=todo,in-progress`） |
| `project_id` | tasks | その Project のタスクだけ |
| `goal_id` | projects / tasks | その Goal に直接紐づくものだけ |
| `from` / `to` | events | `date` がこの範囲（両端を含む、`YYYY-MM-DD`）のものだけ |

- 知らないパラメータや形式の違う値は 400。
- events で `from` > `to` のときは 400（空の一覧にはしない）。
- 並び順：periods は `start_date` の降順、events は `date` の昇順、ほかは `deadline` の昇順（期限なしは最後）→ `priority`（`P0` が先、null は最後）→ `title` → `id`。
- 件数の上限は設けない（個人のデータで量が少ないため）。増えてきたらページングを足す。

---

## 6. 各リソースの項目と入力チェック

### 応答で返す項目

- DB の列名をそのまま使う（snake_case）。**`user_id` は返さない**。
- `notes` も返す（`/api/muse/tasks` と違い、計画系 API は全項目の読み書きが目的）。
- 日付は `YYYY-MM-DD`、日時は ISO 8601。

### 作成・更新で受け付ける項目

| リソース | 作成で必須 | 作成・更新で指定できる |
| :--- | :--- | :--- |
| periods | `name`、`start_date`、`end_date` | `name`、`start_date`、`end_date`、`notes` |
| goals | `period_id`、`title` | `period_id`、`title`、`deadline`、`priority`、`notes`、`status` |
| non_goals | `period_id`、`title` | `period_id`、`title`、`notes` |
| projects | `period_id`、`title` | `period_id`、`goal_id`、`title`、`deadline`、`priority`、`notes`、`status` |
| tasks | `period_id`、`title` | `period_id`、`project_id`、`goal_id`、`title`、`deadline`、`priority`、`notes`、`status` |
| events | `title`、`date` | `title`、`date`、`notes` |

- **`id` / `user_id` / `created_at` / `updated_at` は指定できない**（`events.updated_at` は更新時に API が今の時刻を入れる）。
- **表にない項目が含まれていたら 400**（タイプミスや想定外の書き込みを黙って無視しない）。
- `PATCH` は送った項目だけを変える。必須でない項目は `null` を送ると空にできる。必須の項目に `null` は 400。
- **項目が 1 つもない `PATCH`（`{}`）は 400**（何も変えずに 200 を返さない）。

### 値のルール

| 項目 | ルール |
| :--- | :--- |
| `title` / `name` | 文字列。前後の空白を除いて 1〜200 文字 |
| `notes` | 文字列または null。10,000 文字まで |
| `deadline` / `date` / `start_date` / `end_date` | `YYYY-MM-DD` で、実在する日付 |
| `start_date` と `end_date` | `start_date` ≤ `end_date`（更新で片方だけ変えるときも、変えた後の値で確かめる） |
| `priority` | `P0` / `P1` / `P2` / null |
| `status`（goals） | `todo` / `in-progress` / `done`（画面の型 `EntityStatus` に合わせる） |
| `status`（projects / tasks） | `todo` / `in-progress` / `pending` / `done`（画面の型 `ExtendedStatus` に合わせる） |
| `status` の既定値 | 作成時に指定がなければ `todo`（DB の既定値 `'To Do'` は使わない） |
| `period_id` / `goal_id` / `project_id` | uuid の形式で、**トークンのユーザーが持っている行**を指すこと。存在しない行と他のユーザーの行は区別せずに 400 |

- Project・Goal・Task が別々の Period を指していても、今の画面と同じく止めない（必要になったら検討する）。

---

## 7. 削除

### 退避してから消す

- 削除の直前に、消す行の中身を **退避用のテーブル `planning_deleted_records`** に保存する（Step 2 で作る）。

  | 列 | 中身 |
  | :--- | :--- |
  | `id` | uuid（応答の `archive_id`） |
  | `user_id` | 持ち主 |
  | `table_name` | `tasks` など |
  | `record_id` | 消した行の `id` |
  | `data` | 消した行の全列（jsonb） |
  | `detached` | 紐づけを外した子・関連データの一覧（jsonb。例：`{"tasks":["…"],"projects":["…"],"study_sessions":["…"]}`）。戻すときに使う |
  | `deleted_at` | 削除した時刻 |
  | `token_id` | 削除に使ったトークンの `id`（`api_tokens` への FK は `ON DELETE SET NULL`。トークンを消しても退避した行は残す） |

  - RLS を有効にし、`authenticated` には自分の行の SELECT だけを許す（`anon` は `revoke all`）。書き込みは `service_role` だけ。
  - 退避した行はずっと残す。戻すのは今のところ手作業（Claude Code が SQL で戻す）。
- **退避・紐づけの解除・削除は 1 つのトランザクションで行う**（途中で失敗したら全部取り消す）。supabase-js からはトランザクションを張れないので、Postgres の関数（RPC）にして、API から呼ぶ（Step 2）。関数の中でも `user_id` で絞り込む。`security definer` にする場合は `SET search_path = public, pg_temp` を付ける。

### リソースごとの動き

| リソース | 消すときの動き |
| :--- | :--- |
| tasks | 紐づいていた `study_sessions` の ID を `detached.study_sessions` に記録してから消す（`study_sessions.task_id` は DB の `ON DELETE SET NULL` で null になる） |
| projects | 子のタスクの `project_id` を null にし、紐づいていた `study_sessions` の ID とあわせて `detached.tasks` / `detached.study_sessions` に記録してから消す（`study_sessions.project_id` は DB が null にする） |
| goals | 子の Project とタスクの `goal_id` を null にし、紐づいていた `study_sessions` の ID とあわせて `detached.projects` / `detached.tasks` / `detached.study_sessions` に記録してから消す（`study_sessions.goal_id` は DB が null にする） |
| non_goals / events | そのまま消す |
| periods | 中身（Goal / Non-goal / Project / Task）が 1 つでもあれば **409** で消さない |

- Period の 409 の本文：`{"error":"Conflict","children":{"goals":1,"non_goals":0,"projects":3,"tasks":5}}`（件数だけ。中身は返さない）。
- 存在しない id・他のユーザーの id は 404（区別しない）。

---

## 8. エラーの形

| ステータス | 本文 | いつ |
| :--- | :--- | :--- |
| 400 | `{"error":"Bad Request","details":[{"field":"deadline","message":"…"}]}` | JSON でない、項目が不正、知らない項目・パラメータ、参照先が不正 |
| 401 | `{"error":"Unauthorized"}` | §4 |
| 403 | `{"error":"Forbidden"}` | §4 |
| 404 | `{"error":"Not Found"}` | id の行がない、または他のユーザーの行 |
| 405 | `{"error":"Method Not Allowed"}` ＋ `Allow` | §5 |
| 409 | `{"error":"Conflict", ...}` | §7 の Period |
| 500 | `{"error":"Internal Server Error"}` | DB のエラーなど |

- `details` の `message` は API が決めた固定の文言だけ（DB のエラー文は入れない）。
- 本文にもログにも、トークン・SQL・スタックトレース・キー・環境変数名を出さない。ログは固定の文言とエラーの種類だけ（`/api/muse/tasks` と同じ）。

---

## 9. 実装上の注意

- **Service Role で読み書きするので、すべての問い合わせを `.eq('user_id', <トークンの user_id>)` で絞り込む。** 作成時の `user_id` も API が入れる（リクエストからは受け取らない）。
- 参照先（`period_id` など）の持ち主の確認は、書き込みの前に API で行う（外部キーは同じ持ち主であることを保証しないため）。
- `service_role` に必要な GRANT を、本番 DB で確かめてから使う（[`../operations.md`](../operations.md) §3）。
- プロキシ（`src/utils/supabase/middleware.ts`）の Bearer 用パスに `/api/planning` を足す（`/api/muse` と同じ扱い）。
- 入力チェックは純粋な関数にして Vitest で確かめる。Route Handler は、認証・入力チェック・サービス層を順に呼ぶだけにする。

---

## 10. 運用

- 外部のツールごとに別のトークンを発行し、必要な scope だけを渡す（例：Muse は `planning:read` / `planning:write` / `planning:delete`、iOS ショートカットのタスク追加は `tasks:write` だけ）。
- 漏れたら `/settings` で失効させる。間違って消したデータは `planning_deleted_records` から戻せる。
- エージェントはトークンを発行しない。値を画面・ログ・コミット・PR に出さない。
