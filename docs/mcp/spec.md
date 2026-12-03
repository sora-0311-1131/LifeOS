# LifeOS MCP サーバーの仕様（/api/mcp）

LifeOS の計画系データ（Period / Goal / Non-goal / Project / Task / Event）を、外部の AI クライアント（Antigravity / Claude Code / Claude Desktop / Gemini CLI 等）から **MCP（Model Context Protocol）** で読み書きするためのリモート MCP サーバー仕様です。
Step の分け方と検証項目は [`workflow.md`](./workflow.md)、進捗は [`../status.md`](../status.md) を見てください。

> 既存の REST API（[`../planning-api/spec.md`](../planning-api/spec.md) および [`../muse/tasks-api.md`](../muse/tasks-api.md)）はそのまま維持し、MCP ツール実行時は計画系サービス層（`src/lib/planning/*-service.ts`）を同一プロセス内で直接呼び出す。

---

## 1. 目的とスコープ

### Phase 1（本仕様の対象）

- **エンドポイント**：`POST /api/mcp`（Streamable HTTP / Stateless JSON-RPC 2.0）。
- **対象リソース**：計画系の 6 テーブル（`periods` / `goals` / `non_goals` / `projects` / `tasks` / `events`）の一覧・1 件取得・作成・更新・削除（6 リソース × 5 操作 = 30 ツール）。
- **認証・認可**：既存の Personal API Token（`Authorization: Bearer <token>`、`public.api_tokens`）と既存の計画系 scope（`planning:*` / `<resource>:*`）をそのまま利用する。
- **DB 変更なし**：マイグレーションやテーブル追加は行わない（計画系 API Step 2 で付与済みの `service_role` 権限、`planning_deleted_records`、`delete_planning_record` RPC をそのまま使う）。
- **依存パッケージなし**：Vercel Serverless Functions 上で軽量に動作させるため、外部 MCP SDK パッケージは追加せず TypeScript で JSON-RPC 2.0 / Streamable HTTP を実装する。

### 対象外（将来の拡張候補）

- **Study API（`/api/study/*`）の MCP ツール化**：YPT からの移行完了（[`../status.md`](../status.md) §0）後に別仕様として検討する。
- **OpenAPI 仕様書の自動生成**：ChatGPT Custom GPTs 等向けの OpenAPI 出力は本仕様に含めない。
- **Phase 2（OAuth 2.1 対応）**：Claude.ai（Web / モバイル）や ChatGPT の MCP コネクタなど、OAuth 2.1（PKCE / Dynamic Client Registration / Protected Resource Metadata）を必須とするクライアント向け対応。認証層を `src/lib/mcp/auth.ts` に閉じ込めることで、ツール定義・実行ロジックを書き換えずに後から OAuth 2.1 を追加できる構成にする。

---

## 2. トランスポートとプロトコル（Stateless Streamable HTTP）

- **エンドポイント**：`https://lifeos-sora.vercel.app/api/mcp`（実装ファイル：`src/app/api/mcp/route.ts`）。
- **方式**：Vercel Serverless Functions と相性のよい **Stateless Streamable HTTP**。サーバー側でセッション ID やメモリ上のセッション状態を持たず、SSE ストリームも開かない。
- **HTTP メソッド**：
  - `POST /api/mcp`：JSON-RPC 2.0 メッセージを 1 件受け取り、`Content-Type: application/json; charset=utf-8` で応答する（Notification のみ `202 Accepted`）。
  - `GET` / `DELETE` / その他メソッド：`405 Method Not Allowed`（`Allow: POST`、`{"error":"Method Not Allowed"}`）。
- **キャッシュ制御**：エラー応答や `202` / `405` を含む **すべての応答に `Cache-Control: no-store`** を付与する。

### リクエスト検証と JSON-RPC 2.0 処理

| 入力パターン | HTTP ステータス | JSON-RPC エラー / 応答 | 備考 |
| :--- | :---: | :--- | :--- |
| JSON パース失敗 | 400 | `-32700`（`Parse error`） | `id: null` |
| 配列（バッチリクエスト） | 400 | `-32600`（`Invalid Request`） | 複数書き込みを 1 リクエストに混ぜる事故を防ぐためバッチ非対応 |
| `jsonrpc !== "2.0"` または `method` が不正 | 400 | `-32600`（`Invalid Request`） | `id` が取得できれば引き継ぐ、なければ `null` |
| `id` が `null`・文字列でも数値でもない | 400 | `-32600`（`Invalid Request`） | `id` は文字列か数値だけ（JSON-RPC 2.0） |
| 本文が 1 MB を超える | 413 | HTTP JSON `{"error":"Payload Too Large"}` | パースする前に止める |
| Notification（`id` が存在しない） | 202 | ボディ空（`Accepted`） | 例：`notifications/initialized`, `notifications/cancelled` |
| 未知の `method` | 200 | `-32601`（`Method not found`） | リクエストの `id` を返す |
| 認証・トークン不備（ヘッダー無し・不正・失効） | 401 | HTTP JSON `{"error":"Unauthorized"}` | JSON-RPC 処理より先に認証を検証。`WWW-Authenticate` ヘッダーは Phase 1 では付けない（Phase 2 の OAuth 対応で決める） |

