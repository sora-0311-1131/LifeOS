# YPT-for-me → LifeOS 統合ワークフロー

[`design.md`](./design.md) の設計方針に基づき、**1ステップ = 1ブランチ = 1 PR** で段階的に統合を進めるための細分化ワークフローです。

- **移行元リポジトリ（YPT-for-me）**:
  - ローカル: `/home/sora0311/dev/YPT-for-me`
  - GitHub: https://github.com/sora-0311-1131/YPT-for-me

---

## 進行ルール（全ステップ共通）

各ステップは以下のサイクルで進めます。

```mermaid
flowchart LR
  A["1. main最新化 & ブランチ作成"] --> B["2. 実装 & ローカル検証\n(lint / build / test)"]
  B --> C["3. Push & PR作成\n(gh pr create)"]
  C --> D["4. Claude がレビュー & 動作確認"]
  D -- 修正あり --> E["5. Antigravity が同一ブランチで修正 & 再Push"]
  E --> D
  D -- 承認 --> F["6. mainへマージ & docs/status.md 更新 & 次Stepへ"]
```

- **ブランチ命名規則**: `feat/study-XX-<slug>`（例: `feat/study-01-db-migration`）
- **PR ベース**: 常に最新の `main`（前ステップのマージ完了後に次ステップのブランチを切る）
- **PR 作成時の必須チェック**:
  - `npm run lint` / `npm run build` が通ること
  - Step 5 以降は `npm test`（Vitest）が全パスすること
  - PR 説明に「変更内容」「確認手順」「設計書との対応箇所」を記載すること
- **ドキュメントの更新**: 実装で設計や運用が変わったら、同じ PR で `docs/` も直す（進捗は `docs/status.md`、詳しいルールは [`../operations.md`](../operations.md) §5）

---

## 全体ロードマップ（全 21 ステップ）

進捗はここでは管理しません。どこまで終わったかは [`../status.md`](../status.md) を見てください。

| Phase | Steps | ゴール |
| :--- | :--- | :--- |
| **準備** | Step 0 | 設計書・ワークフローを `main` に取り込みベースラインを整理 |
| **Phase 1：DB & 認証基盤** | Step 1 〜 4 | テーブル・RLS 構築、Bearer / Cookie 2レーン認証、`/settings` での API トークン発行・失効 |
| **Phase 2：ロジック・API・移行** | Step 5 〜 9 | Vitest 導入、ロジック＆API 完全移植、NFC 打刻疎通、既存データ移行スクリプト |
| **Phase 3：`/study` UI & トップ統合** | Step 10 〜 14 | `/study` 全4タブ＋LT マスク＋Realtime 同期、トップ `/` の「Study Today」カード、サイドバー有効化 |
| **Phase 4：Plan × Actual 連携** | Step 15 〜 16 | Tasks / Projects からのワンクリック計測＆累計時間表示、Period / Goal / Project 別集計 |
| **Phase 5：DB のみ統合** | Step 17 〜 20 | YPT-for-me を本体として継続し、`ypt_app` で LifeOS の DB に接続。LifeOS の `/study` は閲覧と紐付けだけにする |

---

## ステップ詳細

### 準備

#### Step 0: 設計ドキュメント・ワークフローのコミット
- **ブランチ**: `docs/study-integration-docs`
- **内容**:
  - `docs/study-integration-design.md` と `docs/study-integration-workflow.md` をコミット（現在は `docs/study/design.md` と `docs/study/workflow.md` に移動）。
- **完了条件**: `main` の作業ツリーがクリーンな状態で Phase 1 に入れる。

---

### Phase 1：DB & 認証基盤

#### Step 1: DB マイグレーション & Study 型定義
- **ブランチ**: `feat/study-01-db-migration`
- **内容**:
  - `supabase/migrations/` に新規マイグレーション SQL を作成：
    - `public.api_tokens`
    - `public.study_settings`
    - `public.study_categories`
    - `public.study_spots`
    - `public.study_sessions`（`goal_id` / `project_id` / `task_id` の `ON DELETE SET NULL` 外部キー、単一アクティブ制約、冪等性制約、各種インデックス）
    - 全テーブルの `GRANT`・`RLS`（`auth.uid() = user_id`）・`study_sessions` の Realtime publication 設定
  - `src/types/study.ts` に DB テーブルに対応する TypeScript 型定義を追加。
