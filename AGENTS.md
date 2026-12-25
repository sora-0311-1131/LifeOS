<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# LifeOS Agent Rules

> `CLAUDE.md` は `@AGENTS.md` でこのファイルを参照しているため、Antigravity / Claude Code 共通の恒久ルールはここに集約する。

## 1. ドキュメント（`docs/`）の参照と更新

`docs/` は全エージェント共通の「唯一の正」です。会話の記憶や推測より `docs/` を優先してください。

- **作業を始める前に必ず読む**（読む順番と役割は [`docs/README.md`](docs/README.md)）
  - `docs/status.md` — 現在地・次にやること・残タスク（最重要）
  - `docs/operations.md` — 本番 DB・マイグレーション・環境・開発フローのルール
  - `docs/study/design.md` — Study 統合の設計（DB スキーマ・API / UI 仕様・実装上の注意）
  - `docs/study/workflow.md` — Step ごとのブランチ名・実装スコープ・検証項目
- **作業中も、判断に迷ったら逐一 `docs/` を参照する。** 推測で進めず、該当箇所を読み直す。
- **状況が変わったら、その作業の中で `docs/` を更新する。** 後回しにしない。
  - PR のマージ・本番 DB への適用・残タスクの追加 / 完了 → `docs/status.md`
  - 運用・環境・役割分担の変更 → `docs/operations.md`
  - 設計や仕様の変更（実装と設計書が食い違ったとき）→ `docs/study/design.md`
- 進捗は `docs/status.md` だけに書く（他のファイルにチェック欄などを作らない）。

## 2. 役割分担（現在の運用）

- **Claude Code（ローカル）**: 実装、ローカル検証（型チェック / lint / test / build）、PR 作成・push、レビュー指摘の修正、マージ（ユーザーの明示的な指示があるときのみ）、本番 DB 操作（Supabase MCP）、および `docs/` の更新
- **Antigravity**: PR レビュー（2026-12-03 から。Antigravity の利用枠を実装より軽いレビューに回すため）
- **`/review`（[code-reviewer](https://github.com/sora-0311-1131/code-reviewer)）**: PR に `/review` とコメントすると Claude Code がレビューを投稿する（PR 作成時に自動では動かない）。Antigravity の利用枠が足りないときは、これとユーザーの判断でレビューの代わりにする（書いた Claude Code 自身のレビューだけでマージしない）
- 役割分担や運用を変更する場合は、本ファイルまたは `docs/operations.md` を更新して共有する。

## 3. Git / PR ルール

- **1ステップ = 1ブランチ = 1 PR** で進める。ブランチは常に最新の `main` から切る。
- PR 作成時は説明文に **変更内容 / 確認手順 / 設計書との対応箇所** を記載する。
- **`main` へのマージはユーザーの明示的な指示があるときのみ**行う。
- PR マージ後の作業ブランチは削除する。

## 4. Supabase / セキュリティ運用ルール

- 本番 Supabase プロジェクトは **`LifeOS`（ref: `yrrtrgedefzlkeqfcjyj`）**。同じ組織の `ypt-for-me` は移行元のため変更しない。
- **`supabase db push` は使用しない**（リポジトリのファイル名と本番マイグレーション履歴番号が一致していないため、適用は Claude Code の Supabase MCP または SQL Editor で行う）。
- 新規テーブル作成時は必ず RLS ポリシーを定義し、`revoke all on table ... from anon;` を明示する（本番には `ensure_rls` イベントトリガーがあるため、ポリシー未定義だとアクセス不能になる）。
- `SUPABASE_SERVICE_ROLE_KEY` に `NEXT_PUBLIC_` を絶対に付けない。Service Role クライアントには `import 'server-only'` を記載する。
