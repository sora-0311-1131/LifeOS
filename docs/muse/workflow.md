# Muse 連携ワークフロー

[`tasks-api.md`](./tasks-api.md) の仕様を、**1 ステップ = 1 ブランチ = 1 PR** で段階的に実装するためのワークフローです。
進捗はここでは管理しません。どこまで終わったかは [`../status.md`](../status.md) を見てください。

---

## 進行ルール（このワークフロー共通）

**このワークフローでは役割を逆にする。Claude Code が実装し、Antigravity がレビューする。**（通常の分担は [`../operations.md`](../operations.md) §5）

```mermaid
flowchart LR
  A["1. main 最新化 & ブランチ作成"] --> B["2. Claude Code が実装 & ローカル検証\n(lint / build / test)"]
  B --> C["3. Claude Code が push & PR 作成"]
  C --> D["4. Antigravity がレビュー"]
  D -- 修正あり --> E["5. Claude Code が同じブランチで修正 & 再 push"]
  E --> D
  D -- 承認 --> F["6. ユーザーの指示で Claude Code がマージ\n& docs/status.md 更新 & 次 Step へ"]
```

- **ブランチ命名規則**：`feat/muse-XX-<slug>`（docs だけの Step は `docs/muse-XX-<slug>`）
- **PR ベース**：常に最新の `main`（前の Step のマージ後に次のブランチを切る）
- **PR 作成時の必須チェック**：
  - `npm run lint` / `npm run build` / `npm test` が通ること（docs だけの Step は除く）
  - PR 説明に「変更内容」「確認手順」「仕様書との対応箇所」を書くこと
- **やらないこと**：依存パッケージの追加、DB スキーマの変更、書き込み API の追加
- **マージ**：ユーザーの明示的な指示があるときだけ
- **トークン**：エージェントは発行しない。値を画面・ログ・コミット・PR に出さない

---

## ロードマップ

| Step | ブランチ | ゴール | 触るところ |
| :--- | :--- | :--- | :--- |
| 0 | `docs/muse-00-spec` | 仕様・ワークフロー・役割の入れ替えを `main` に入れる | docs のみ |
| 1 | `feat/muse-01-scope-api` | サーバーが `tasks:read` の scope を受け付ける | トークン API |
| 2 | `feat/muse-02-scope-ui` | `/settings` で scope を選んで発行できる | 画面 |
| 3 | `feat/muse-03-proxy` | `/api/muse/*` が `/login` へリダイレクトされない | プロキシ |
| 4 | `feat/muse-04-tasks-service` | タスクを取得して整形する処理（API の入口はまだ作らない） | サービス層 |
| 5 | `feat/muse-05-tasks-route` | `GET /api/muse/tasks` を公開する | Route Handler |
| 6 | `feat/muse-06-local-verify` | 本番で確認し、結果を docs に残す（Muse に設定するトークンで確かめる） | スクリプト・docs |

どの Step も、それだけで `main` に入れて問題ない大きさにしている。

---

## ステップ詳細

### Step 0：仕様を `main` に入れる
- **内容**：
  - `docs/muse/tasks-api.md`（仕様）と `docs/muse/workflow.md`（このファイル）を新規作成。
  - `docs/operations.md` §5 に、このワークフローでは役割を逆にすることを追記。
  - `docs/README.md` に `docs/muse/` を追加。`docs/status.md` に「Muse 連携」の節を追加。
- **完了条件**：Antigravity が仕様を読み、レビューの前提として合意していること。

### Step 1：トークン API が `tasks:read` を受け付ける
- **内容**：
  - 許可する scope の一覧と入力チェックを `src/lib/api-tokens/scopes.ts` に切り出し（Step 2 の画面でも使う）、`tasks:read` を追加。`src/app/api/settings/tokens/route.ts` はそれを使う。scope 指定なしの既定値は `study:write` のまま。
- **検証（Vitest）**：許可していない scope → 400、空の配列 → 400、`tasks:read` のみ → 受け付ける、指定なし → `study:write`、重複は 1 つにまとめる。
- **完了条件**：既存の Study API の scope チェックに影響がないこと（`study:write` のトークンで Start / Stop がこれまでどおり動く）。

### Step 2：`/settings` で scope を選べる
- **内容**：
  - `src/components/settings/ApiTokenManager.tsx` の発行フォームに、`study:write` / `study:read` / `tasks:read` のチェックボックスと短い説明を追加。
  - 初期状態は `study:write` だけチェックあり。1 つも選んでいないときは発行ボタンを押せない。
  - 選んだ scope を `POST /api/settings/tokens` に送る。発行後は scope の選択を初期状態に戻す。一覧の scope 表示は既存のまま使う。
  - チェックの切り替えは `src/lib/api-tokens/scopes.ts` の `toggleScope`（並び順は `API_TOKEN_SCOPES` の順に固定）で行い、Vitest で確かめる。
- **検証（ユーザーの実機）**：`tasks:read` だけのトークンを発行でき、一覧にその scope が出ること。確認に使ったトークンは失効させる。

### Step 3：プロキシの例外に `/api/muse/*` を追加
- **内容**：
  - `src/utils/supabase/middleware.ts` の `isBearerCapableApiPath` に `/api/muse` を追加（`isSelfAuthenticatedApiPath` はこれを含むので、ログインしていなくても `/login` へリダイレクトされず、Bearer ヘッダーがあるときはセッション更新も飛ばす）。`/api/museum` のような似た名前のパスは対象にしない。
  - `/api/study` の挙動は変えない。