- **検証**: SQL 構文・制約チェック、LifeOS Supabase への適用確認、`npm run build` パス。

#### Step 2: 認証基盤（Service Role・2レーン認証・Middleware 例外）
- **ブランチ**: `feat/study-02-auth-foundation`
- **内容**:
  - `src/utils/supabase/admin.ts`（`SUPABASE_SERVICE_ROLE_KEY` を使うサーバー専用クライアント）を作成。
  - `src/lib/study/auth.ts` に `resolveStudyAuth(request)` を実装：
    - `Authorization: Bearer <token>` がある場合は SHA-256 ハッシュで `api_tokens` を照合（`revoked_at IS NULL`）し `userId` を解決＋`last_used_at` を更新。
    - Bearer がない場合は Cookie の Supabase Auth（`supabase.auth.getUser()`）で `userId` を解決。
    - 未認証時は `401 Unauthorized` JSON を返すヘルパーを提供。
  - `src/utils/supabase/middleware.ts` を更新し、`/api/study/` および `/api/settings/tokens` を `/login` リダイレクト対象から除外。
- **検証**: 未認証での `/api/study/*` アクセスがリダイレクトされず 401 JSON を返すこと、`npm run build` パス。

#### Step 3: API トークン管理エンドポイント実装
- **ブランチ**: `feat/study-03-api-tokens-api`
- **内容**:
  - `src/app/api/settings/tokens/route.ts`：
    - `GET`: ログインユーザーの発行済みトークン一覧取得（`token_hash` は返却しない）。
    - `POST`: Cookie セッションでユーザーを確認 → `lifeos_` プレフィックス付きの安全なランダムトークン生成 → `Service Role` クライアントで SHA-256 ハッシュのみ保存 → 生トークンを初回レスポンスで 1 度だけ返却（`authenticated` には `api_tokens` の INSERT 権限がないため）。
  - `src/app/api/settings/tokens/[id]/route.ts`：
    - `DELETE`: トークンの失効（行の削除。`revoked_at` を設定する場合は `Service Role` クライアントで行う）。
- **検証**: ブラウザセッションで発行・一覧取得・失効ができ、失効済みトークンで `resolveStudyAuth` が 401 になること。

#### Step 4: `/settings` に API トークン管理 UI を追加
- **ブランチ**: `feat/study-04-settings-token-ui`
- **内容**:
  - `src/components/settings/ApiTokenManager.tsx` を作成し、`src/app/settings/page.tsx` のパスキー管理セクションの下に組み込む。
  - トークン名入力 → 発行 → 生成トークンの 1 回限り表示＆コピー UI。
  - 発行済み一覧（名前・プレフィックス・作成日・最終利用日・失効/削除ボタン）。
- **検証**: `/settings` 画面でトークン発行・コピー・リロード後の一覧表示・失効が一通り動作すること。

---

### Phase 2：Study ロジック・API・データ移行

#### Step 5: Vitest 導入 & 純粋ロジック移植（`geo`, `time`, `weather`, `validation`）
- **ブランチ**: `feat/study-05-core-logic-and-tests`
- **内容**:
  - LifeOS に `vitest` を導入し、`vitest.config.ts` と `package.json` の `test` スクリプトを追加。
  - YPT-for-me から `geo.ts`, `time.ts`, `weather.ts`, `admin-validation.ts` を `src/lib/study/` に移植。
  - 対応する単体テストを移植。
- **検証**: `npm test` 全パス、`npm run lint` / `npm run build` パス。

#### Step 6: Study サービス層移植（`userId` スコープ化）
- **ブランチ**: `feat/study-06-study-services`
- **内容**:
  - YPT-for-me から `study-service.ts`, `study-sync.ts`, `dashboard-service.ts`, `analytics-service.ts` を `src/lib/study/` に移植。
  - 全関数を `userId: string` 明示引数＋`study_*` テーブル参照へ変更（公開 DTO / `AdminSessionDto` の二重構造を廃止し単一モデルに整理）。
  - `start` 時に任意の `goal_id`, `project_id`, `task_id` を受け付けられるように拡張。
  - サービステストを移植・更新。