### 対応 JSON-RPC メソッド

1. `initialize`
   - 対応するプロトコルバージョンは `"2025-06-18"` と `"2025-03-26"`。クライアントが求めた `protocolVersion` がこのどちらかならそれをそのまま返し、それ以外（未知・欠落）なら最新の `"2025-06-18"` を返す（MCP のバージョン交渉）。
   - `2025-06-18` 以降のクライアントは、`initialize` の後のリクエストに `MCP-Protocol-Version` ヘッダーを付けてくる。Stateless なので値の突き合わせはせず、**ヘッダーがあっても無くても拒否しない**。
   - 応答例：
     ```json
     {
       "protocolVersion": "2025-06-18",
       "capabilities": {
         "tools": { "listChanged": false }
       },
       "serverInfo": {
         "name": "lifeos-mcp",
         "version": "0.1.0"
       }
     }
     ```
2. `ping`
   - `{}` を返す。
3. `tools/list`
   - 認証済みトークンの `scopes` に対して `hasPlanningScope(scopes, resource, action)` を満たすツールだけを返す（後述 §3）。
   - `params` にページングの `cursor` 等が来ても、最大 30 ツールで固定長のため一括返却（`nextCursor` なし）とする。
4. `tools/call`
   - `params` は `{ name: string, arguments?: Record<string, unknown> }` 形式を検証する（`name` 欠落や `arguments` がオブジェクト以外なら JSON-RPC `-32602 Invalid params`）。
   - 未知のツール名も `-32602 Invalid params`（またはスコープ外を含めて存在しない扱いにする場合はツール名・スコープ判定規則 §3 に従う）。
   - 実行の直前に `hasPlanningScope` を再検証し、対応する `src/lib/planning/*-service.ts` を呼び出す。

---

## 3. 認証と認可（Bearer 専用・scope 制御）

### Proxy（Middleware）例外

- `src/utils/supabase/middleware.ts` の `isBearerCapableApiPath(pathname)` に `isUnderPath(pathname, '/api/mcp')` を追加する。
- `/api/mcp-x` のような別パスは対象外（`isUnderPath` で境界を判定）。
- これにより `/api/mcp` へのアクセスが `/login` にリダイレクトされず、`Authorization` ヘッダー付きリクエストでは Cookie セッション更新をスキップできる。

### Bearer 専用認証（`src/lib/mcp/auth.ts`）

- すべての `POST /api/mcp` リクエストで `Authorization: Bearer <token>` を必須とする。
- **ブラウザ Cookie セッションにはフォールバックしない**：`request.headers.get('authorization') === null` の場合は `resolveStudyAuth` を呼ばずに即 `401 {"error":"Unauthorized"}` を返す。
- トークンの検証には既存の `resolveStudyAuth(request)`（`src/lib/study/auth.ts`）を利用する。
  - **実装上の重要注意**：MCP では `initialize` / `ping` / `tools/list` 等を通すため、`resolveStudyAuth(request)` を **`requiredScope` / `requiredScopes` を指定せずに** 呼び出して `userId`・`tokenId`・`scopes` を取得する（`requiredScopes: []` のように空配列を渡すと `hasRequiredScope` が `false` になり `403` で拒否されるため、オプション自体を省略すること）。
- トークンが不正・失効している場合は HTTP `401 {"error":"Unauthorized"}` を返す。
- `resolveStudyAuth` が成功しても、**`method` が `'bearer'` でなければ 401** にする（計画系 API の `authenticatePlanningRequest` と同じ。ヘッダーの事前チェックと合わせて、Cookie セッションに戻らないことを二重に守る）。
- 有効なトークンであっても、計画系 scope を 1 つも持っていないトークン（例：`study:write` のみのトークン）は HTTP `200` の範囲で `initialize` / `ping` には応答し、`tools/list` は空配列 `tools: []`、`tools/call` はすべて `Forbidden` とする（不要な情報漏洩を防ぐため）。

### ツール単位の認可（`hasPlanningScope`）

