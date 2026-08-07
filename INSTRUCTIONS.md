# 勉強と練習の記録 — スタンドアロンWebアプリ構築指示書 v2（Claude Code向け）

## 0. この文書について

claude.ai 上での設計セッションからの引き継ぎ文書（v1「x-studylog-proxy構築指示書」を全面改訂）。
v1はプロキシ単体の構築だったが、**アプリ本体もRenderに載せる構成に変更**になった。

設計判断は本文書ですべて確定済み。実装上の裁量は認めるが、アーキテクチャ・データ設計・API契約の変更は、編集前に理由と差分を提示して承認を得ること。

参照ファイル（本リポジトリに同梱する）:
- `reference/study-practice-log-v6.jsx` … claude.aiアーティファクトとして完成済みのUI。**これがUI仕様の単一情報源**。§6の差分を除き、見た目と挙動を忠実に移植すること。

## 1. 確定した設計判断

| 論点 | 決定 | 帰結 |
|---|---|---|
| 記録の永続化 | **ブラウザのlocalStorage** | サーバーは完全ステートレス。DB・永続ディスク不要 |
| Xからの取得 | **アプリのロード時に差分取得** | 取得ボタンは補助に格下げ。since_idもlocalStorageに保存 |
| LLMパース層 | **Claude API（サーバー側 /api/parse）** | 正規表現で拾えないポストだけをフォールバック解析 |

### データ設計の基本思想

**真のデータソースはXのポストである。** localStorageは再構築可能なキャッシュに過ぎない。
端末変更・localStorage消失時は「さかのぼって取得」（since_idリセット→全件再取得）で復元できる。
ただし手動入力・手動修正した記録はXに存在しないため、保険としてJSONエクスポート／インポート機能を必須とする（§6.4）。

## 2. アーキテクチャ

```
Render 単一 Web Service（Node >= 18 / Express）
│
├── GET  /{SECRET_PATH}/            → フロントエンド（Vite + React のビルド成果物）
├── GET  /{SECRET_PATH}/api/x/posts → X APIプロキシ（差分取得）
└── POST /{SECRET_PATH}/api/parse   → Claude APIによる表記ゆれパース
```

- アプリ本体もAPIも同一オリジン。v1で必要だったCORSワイルドカードは不要になったので付けない。
- アプリ全体をシークレットパス配下に置く。URLを知っている人（妻と自分）だけが使える簡易認可。
  妻はこのURLをスマホのホーム画面に追加して使う想定。
- ルート `GET /` はヘルスチェック用に `ok` のみ返す（アプリの存在を示さない）。

## 3. リポジトリ構成

```
study-practice-log/            # プライベートリポジトリ
├── client/                    # Vite + React
│   ├── src/App.jsx            # v6からの移植（§6）
│   └── ...
├── server/
│   └── index.js               # Express: 静的配信 + /api/x/posts + /api/parse
├── reference/
│   └── study-practice-log-v6.jsx   # UI仕様の単一情報源（ビルド対象外）
├── package.json               # ルート: build = client build, start = server
├── .gitignore                 # .env, node_modules, dist
└── README.md                  # セットアップ手順（§8を整理して記載）
```

- Render設定想定: Build Command `npm install && npm run build` / Start Command `npm start`
- clientの依存はv6と同じ: react, recharts, lucide-react

## 4. 環境変数

| 変数 | 必須 | 説明 |
|---|---|---|
| `X_BEARER_TOKEN` | ✓ | console.x.com のアプリで発行 |
| `TARGET_USERNAME` | ✓ | 対象アカウントのscreen name（@なし） |
| `TARGET_USER_ID` | – | 数値ID。設定するとusername解決を節約 |
| `SECRET_PATH` | ✓ | ランダム文字列（例: `openssl rand -hex 12`） |
| `ANTHROPIC_API_KEY` | ✓ | /api/parse 用 |

シークレットの実値をコミット・README記載しないこと。

## 5. API契約

### 5.1 GET /{SECRET_PATH}/api/x/posts

v1と同一（実装はv1のserver.jsを流用可。CORSヘッダーのみ除去）。

```
クエリ: since_id（任意）, max_results（任意, 5〜100, 既定50）

200: {
  "posts": [ { "id": "...", "created_at": "ISO8601(UTC)", "text": "..." } ],  // 新しい順
  "newest_id": "... | null",
  "fetched": 12
}
500: { "error": "..." }
```

- サーバー側で「練習」または「勉強」を含むポストにフィルタ済み
- `created_at` のJST変換はクライアントの責務（v6実装済み: `jstKey`）

### 5.2 POST /{SECRET_PATH}/api/parse

正規表現パース（クライアント側 `minutesAfter`）で練習・勉強の**両方がnull**になったポストのみを送る。

```
リクエスト: { "posts": [ { "id": "...", "text": "..." } ] }   // 最大20件/回

200: {
  "results": [ { "id": "...", "practice": 90, "study": null } ]  // 分数 or null
}
500: { "error": "..." }
```