- **検証**: `npm test` 全パス、`npm run build` パス。

#### Step 7: 打刻・同期 API エンドポイント実装（NFC / ブラウザ両対応）
- **ブランチ**: `feat/study-07-punch-sync-api`
- **内容**:
  - 以下の Route Handlers を実装（すべて `resolveStudyAuth` で Bearer / Cookie 両対応）：
    - `GET /api/study/status`
    - `POST /api/study/start`
    - `POST /api/study/stop`
    - `POST /api/study/toggle`
    - `POST /api/study/sync`
- **検証**: Bearer トークン（`curl` 等）およびブラウザ Cookie の両方で start / status / stop / toggle / sync（冪等性含む）が動作すること。

#### Step 8: ダッシュボード・分析・管理 CRUD API 実装
- **ブランチ**: `feat/study-08-crud-analytics-api`
- **内容**:
  - 以下の Route Handlers を実装：
    - `GET /api/study/dashboard`
    - `GET /api/study/analytics`
    - `GET/POST /api/study/sessions`, `PATCH/DELETE /api/study/sessions/[id]`
    - `GET/POST/PATCH/DELETE /api/study/categories`
    - `GET/POST/PATCH/DELETE /api/study/spots`, `POST /api/study/spots/[id]/reapply`
    - `GET/PATCH /api/study/settings`
- **検証**: 各エンドポイントの正常系・バリデーションエラー・未認証 401 の動作確認、`npm run build` パス。

#### Step 9: 既存 YPT データ移行スクリプト & 突合検証ツール
- **ブランチ**: `feat/study-09-data-migration-script`
- **内容**:
  - `scripts/migrate-ypt/` に移行スクリプトと突合検証スクリプトを作成：
    - 旧 YPT Supabase から全テーブル取得 → `study_settings` → `study_categories` → `study_spots` → `study_sessions` の順で UUID 維持・`user_id` 付与・`ON CONFLICT (id) DO NOTHING` で冪等投入。
    - テーブル件数・`duration_sec` 合計・最新セッション日時の突合検証スクリプト。
- **検証**: ドライラン / テスト移行で冪等性（2回実行しても重複しないこと）と突合一致を確認。

---

### Phase 3：`/study` UI & トップ統合

#### Step 10: `/study` シェル・Sidebar 有効化・LT マスク・Realtime 購読
- **ブランチ**: `feat/study-10-study-shell-realtime`
- **内容**:
  - `src/components/layout/Sidebar.tsx` の `Study` (`/study`) から `comingSoon: true` を削除。
  - `src/app/study/page.tsx` に 4 タブ（Overview / History / Analytics / Manage）のシェルを構築。
  - 右上に「LT マスク（自宅座標・Wi-Fi SSID・メモを非表示）」トグルとタイマー拡大ボタンを配置。
  - `study_sessions` を `authenticated` RLS 下で Realtime 購読するカスタムフックを作成（NFC 打刻時の即時同期）。
- **検証**: `/study` 遷移・タブ切替・LT マスクトグル・Realtime 接続がエラーなく動作すること。

#### Step 11: `/study` Overview タブ実装
- **ブランチ**: `feat/study-11-study-overview-tab`
- **内容**:
  - リアルタイムカウントタイマー（稼働中表示・拡大モーダル連携）。
  - KPI カード（今日・今週・Streak・Daily Goal 進捗バー）。
  - 科目別内訳グラフ / リスト。
  - 手動 Start / Stop コントロール（カテゴリ選択＋任意で Project / Task を紐付け可能）。
- **検証**: ブラウザからの Start / Stop、NFC 打刻時のリアルタイム反映、リロード時の状態維持を確認。

#### Step 12: `/study` History タブ実装
- **ブランチ**: `feat/study-12-study-history-tab`
- **内容**:
  - セッション履歴一覧（LT マスク有効時は座標・SSID・メモをマスク表示）。
  - 要確認（`needs_review`）フィルタ＆補正アクション。
  - セッションのインライン編集・削除・手動追加。
  - **Project / Task / Goal への事後紐付け UI**（Layer 2 バインディング）。
