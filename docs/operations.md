# 運用ルール（本番 DB・マイグレーション・環境・開発フロー）

> ずっと守るルールをまとめたファイルです。一時的な状況や進捗は [`status.md`](./status.md) に書きます。
> `AGENTS.md` §3・§4 の恒久ルール（Git / PR、Supabase / セキュリティ）の詳細版です。両方に同じ内容を書かず、`AGENTS.md` には要点だけを置きます。

---

## 1. 本番 DB の状態

- 本番の Supabase プロジェクトは **`LifeOS`（ref: `yrrtrgedefzlkeqfcjyj`）**。同じ組織の `ypt-for-me` は移行元なので触らない（読み取りだけ。切り替え後にアーカイブする。[`study/design.md`](./study/design.md) §8.6）。YPT-for-me アプリは切り替え後、専用の DB ユーザー `ypt_app` で `LifeOS` の `study_*` テーブルに接続する。
- `public` のテーブルはすべて RLS が有効で、ポリシーの条件は `(select auth.uid()) = user_id`。**`anon`（ログインしていない状態）には、`study_realtime_signals` の SELECT を除き、どのテーブルにも権限もポリシーもない。**
- **DB ユーザー `ypt_app`**（YPT-for-me 用・[`study/design.md`](./study/design.md) §8.3）：`study_settings` / `study_categories` / `study_spots` / `study_sessions` だけに GRANT があり、RLS は `user_id = current_setting('app.user_id')`。`study_sessions` の `goal_id` / `project_id` / `task_id` は書けない。パスワードはリポジトリに置かず、YPT-for-me の Vercel の環境変数にだけ置く。MCP の DB ユーザー（`postgres`）は `ypt_app` に `SET ROLE` できない（作成者として ADMIN だけを持つ）。本番で `ypt_app` の権限を確かめるときは、`begin; grant ypt_app to current_user; set local role ypt_app; …; rollback;` のようにトランザクション内で一時的に付けて、最後に必ず rollback する。

| テーブル | `authenticated`（ログインユーザー）に許可していること | 備考 |
| :--- | :--- | :--- |
| `goals` / `non_goals` / `periods` / `projects` / `tasks` / `events` | 自分の行に対して全操作 | 計画系。2026-11-28 に `anon` のポリシー・権限を削除済み。`service_role` は 6 テーブルすべてに SELECT / INSERT / UPDATE / DELETE（2026-12-03 に計画系 API Step 2 で付与。その前は SELECT だけ、さらに前は SELECT もなく Service Role での読み取りが失敗していた） |
| `planning_deleted_records` | **自分の行の SELECT だけ** | 計画系 API の削除時の退避先（2026-12-03 作成）。書き込みは `service_role` の SELECT / INSERT だけで、UPDATE / DELETE は付けていない（退避した行はずっと残す）。削除は関数 `delete_planning_record` で行い、実行権限は `service_role` だけ |
| `api_tokens` | **SELECT（`token_hash` 以外の列のみ）と DELETE だけ** | INSERT と UPDATE は `service_role` のみ |
| `study_settings` | 自分の行に対して全操作 | `updated_at` はトリガーで自動更新 |
| `study_categories` | 自分の行に対して全操作 | `(user_id, name)` がユニーク |
| `study_spots` | 自分の行に対して全操作 | `(user_id, name)` がユニーク |
| `study_sessions` | 自分の行に対して全操作 | Realtime publication に追加済み。`goal_id` / `project_id` / `task_id` の外部キーは `ON DELETE SET NULL` |
| `study_realtime_signals` | なし（**`anon` に SELECT だけ**、ポリシー `using (true)`） | YPT-for-me の公開ダッシュボード用（中身は `user_id` と `updated_at` だけ）。`study_sessions` の行ごとのトリガー `bump_study_realtime_signal`（`SECURITY DEFINER`）だけが書き込む。Realtime publication に追加済み |

---

## 2. DB マイグレーションの運用

- マイグレーションファイルは `supabase/migrations/` に置く。**本番への適用は Claude Code が Supabase MCP（`apply_migration`）で行う**か、SQL Editor から手動で行う。
- **`supabase db push` は使わない。** リポジトリのファイル名と Supabase 側の履歴のバージョン番号が一致していないため、同じマイグレーションを二重に適用しようとする。
- **Supabase の GitHub 連携（Branching / PR の「Supabase Preview」チェック）は使わない。** `db push` と同じ理由で、連携が流すマイグレーションは失敗する（`MIGRATIONS_FAILED` になっていた）うえ、設定によっては main への push で本番にマイグレーションを流そうとする。2026-12-03 に連携を外した。もう一度つなぐ場合は、先にファイル名と履歴番号をそろえること。

  | リポジトリのファイル | Supabase 側の履歴 |
  | :--- | :--- |
  | `20261127134700_create_study_and_api_tokens.sql` | `20261127062008` |
  | `20261127153000_revoke_rls_auto_enable_execute.sql` | `20261127062137` |
  | `20261127170000_drop_anon_policies_on_planning_tables.sql` | `20261128135903` |
  | `20261203100000_grant_select_planning_tables_to_service_role.sql` | `20261203005519` |
  | `20261203120000_planning_api_grants_archive_and_delete_rpc.sql` | `20261203071448` |
  | `20261211120000_ypt_app_role_and_realtime_signals.sql` | `20261211040257` |

  `20261008133300_create_events.sql` と `add_rls_policies.sql` は、履歴に残らない形で手動適用されたもの。新しく適用したら、この表に 1 行足す。
