# 現在地と残タスク

> 進捗はこのファイルだけで管理します。PR をマージしたとき・本番 DB に適用したとき・残タスクが増減したときは、その作業の PR の中でここを更新してください。
> 最終更新: 2026-12-11（Study の方針変更：YPT-for-me を継続し、DB のみ統合）

---

## 0. 最重要ルール：YPT-for-me は使い続ける。LifeOS とは DB だけを統合する

**2026-12-11 に方針を変更した。** 2026-12-07 の LT は終わった。YPT-for-me（https://ypt-for-me.vercel.app）を Study の本体として使い続け、LifeOS とは **DB だけ**を統合する（設計は [`study/design.md`](./study/design.md) §8、Step は [`study/workflow.md`](./study/workflow.md) Phase 5）。

- **打刻・集計・補正・管理・公開ダッシュボードは YPT-for-me。** iOS ショートカットの送信先も YPT-for-me のまま変えない。
- **Supabase は `LifeOS` 1 つにまとめる。** YPT-for-me は、Study のテーブルだけを触れる DB ユーザー `ypt_app` で LifeOS の DB に直接つなぐ（Service Role キーは渡さない）。
- **LifeOS の `/study` は閲覧と Goal / Project / Task の紐付けだけ**にする（Step 19 で打刻・編集・管理の画面と API を外す）。
- **切り替えの日までは、今の YPT-for-me（`ypt-for-me` の DB）で打刻を続ける。** 旧 DB のログは削除も書き換えもしない（最後の同期で LifeOS に取り込む）。LifeOS 側の移行済みデータも編集しない（最後の同期で上書きされる。`goal_id` / `project_id` / `task_id` は上書きしない）。
- 初回の移行（過去ログのコピー）は 2026-11-30 に実施済み（設定 1・カテゴリ 5・スポット 5・セッション 24 件）。2026-12-11 時点で YPT は 67 件、LifeOS は 24 件のまま（LifeOS で作ったテストデータはなし）。

---

## 1. 次にやること

1. **Step 17**：完了（2026-12-11 本番適用・`ypt_app` のパスワード設定済み。パスワードは YPT-for-me の Vercel の環境変数にだけ置く）。
2. **Step 18a〜18e**：YPT-for-me（別リポジトリ）を LifeOS の DB 向けに小分けで改修する。PR は YPT-for-me の `integration/lifeos-db` に積み、切り替えの日に `main` へマージする（それまで本番は旧 DB のまま）。
3. **切り替えの日**（[`study/design.md`](./study/design.md) §8.6）：
   1. YPT の計測を止める（切り替えが終わるまで打刻しない）
   2. 最後の同期：`migrate.mjs --execute --update-existing` → `verify.mjs` で完全一致（[`scripts/migrate-ypt/README.md`](../scripts/migrate-ypt/README.md) ②。本番 DB の操作は Claude Code が行う。[`operations.md`](./operations.md) §2）
   3. YPT-for-me の本番環境変数を LifeOS の DB 向けに変えてデプロイ
   4. NFC で Start / Stop、公開ダッシュボードのリアルタイム更新、管理画面を実機で確認
4. **Step 19**：LifeOS の `/study` を閲覧と紐付けだけにする。
5. **Step 20**：数日問題がなければ `ypt-for-me` の Supabase プロジェクトをアーカイブする。

- LifeOS の画面の実機確認（Step 10〜16 で「未実施」のもの）は、Step 19 で画面を絞ったあとに、残る画面（閲覧・事後紐付け・Plan × Actual のバッジ）だけ確認する。

---

## 2. 進捗