サーバー実装要件:
- モデル: `claude-haiku-4-5`（コスト重視。1日1ポストのフォールバックには十分）
- システムプロンプトで「各ポストからピアノ練習時間と勉強時間を分単位で抽出。不明はnull。JSONのみ返す」と指示し、レスポンスは ```json フェンス除去→JSON.parse→スキーマ検証してから返す
- 「1時間ちょっと」「2時間弱」等の曖昧表現は常識的な分数に丸めてよい（65, 110など）
- Claude API呼び出し失敗時は全件nullで返す（クライアントは「—」表示になり手動修正できる。エラーで取り込み全体を止めない）

## 6. フロントエンド実装要件（v6からの差分）

`reference/study-practice-log-v6.jsx` を `client/src/App.jsx` に移植した上で、以下のみ変更する。
**UI構造・見た目・操作体系は変えない。**

### 6.1 永続化の置換

- `window.storage`（アーティファクト専用API）→ `localStorage` に置換
- キー: `kiroku:v1`、スキーマは現行のまま
  `{ records, goals, windowDays, x: { sinceId } }`
- `x.endpoint` は不要になる（同一オリジンの相対パス `api/x/posts` を叩くため）。
  取り込みシートのURL入力欄は削除する

### 6.2 ロード時の差分取得

- マウント時: ①localStorageから即座に表示 → ②バックグラウンドで `api/x/posts?since_id=...` を取得
- 新着があれば従来の「読み取り結果の確認」リストを自動で開くのではなく、
  ヘッダー付近に「新着n日分あり」の控えめなバナーを出し、タップで確認リスト（取り込みシート）を開く。
  勝手にデータへ書き込まない（確認→取り込みの原則は維持）
- Render無料プランのコールドスタート（約1分）を考慮し、取得中もアプリは完全に操作可能であること。
  失敗時は静かにあきらめ、取り込みシート内にのみエラー表示（既存のxStatus流用）
- 取り込みシートの「新しいポストを取得」ボタンと「さかのぼって取得し直す」リンクは手動リフレッシュとして残す

### 6.3 LLMパースフォールバック

- 取得ポストのうち正規表現で練習・勉強とも抽出できなかったものを `/api/parse` にまとめて送る
- 返ってきた分数を確認リストにマージ。LLM由来の値には確認リスト上で小さく「AI」バッジを付け、
  ユーザーが目視確認してから取り込む（確認画面があるため自動取り込みはしない）

### 6.4 エクスポート／インポート

- 統計＆トレンドシートの最下部に追加
- エクスポート: `kiroku:v1` の内容をJSONファイルとしてダウンロード（ファイル名に日付を含める）
- インポート: JSONファイル選択 → スキーマ検証 → 既存データとのマージ方針は「日付単位でインポート側優先」→ 確認ダイアログ → 反映

## 7. 動作確認

```bash
# ヘルスチェック
curl https://<service>.onrender.com/          # → ok

# プロキシ
curl "https://<service>.onrender.com/<SECRET>/api/x/posts?max_results=5"

# LLMパース
curl -X POST "https://<service>.onrender.com/<SECRET>/api/parse" \
  -H "Content-Type: application/json" \
  -d '{"posts":[{"id":"1","text":"今日は1時間ちょっと弾いた。勉強はお休み"}]}'
```

ブラウザ確認:
1. `/{SECRET}/` を開く → アプリ表示、localStorage空の状態で正常動作
2. リロード → 差分取得が走り、新着バナー → 確認リスト → 取り込み
3. 取り込み後リロード → 記録が残っている（localStorage）
4. エクスポート → localStorage消去 → インポート → 復元確認
5. スマホ実機（ホーム画面追加）での表示確認

## 8. READMEに記載すべき運用手順

- console.x.com: $5チャージ、**支出上限の設定（必須）**、アプリ作成、Bearer Token控え
- Anthropic Console: APIキー発行（/api/parse用。Haiku利用でコストは月数円規模）
- Render: 環境変数5つの設定、Build/Startコマンド
- 妻のスマホ: `/{SECRET}/` のURLをホーム画面に追加
- 端末変更時: 旧端末でエクスポート→新端末でインポート、またはXから「さかのぼって取得」

## 9. 制約・注意事項

- シークレット（トークン・APIキー・SECRET_PATH実値）をコミットしない
- 対象アカウントが鍵付きの場合、Bearer Tokenでは取得不可。発覚時は報告のみ（スコープ外）
- v6のUI・パースロジック（`minutesAfter`）はクライアント側が単一情報源。サーバーに重複実装しない
- コード中に韓国語文字列を混入させないこと
- コミット前に差分の要約を提示すること

## 10. スコープ外（今回は着手しない）

- サーバー側DB・複数端末同期（localStorage＋X再取得で十分と判断済み）
- Render Cronによる定期取得（ロード時差分取得で代替）
- 鍵アカウント対応（OAuth user context）
- PWA化（manifest/Service Worker）。ホーム画面追加で当面代替。将来の拡張候補として有力