- 判定には既存の `hasPlanningScope(auth.scopes, resource, action)`（`src/lib/api-tokens/scopes.ts`）をそのまま使う。
- トークンが `<resource>:<action>`・`planning:<action>`・`*` のいずれかを持っていれば許可する。
- `tools/list`：トークンに許可されているツールのみを列挙する（例：`planning:read` だけを持つトークンには `list_*` と `get_*` の 12 ツールのみ返却）。
- `tools/call`：
  - ツール名がカタログに存在しない場合は JSON-RPC `-32602 Invalid params`。
  - ツール名は存在するが `hasPlanningScope` を満たさない場合は、JSON-RPC プロトコルエラーではなく MCP ツール実行エラー（`result: { isError: true, content: [{ type: "text", text: '{"error":"Forbidden"}' }] }`）を返す。保有している scope 一覧や足りない scope 名は返さない。

---

## 4. ツール一覧（6 リソース × 5 操作 = 30 ツール）

各ツールは HTTP 経由で `/api/planning/*` を叩き直すのではなく、認証済みコンテキスト（`createAdminClient()`・`auth.userId`・`auth.tokenId`）を渡して `src/lib/planning/{periods,goals,non-goals,projects,tasks,events}-service.ts` を直接呼び出す。

### ツール名・対象リソース・必要 scope

| リソース | list（read） | get（read） | create（write） | update（write） | delete（delete） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `periods` | `list_periods` | `get_period` | `create_period` | `update_period` | `delete_period` |
| `goals` | `list_goals` | `get_goal` | `create_goal` | `update_goal` | `delete_goal` |
| `non_goals` | `list_non_goals` | `get_non_goal` | `create_non_goal` | `update_non_goal` | `delete_non_goal` |
| `projects` | `list_projects` | `get_project` | `create_project` | `update_project` | `delete_project` |
| `tasks` | `list_tasks` | `get_task` | `create_task` | `update_task` | `delete_task` |
| `events` | `list_events` | `get_event` | `create_event` | `update_event` | `delete_event` |

- 各操作で要求する scope：
  - `list_*` / `get_*` → `<resource>:read` または `planning:read`（または `*`）
  - `create_*` / `update_*` → `<resource>:write` または `planning:write`（または `*`）
  - `delete_*` → `<resource>:delete` または `planning:delete`（または `*`）

### MCP Tool Annotations

すべてのツールに用途に応じた `annotations` を設定し、AI クライアントが読み取り専用ツールか破壊的変更（削除）かを判断できるようにする。

| 操作 | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
| :--- | :---: | :---: | :---: | :---: |
| `list_*` / `get_*` | `true` | `false` | `true` | `false` |
| `create_*` | `false` | `false` | `false` | `false` |
| `update_*` | `false` | `false` | `true` | `false` |
| `delete_*` | `false` | `true` | `true` | `false` |

### 入力スキーマ・バリデーション・削除仕様

- **各ツールの `inputSchema`**（JSON Schema）は、`type: "object"`・`properties`・`required`・**`additionalProperties: false`** を必ず付ける。
  - `required`：`get_*` / `update_*` / `delete_*` は `id`。`create_*` は [`../planning-api/spec.md`](../planning-api/spec.md) §6 の「作成で必須」の項目（例：`create_task` は `period_id` と `title`）。`list_*` は空。
  - 値の型も書く（uuid・日付・title は `string`、null を許す項目は `["string", "null"]`、`status` / `priority` は `enum`）。
  - スキーマはクライアントが引数を組み立てるための手がかり。**サーバー側の入力チェックは今までどおり行う**（スキーマに頼らず、知らない項目や型の違いは 400 相当のツールエラーにする）。

各ツールの入力項目・フィルタ条件・値のルール・参照先の持ち主チェック・削除時の退避と紐づけ解除・応答オブジェクトの形式は、[`../planning-api/spec.md`](../planning-api/spec.md) §5〜§7 に完全準拠する。

- **共通**：
  - 未知のパラメータ / 未知のフィールドはすべて拒否（Bad Request 相当のツールエラー）し、黙って無視しない。
  - `user_id` は入力で受け付けず、応答にも含めない。`notes` は応答に含める。
  - `get_*` / `update_*` / `delete_*` は必須引数 `id`（uuid 文字列）を取る。uuid 形式でない場合・存在しない場合・他ユーザー所有の場合は `Not Found` を返す（存在有無を区別しない）。
- **`list_*` のフィルタ引数**：REST と同じく、**値はすべて文字列**（配列は受け付けない）。
  - 実装：引数のオブジェクトの値がすべて文字列であることを確かめてから（文字列でない値・`null`・配列があれば Bad Request）、`URLSearchParams` に詰めて、既存の一覧用チェック（`validateTaskListQuery` など）にそのまま渡す。REST と挙動がずれない。
  - `list_periods`：引数なし（`{}` のみ、`start_date` 降順）。
  - `list_goals`：`period_id`（uuid）、`status`（`todo` / `in-progress` / `done` をカンマ区切りの文字列で。例：`"todo,in-progress"`）。
  - `list_non_goals`：`period_id`（uuid）。
  - `list_projects`：`period_id`（uuid）、`goal_id`（uuid）、`status`（`todo` / `in-progress` / `pending` / `done` をカンマ区切りの文字列で。例：`"todo,in-progress"`）。
  - `list_tasks`：`period_id`（uuid）、`project_id`（uuid）、`goal_id`（uuid）、`status`（`todo` / `in-progress` / `pending` / `done` をカンマ区切りの文字列で。例：`"todo,in-progress"`）。
  - `list_events`：`from` / `to`（`YYYY-MM-DD`、`from > to` は Bad Request）。