- **検証**: フィルタ、編集・削除、事後紐付けの保存・再読込、LT マスクの効きを確認。

#### Step 13: `/study` Analytics タブ実装
- **ブランチ**: `feat/study-13-study-analytics-tab`
- **内容**:
  - 草カレンダー（日別ヒートマップ）。
  - 曜日 × 時間帯ヒートマップ。
  - 大学時限別・スポット別・天気 / 気圧差別の集計ビュー（LT マスク対応）。
- **検証**: 実データ（移行データ）で各種チャート・集計値が崩れず表示されること。

#### Step 14: `/study` Manage タブ & トップ `/`「Study Today」カード実装
- **ブランチ**: `feat/study-14-manage-tab-and-home-card`
- **内容**:
  - Manage タブ：
    - カテゴリ管理（作成・色・並び順・アーカイブ）。
    - スポット管理（作成・編集・削除・未登録座標 / 未登録 Wi-Fi SSID からの逆引き登録＆過去ログ一括再判定 `reapply`）。
    - Study 設定（`day_boundary_hour`, `streak_min_minutes`, 平日/休日目標、長時間警告、`univ_periods`）。
  - LifeOS トップ（`src/app/page.tsx`）に **「Study Today」カード**を追加：
    - 計測中タイマー（稼働中リアルタイム表示＋ワンクリック停止）。
    - 今日の累計時間 / Daily Goal 進捗バー / Streak 日数。
    - `/study` へのリンク。
- **検証**: Manage の全操作、トップページでの計測中表示・停止操作を確認。

---

### Phase 4：Plan × Actual クロス連携

#### Step 15: Tasks / Projects からのタイマー起動 & 累計学習時間バッジ
- **ブランチ**: `feat/study-15-task-project-timer`
- **内容**:
  - Task / Project の一覧・詳細コンポーネントに「累計学習時間バッジ」と「Play（タイマー開始）」ボタンを追加。
  - Play 押下時に対応する `task_id` / `project_id` / `goal_id` を自動付与して計測開始（カテゴリ選択ダイアログまたは既定カテゴリで即開始）。
- **検証**: `/tasks`・`/projects/[id]` から計測開始でき、`study_sessions` に正しく紐付き、累計時間バッジに反映されること。

#### Step 16: Period / Goal / Project 別学習時間の動的集計 & Analytics 統合
- **ブランチ**: `feat/study-16-period-goal-analytics`
- **内容**:
  - `started_at`（`day_boundary_hour` を考慮した論理日付）と `periods.start_date` 〜 `end_date` の範囲から Period 別学習時間を動的導出する集計 API / ロジックを追加。
  - `/study` の Analytics タブに **Period / Goal / Project 別学習時間**セクションを追加。
  - `/periods`・`/goals` 画面にも実績学習時間のサマリーを表示。
- **検証**: Period の期間変更に追従して集計が動的に変わること、Goal / Project 別の実績が正確であること。

---

### Phase 5：DB のみ統合（2026-12-11 決定。設計は [`design.md`](./design.md) §8）

YPT-for-me を本体として使い続け、DB だけを LifeOS に統合する。Step 18（18a〜18e）は YPT-for-me リポジトリの PR。

#### Step 17: `ypt_app` ロール・RLS・公開用 Realtime シグナル（LifeOS の DB）
- **ブランチ**: `feat/study-17-ypt-app-role`
- **内容**:
  - マイグレーション：`ypt_app` ロール（パスワードはファイルに書かない）、`study_*` 4 テーブルへの GRANT（`study_sessions` の UPDATE は `user_id` / `goal_id` / `project_id` / `task_id` を除く列だけ）、`app.user_id` で絞る `ypt_app` 用 RLS ポリシー。
  - `study_realtime_signals`（`user_id` 主キー・`updated_at`）と、`study_sessions` の行ごとのトリガー、`anon` の SELECT ポリシー、`supabase_realtime` への追加。
  - 本番 DB への適用（Supabase MCP）と、`ypt_app` のパスワード設定（ファイル・PR には残さない）。
