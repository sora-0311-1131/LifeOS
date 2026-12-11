# YPT-for-me → LifeOS データ移行スクリプト

旧 `YPT-for-me` の Supabase から、LifeOS 本番 Supabase（`yrrtrgedefzlkeqfcjyj`）へ **UUID を維持したまま冪等に**データを移行し、突合検証するためのツールです。

- **旧 `ypt-for-me` DB には一切書き込みません**（SELECT のみ）。
- デフォルトは **ドライラン（`--execute` なし）** になっており、誤実行を防ぎます。
- `ON CONFLICT (id) DO NOTHING`（`ignoreDuplicates: true`）で投入するため、何度再実行しても重複しません。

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

## 移行は 2 回に分けて行う

| 回 | タイミング | やること | YPT |
| :--- | :--- | :--- | :--- |
| **① 初回の移行** | 今（Phase 3 の前） | 過去ログを LifeOS にコピーして突合 | このあとも使い続ける |
| **② 最後の同期** | YPT-for-me の接続先を LifeOS の DB に切り替える日（[`docs/study/design.md`](../../docs/study/design.md) §8.6） | ① 以降に YPT で**増えた分と直した分**を取り込み、突合 → YPT-for-me の本番環境変数を LifeOS の DB 向けに変えてデプロイ | 旧 `ypt-for-me` DB はこの日を境に使わない（アーカイブ）。YPT-for-me のアプリは使い続ける |

- **① と ② の間は、LifeOS 側の移行済みデータを編集しないでください。** ② で YPT の内容に揃えるときに上書きされます（LifeOS で付けた `goal_id` / `project_id` / `task_id` だけは上書きしません）。
- **どちらの回も、YPT で計測中のセッションがない状態で実行します。** 計測中のセッションがあると `--execute` は止まります（LifeOS 側で止まらないセッションになるのを防ぐため）。
- 本番 DB への実行前には、[`docs/operations.md`](../../docs/operations.md) §2 に従い Claude Code と手順を確認してください。

---

## ① 初回の移行

```bash
# バックアップ取得 + ドライラン（書き込みなし）
node scripts/migrate-ypt/migrate.mjs --backup-out /tmp/ypt-backup.json

# 投入（完了後に自動で突合）
node scripts/migrate-ypt/migrate.mjs --execute
```

- ドライランでは、旧 DB の件数・`duration_sec` 合計・最古 / 最新の `started_at` と、移行先との衝突（別 UUID の同名カテゴリ / スポット、計測中のセッション）が表示されます。
- バックアップ JSON は、旧プロジェクトをアーカイブするときの保全用に安全な場所へ保管してください（位置情報を含みます）。
- `study_settings` が既に存在し、旧設定で上書きしたい場合のみ `--update-settings` を付けます。
- `study_settings` → `study_categories` → `study_spots` → `study_sessions` の順に `ON CONFLICT (id) DO NOTHING` で投入するので、何度実行しても重複しません。

## ② 最後の同期（切り替えの日）

```bash
# YPT の計測を止めてから
node scripts/migrate-ypt/migrate.mjs --backup-out /tmp/ypt-backup-final.json   # ドライランで差分を確認
node scripts/migrate-ypt/migrate.mjs --execute --update-existing
node scripts/migrate-ypt/verify.mjs
```

- ドライランに「Already-migrated rows that changed in YPT」として、① 以降に YPT で編集・停止された行が表示されます。
- **新しく増えた行**は `ON CONFLICT DO NOTHING` で追加され、**直された行**は `--update-existing` で YPT の内容に更新されます。直された行があるのに `--update-existing` を付けずに `--execute` すると、何も書き込まずに止まります。
- `verify.mjs` が終了コード `0` を返したら、YPT-for-me の本番環境変数を LifeOS の DB 向け（`ypt_app`）に変えてデプロイし、NFC で Start / Stop を実機確認します。iOS ショートカットは変更しません（2026-12-11 の方針変更。[`docs/study/design.md`](../../docs/study/design.md) §8）。

## 突合検証（単体実行・読み取りのみ）

```bash
node scripts/migrate-ypt/verify.mjs
```

- テーブル件数・`duration_sec` 合計・最古 / 最新 `started_at`・全 UUID の存在に加え、**移行済みの行が YPT の内容と一致しているか**も確認し、すべて一致なら終了コード `0` を返します。
- 切り替え後に LifeOS 側で新規セッションの追加や過去セッションの編集をした状態で、過去分の欠けがないかだけを確認したい場合は `--allow-superset` を付けます（件数・内容の完全一致は求めず、UUID の存在と `duration_sec` だけを確認します）。
