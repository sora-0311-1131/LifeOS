# MCP サーバー ワークフロー

[`spec.md`](./spec.md) の仕様を、**1 ステップ = 1 ブランチ = 1 PR** で段階的に実装するためのワークフローです。
進捗はここでは管理しません。どこまで終わったかは [`../status.md`](../status.md) を見てください。

---

## 進行ルール（このワークフロー共通）

**[`../operations.md`](../operations.md) §5 の分担（2026-12-03 から）どおり、Claude Code が実装し、Antigravity がレビューする。マージはユーザーの指示で Claude Code が行う。**（Phase 1 は DB 変更なし。Antigravity の利用枠が足りないときは、`/review`（code-reviewer）とユーザーの判断でレビューの代わりにする）

```mermaid
flowchart LR
  A["1. main 最新化 & ブランチ作成"] --> B["2. Claude Code が実装 & ローカル検証\n(lint / test / build)"]
  B --> C["3. Claude Code が push & PR 作成"]
  C --> D["4. Antigravity がレビュー\n(+ /review)"]
  D -- 修正あり --> E["5. Claude Code が同じブランチで修正 & 再 push"]
  E --> D
  D -- 問題なし --> F{"6. ユーザーの指示で Claude Code がマージ\n& docs/status.md 更新 & 次 Step へ"}
```

- **ブランチ命名規則**：`feat/mcp-XX-<slug>`（docs だけの Step は `docs/mcp-XX-<slug>`）
- **PR ベース**：常に最新の `main`
- **PR 作成時の必須チェック**：`npm run lint` / `npm test` / `npm run build` が通ること（docs だけの Step は除く）。PR 説明に「変更内容」「確認手順」「設計書との対応箇所」を書く
- **マージ**：ユーザーの明示的な指示があるときだけ
- **トークン**：エージェントは発行しない。値を画面・ログ・コミット・PR に出さない

---

## ロードマップ

| Step | ブランチ | ゴール | 触るところ |
| :--- | :--- | :--- | :--- |
| 0 | `docs/mcp-00-spec` | 仕様・ワークフローを `main` に入れる | docs のみ |
| 1 | `feat/mcp-01-protocol-auth` | Proxy 例外（`/api/mcp`）・Bearer 専用認証・JSON-RPC 2.0 / Streamable HTTP プロトコル層 | Proxy・`src/lib/mcp/`・単体テスト |
| 2 | `feat/mcp-02-planning-tools` | 計画系 6 リソース（30 ツール）の定義・scope 制御・サービス層ディスパッチ | `src/lib/mcp/`・単体テスト |
| 3 | `feat/mcp-03-route` | `POST /api/mcp` Route Handler（405 / `no-store` 含む）と単体・ローカル検証 | `src/app/api/mcp/route.ts`・単体テスト |
| — | （PR なし） | 本番で確認・記録（外部 AI クライアントから接続し、読み取りとテスト用 Period 内 CRUD を確認） | `docs/status.md` |

Step 3 の実装は Step 1・Step 2 が `main` にマージされていることが前提（Step 2 は Step 1 と並行せず順に進める）。

---

## ステップ詳細

### Step 0：仕様を `main` に入れる
- **内容**：`docs/mcp/spec.md` と `docs/mcp/workflow.md` を新規作成。`docs/README.md`・`docs/operations.md`・`docs/status.md` を更新。
- **完了条件**：Antigravity と Claude Code が仕様を共有し、以降の実装・レビューの前提として合意していること。

### Step 1：Proxy 例外・Bearer 専用認証・プロトコル層
- **内容**：
  - `src/utils/supabase/middleware.ts` の `isBearerCapableApiPath` に `isUnderPath(pathname, '/api/mcp')` を追加（`/api/mcp-x` は対象外）。
  - `src/lib/mcp/auth.ts`：Bearer 専用のトークン認証ヘルパー（`authorization` ヘッダー無しは即 401、Cookie フォールバックなし、`resolveStudyAuth(request)` を scope 指定なしで呼ぶ、固定エラー応答・`Cache-Control: no-store`）。
  - `src/lib/mcp/protocol.ts`：JSON-RPC 2.0 / Stateless Streamable HTTP パーサー＆ディスパッチャ（`-32700` / `-32600` / `-32601` / `-32602`、バッチ配列拒否、Notification の 202、`initialize` / `ping` / `tools/list` / `tools/call` のハンドラ接続口、`no-store` ヘッダー付与）。
