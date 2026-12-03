# 計画系 API ワークフロー

[`spec.md`](./spec.md) の仕様を、**1 ステップ = 1 ブランチ = 1 PR** で段階的に実装するためのワークフローです。
進捗はここでは管理しません。どこまで終わったかは [`../status.md`](../status.md) を見てください。

---

## 進行ルール（このワークフロー共通）

**通常の分担（[`../operations.md`](../operations.md) §5）どおり、Antigravity が実装し、Claude Code がレビュー・本番 DB 適用・マージを行う。**

```mermaid
flowchart LR
  A["1. main 最新化 & ブランチ作成"] --> B["2. Antigravity が実装 & ローカル検証\n(lint / build / test)"]
  B --> C["3. Antigravity が push & PR 作成"]
  C --> D["4. Claude Code がレビュー\n(claude-review + ローカル確認)"]
  D -- 修正あり --> E["5. Antigravity が同じブランチで修正 & 再 push"]
  E --> D
  D -- 問題なし --> F{"6. ユーザーの指示で Claude Code がマージ\n(Step 2 は本番 DB 適用も)\n& docs/status.md 更新 & 次 Step へ"}
```

- **ブランチ命名規則**：`feat/planning-XX-<slug>`（docs だけの Step は `docs/planning-XX-<slug>`）
- **PR ベース**：常に最新の `main`
- **PR 作成時の必須チェック**：`npm run lint` / `npm run build` / `npm test` が通ること（docs だけの Step は除く）。PR 説明に「変更内容」「確認手順」「仕様書との対応箇所」を書く
- **本番 DB の変更**（Step 2）は、ユーザーの承認を得てから Claude Code が Supabase MCP で適用する。`supabase db push` は使わない
- **Service Role で新しいテーブルや操作を使う前に、本番の GRANT を確かめる**（Muse Step 6 の教訓。[`../operations.md`](../operations.md) §3）
- **マージ**：ユーザーの明示的な指示があるときだけ
- **トークン**：エージェントは発行しない。値を画面・ログ・コミット・PR に出さない

---

## ロードマップ

| Step | ブランチ | ゴール | 触るところ |
| :--- | :--- | :--- | :--- |
| 0 | `docs/planning-00-spec` | 仕様・ワークフローを `main` に入れる | docs のみ |
| 1 | `feat/planning-01-scopes` | まとめ用とテーブルごとの scope を追加し、`/settings` で選べるようにする | scope・発行画面・認証 |
| 2 | `feat/planning-02-db` | `service_role` の GRANT、退避用テーブル、削除用の関数 | マイグレーション（本番適用あり） |
| 3 | `feat/planning-03-foundation` | プロキシの例外と、共通の部品（認証・入力チェック・エラー応答） | プロキシ・共通モジュール |
| 4 | `feat/planning-04-tasks` | `/api/planning/tasks` | Route Handler・サービス層 |
| 5 | `feat/planning-05-projects` | `/api/planning/projects` | 同上 |
| 6 | `feat/planning-06-goals` | `/api/planning/goals` | 同上 |
| 7 | `feat/planning-07-periods` | `/api/planning/periods`（409 を含む） | 同上 |
| 8 | `feat/planning-08-non-goals-events` | `/api/planning/non-goals` と `/api/planning/events` | 同上 |
| — | （PR なし） | 本番で確認・記録（テスト用 Period で作成・更新・削除を確認、Muse にトークン設定） | — |

どの Step も、それだけで `main` に入れて問題ない大きさにしている。Step 4 以降は、Step 1〜3 がマージされていることが前提。

---

## ステップ詳細

### Step 0：仕様を `main` に入れる
- **内容**：`docs/planning-api/spec.md` と `docs/planning-api/workflow.md` を新規作成。`docs/README.md`・`docs/operations.md`・`docs/status.md` を更新。
- **完了条件**：Antigravity と Claude Code が仕様を共有し、以降の実装・レビューの前提として合意していること。

### Step 1：scope を追加して選べるようにする
- **内容**：
  - `src/lib/api-tokens/scopes.ts` に、まとめ用 3 個とテーブルごと 18 個の scope を追加。「テーブルごとの scope か、同じ操作のまとめ用 scope（または `*`）」で判定する関数（例：`hasPlanningScope(scopes, resource, action)`）を作る。
  - 認証（`src/lib/study/auth.ts` の `resolveStudyAuth`）が「どれか 1 つを持っていれば通す」判定をできるようにする。既存の呼び出しの挙動は変えない。
  - `GET /api/muse/tasks` を `tasks:read` か `planning:read` で通るようにする。
  - `/settings` の発行画面：まとめ用の 3 つを上に出し、テーブルごとの 18 個は「詳細」に畳む。`study:*` はそのまま。
