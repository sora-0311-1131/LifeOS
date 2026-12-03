# 現在地と残タスク

> 進捗はこのファイルだけで管理します。PR をマージしたとき・本番 DB に適用したとき・残タスクが増減したときは、その作業の PR の中でここを更新してください。
> 最終更新: 2026-12-03（MCP サーバー Step 3：`POST /api/mcp` Route Handler の PR 作成）

---

## 0. 最重要ルール：2026-12-07 の LT が終わるまで、YPT から LifeOS への切り替えをしない

**2026-12-07（月）に、A4 で YPT for me の LT（10 分）を行う。デモは旧アプリ（YPT for me 単体）で行う。**

- 公開ダッシュボード：https://ypt-for-me.vercel.app
- 管理画面：https://ypt-for-me.vercel.app/admin
- GitHub：https://github.com/sora-0311-1131/YPT-for-me

**現行の YPT for me は、2026-12-07 までは絶対に使い続ける。ログ（打刻の記録）も残す。** 毎日の打刻は、これまでどおり旧アプリで行い、iOS ショートカットの接続先も変えない。LT の後の切り替えで、この間に増えたログを LifeOS に取り込む（最後の同期）ので、旧アプリのログは **削除も書き換えもしない**。

**LT が終わるまで、次のことをしない。**

- 旧アプリのデプロイ、DB（`ypt-for-me`）、API エンドポイント、iOS ショートカットの接続先を変更する。
- 切り替えに当たる作業：最後の同期（`migrate.mjs --execute`、`--update-existing`）、iOS ショートカットの切り替え、旧アプリの停止・アーカイブ、リダイレクトの設定。これらは **LT の後**に回す。
- 旧アプリへの機能追加。直してよいのは、デモに影響する不具合の修正だけ。

**LT までにやってよいこと**：LifeOS 側の統合コード（Step 15 以降）の作業。ただし、旧アプリ（本番）に影響しない範囲に限る。LifeOS は別の Supabase プロジェクト（`LifeOS`）なので、LifeOS の `main` にマージしても、旧アプリには影響しない。

**初回の移行（過去ログのコピー）は、2026-11-30 に実施済みで、そのままでよい**（2026-12-01 にユーザーが確認済み）。YPT 側は読み取りだけで、一切変更していない（下の「YPT からの切り替え」参照）。LT までに必要な YPT 側の操作は、読み取りだけにする。LifeOS 側のコピーは、LT の後の最後の同期で、旧アプリの最新のログに揃える。

---

## 1. 次にやること

**実装ステップ（Step 0〜16）は、すべて完了した。** 残っているのは、画面の実機確認と、2026-12-07 の LT の後の YPT からの切り替えだけ。

- **`/study` の画面（Phase 3）と Plan × Actual 連携（Phase 4）は出そろった。** ただし、YPT からの切り替え（下記）は、**2026-12-07 の LT が終わるまで行わない**（§0）。LT までは、LifeOS 側の確認と細かい改善に限る（旧アプリに影響しない範囲）。
- **画面の実機確認がまだ。** 次の項目を、ログインしたブラウザで確認する。
  - Overview（Step 11）：Start / Stop し、別タブの `/study` が再読み込みなしで切り替わること（Realtime）、計測中にリロードしても表示が続くこと
  - History（Step 12）：編集・削除・事後紐付け
  - Analytics（Step 13）：期間切り替え、スマホ幅のヒートマップ、LT マスク
  - Manage（Step 14）：カテゴリ・スポット・設定の操作、LT マスク（スポット名・座標・Wi-Fi が出ないこと）
  - トップ `/` の「Study Today」カード：計測中の表示と停止
  - Period / Goal（Step 16）：`/periods` の各 Period に学習時間のバッジ、`/goals` の行と詳細に累計バッジが出ること。Analytics タブの下に Period / Goal / Project 別のセクションが出ること。**Period の日付を変えて追従を確かめるときは、テスト用に新しく作った Period を使う**（本物の Period を書き換えない）
  - Tasks / Projects（Step 15）：`/tasks` と `/projects` の行・詳細に Play ボタンと累計時間のバッジが出ること。Play からカテゴリを選んで開始し、セッションに Task / Project / Goal が付くこと。**トップ `/` と `/study` がエラーなく開くこと**（Realtime の購読が、ルートのレイアウトと各ページで重ならないこと）
- **切り替え前に LifeOS で作ったセッション・カテゴリ・スポットは、確認後に削除する。** YPT と二重記録になり、切り替えの日の突合（完全一致）が合わなくなるため。
- 本番 DB には YPT の過去ログ（2026-11-30 時点）が入っているので、画面の確認に使える。**ただし移行済みの行は編集しないこと**（下の「YPT からの切り替え」参照）。