| Phase | Step | 内容 | 状態 |
| :--- | :--- | :--- | :--- |
| 準備 | 0 | 設計書・ワークフローを `main` に取り込み | ✅ PR #26 |
| 1. DB & 認証基盤 | 1 | DB マイグレーションと `src/types/study.ts` | ✅ PR #27、本番 DB 適用済み |
| | （追加） | `rls_auto_enable()` の EXECUTE 権限削除 | ✅ PR #29、本番 DB 適用済み |
| | 2 | 認証基盤（Service Role・2 レーン認証・Middleware の例外） | ✅ PR #32 |
| | 3 | API トークン管理エンドポイント | ✅ PR #33、本番で動作確認済み |
| | 4 | `/settings` の API トークン管理 UI | ✅ PR #34 |
| 2. ロジック・API・移行 | 5 | Vitest 導入と純粋ロジックの移植 | ✅ PR #35 |
| | 6 | Study サービス層の移植（`userId` スコープ化） | ✅ PR #36 |
| | 7 | 打刻・同期 API（status / start / stop / toggle / sync） | ✅ PR #37 |
| | （追加） | 計画系テーブルの `anon` ポリシー・権限削除 | ✅ PR #38、本番 DB 適用済み（2026-11-28） |
| | 8 | ダッシュボード・分析・管理 CRUD API | ✅ PR #40 |
| | 9 | 既存 YPT データ移行スクリプト & 突合検証 | ✅ PR #42、過去ログの初回移行済み（2026-11-30） |
| 3. `/study` UI & トップ統合 | 10 | `/study` シェル・Sidebar・LT マスク・Realtime | ✅ PR #44（Realtime の実機確認は未実施） |
| | 11 | Overview タブ（タイマー・KPI・科目別内訳・手動 Start / Stop） | ✅ PR #45 |
| | 12 | History タブ（一覧・要確認補正・インライン編集・事後紐付け） | ✅ PR #46 |
| | 13 | Analytics タブ（草カレンダー・ヒートマップ・時限 / スポット / 天気・気圧分析） | ✅ PR #48（実データの集計は検証済み、画面の実機確認は未実施） |
| | 14 | Manage タブ（カテゴリ・スポット・Study 設定）・トップの「Study Today」カード | ✅ PR #50（画面の実機確認は未実施） |
| 4. Plan × Actual 連携 | 15 | Tasks / Projects からのタイマー起動・累計学習時間バッジ | ✅ PR #51（画面の実機確認は未実施） |
| | 16 | Period / Goal / Project 別の学習時間の集計・Analytics 統合（`/periods`・`/goals` のバッジ、Goal の累計は `/goals` と Analytics で同じ引き継ぎ規則） | ✅ PR #53（画面の実機確認は未実施） |
| 5. DB のみ統合 | （docs） | 方針変更（YPT-for-me 継続・DB のみ統合）を docs に反映 | ✅ PR #81 |
| | 17 | `ypt_app` ロール・RLS・公開用 Realtime シグナル（本番 DB 適用） | ✅ PR #82。**本番適用 2026-12-11・履歴 `20261211040257`**。本番で `ypt_app` の権限を確認済み（自分の行だけ見える・`app.user_id` なしでは 0 件・`goals` / `periods` / `api_tokens` / `auth.users` は拒否・`goal_id` の UPDATE は拒否、anon はシグナルを読める）。`ypt_app` のパスワードは 2026-12-11 にユーザーが設定済み（リポジトリ・会話には残していない）。シグナルは次にセッションが変わったときに初めて行ができる |
| | 18a | YPT-for-me：LifeOS DB 接続の共通部品（postgres.js・`withUserTransaction`・フェイク DB・`npm run db:check`） | ✅ [YPT-for-me PR #29](https://github.com/sora-0311-1131/YPT-for-me/pull/29)（`integration/lifeos-db` にマージ）。本番 DB への接続確認（`npm run db:check`）は未実施：大学の学内 Wi-Fi が外向きの 5432 / 6543 番をふさいでいるらしく、接続がタイムアウトした（2026-12-11）。学外の回線（テザリング・自宅）で後日確認する。Vercel からの接続には影響しない |
| | 18b | YPT-for-me：打刻・同期・補正（`study-service` / `study-sync` / `/api/study/*`）を LifeOS の DB に書き換え | ✅ [YPT-for-me PR #30](https://github.com/sora-0311-1131/YPT-for-me/pull/30)（`integration/lifeos-db` にマージ）。本番 DB での動作確認は未実施（読み取りは 18c のプレビュー、書き込みは切り替えの日） |
| | 18c | YPT-for-me：公開ダッシュボード・分析の読み取り（`dashboard-service` / `analytics-service`）を LifeOS の DB に書き換え | ✅ [YPT-for-me PR #31](https://github.com/sora-0311-1131/YPT-for-me/pull/31)（`integration/lifeos-db` にマージ）。プレビューでの表示確認は後回し（プレビュー環境に `LIFEOS_DATABASE_URL` / `LIFEOS_USER_ID` を設定してから） |
| | 18d | YPT-for-me：管理画面の API（`/api/admin/*`）を LifeOS の DB に書き換え。旧 DB 用のコードと Service Role クライアントを削除 | ✅ [YPT-for-me PR #32](https://github.com/sora-0311-1131/YPT-for-me/pull/32)（`integration/lifeos-db` にマージ）。本番 DB での動作確認は 18c と同じくプレビュー環境で |
| | 18e | YPT-for-me：Realtime の購読先を LifeOS に変更、環境変数の記載を整理（`integration/lifeos-db` 向け） | 🚧 [YPT-for-me PR #33](https://github.com/sora-0311-1131/YPT-for-me/pull/33)。購読先は環境変数で切り替わるため、コードの変更はなし |
| | （切り替え） | 最後の同期・突合・YPT-for-me の本番環境変数の切り替え・実機確認 | 未着手 |
| | 19 | LifeOS の `/study` を閲覧と紐付けだけにする | 未着手 |
| | 20 | `ypt-for-me` プロジェクトのアーカイブ | 未着手 |

### Muse 連携（タスク読み取り API）

AI アシスタント Muse が毎朝のブリーフで未完了タスクを読むための `GET /api/muse/tasks`。仕様は [`muse/tasks-api.md`](./muse/tasks-api.md)、Step の詳細は [`muse/workflow.md`](./muse/workflow.md)。**このワークフローは Claude Code が実装し、Antigravity がレビューする。**

| Step | 内容 | 状態 |
| :--- | :--- | :--- |
| 0 | 仕様・ワークフロー・役割の入れ替えを docs に追加 | ✅ PR #54 |
| 1 | トークン API が `tasks:read` を受け付ける | ✅ PR #56 |
| 2 | `/settings` で scope を選んで発行 | ✅ PR #57（画面の実機確認は未実施） |
| 3 | プロキシの例外に `/api/muse/*` を追加 | ✅ PR #58 |
| 4 | タスク取得のサービス層 | ✅ PR #59 |
| 5 | `GET /api/muse/tasks` | ✅ PR #60（本物のトークンでの確認は Step 6） |
| 6 | 本番で確認・記録（Muse に設定したトークンで確かめる） | ✅ PR #61。**2026-12-03 に本番で Muse から 200 を確認**（未完了 12 件）。途中の 500 は `service_role` に `tasks` などの SELECT がなかったことが原因で、同日 GRANT を本番 DB に適用（`20261203005519`）。Muse のモーニングブリーフは 2026-12-04 の朝から稼働 |

### 計画系 API（Period / Goal / Non-goal / Project / Task / Event の読み書き）

外部のツール（Muse など）から、API トークンで計画系のデータを読み書きするための `/api/planning/*`。仕様は [`planning-api/spec.md`](./planning-api/spec.md)、Step の詳細は [`planning-api/workflow.md`](./planning-api/workflow.md)。**通常どおり Antigravity が実装し、Claude Code がレビュー・本番 DB 適用・マージを行う。**

| Step | 内容 | 状態 |
| :--- | :--- | :--- |
| 0 | 仕様・ワークフローを docs に追加 | ✅ PR #62 |
| 1 | scope の追加（まとめ用とテーブルごと）・発行画面 | ✅ PR #63 |
| 2 | DB の変更（`service_role` の GRANT・退避用テーブル・削除用の関数） | ✅ PR #64（本番適用 2026-12-03・履歴 `20261203071448`） |
| 3 | プロキシの例外と共通の部品 | ✅ PR #65 |
| 4 | `/api/planning/tasks` | ✅ PR #66 |
| 5 | `/api/planning/projects` | ✅ PR #68 |
| 6 | `/api/planning/goals` | ✅ PR #67 |
| 7 | `/api/planning/periods` | ✅ PR #69 |
| 8 | `/api/planning/non-goals`・`/api/planning/events` | ✅ PR #70 |
| — | 本番で確認・記録（テスト用 Period で作成・更新・削除を確認、Muse にトークン設定） | 一部確認済み（2026-12-03 に本番で `periods` 4 件・`goals` 1 件・`projects` 22 件・`tasks` 25 件の GET 200 を確認。`non-goals` / `events` と作成・更新・削除は本番デプロイ反映後に確認） |

### MCP サーバー（`/api/mcp`）

外部 AI クライアント（Antigravity / Claude Code / Claude Desktop / Gemini CLI 等）から Personal API Token（Bearer）で計画系 6 リソースを読み書きするためのリモート MCP サーバー（Phase 1・DB 変更なし）。仕様は [`mcp/spec.md`](./mcp/spec.md)、Step の詳細は [`mcp/workflow.md`](./mcp/workflow.md)。**2026-12-03 から Claude Code が実装し、Antigravity がレビューする（[`operations.md`](./operations.md) §5）。** マージはユーザーの指示で Claude Code が行う。

| Step | 内容 | 状態 |
| :--- | :--- | :--- |
| 0 | 仕様・ワークフローを docs に追加 | ✅ PR #73 |
| 1 | Proxy 例外（`/api/mcp`）・Bearer 専用認証・プロトコル層 | ✅ PR #75 |
| 2 | 計画系 6 リソース（30 ツール）の定義・scope 制御・ディスパッチ | ✅ PR #76 |
| 3 | `POST /api/mcp` Route Handler と統合検証 | ✅ PR #77 |
| — | 本番で確認・記録（外部 AI クライアントから接続し、読み取りとテスト用 Period 内 CRUD を確認） | 未着手 |

---

## 3. 残タスク（別 PR / ユーザー対応）

レビューで見つかったものの、その Step のスコープ外として後回しにしたものです。対応したらこの表から消してください。

| 内容 | 理由 / メモ |
| :--- | :--- |
| GitHub Actions で `npm test`（Vitest）を PR ごとに実行する | 今の CI は `claude-review` と Vercel のビルドだけで、単体テストはローカルでしか走らない。`npm ci` → `npm test` だけの軽いワークフローでよい。ブランチ名の例：`chore/ci-vitest` |
| **オフライン同期キュー（クライアント実装時、Phase 3）**：`sync` の `outcome: 'error'` の扱いを決める | `processed_event_ids` に入らないイベントはクライアントが再送し続ける。サーバーの一時障害なら再送が正しいが、削除済みカテゴリを指す start などは何度送っても失敗する。リトライ回数の上限やユーザーへの通知を検討すること。（停止イベントの時刻が進行中セッションより前のケースは、PR #36 でサーバー側が `skipped_no_active` として処理済みにするよう修正済み） |
| **History の「もっと見る」中にフィルタを切り替えると、古い結果が混ざることがある**（`HistoryTab.tsx` の `handleLoadMore`） | 追加読み込みのリクエストは中断されず、返ってきたときに条件が変わっていても一覧に追記する。`loadSessions` と同じ中断の仕組みを入れるか、返ってきたときに条件が同じか確認する。Step 12 のレビューで「このままでもよい」とした点。ついでに不要な別名 `const visibleSessions = sessions;` も消す |
| **Analytics の見た目の細かい点**（`AnalyticsTab.tsx`）。Step 13 のレビューで「このままでもよい」とした点 | ① 期間を切り替えている間、見出しが新しい期間のまま数字だけ古い期間になる（`loadedDays` を使えばずれない）。② カレンダーのマスが 12px と小さく、曜日・月の目印もない（スマホでタップしにくい）。③ 時限のキーを後から変えると過去のラベルが崩れる点は、PR #50 で既存の時限のキーを編集不可にして解消済み（時限を削除すると、過去のセッションのラベルはキーのまま表示される） |
| **Muse 連携：見積もり時間（`estimated_minutes`）** | `tasks` には見積もり時間の列がなく、API は常に null を返す（列があって値が空なのではない）。Muse は null の間は「順番の提示」で割り振り、値が入れば時間枠に当てはめる作りになっている。使い始めるなら、列の追加（マイグレーション）・タスク画面での入力・API での返却を 1 つの Step として別に行う |
| **ユーザー対応**：Supabase の「漏洩パスワード保護」をオンにする | Security Advisor に残っている唯一の警告。ダッシュボードの Auth 設定から変更できる |
