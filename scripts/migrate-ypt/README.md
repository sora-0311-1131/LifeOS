# YPT-for-me → LifeOS データ移行スクリプト

旧 `YPT-for-me` の Supabase から、LifeOS 本番 Supabase（`yrrtrgedefzlkeqfcjyj`）へ **UUID を維持したまま冪等に**データを移行し、突合検証するためのツールです。

- **旧 `ypt-for-me` DB には一切書き込みません**（SELECT のみ）。
- デフォルトは **ドライラン（`--execute` なし）** になっており、誤実行を防ぎます。
- `ON CONFLICT (id) DO NOTHING`（`ignoreDuplicates: true`）で投入するため、何度再実行しても重複しません。
- **本番 DB への実行前には、[`docs/operations.md`](../../docs/operations.md) §2 に従い手順を確認してください。**

---

## 必要な環境変数

シェルで一時的に設定して実行します（`.env.local` や Git に旧キーをコミットしないこと）：

```bash
export YPT_SUPABASE_URL="https://<old-ypt-ref>.supabase.co"
export YPT_SUPABASE_SERVICE_ROLE_KEY="<old-ypt-secret-or-service-role-key>"

export LIFEOS_SUPABASE_URL="https://yrrtrgedefzlkeqfcjyj.supabase.co"
export LIFEOS_SUPABASE_SERVICE_ROLE_KEY="<lifeos-secret-or-service-role-key>"
export LIFEOS_TARGET_USER_ID="<your-lifeos-auth-user-uuid>"
```

---

## 実行手順

### 1. バックアップ取得 ＋ ドライラン（書き込みなし）

```bash
node scripts/migrate-ypt/migrate.mjs --backup-out /tmp/ypt-backup.json
```

- 旧 DB の全 4 テーブルの件数・`duration_sec` 合計・最新セッション日時が表示されます。
- `/tmp/ypt-backup.json` に全生データが保存されます（旧プロジェクトをアーカイブする際の保全バックアップとして安全な場所に保管してください）。
- 移行先に別 UUID で同名のカテゴリ/スポットやアクティブセッション衝突がある場合はここで警告が出ます。

### 2. 移行実行（冪等投入）

```bash
node scripts/migrate-ypt/migrate.mjs --execute
```

`study_settings` → `study_categories` → `study_spots` → `study_sessions` の順で投入され、完了後に自動で突合検証が走ります。

- `study_settings` が既に存在し、旧設定で上書きしたい場合のみ `--update-settings` を付けます。

### 3. 突合検証（単体実行）

```bash
node scripts/migrate-ypt/verify.mjs
```

- テーブル件数・`duration_sec` 合計・最古/最新 `started_at`・全 UUID の存在を突合し、完全一致なら終了コード `0` を返します。
- 切替後に LifeOS 側で新規セッションが追加された状態で過去分の完全性を再確認したい場合は `--allow-superset` を付けます。

### 4. 冪等性の確認 / 切替直前の最終差分同期

iOS ショートカットを LifeOS へ切り替える直前（セッション未計測のタイミング）に、もう一度 `--execute` を実行すると、初回以降に旧 DB へ増えた差分だけが安全に取り込まれます：

```bash
node scripts/migrate-ypt/migrate.mjs --execute
node scripts/migrate-ypt/verify.mjs
```