- **検証**: `ypt_app` で接続し、`study_*` は自分の `user_id` の行だけ読み書きでき、`goals` / `api_tokens` などは `permission denied` になること。紐付け列を UPDATE できないこと。セッションを変えると `study_realtime_signals` が更新され、anon で購読できること。

#### Step 18: YPT-for-me を LifeOS の DB 向けに改修（YPT-for-me リポジトリ・小分けの PR）
期限はないので、1 つずつ小さな PR に分けて進める。**18a〜18e の間も YPT-for-me の本番は旧 DB（`ypt-for-me`）のまま動かす。** そのため、18a〜18e の PR は YPT-for-me の統合用ブランチ **`integration/lifeos-db`** に積み、**切り替えの日に `main` へマージ**する（Vercel の本番は `main` からしかデプロイされない）。旧 DB 用のコードと並べて持たず、各小 Step でそのまま LifeOS の DB 向けに書き換える。切り替えまでに `main` で不具合を直したら、`integration/lifeos-db` にも取り込む。

| 小 Step | ブランチ（YPT-for-me 側） | 内容 | 検証 |
| :--- | :--- | :--- | :--- |
| 18a | `feat/lifeos-db-client` | Postgres クライアント（postgres.js・Supavisor・トランザクションモード・プリペアドステートメントなし）と、トランザクションの最初に `set_config('app.user_id', LIFEOS_USER_ID, true)` を行う共通関数。テーブル名の対応（`categories` → `study_categories`、`spots` → `study_spots`、`app_settings` → `study_settings`）。テスト用のフェイク DB。接続確認スクリプト（`npm run db:check`） | 単体テスト。ローカルから `ypt_app` で LifeOS に接続し、読み取りができること |
| 18b | `feat/lifeos-db-study-service` | `study-service.ts`・`study-sync.ts`（打刻・同期・補正）を新しいクライアントに書き換え、`user_id` を付与 | 既存テストを新しいダミーで通す |
| 18c | `feat/lifeos-db-dashboard` | `dashboard-service.ts`・`analytics-service.ts`・`AnalyticsView.tsx` の読み取り | 既存テスト。プレビューで LifeOS の本番 DB を読み、公開ダッシュボードと分析の表示が旧 DB と同じになること |
| 18d | `feat/lifeos-db-admin` | 管理画面の API（`admin/sessions`・`categories`・`spots`・`settings`・`reapply`） | 既存テスト。プレビューで管理画面の表示（書き込みはしない） |
| 18e | `feat/lifeos-db-realtime` | 公開画面の Realtime 購読先を LifeOS の `study_realtime_signals` に変更。環境変数（`LIFEOS_DATABASE_URL`・`LIFEOS_USER_ID`・LifeOS の `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`）の一覧を README に記載 | プレビューで購読できること |

- 書き込み（打刻・編集・管理操作）の LifeOS DB での確認は、切り替えの日に行う（本番 DB にテストデータを残さないため）。
- 18e が終わった時点で、supabase-js はブラウザ側の Realtime 購読だけに使う。旧スキーマ用の `supabase/migrations/` と、その検証ワークフローは Step 20 で消す。

#### 切り替えの日（PR なし）
- 手順は [`design.md`](./design.md) §8.6 の 3。最後の同期 → 突合 → YPT-for-me の本番環境変数を変えてデプロイ → NFC・公開画面・管理画面の実機確認。

#### Step 19: LifeOS の `/study` を閲覧と紐付けだけにする
- **ブランチ**: `feat/study-19-read-only`
- **内容**: [`design.md`](./design.md) §8.5 の「外す」列の画面と API を削除し、`PATCH /api/study/sessions/[id]` を紐付けの 3 列だけに絞る。不要になったサービス層とテストも削除する。
- **検証**: `/study`・トップ・`/tasks`・`/projects`・`/periods`・`/goals` がエラーなく開き、閲覧と事後紐付けができること。削除した API が 404 になること。

#### Step 20: `ypt-for-me` プロジェクトのアーカイブ（PR は docs の更新だけ）
- 切り替えから数日問題がなければ、`ypt-for-me` の Supabase プロジェクトを停止・アーカイブする（最後の同期のバックアップ JSON は保管）。