- **検証（Vitest）**：判定の関数（テーブルごと・まとめ用・`*`・別の操作では通らない・別のテーブルでは通らない）、発行 API が新しい scope を受け付けること、既存の `study:write` の判定が変わらないこと。
- **検証（ユーザーの実機）**：発行画面でまとめ用とテーブルごとの scope を選んで発行できること。

### Step 2：DB の変更（本番適用あり）
- **内容**：マイグレーション 1 本にまとめる。
  - `service_role` に、6 テーブルの必要な権限（SELECT / INSERT / UPDATE / DELETE）を付与。適用前に本番の現状を確かめ、足りないものだけを足す。
  - 退避用テーブル `planning_deleted_records`（[`spec.md`](./spec.md) §7）。RLS を有効にし、`authenticated` は自分の行の SELECT だけ、`anon` は `revoke all`。
  - 削除用の関数（RPC）：退避・紐づけの解除・削除を 1 つのトランザクションで行う。引数に `user_id` を取り、その中でも必ず絞り込む。実行権限は `service_role` だけに付ける（`public` / `anon` / `authenticated` からは `revoke execute`）。Period は中身があれば削除せず、件数を返す。
- **検証**：本番に適用する前に、SQL で関数の動き（退避される・紐づけが外れる・他のユーザーの行は消えない・Period の中身があれば止まる）を、トランザクションを張って最後に取り消す形で確かめる。適用後、GRANT と RLS を確かめる。
- **完了条件**：ユーザーの承認を得て本番に適用し、`docs/operations.md` の権限の表とマイグレーションの対応表を更新。

### Step 3：プロキシの例外と共通の部品
- **内容**：
  - `src/utils/supabase/middleware.ts` の Bearer 用パスに `/api/planning` を追加（`/api/planning-x` のような似たパスは対象外）。
  - `src/lib/planning/` に共通の部品：Bearer 専用の認証と scope の判定、JSON の読み取り、値のルール（[`spec.md`](./spec.md) §6）の入力チェック、参照先の持ち主の確認、エラー応答（固定の文言・`no-store`）、並び順。
- **検証（Vitest）**：入力チェックの各ルール、知らない項目は 400、参照先が他のユーザーなら 400、エラー応答の形と `no-store`、プロキシのパス判定。

### Step 4〜8：リソースごとの API
- **内容**（リソースごとに同じ形）：`src/app/api/planning/<resource>/route.ts`（GET 一覧・POST）と `src/app/api/planning/<resource>/[id]/route.ts`（GET・PATCH・DELETE）、`src/lib/planning/<resource>-service.ts`。
  - Step 4 tasks：`project_id` / `goal_id` / `period_id` の持ち主の確認、`status` に `pending` を含む。
  - Step 5 projects：削除時に子のタスクの `project_id` を null にする（関数を使う）。
  - Step 6 goals：削除時に子の Project とタスクの `goal_id` を null にする。`status` に `pending` を含まない。
  - Step 7 periods：`start_date` ≤ `end_date`、中身があれば削除は 409。
  - Step 8 non-goals / events：単純な CRUD。events は `updated_at` を更新し、`from` / `to` で絞り込める。
- **検証（Vitest）**：401 / 403（テーブルごとの scope とまとめ用の両方）/ 404（他のユーザーの id）/ 400（各ルール）/ 201・200 の形 / 削除の応答と関数の呼び出し / 405 / すべてに `no-store` / 500 で内部情報が出ないこと。各 Step で、ローカルの `next dev` に tokenless の curl（401・405）も送る。

### 本番確認（PR なし）
- **内容**：Step 8 のマージ・本番反映後、本番でテスト用の Period を作り、その中だけで作成・更新・削除を一通り試して最後に Period ごと片付ける（本物のデータには触れない）。確認用スクリプトの PR は作らない。
- **手順**：ユーザーが本番で計画系の scope を持つトークンを発行して Muse に設定し、実際に書き込めることを確認する。結果を `docs/status.md` に記録する。
