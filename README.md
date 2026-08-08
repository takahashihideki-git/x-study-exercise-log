# 勉強と練習の記録

ピアノの練習時間と勉強時間を記録するスタンドアロンWebアプリ。
Xのポストを取り込んで、日々の記録・目標達成・推移を見る。

- **記録の保存先はブラウザのlocalStorage**。サーバーはステートレスで、DBも永続ディスクも使わない。
- **真のデータソースはXのポスト**。localStorageは再構築できるキャッシュに過ぎず、
  消えても「さかのぼって取得」で復元できる。ただし手動入力した記録はXに存在しないので、
  JSONの書き出し／読み込みが保険になる（統計シート最下部）。

## 構成

```
Render 単一 Web Service（Node >= 18 / Express）
│
├── GET  /                        → ヘルスチェック（"ok" のみ）
├── GET  /{SECRET_PATH}/          → フロントエンド（Vite + React のビルド成果物）
├── GET  /{SECRET_PATH}/api/x/posts → X APIプロキシ（差分取得）
└── POST /{SECRET_PATH}/api/parse   → Claude APIによる表記ゆれパース
```

アプリ全体をシークレットパス配下に置くのが唯一の認可。URLを知っている人だけが使える。

```
study-practice-log/
├── client/                 # Vite + React
│   ├── src/App.jsx         # UI本体
│   └── src/main.jsx
├── server/index.js         # Express: 静的配信 + /api/x/posts + /api/parse
├── reference/
│   └── study-practice-log-v6.jsx   # UI仕様の元アーティファクト（ビルド対象外）
├── package.json            # build = client build, start = server
└── .env.example
```

## セットアップ手順

### 1. console.x.com（X API）

1. 開発者ポータルで **$5 をチャージ**する。
2. **支出上限を設定する（必須）**。上限を設けないと、想定外のリクエストで課金が伸びる。
3. アプリを作成し、**Bearer Token** を控える（`X_BEARER_TOKEN`）。
4. 対象アカウントの screen name（`@` なし）を控える（`TARGET_USERNAME`）。

対象アカウントが鍵付きの場合、Bearer Token（app-only 認証）では取得できない。

### 2. Anthropic Console

1. APIキーを発行する（`ANTHROPIC_API_KEY`）。
2. `/api/parse` は正規表現で拾えなかったポストにだけ Claude Haiku を使うフォールバックなので、
   1日1ポスト程度の運用ならコストは月数円規模。

### 3. シークレットパスの生成

```bash
openssl rand -hex 12
```

出力を `SECRET_PATH` に設定する。**実値はコミットしないこと。**

### 4. Render

リポジトリ直下の `render.yaml` が Blueprint 定義になっている。
Render で **New → Blueprint** を選び、このリポジトリを接続すると、
サービス種別・ビルド／起動コマンド・Nodeバージョンが自動で読み込まれ、
`sync: false` の環境変数だけ値の入力を求められる。

手動で Web Service を作る場合は次を設定する（`render.yaml` と同じ内容）。

| 項目 | 値 |
|---|---|
| Branch | `main` |
| Build Command | `npm install && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/` |

環境変数を5つ設定する。

| 変数 | 必須 | 説明 |
|---|---|---|
| `X_BEARER_TOKEN` | ✓ | console.x.com のアプリで発行 |
| `TARGET_USERNAME` | ✓ | 対象アカウントの screen name（@なし） |
| `TARGET_USER_ID` | – | 数値ID。設定すると username 解決リクエストを節約できる |
| `SECRET_PATH` | ✓ | 上で生成したランダム文字列 |
| `ANTHROPIC_API_KEY` | ✓ | `/api/parse` 用 |

`PORT` は Render が自動で渡すので設定不要。
`TARGET_USER_ID` は任意のため Blueprint には含めていない。使う場合は
デプロイ後に Render のダッシュボード（Environment タブ）で追加する。

### 5. スマホのホーム画面に追加

`https://<service>.onrender.com/<SECRET_PATH>/` を開き、
ブラウザの共有メニューから「ホーム画面に追加」する。

## ローカルでの実行

```bash
npm install
cp .env.example .env      # 実値を書き込む（.env はコミットされない）

# 本番と同じ形（ビルド済みフロントをExpressが配信）
npm run build
node --env-file=.env server/index.js
# → http://localhost:3000/<SECRET_PATH>/

# フロントだけホットリロードしたいとき（別ターミナルで上のサーバーを起動しておく）
SECRET_PATH=<同じ値> npm run dev:client
```

`dev:client` は Vite の dev server を立て、`/api/*` を `localhost:3000` の
`/{SECRET_PATH}/api/*` にプロキシする。

## 動作確認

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

ブラウザ:

1. `/{SECRET}/` を開く → localStorageが空の状態でも正常に動く
2. リロード → 裏で差分取得が走り、新着があればその場で記録され、
   ヘッダー下に「n日分を記録しました」のバナーが出る（タップしなくてよい）
3. さらにリロード → 記録が残っていて、同じポストは再取得されない
4. 統計シート最下部で書き出し → localStorage消去 → 読み込み → 復元される
5. スマホ実機（ホーム画面に追加した状態）で表示を確認

## 運用メモ

- **端末を変えるとき**: 旧端末で書き出し → 新端末で読み込み。
  もしくは新端末で「さかのぼって取得し直す」を実行して、Xから作り直す。
- **取り込みは自動**: アプリを開くと未取得のポストが自動で記録される。操作は不要。
  ただし**すでに値が入っている日・項目は上書きしない**ので、手で直した記録は残る。
  何が入ったかはバナーをタップすると一覧で見られる。
- **AIバッジ**: `AI` が付いた値は、正規表現で読めず Claude が推測したもの。
  これも自動で記録されるが、怪しければカレンダーでその日を選んで直接直す。
- **Render無料プラン**は一定時間アクセスがないと休止し、復帰に1分ほどかかる。
  取得中もアプリは普通に操作できるので、記録の入力は待たされない。

## API契約

### GET /{SECRET_PATH}/api/x/posts

```
クエリ: since_id（任意）, max_results（任意, 5〜100, 既定50）

200: {
  "posts": [ { "id": "...", "created_at": "ISO8601(UTC)", "text": "..." } ],  // 新しい順
  "newest_id": "... | null",
  "fetched": 12
}
500: { "error": "..." }
```

- サーバー側で「練習」または「勉強」を含むポストにフィルタ済み。
- `fetched` はフィルタ前にXから取得した件数。
- `newest_id` もフィルタ前の全件から取る。条件に合わないポストを毎回読み直さないため。
- `created_at` のJST変換はクライアントの責務（`jstKey`）。

### POST /{SECRET_PATH}/api/parse

正規表現パース（クライアント側 `minutesAfter`）で練習・勉強の**両方がnull**になったポストのみを送る。

```
リクエスト: { "posts": [ { "id": "...", "text": "..." } ] }   // 最大20件/回

200: {
  "results": [ { "id": "...", "practice": 90, "study": null } ]  // 分数 or null
}
400: { "error": "..." }   // posts が配列でない / 20件超
```

Claude API の呼び出しに失敗した場合も **200 で全件 null** を返す。
クライアントは「—」表示になり手動修正できるので、取り込み全体は止まらない。

## 制約・注意事項

- シークレット（Bearer Token・APIキー・`SECRET_PATH` の実値）をコミットしないこと。
- パースロジック（`minutesAfter`）はクライアント側が単一情報源。サーバーに重複実装しない。
- サーバー側DB・複数端末同期・Render Cronによる定期取得・鍵アカウント対応・PWA化は
  今回のスコープ外。