### YPT からの切り替え（Phase 3 完了済み。**2026-12-07 の LT の後**に実施）

- **2026-11-30 に過去ログの初回移行を実施済み**（設定 1・カテゴリ 5・スポット 5・セッション 24 件、全項目のハッシュまで YPT と一致を確認）。移行先ユーザーは `36308b2c-…`（メインアカウント）。
- **切り替えるまで（少なくとも 2026-12-07 の LT が終わるまで）は、YPT（`ypt-for-me`）を使い続ける。** LifeOS 側の移行済みデータは編集しない（最後の同期で YPT の内容に揃えるときに上書きされる。`goal_id` / `project_id` / `task_id` だけは上書きしない）。
  - 上書きされる操作の例：History での編集・削除、Manage での移行済みカテゴリ・スポットの編集（名前の変更・アーカイブなど）、スポットの新規登録（自動の再適用で、移行済みセッションのスポットとラベルが書き換わる）。
- **切り替えの日にやること**（手順の詳細は [`scripts/migrate-ypt/README.md`](../scripts/migrate-ypt/README.md) の「② 最後の同期」）：
  1. YPT の計測を止める
  2. 最後の同期：増えた分を追加し、直された分は `--update-existing` で YPT に揃える（本番 DB の操作は Claude Code が Supabase MCP で実行する。[`operations.md`](./operations.md) §2）
  3. 突合（`verify.mjs`）で完全一致を確認
  4. iOS ショートカットの送信先を LifeOS の本番 URL に、`Authorization: Bearer` を `/settings` で発行したトークンに変更し、NFC で Start / Stop を実機確認
  5. 以後 YPT には書き込まない。数日問題がなければ YPT をアーカイブ（設計書 §6）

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
| （切り替え） | — | YPT からの最後の同期と iOS ショートカットの切り替え | **2026-12-07 の LT の後に実施**（それまで凍結） |
| 4. Plan × Actual 連携 | 15 | Tasks / Projects からのタイマー起動・累計学習時間バッジ | ✅ PR #51（画面の実機確認は未実施） |
| | 16 | Period / Goal / Project 別の学習時間の集計・Analytics 統合（`/periods`・`/goals` のバッジ、Goal の累計は `/goals` と Analytics で同じ引き継ぎ規則） | ✅ PR #53（画面の実機確認は未実施） |

### Muse 連携（タスク読み取り API）

AI アシスタント Muse が毎朝のブリーフで未完了タスクを読むための `GET /api/muse/tasks`。仕様は [`muse/tasks-api.md`](./muse/tasks-api.md)、Step の詳細は [`muse/workflow.md`](./muse/workflow.md)。**このワークフローは Claude Code が実装し、Antigravity がレビューする。** LifeOS 側だけの変更なので、YPT の凍結（§0）には影響しない。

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

外部のツール（Muse など）から、API トークンで計画系のデータを読み書きするための `/api/planning/*`。仕様は [`planning-api/spec.md`](./planning-api/spec.md)、Step の詳細は [`planning-api/workflow.md`](./planning-api/workflow.md)。**通常どおり Antigravity が実装し、Claude Code がレビュー・本番 DB 適用・マージを行う。** Study と YPT の凍結（§0）には影響しない。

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

外部 AI クライアント（Antigravity / Claude Code / Claude Desktop / Gemini CLI 等）から Personal API Token（Bearer）で計画系 6 リソースを読み書きするためのリモート MCP サーバー（Phase 1・DB 変更なし）。仕様は [`mcp/spec.md`](./mcp/spec.md)、Step の詳細は [`mcp/workflow.md`](./mcp/workflow.md)。**2026-12-03 から Claude Code が実装し、Antigravity がレビューする（[`operations.md`](./operations.md) §5）。** マージはユーザーの指示で Claude Code が行う。 Study と YPT の凍結（§0）には影響しない。

| Step | 内容 | 状態 |
| :--- | :--- | :--- |
| 0 | 仕様・ワークフローを docs に追加 | ✅ PR #73 |
| 1 | Proxy 例外（`/api/mcp`）・Bearer 専用認証・プロトコル層 | ✅ PR #75 |
| 2 | 計画系 6 リソース（30 ツール）の定義・scope 制御・ディスパッチ | ✅ PR #76 |
| 3 | `POST /api/mcp` Route Handler と統合検証 | 🔄 PR 作成（Antigravity レビュー待ち） |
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
