import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import Anthropic from "@anthropic-ai/sdk";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, "..", "client", "dist");

const {
  X_BEARER_TOKEN,
  TARGET_USERNAME,
  TARGET_USER_ID,
  SECRET_PATH,
  ANTHROPIC_API_KEY,
  PORT = 3000,
} = process.env;

/* 起動時に必須の環境変数だけ検証する。ANTHROPIC_API_KEY は
   /api/parse でのみ使い、欠けていても取り込み自体は動くので警告にとどめる。 */
for (const [name, value] of [
  ["X_BEARER_TOKEN", X_BEARER_TOKEN],
  ["TARGET_USERNAME", TARGET_USERNAME],
  ["SECRET_PATH", SECRET_PATH],
]) {
  if (!value) {
    console.error(`[fatal] 環境変数 ${name} が設定されていません`);
    process.exit(1);
  }
}
if (!ANTHROPIC_API_KEY) {
  console.warn("[warn] ANTHROPIC_API_KEY 未設定。/api/parse は常に null を返します");
}

const SECRET = String(SECRET_PATH).replace(/^\/+|\/+$/g, "");
const BASE = `/${SECRET}`;

const app = express();
app.disable("x-powered-by");

/* ヘルスチェック。アプリの存在は示さない */
app.get("/", (_req, res) => res.type("text/plain").send("ok"));

/* /{SECRET} → /{SECRET}/ 。フロントは base="./" でビルドしているので、
   末尾スラッシュがないと相対パスの asset と api が1階層上に解決されてしまう。 */
app.use((req, res, next) => {
  if (req.path === BASE) {
    const qs = req.originalUrl.slice(req.path.length);
    return res.redirect(302, `${BASE}/${qs}`);
  }
  next();
});

const router = express.Router();

/* ---------- GET /{SECRET}/api/x/posts ---------- */

const X_API = "https://api.x.com/2";
let cachedUserId = TARGET_USER_ID || null;

async function xFetch(url) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${X_BEARER_TOKEN}` },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const detail =
      body?.detail || body?.title || body?.errors?.[0]?.message || `HTTP ${res.status}`;
    throw new Error(`X API: ${detail}`);
  }
  return body;
}

async function resolveUserId() {
  if (cachedUserId) return cachedUserId;
  const body = await xFetch(
    `${X_API}/users/by/username/${encodeURIComponent(TARGET_USERNAME)}`
  );
  const id = body?.data?.id;
  if (!id) throw new Error(`X API: ユーザー ${TARGET_USERNAME} が見つかりません`);
  cachedUserId = id;
  return id;
}

/* パースはクライアント側が単一情報源（v6 の minutesAfter）。
   サーバーは「練習」「勉強」を含むかどうかの粗いフィルタだけを担う。 */
const isTargetPost = (text) => text.includes("練習") || text.includes("勉強");

router.get("/api/x/posts", async (req, res) => {
  try {
    const userId = await resolveUserId();

    let maxResults = Number(req.query.max_results ?? 50);
    if (!Number.isFinite(maxResults)) maxResults = 50;
    maxResults = Math.min(100, Math.max(5, Math.trunc(maxResults)));

    const url = new URL(`${X_API}/users/${userId}/tweets`);
    url.searchParams.set("max_results", String(maxResults));
    url.searchParams.set("tweet.fields", "created_at");
    url.searchParams.set("exclude", "retweets,replies");

    const sinceId = req.query.since_id;
    if (sinceId && /^\d+$/.test(String(sinceId))) {
      url.searchParams.set("since_id", String(sinceId));
    }

    const body = await xFetch(url.toString());
    const raw = body?.data ?? [];

    const posts = raw
      .filter((t) => typeof t.text === "string" && isTargetPost(t.text))
      .map((t) => ({ id: t.id, created_at: t.created_at, text: t.text }));

    /* newest_id はフィルタ前の全件から取る。条件に合わないポストを
       毎回読み直さないよう、since_id は実際に読んだ最新IDまで進める。 */
    res.json({
      posts,
      newest_id: body?.meta?.newest_id ?? null,
      fetched: raw.length,
    });
  } catch (e) {
    console.error("[/api/x/posts]", e);
    res.status(500).json({ error: e.message });
  }
});

/* ---------- POST /{SECRET}/api/parse ---------- */

const anthropic = ANTHROPIC_API_KEY ? new Anthropic({ apiKey: ANTHROPIC_API_KEY }) : null;

const PARSE_MODEL = "claude-haiku-4-5";
const MAX_POSTS_PER_CALL = 20;

const PARSE_SYSTEM = `あなたは日本語のSNSポストから活動時間を抽出する係です。
各ポストからピアノの練習時間と勉強時間を「分単位の整数」で抽出してください。