- 本番には `ensure_rls` というイベントトリガーがあり、`public` に作ったテーブルは **RLS が自動で有効になる**。ポリシーを書き忘れると誰も読み書きできないテーブルになる。
- Supabase は新しいテーブルに `anon` の全権限を自動で付ける。新しいテーブルを作るときは **`revoke all on table ... from anon;` を明示**し、`anon` 向けのポリシーは作らない（`20261127134700_create_study_and_api_tokens.sql` が手本）。
- 本番のデータを書き換える作業（移行スクリプトの実行など）も、マイグレーションと同じく Claude Code と手順を確認してから行う。

---

## 3. 秘密情報・Service Role

- `SUPABASE_SERVICE_ROLE_KEY` に **`NEXT_PUBLIC_` を絶対に付けない**（付けるとブラウザに漏れる）。新しい API キー方式では Secret key（`sb_secret_...`）がこれにあたる。
- Service Role のクライアント（`src/utils/supabase/admin.ts`）は先頭に `import 'server-only'` を書き、クライアントコンポーネントから読み込めないようにする。
- **Service Role で新しいテーブルを読み書きするときは、`service_role` にそのテーブルの権限（GRANT）があるかを本番 DB で確かめる。** RLS を無視できても、GRANT がなければ失敗する（`tasks` などで実際に起きた。`select grantee, privilege_type from information_schema.role_table_grants where table_name = '…'`）。単体テストは Supabase をモックにしているので、これは捕まえられない。
- Service Role は RLS を無視するので、使う場所では**必ず `.eq('user_id', userId)` で絞り込む**。Study API では `getStudySupabaseClient(auth)` を使い、Bearer トークンのときだけ Service Role、Cookie のときは RLS が効く通常のクライアントにする。

---

## 4. 環境（Vercel・ローカル）

- **環境変数**：`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SERVICE_ROLE_KEY` は、Vercel の Production と Preview の両方に設定済み。ローカルは `.env.local`（ひな形は `.env.example`）。
- **Preview は本番と同じ Supabase（`LifeOS`）に繋がる。** Preview で作ったテストデータは確認後に削除する。
- **Preview でのログイン**：パスキーはドメインに紐づくので Preview では使えない。メールのログインリンクを使う（Supabase の Redirect URLs に `https://lifeos-*-sora0311.vercel.app/**` を追加済み）。
- **`NEXT_PUBLIC_` で始まる変数はビルド時に埋め込まれる。** Vercel で変えたら Redeploy が必要。
- **大学の学内 Wi-Fi からは、Postgres の直接接続（5432 / 6543 番）がつながらない**（2026-12-11 に確認。443 番は通る）。`ypt_app` での接続確認（YPT-for-me の `npm run db:check`）は学外の回線で行う。Supabase の API（supabase-js・移行スクリプト）は 443 番なので学内でも使える。

---

## 5. 開発フロー（Claude Code と Antigravity の使い分け）

```mermaid
flowchart LR
  A["Claude Code で実装<br/>（lint・test・build を通す）"] --> B["PR を作成"]
  B --> C["PR に /review とコメント<br/>（code-reviewer がレビュー）"]
  C --> D["Antigravity が PR をレビュー"]
  D -- 指摘あり --> E["Claude Code が同じブランチに修正コミット"]
  E --> C
  D -- 問題なし --> F{"ユーザーがマージを指示"}
  F --> G["マージ → docs/status.md を更新"]
```

- **2026-12-03 から、Claude Code が実装し、Antigravity がレビューする分担にした**（Antigravity の利用枠を、実装より軽いレビューに回すため。MCP サーバーの Step 1 から）。Claude Code は実装・ローカル検証・PR 作成・修正に加えて、これまでどおり本番 DB の適用と、ユーザーの指示でのマージを行う。
  - Antigravity の利用枠が足りないときは、`/review`（code-reviewer）とユーザーの判断でレビューの代わりにする。**書いた Claude Code 自身のレビューだけではマージしない。**
  - これまでの分担の記録：Muse 連携は Claude Code が実装・Antigravity がレビュー、計画系 API は Antigravity が実装・Claude Code がレビュー（どちらも完了済み）。
- **1 Step = 1 ブランチ = 1 PR**。ブランチは最新の `main` から切る。命名は `feat/study-XX-<slug>`（Muse 連携は `feat/muse-XX-<slug>`、計画系 API は `feat/planning-XX-<slug>`、MCP サーバーは `feat/mcp-XX-<slug>`）。
- **PR 作成前のチェック**：`npm run lint` / `npm test`（Vitest）/ `npm run build` が通ること。
- **PR の説明**には「変更内容」「確認手順」「設計書との対応箇所」を書く。
- **`/review` によるレビュー**：PR に `/review` とコメントすると、常駐ツール [code-reviewer](https://github.com/sora-0311-1131/code-reviewer) 経由で Claude Code がレビューを投稿する。`/review セキュリティ重視で` のように指示も足せる。PR の作成時や push では動かないので、修正後にもう一度見てほしいときは再度コメントする。
- **マージ**：ユーザーの明示的な指示があるときだけ。マージ後は `docs/status.md` を更新する。マージ済みブランチは削除する（Claude Code のクラウドセッションからはブランチを削除できないので、GitHub の「Automatically delete head branches」をオンにするか手動で消す）。

---

## 6. その他

- **Next.js 16**：学習データとは API が違う箇所がある。実装の前に `node_modules/next/dist/docs/` を確認する（middleware の書き方も含む）。
- **リポジトリ名**：旧名 `Personal-Dashboard` から **`LifeOS`** に変わった。`origin` は `https://github.com/sora-0311-1131/LifeOS.git`。
- **祝日判定（`src/lib/study/time.ts`）**：2020 年以降のみ対応（Study の利用開始は 2026 年なので移行データも範囲内）。祝日法が改正されたら `getJapaneseHolidaysForYear()` とテストを更新する。