- **検証（Vitest）**：
  - `isBearerCapableApiPath('/api/mcp') === true` / `isBearerCapableApiPath('/api/mcp-x') === false`
  - Bearer ヘッダー無し・不正形式・失効トークンで 401、`no-store` 付与、内部エラー非漏洩
  - JSON パースエラー（`-32700`）、バッチ配列・`jsonrpc` 不正・`id: null`（`-32600`）、1 MB を超える本文（413）、Notification（202 空ボディ）、`initialize` のバージョン交渉（`2025-06-18` / `2025-03-26` はそのまま返し、それ以外は `2025-06-18`）、`MCP-Protocol-Version` ヘッダーの有無で拒否しない、`ping`、未知メソッド（`-32601`）、`tools/call` 引数不正（`-32602`）
  - 認証が成功しても `method` が `bearer` でなければ 401

### Step 2：計画系 6 リソース（30 ツール）の定義とディスパッチ
- **内容**：
  - `src/lib/mcp/tools/planning.ts`（またはリソース別分割）：30 ツール（`list_*` / `get_*` / `create_*` / `update_*` / `delete_*` × 6 リソース）の JSON Schema・`annotations`・必要 `(resource, action)` 定義、および `hasPlanningScope` による `tools/list` フィルタリングと `tools/call` 認可。
  - 各ツール呼び出しで `src/lib/planning/*-service.ts` のバリデーション（`validate*` / `parse*`）および CRUD 関数を `createAdminClient()` + `auth.userId` + `auth.tokenId` 付きで直接呼び出し、サービス層の結果（200/201/400/404/409/500）を MCP ツール結果（`content` / `isError`）へ変換する。
- **検証（Vitest）**：
  - 30 ツールすべての名前・入力スキーマ（`required`・`additionalProperties: false`）・`annotations`・要求 scope が仕様と一致すること
  - `list_*` の引数が文字列以外（配列・数値・`null`）なら Bad Request、文字列なら REST と同じ結果になること
  - `tools/list` がトークンの scope（`planning:read` のみ、`tasks:write` のみ、`study:write` のみ等）に応じて返却ツールを正しく絞ること
  - `tools/call` が scope 不足で `isError: true` + `{"error":"Forbidden"}`、未知ツールで `-32602`、バリデーションエラー・404・409（Period 削除）・500 非漏洩を正しく変換し、サービス層へ正しい `userId` / `tokenId` / 引数が渡ること

### Step 3：`POST /api/mcp` Route Handler と統合検証
- **内容**：
  - `src/app/api/mcp/route.ts`：`POST`（認証 → プロトコルディスパッチ → 30 ツール実行）、`GET` / `DELETE` 等を `405`（`Allow: POST`、`Cache-Control: no-store`）で応答する Route Handler を実装。
- **検証（Vitest + ローカル `next dev`）**：
  - エンドツーエンドの Route Handler テスト（401 / 405 / `no-store` / `initialize` → `tools/list` → `tools/call` の各異常系・正常系・500 非漏洩）。
  - ローカルで `next dev` を起動し、トークンなしの `POST /api/mcp`（401）と `GET /api/mcp`（405 + `Allow: POST`）を `curl` で疎通確認する。

### 本番確認（PR なし）
- **内容**：Step 3 のマージ・本番デプロイ後、実際の AI クライアント（Antigravity / Claude Code 等）から `https://lifeos-sora.vercel.app/api/mcp` にトークンを設定して接続し、`tools/list`・計画データ読み取り・テスト用 Period 内での作成 / 更新 / 削除（最後にテストデータを掃除）を確認する。
- **完了条件**：確認結果を [`../status.md`](../status.md) に記録する。
