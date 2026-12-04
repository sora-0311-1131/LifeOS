# LifeOS ドキュメント

このフォルダは、LifeOS を開発する人とエージェント（Antigravity / Claude Code）が共有する「唯一の正」です。
**作業の前に必ず読み、作業で状況が変わったらその場で更新してください。**（ルールの全文は [`AGENTS.md`](../AGENTS.md) §1）

## 読む順番

| 順 | ファイル | 中身 | 更新するタイミング |
| :---: | :--- | :--- | :--- |
| 1 | [`status.md`](./status.md) | 現在地（どの Step まで終わったか）・次にやること・残タスク | PR のマージ、本番 DB への適用、残タスクの追加 / 完了のたび |
| 2 | [`operations.md`](./operations.md) | 本番 DB・マイグレーション・Vercel・開発フローなど、ずっと守るルール | 運用・環境・役割分担が変わったとき |
| 3 | [`study/design.md`](./study/design.md) | Study 統合の設計（DB スキーマ・API・UI・実装上の注意） | 設計を変えたとき（実装と食い違ったら設計書を直す） |
| 4 | [`study/workflow.md`](./study/workflow.md) | Step ごとのブランチ名・実装スコープ・検証項目 | Step の分け方やスコープを変えたとき |
| 5 | [`muse/tasks-api.md`](./muse/tasks-api.md) | Muse（AI アシスタント）向けタスク読み取り API の仕様 | 仕様を変えたとき |
| 6 | [`muse/workflow.md`](./muse/workflow.md) | Muse 連携の Step ごとのブランチ名・スコープ・検証項目 | Step の分け方やスコープを変えたとき |
| 7 | [`planning-api/spec.md`](./planning-api/spec.md) | 計画系 API（Period / Goal / Non-goal / Project / Task / Event の読み書き）の仕様 | 仕様を変えたとき |
| 8 | [`planning-api/workflow.md`](./planning-api/workflow.md) | 計画系 API の Step ごとのブランチ名・スコープ・検証項目 | Step の分け方やスコープを変えたとき |
| 9 | [`mcp/spec.md`](./mcp/spec.md) | MCP サーバー（`/api/mcp`、計画系 6 リソース）の仕様 | 仕様を変えたとき |
| 10 | [`mcp/workflow.md`](./mcp/workflow.md) | MCP サーバーの Step ごとのブランチ名・スコープ・検証項目 | Step の分け方やスコープを変えたとき |
| 11 | [`vision.md`](./vision.md) | LifeOS 全体の構想（完成形・アーキテクチャ・将来案）。進捗や日付つきの予定は書かない | 構想や方針が変わったとき |

## 書き分けのルール

- **進捗は `status.md` だけに書く。** 他のファイルに進捗やチェック欄を作らない（二重管理になって食い違うため）。
- **ずっと使うルールは `operations.md`、一時的な状況は `status.md`。** 終わった Step 向けの注意を `status.md` に残さない。
- **設計の判断・仕様は `study/design.md`。** 実装上の注意（他ユーザー ID の参照チェックなど）もここに書く。
- 新しいモジュールの統合を始めるときは、`study/` と同じように `docs/<module>/` を作る。
