# 現在地と残タスク

> 進捗はこのファイルだけで管理します。PR をマージしたとき・本番 DB に適用したとき・残タスクが増減したときは、その作業の PR の中でここを更新してください。
> 最終更新: 2026-11-30（Step 8 完了時点）

---

## 1. 次にやること

**Step 9：既存 YPT データの移行スクリプトと突合検証ツール**

- ブランチ名：`feat/study-09-data-migration-script`（最新の `main` から切る）
- スコープ・検証項目：[`study/workflow.md`](./study/workflow.md) の Step 9、移行の方針と手順：[`study/design.md`](./study/design.md) §6
- **本番 DB にデータを入れる Step です。** スクリプトの PR とは別に、本番での実行は Claude Code（Supabase MCP）と手順を確認しながら行ってください（[`operations.md`](./operations.md) §2）。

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
| | **9** | **既存 YPT データ移行スクリプト & 突合検証** | ⏭ **次** |
| 3. `/study` UI & トップ統合 | 10〜14 | `/study` 全タブ・トップの「Study Today」カード | 未着手 |
| 4. Plan × Actual 連携 | 15〜16 | Tasks / Projects からの計測・別集計 | 未着手 |

---

## 3. 残タスク（別 PR / ユーザー対応）

レビューで見つかったものの、その Step のスコープ外として後回しにしたものです。対応したらこの表から消してください。

| 内容 | 理由 / メモ |
| :--- | :--- |
| GitHub Actions で `npm test`（Vitest）を PR ごとに実行する | 今の CI は `claude-review` と Vercel のビルドだけで、単体テストはローカルでしか走らない。`npm ci` → `npm test` だけの軽いワークフローでよい。ブランチ名の例：`chore/ci-vitest` |
| **オフライン同期キュー（クライアント実装時、Phase 3）**：`sync` の `outcome: 'error'` の扱いを決める | `processed_event_ids` に入らないイベントはクライアントが再送し続ける。サーバーの一時障害なら再送が正しいが、削除済みカテゴリを指す start などは何度送っても失敗する。リトライ回数の上限やユーザーへの通知を検討すること。（停止イベントの時刻が進行中セッションより前のケースは、PR #36 でサーバー側が `skipped_no_active` として処理済みにするよう修正済み） |
| **ユーザー対応**：Supabase の「漏洩パスワード保護」をオンにする | Security Advisor に残っている唯一の警告。ダッシュボードの Auth 設定から変更できる |