- **`create_*` / `update_*`**：
  - 計画系サービス層のバリデーション（`validate*Input` / `parse*Input` 等）をそのまま通す。
  - `update_*` は `id` を除く残りの項目を PATCH ペイロードとして検証するため、更新項目が 0 件の場合はエラー（Bad Request）となる。
  - `create_*` 時の `status` 既定値は `todo`（DB の既定値 `'To Do'` は使わない）。
- **`delete_*`**：
  - 既存の `delete_planning_record` RPC 経由で `planning_deleted_records`（`token_id` 付き）へ退避した上で削除し、`{ "deleted": { "id": "...", "archive_id": "..." } }` を返す。
  - `delete_period` で子（`goals` / `non_goals` / `projects` / `tasks`）が 1 件でも残っている場合は削除せず、`Conflict` と子件数 `{ "error": "Conflict", "children": { "goals": ..., "non_goals": ..., "projects": ..., "tasks": ... } }` を返す。

### `tools/call` の結果フォーマット

- **成功時**：
  ```json
  {
    "content": [
      {
        "type": "text",
        "text": "{\"tasks\":[...]}"
      }
    ]
  }
  ```
  - 返却する JSON の形は REST API（[`../planning-api/spec.md`](../planning-api/spec.md) §5）と揃える（一覧 `{ "<resource>": [...] }`、単件・作成・更新 `{ "<単数形>": {...} }`、削除 `{ "deleted": { "id": "...", "archive_id": "..." } }`）。
- **業務エラー時（400 / 403 / 404 / 409 / 500 相当）**：
  - HTTP は 200（JSON-RPC `result` として返す）で、`isError: true` を立て、AI クライアントが失敗理由を読んで修正・再試行できるようにする。
  - 例（400 Bad Request）：`{"error":"Bad Request","details":[{"field":"deadline","message":"..."}]}`
  - 例（403 Forbidden）：`{"error":"Forbidden"}`
  - 例（404 Not Found）：`{"error":"Not Found"}`
  - 例（409 Conflict / Period 削除）：`{"error":"Conflict","children":{"goals":1,"non_goals":0,"projects":3,"tasks":5}}`
  - 例（500 Internal Server Error）：`{"error":"Internal Server Error"}`

---

## 5. セキュリティと運用上の注意

- **Service Role とユーザー境界**：サービス層内のすべてのクエリは `.eq('user_id', auth.userId)` で絞り込み、参照先 ID（`period_id` / `goal_id` / `project_id`）は書き込み前に `verifyOwnedReference` で所有確認する。
- **秘密情報の非漏洩**：
  - レスポンス・ログのどちらにも、生の API トークン・`token_hash`・SQL・Supabase / Postgres の詳細エラー文・環境変数名・スタックトレースを一切出さない。
  - サーバーログは `logPlanningError` 同様に固定メッセージと `err.name` のみを記録する。
- **トークン管理**：
  - クライアントごと（Antigravity 用、Claude Code 用など）に別々のトークンを発行し、必要に応じて読み取り専用（`planning:read`）や特定テーブル限定の scope に絞る。
  - エージェントはトークンを発行しない。生のトークン値を設定例・ドキュメント・ログ・コミット・PR に記載しない。

---

## 6. クライアント接続設定の例

本番エンドポイントは `https://lifeos-sora.vercel.app/api/mcp`。`<YOUR_LIFEOS_TOKEN>` は `/settings` で発行した Personal API Token に置き換えて使う。

### Claude Code（CLI）

```bash
claude mcp add --transport http lifeos https://lifeos-sora.vercel.app/api/mcp \
  --header "Authorization: Bearer <YOUR_LIFEOS_TOKEN>"
```

### Antigravity / Claude Desktop / Gemini CLI（JSON 設定例）

HTTP（Streamable HTTP）対応クライアントの `mcpServers` に以下を設定する（クライアントごとのスキーマ差に合わせて `url` / `httpUrl` 等を調整する）。

```json
{
  "mcpServers": {
    "lifeos": {
      "url": "https://lifeos-sora.vercel.app/api/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_LIFEOS_TOKEN>"
      }
    }
  }
}
```