- **検証**：ログインしていない状態で `/api/muse/xxx` にアクセスすると、`/login` へのリダイレクトではなく 404 になること（Route はまだない）。Vitest（`@supabase/ssr` をモック）とローカルの `next dev` への curl で確かめる。

### Step 4：タスク取得のサービス層
- **内容**：
  - `src/lib/muse/tasks-service.ts` に `listOpenTasks(supabase, userId)` を作る。
    - 必ず `.eq('user_id', userId)`、`.neq('status', 'done')`。
    - Project / Goal / Period を外部キーの埋め込みで名前付きで取得。
    - 並び順：`deadline` 昇順（null は最後）→ `priority` 昇順（null は最後）→ `title`。
    - 整形：`estimated_minutes: null` を付ける。`notes` は含めない。
    - 埋め込んだ Project / Goal / Period は `user_id` を確かめ、他のユーザーのものなら null にする。
    - 失敗時は内部情報を含まない結果の型（`{ ok: false }`）を返す。
- **検証（Vitest、偽のクライアント）**：`user_id` の条件が必ず付く、`done` を除く、並び順、整形の形、Project / Goal なしで null、DB エラーのメッセージが外に漏れない。

### Step 5：`GET /api/muse/tasks`
- **内容**：
  - `src/app/api/muse/tasks/route.ts` を作る。
    - Bearer 専用。Authorization ヘッダーがなければ Cookie の確認に進まず 401。
    - `resolveStudyAuth(request, { requiredScope: 'tasks:read' })` で認証。本文は `Unauthorized` / `Forbidden` だけ。
    - Service Role で Step 4 の処理を呼び、`{ tasks }` を返す。
    - POST / PUT / PATCH / DELETE は 405 と `Allow: GET`。
    - すべての応答に `Cache-Control: no-store`。
    - 予期しない例外も 500 の固定文言にし、ログにはエラーの種類（`Error` など）だけを出す（メッセージに環境変数名などが入りうるため）。
- **検証（Vitest、認証とサービスはモック）**：トークンなし → 401、不正なトークン → 401、`study:write` → 403、正しいトークン → 200、POST → 405、すべての応答に `no-store`、500 の本文が固定の文言。

### Step 6：本番で確かめて結果を残す
- **方針の変更（2026-12-03）**：ローカルではなく、本番（`https://lifeos-sora.vercel.app`）で確かめる。Step 5 は本番に反映済み。Muse に設定する本物のトークンでそのまま確かめるので、確認用のトークンを別に作って失効させる手間もない。もとの「本番確認（PR なし）」もこの Step にまとめる。
- **内容**：
  - 確認用のスクリプト `scripts/muse/verify-tasks-api.mjs` を追加（curl の代わり。このリポジトリには `jq` がないため Node で書く）。トークンの値とタスクのタイトルは出さず、ステータスコード・ヘッダー・件数と PASS / FAIL だけを出す。引数の URL を変えればローカルでも使える。
  - トークンの発行とスクリプトの実行はユーザーが行う。トークンの値はエージェントにも docs にも出さない。
  - 結果を `docs/status.md` に記録。
- **手順**：
  1. 本番の `https://lifeos-sora.vercel.app/settings` にログインし、`tasks:read` **だけ**のトークンを 1 つ発行する（名前の例：`Muse`）。表示されたトークンはその場でコピーする（二度と表示されない）。
  2. ターミナルで、トークンを画面にもシェルの履歴にも残さない形で読み込む（貼り付けても表示されない）：

     ```bash
     read -rs MUSE_TASKS_TOKEN && export MUSE_TASKS_TOKEN
     ```
  3. リポジトリのフォルダでスクリプトを実行する（WSL で `node` が見つからないときは `~/.nvm/versions/node/v26.13.0/bin/node` を使う）：

     ```bash
     node scripts/muse/verify-tasks-api.mjs https://lifeos-sora.vercel.app
     ```
  4. 出力（PASS / FAIL の一覧）を共有する。トークンの値は出ない。
  5. 同じトークンを Muse に設定する（`Authorization: Bearer <token>`、URL は `https://lifeos-sora.vercel.app/api/muse/tasks`）。終わったら `unset MUSE_TASKS_TOKEN`。
  6. 翌朝のブリーフで、Muse が実際にタスクを読めていることを確かめる。`/settings` の「最終利用」が更新されていれば、Muse から呼ばれている。
- **確かめること**：トークンなし・不正なトークン → 401（本文は固定の文言、`no-store`）、`tasks:read` → 200・`no-store`・`{ tasks }` だけ・`done` なし・仕様のキーだけ（`notes` / `user_id` なし）・`estimated_minutes` が null・並び順、POST → 405・`Allow: GET`・`no-store`。
- **省いた確認**：`study:write` のトークンで 403 になることは、本番では確かめない（Step 5 の Vitest で確認済み）。本番 DB のユーザーは 1 人なので、「他のユーザーのタスクが混ざらない」ことは Step 4 の Vitest（`user_id` の条件と埋め込みの持ち主の確認）で保証する。
- **トークンの扱い**：漏れたら `/settings` で失効させ、発行し直して Muse の設定を差し替える。