- practice: ピアノの練習にかけた時間（分）。書かれていなければ null。
- study: 勉強にかけた時間（分）。書かれていなければ null。
- 「1時間ちょっと」「2時間弱」のような曖昧な表現は常識的な分数に丸めてよい（例: 65、110）。
- 「お休み」「弾いていない」など、明確にゼロだと分かる場合は 0。
- 練習・勉強のどちらの話か判断できない時間は、どちらにも入れず null のままにする。
- 推測で埋めない。読み取れないものは null。

入力の各ポストの id をそのまま返し、ポストの件数と順序を変えないこと。

次の形のJSONだけを返すこと。前置き・説明・コードフェンスは書かない。
{"results":[{"id":"<入力のid>","practice":<整数 or null>,"study":<整数 or null>}]}`;

const PARSE_SCHEMA = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          practice: { anyOf: [{ type: "integer" }, { type: "null" }] },
          study: { anyOf: [{ type: "integer" }, { type: "null" }] },
        },
        required: ["id", "practice", "study"],
        additionalProperties: false,
      },
    },
  },
  required: ["results"],
  additionalProperties: false,
};

const stripFence = (s) =>
  s.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

/* 0〜1440分の整数だけ通す。それ以外は null に落として手動修正に委ねる。 */
function sanitizeMinutes(v) {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const n = Math.round(v);
  if (n < 0 || n > 1440) return null;
  return n;
}

/* Structured Outputs でスキーマを強制する。万一この機能が使えない環境／モデルでも
   パースが丸ごと死なないよう、失敗したら素のプロンプト＋フェンス除去で1度だけ再試行する。
   どちらの経路も戻り値は「JSONらしき文字列」で、検証は呼び出し側で同じように行う。 */
let structuredOutputsOk = true;

async function callClaude(posts) {
  const base = {
    model: PARSE_MODEL,
    max_tokens: 2048,
    system: PARSE_SYSTEM,
    messages: [{ role: "user", content: JSON.stringify({ posts }) }],
  };
  const textOf = (m) => m.content.find((b) => b.type === "text")?.text ?? "";

  if (structuredOutputsOk) {
    try {
      return textOf(
        await anthropic.messages.create({
          ...base,
          output_config: { format: { type: "json_schema", schema: PARSE_SCHEMA } },
        })
      );
    } catch (e) {
      if (e?.status !== 400) throw e;
      console.warn("[/api/parse] structured outputs が拒否されました。以降は素のJSONで続行:", e.message);
      structuredOutputsOk = false;
    }
  }
  return textOf(await anthropic.messages.create(base));
}

router.post("/api/parse", express.json({ limit: "256kb" }), async (req, res) => {
  const posts = Array.isArray(req.body?.posts) ? req.body.posts : null;
  if (!posts) {
    return res.status(400).json({ error: "posts 配列が必要です" });
  }
  if (posts.length > MAX_POSTS_PER_CALL) {
    return res.status(400).json({ error: `posts は最大 ${MAX_POSTS_PER_CALL} 件です` });
  }

  const clean = posts
    .filter((p) => p && typeof p.id === "string" && typeof p.text === "string")
    .map((p) => ({ id: p.id, text: p.text.slice(0, 1000) }));

  /* 何が起きても取り込み全体は止めない。失敗＝全件 null（クライアントは「—」表示） */
  const allNull = () => ({
    results: clean.map((p) => ({ id: p.id, practice: null, study: null })),
  });

  if (!anthropic || clean.length === 0) {
    return res.json(allNull());
  }

  try {
    const text = await callClaude(clean);
    const parsed = JSON.parse(stripFence(text));
    if (!parsed || !Array.isArray(parsed.results)) throw new Error("results がありません");

    const byId = new Map();
    for (const r of parsed.results) {
      if (!r || typeof r.id !== "string") continue;
      byId.set(r.id, {
        practice: sanitizeMinutes(r.practice),
        study: sanitizeMinutes(r.study),
      });
    }

    /* リクエストした id の順序・件数をそのまま返す。返答に無い id は null */
    res.json({
      results: clean.map((p) => ({
        id: p.id,
        practice: byId.get(p.id)?.practice ?? null,
        study: byId.get(p.id)?.study ?? null,
      })),
    });
  } catch (e) {
    console.error("[/api/parse]", e);
    res.json(allNull());
  }
});

/* ---------- フロントエンド ---------- */

router.use(express.static(DIST));
/* SPA フォールバック。Express 5 のワイルドカード記法差異を避けて素の middleware で書く */
router.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  res.sendFile(path.join(DIST, "index.html"), (err) => {
    if (err) next();
  });
});

app.use(BASE, router);

app.listen(PORT, () => {
  console.log(`listening on :${PORT}  (app at ${BASE}/)`);
});
