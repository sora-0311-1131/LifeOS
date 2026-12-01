# 現在地と残タスク

> 進捗はこのファイルだけで管理します。PR をマージしたとき・本番 DB に適用したとき・残タスクが増減したときは、その作業の PR の中でここを更新してください。
> 最終更新: 2026-12-01（Step 13 完了）

---

## 1. 次にやること

**Step 14：`/study` Manage タブ & トップ `/`「Study Today」カード実装**

- ブランチ名：`feat/study-14-manage-tab-and-home-card`（最新の `main` から切る）
- スコープ・検証項目：[`study/workflow.md`](./study/workflow.md) の Step 14
- **Realtime / Start・Stop の実機確認がまだ。** Overview タブ（Step 11）から Start / Stop し、別タブの `/study` が再読み込みなしで切り替わること、計測中にリロードしても表示が続くことを確認する。History タブ（Step 12）の編集・削除・事後紐付け、Analytics タブ（Step 13）の表示（期間切り替え・スマホ幅のヒートマップ・LT マスク）の実機確認も同様に未実施。
- **切り替え前（Phase 3 の間）に LifeOS で作ったセッションは、確認後に削除する。** YPT と二重記録になり、切り替えの日の突合（完全一致）が合わなくなるため。
- Manage タブで時限（`univ_periods`）のキーを変更できるようにする場合は、過去のセッションの `univ_period` との対応（Analytics の時限別ラベル）を考慮すること。
- 本番 DB には YPT の過去ログ（2026-11-30 時点）が入っているので、画面の確認に使える。**ただし移行済みの行は編集しないこと**（下の「YPT からの切り替え」参照）。

### YPT からの切り替え（Phase 3 完了後）

- **2026-11-30 に過去ログの初回移行を実施済み**（設定 1・カテゴリ 5・スポット 5・セッション 24 件、全項目のハッシュまで YPT と一致を確認）。移行先ユーザーは `36308b2c-…`（メインアカウント）。
- **それまでは YPT（`ypt-for-me`）を使い続ける。** LifeOS 側の移行済みデータは編集しない（最後の同期で YPT の内容に揃えるときに上書きされる。`goal_id` / `project_id` / `task_id` だけは上書きしない）。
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
| | **14** | **Manage タブ・トップの「Study Today」カード** | ⏭ **次** |
| （切り替え） | — | YPT からの最後の同期と iOS ショートカットの切り替え | Phase 3 完了後 |
| 4. Plan × Actual 連携 | 15〜16 | Tasks / Projects からの計測・別集計 | 未着手 |

---

## 3. 残タスク（別 PR / ユーザー対応）

レビューで見つかったものの、その Step のスコープ外として後回しにしたものです。対応したらこの表から消してください。

| 内容 | 理由 / メモ |
| :--- | :--- |
| GitHub Actions で `npm test`（Vitest）を PR ごとに実行する | 今の CI は `claude-review` と Vercel のビルドだけで、単体テストはローカルでしか走らない。`npm ci` → `npm test` だけの軽いワークフローでよい。ブランチ名の例：`chore/ci-vitest` |
| **オフライン同期キュー（クライアント実装時、Phase 3）**：`sync` の `outcome: 'error'` の扱いを決める | `processed_event_ids` に入らないイベントはクライアントが再送し続ける。サーバーの一時障害なら再送が正しいが、削除済みカテゴリを指す start などは何度送っても失敗する。リトライ回数の上限やユーザーへの通知を検討すること。（停止イベントの時刻が進行中セッションより前のケースは、PR #36 でサーバー側が `skipped_no_active` として処理済みにするよう修正済み） |
| **History の「もっと見る」中にフィルタを切り替えると、古い結果が混ざることがある**（`HistoryTab.tsx` の `handleLoadMore`） | 追加読み込みのリクエストは中断されず、返ってきたときに条件が変わっていても一覧に追記する。`loadSessions` と同じ中断の仕組みを入れるか、返ってきたときに条件が同じか確認する。Step 12 のレビューで「このままでもよい」とした点。ついでに不要な別名 `const visibleSessions = sessions;` も消す |
| **Analytics の見た目の細かい点**（`AnalyticsTab.tsx`）。Step 13 のレビューで「このままでもよい」とした点 | ① 期間を切り替えている間、見出しが新しい期間のまま数字だけ古い期間になる（`loadedDays` を使えばずれない）。② カレンダーのマスが 12px と小さく、曜日・月の目印もない（スマホでタップしにくい）。③ 時限のキーを後から変えると、過去のセッションのラベルがキーのまま表示される（Manage タブの時限編集と合わせて検討） |
| **ユーザー対応**：Supabase の「漏洩パスワード保護」をオンにする | Security Advisor に残っている唯一の警告。ダッシュボードの Auth 設定から変更できる |
