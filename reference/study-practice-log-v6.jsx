import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ReferenceLine,
  ResponsiveContainer, CartesianGrid,
} from "recharts";
import { BarChart3, ClipboardPaste, X, Plus, Minus } from "lucide-react";

/* ---------- palette ---------- */
const C = {
  paper: "#F7F6F2",
  card: "#FFFFFF",
  ink: "#26242E",
  muted: "#8B8794",
  line: "#E7E4DD",
  practice: "#B34A5E",
  practiceSoft: "#F3E2E5",
  study: "#3E6B8C",
  studySoft: "#E1EAF1",
  gold: "#C99A2E",
};

/* ---------- date utils ---------- */
const pad = (n) => String(n).padStart(2, "0");
const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const todayKey = () => toKey(new Date());
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d); };
const WD = "日月火水木金土";
const fmtLong = (k) => {
  const d = fromKey(k);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`;
};
/* ISO日時(UTC) → 日本時間の日付キー */
const jstKey = (iso) => {
  const t = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

/* ---------- parsing ---------- */
const z2h = (s) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
function minutesAfter(text, kw) {
  const i = text.indexOf(kw);
  if (i === -1) return null;
  const sub = text.slice(i, i + 40);
  const h = sub.match(/(\d+)\s*時間\s*(半)?\s*(\d+)?\s*分?/);
  const m = sub.match(/(\d+)\s*分/);
  if (h && (!m || sub.indexOf(h[0]) <= sub.indexOf(m[0]))) {
    let v = Number(h[1]) * 60;
    if (h[2]) v += 30; else if (h[3]) v += Number(h[3]);
    return v;
  }
  if (m) return Number(m[1]);
  return null;
}
function dateInBlock(text) {
  const m = text.match(/(?:(\d{4})[/\-年])?(\d{1,2})[/\-月](\d{1,2})日?/);
  if (!m) return null;
  const y = m[1] ? Number(m[1]) : new Date().getFullYear();
  return `${y}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
}
function parsePosts(raw, baseDateKey, newestFirst) {
  const blocks = z2h(raw).split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((block, i) => ({
    date: dateInBlock(block) || addDays(baseDateKey, newestFirst ? -i : i),
    practice: minutesAfter(block, "練習"),
    study: minutesAfter(block, "勉強"),
    text: block.slice(0, 60),
  }));
}

/* ---------- storage ---------- */
const KEY = "kiroku:v1";
const hasStorage = typeof window !== "undefined" && window.storage;
async function loadData() {
  if (!hasStorage) return null;
  try { const r = await window.storage.get(KEY); return r ? JSON.parse(r.value) : null; }
  catch { return null; }
}
async function saveData(data) {
  if (!hasStorage) return;
  try { await window.storage.set(KEY, JSON.stringify(data)); } catch {}
}

/* ---------- calendar strip ---------- */
const CELL = 54;
function CalendarStrip({ days, selected, onSelect, records, onExtend, scrollRef }) {
  const handleScroll = useCallback((e) => {
    const el = e.currentTarget;
    if (el.scrollLeft < CELL * 4) onExtend("past");
    else if (el.scrollWidth - el.scrollLeft - el.clientWidth < CELL * 4) onExtend("future");
  }, [onExtend]);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      style={{
        display: "flex", overflowX: "auto", gap: 6, padding: "10px 12px 12px",
        scrollbarWidth: "none", WebkitOverflowScrolling: "touch",
        background: C.card, borderBottom: `1px solid ${C.line}`,
      }}
    >
      {days.map((k) => {
        const d = fromKey(k);
        const isSel = k === selected;
        const isToday = k === todayKey();
        const r = records[k];
        const showMonth = d.getDate() === 1;
        return (
          <button
            key={k}
            onClick={() => onSelect(k)}
            style={{
              flex: "0 0 48px", height: 66, borderRadius: 12, cursor: "pointer",
              border: isToday && !isSel ? `1.5px solid ${C.ink}` : `1px solid ${isSel ? C.ink : "transparent"}`,
              background: isSel ? C.ink : "transparent",
              color: isSel ? "#fff" : d.getDay() === 0 ? C.practice : C.ink,
              display: "flex", flexDirection: "column", alignItems: "center",
              justifyContent: "center", gap: 1, padding: 0,
            }}
          >
            <span style={{ fontSize: 10, opacity: 0.65 }}>
              {showMonth ? `${d.getMonth() + 1}月` : WD[d.getDay()]}
            </span>
            <span style={{ fontSize: 17, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
              {d.getDate()}
            </span>
            <span style={{ display: "flex", gap: 3, height: 5 }}>
              <span style={{
                width: 5, height: 5, borderRadius: 5,
                background: r?.practice != null ? (isSel ? "#fff" : C.practice) : "transparent",
              }} />
              <span style={{
                width: 5, height: 5, borderRadius: 5,
                background: r?.study != null ? (isSel ? "#fff" : C.study) : "transparent",
              }} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- day metric card ---------- */
function MetricCard({ label, color, soft, value, goal, onChange }) {
  const cleared = value != null && goal > 0 && value >= goal;
  const pct = value != null && goal > 0 ? Math.min(value / goal, 1) : 0;
  const step = (d) => onChange(Math.max(0, (value ?? 0) + d));
  const roundBtn = {
    width: 34, height: 34, borderRadius: 17, border: `1px solid ${C.line}`,
    background: C.paper, color: C.muted, cursor: "pointer",
    display: "flex", alignItems: "center", justifyContent: "center",
  };
  return (
    <div style={{
      flex: 1, minWidth: 140, background: C.card, borderRadius: 18,
      border: `1px solid ${C.line}`, padding: "16px 14px 14px", textAlign: "center",
    }}>
      <div style={{ fontSize: 14, fontWeight: 800, color, marginBottom: 6 }}>
        {label}{cleared && <span style={{ marginLeft: 4, color: C.gold }}>✓</span>}
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
        <button onClick={() => step(-10)} aria-label={`${label}を10分減らす`} style={roundBtn}><Minus size={16} /></button>
        <div>
          <input
            type="number" inputMode="numeric"
            value={value ?? ""}
            placeholder="—"
            onChange={(e) => onChange(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
            style={{
              width: 92, fontSize: 40, fontWeight: 800, color: C.ink, textAlign: "center",
              border: "none", outline: "none", background: "transparent",
              fontVariantNumeric: "tabular-nums", padding: 0, MozAppearance: "textfield",
            }}
          />
          <div style={{ fontSize: 11, color: C.muted, marginTop: -4 }}>分</div>
        </div>
        <button onClick={() => step(10)} aria-label={`${label}を10分増やす`} style={roundBtn}><Plus size={16} /></button>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: soft, marginTop: 12, overflow: "hidden" }}>
        <div style={{
          height: "100%", width: `${pct * 100}%`, background: color, borderRadius: 3,
          transition: "width .4s cubic-bezier(.4,0,.2,1)",
        }} />
      </div>
      <div style={{ fontSize: 11, color: C.muted, marginTop: 5 }}>目標 {goal}分</div>
    </div>
  );
}

/* ---------- ring（目標はリングの部品として編集可能） ---------- */
function Ring({ label, avg, goal, color, soft, clearDays, recordedDays, onGoalChange }) {
  const pct = goal > 0 ? Math.min((avg || 0) / goal, 1) : 0;
  const r = 52, cir = 2 * Math.PI * r;
  const tinyBtn = {
    width: 24, height: 24, borderRadius: 12, border: `1px solid ${C.line}`,
    background: C.card, color: C.muted, cursor: "pointer",
    display: "flex", alignItems: "center", justifyContent: "center", padding: 0,
  };
  return (
    <div style={{ textAlign: "center", flex: 1, minWidth: 160 }}>
      <div style={{ position: "relative", width: 136, height: 136, margin: "0 auto" }}>
        <svg width="136" height="136" style={{ transform: "rotate(-90deg)" }}>
          <circle cx="68" cy="68" r={r} fill="none" stroke={soft} strokeWidth="12" />
          <circle cx="68" cy="68" r={r} fill="none" stroke={color} strokeWidth="12"
            strokeLinecap="round" strokeDasharray={cir}
            strokeDashoffset={cir * (1 - pct)}
            style={{ transition: "stroke-dashoffset .8s cubic-bezier(.4,0,.2,1)" }} />
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div style={{ fontSize: 30, fontWeight: 800, color: C.ink, fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>
            {avg == null ? "–" : Math.round(avg)}
          </div>
          <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>分／日</div>
        </div>
      </div>
      <div style={{ fontWeight: 700, color, marginTop: 8, fontSize: 15 }}>{label}</div>

      {/* 目標エディタ：リングの一部 */}
      <div style={{
        display: "inline-flex", alignItems: "center", gap: 6, marginTop: 6,
        background: C.paper, borderRadius: 99, padding: "3px 8px", border: `1px solid ${C.line}`,
      }}>
        <button onClick={() => onGoalChange(Math.max(0, goal - 10))}
          aria-label={`${label}の目標を10分下げる`} style={tinyBtn}><Minus size={12} /></button>
        <span style={{ fontSize: 12, color: C.muted }}>目標</span>
        <input
          type="number" inputMode="numeric" value={goal}
          onChange={(e) => onGoalChange(Math.max(0, Number(e.target.value) || 0))}
          style={{
            width: 42, border: "none", outline: "none", background: "transparent",
            fontSize: 14, fontWeight: 800, color: C.ink, textAlign: "center",
            fontVariantNumeric: "tabular-nums", padding: 0, MozAppearance: "textfield",
          }}
        />
        <span style={{ fontSize: 12, color: C.muted }}>分</span>
        <button onClick={() => onGoalChange(goal + 10)}
          aria-label={`${label}の目標を10分上げる`} style={tinyBtn}><Plus size={12} /></button>
      </div>

      <div style={{ fontSize: 12, color: C.muted, marginTop: 5 }}>
        クリア {clearDays}/{recordedDays}日
      </div>
    </div>
  );
}

/* ---------- sheet ---------- */
function Sheet({ title, onClose, children }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(38,36,46,0.35)" }} />
      <div style={{
        position: "relative", background: C.paper, borderRadius: "20px 20px 0 0",
        maxHeight: "88vh", overflowY: "auto", padding: "16px 16px 40px",
        animation: "slideUp .28s cubic-bezier(.4,0,.2,1)",
      }}>
        <style>{`@keyframes slideUp{from{transform:translateY(40px);opacity:0}to{transform:translateY(0);opacity:1}}`}</style>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", maxWidth: 640, margin: "0 auto 12px" }}>
          <h2 style={{ fontSize: 17, fontWeight: 800, margin: 0 }}>{title}</h2>
          <button onClick={onClose} aria-label="閉じる" style={{
            width: 34, height: 34, borderRadius: 17, border: `1px solid ${C.line}`,
            background: C.card, color: C.muted, cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}><X size={18} /></button>
        </div>
        <div style={{ maxWidth: 640, margin: "0 auto" }}>{children}</div>
      </div>
    </div>
  );
}

/* ---------- chart aggregation ---------- */
const SCALES = ["日", "週", "月", "年"];

function buildChart(records, scale, anchorMonth) {
  const [ay, am] = anchorMonth.split("-").map(Number);

  if (scale === "日") {
    const daysIn = new Date(ay, am, 0).getDate();
    const data = [];
    for (let d = 1; d <= daysIn; d++) {
      const r = records[`${ay}-${pad(am)}-${pad(d)}`];
      data.push({ x: String(d), 練習: r?.practice ?? 0, 勉強: r?.study ?? 0 });
    }
    return { data, title: `${ay}年${am}月`, note: "1日ごとの記録", interval: 2 };
  }

  if (scale === "週") {
    // アンカー月の末日を含む週（月曜はじまり）から遡って12週
    const end = new Date(ay, am, 0);
    const endMon = new Date(end);
    endMon.setDate(end.getDate() - ((end.getDay() + 6) % 7));
    const data = [];
    for (let w = 11; w >= 0; w--) {
      const start = new Date(endMon);
      start.setDate(endMon.getDate() - 7 * w);
      let pS = 0, pN = 0, sS = 0, sN = 0;
      for (let i = 0; i < 7; i++) {
        const day = new Date(start); day.setDate(start.getDate() + i);
        const r = records[toKey(day)];
        if (r?.practice != null) { pS += r.practice; pN++; }
        if (r?.study != null) { sS += r.study; sN++; }
      }
      data.push({
        x: `${start.getMonth() + 1}/${start.getDate()}`,
        練習: pN ? Math.round(pS / pN) : 0,
        勉強: sN ? Math.round(sS / sN) : 0,
      });
    }
    return { data, title: `〜${am}月末の12週間`, note: "各週の1日平均（記録がある日）", interval: 1 };
  }

  if (scale === "月") {
    const data = [];
    for (let m = 1; m <= 12; m++) {
      const prefix = `${ay}-${pad(m)}`;
      let pS = 0, pN = 0, sS = 0, sN = 0;
      Object.entries(records).forEach(([k, r]) => {
        if (!k.startsWith(prefix)) return;
        if (r.practice != null) { pS += r.practice; pN++; }
        if (r.study != null) { sS += r.study; sN++; }
      });
      data.push({
        x: `${m}月`,
        練習: pN ? Math.round(pS / pN) : 0,
        勉強: sN ? Math.round(sS / sN) : 0,
      });
    }
    return { data, title: `${ay}年`, note: "各月の1日平均（記録がある日）", interval: 0 };
  }

  // 年
  const byYear = {};
  Object.entries(records).forEach(([k, r]) => {
    const y = k.slice(0, 4);
    byYear[y] = byYear[y] || { pS: 0, pN: 0, sS: 0, sN: 0 };
    if (r.practice != null) { byYear[y].pS += r.practice; byYear[y].pN++; }
    if (r.study != null) { byYear[y].sS += r.study; byYear[y].sN++; }
  });
  const years = Object.keys(byYear).sort();
  const data = (years.length ? years : [String(ay)]).map((y) => {
    const v = byYear[y] || { pS: 0, pN: 0, sS: 0, sN: 0 };
    return {
      x: `${y}年`,
      練習: v.pN ? Math.round(v.pS / v.pN) : 0,
      勉強: v.sN ? Math.round(v.sS / v.sN) : 0,
    };
  });
  return { data, title: "全期間", note: "各年の1日平均（記録がある日）", interval: 0 };
}

/* ---------- main ---------- */
export default function App() {
  const [records, setRecords] = useState({});
  const [goals, setGoals] = useState({ practice: 100, study: 70 });
  const [windowDays, setWindowDays] = useState(30);
  const [selected, setSelected] = useState(todayKey());
  const [loaded, setLoaded] = useState(false);

  const [showStats, setShowStats] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [statMonth, setStatMonth] = useState(() => todayKey().slice(0, 7));
  const [scale, setScale] = useState("日");

  const [pasteText, setPasteText] = useState("");
  const [baseDate, setBaseDate] = useState(todayKey());
  const [newestFirst, setNewestFirst] = useState(true);
  const [pending, setPending] = useState(null);

  /* X連携 */
  const [xEndpoint, setXEndpoint] = useState("");
  const [xSinceId, setXSinceId] = useState(null);
  const [xStatus, setXStatus] = useState("");
  const [xBusy, setXBusy] = useState(false);
  const [pendingNewestId, setPendingNewestId] = useState(null);

  const [range, setRange] = useState(() => ({
    start: addDays(todayKey(), -120),
    end: addDays(todayKey(), 30),
  }));
  const days = useMemo(() => {
    const out = [];
    let k = range.start;
    while (k <= range.end) { out.push(k); k = addDays(k, 1); }
    return out;
  }, [range]);

  const scrollRef = useRef(null);
  const centeredOnce = useRef(false);

  const extend = useCallback((dir) => {
    setRange((r) => {
      if (dir === "past") {
        const el = scrollRef.current;
        if (el) requestAnimationFrame(() => { el.scrollLeft += 60 * CELL; });
        return { ...r, start: addDays(r.start, -60) };
      }
      return { ...r, end: addDays(r.end, 60) };
    });
  }, []);

  useEffect(() => {
    (async () => {
      const d = await loadData();
      if (d) {
        setRecords(d.records || {});
        if (d.goals) setGoals(d.goals);
        if (d.windowDays) setWindowDays(d.windowDays);
        if (d.x) { setXEndpoint(d.x.endpoint || ""); setXSinceId(d.x.sinceId || null); }
      }
      setLoaded(true);
    })();
  }, []);
  useEffect(() => {
    if (loaded) saveData({ records, goals, windowDays, x: { endpoint: xEndpoint, sinceId: xSinceId } });
  }, [records, goals, windowDays, xEndpoint, xSinceId, loaded]);

  useEffect(() => {
    if (centeredOnce.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const idx = days.indexOf(todayKey());
    if (idx >= 0) {
      el.scrollLeft = idx * CELL - el.clientWidth / 2 + CELL / 2;
      centeredOnce.current = true;
    }
  }, [days]);

  /* Xプロキシから取得 → 日付ごとに集約して確認リストへ */
  const fetchFromX = async () => {
    const url = xEndpoint.trim();
    if (!url) { setXStatus("エンドポイントURLを入力してください"); return; }
    setXBusy(true);
    setXStatus("取得中…（サーバーが休止中の場合は1分ほどかかります）");
    try {
      const u = new URL(url);
      if (xSinceId) u.searchParams.set("since_id", xSinceId);
      const res = await fetch(u.toString());
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(j.error || `HTTP ${res.status}`);
      const posts = j.posts || [];
      if (posts.length === 0) {
        setXStatus("新しいポストはありませんでした");
        setPendingNewestId(j.newest_id || null);
        return;
      }
      /* 新しい順で届く。同じ日に複数ポストがある場合は新しいものを優先しつつ欠けを補完 */
      const byDate = {};
      posts.forEach((p) => {
        const date = jstKey(p.created_at);
        const t = z2h(p.text);
        const pr = minutesAfter(t, "練習");
        const st = minutesAfter(t, "勉強");
        if (!byDate[date]) byDate[date] = { date, practice: pr, study: st, text: p.text.slice(0, 60) };
        else {
          if (byDate[date].practice == null) byDate[date].practice = pr;
          if (byDate[date].study == null) byDate[date].study = st;
        }
      });
      const list = Object.values(byDate).sort((a, b) => (a.date < b.date ? 1 : -1));
      setPending(list);
      setPendingNewestId(j.newest_id || null);
      setXStatus(`${posts.length}件のポストから${list.length}日分を読み取りました`);
    } catch (e) {
      setXStatus(`取得に失敗しました：${e.message}`);
    } finally {
      setXBusy(false);
    }
  };

  const setMinutes = (field, val) => {
    setRecords((prev) => {
      const cur = { practice: null, study: null, ...prev[selected], [field]: val };
      if (cur.practice == null && cur.study == null) {
        const next = { ...prev }; delete next[selected]; return next;
      }
      return { ...prev, [selected]: cur };
    });
  };

  /* ring stats（直近n日の移動窓＝現在進行形のビュー） */
  const windowStat = useMemo(() => {
    let pS = 0, pN = 0, pC = 0, sS = 0, sN = 0, sC = 0;
    const end = fromKey(todayKey());
    for (let i = 0; i < windowDays; i++) {
      const d = new Date(end); d.setDate(end.getDate() - i);
      const r = records[toKey(d)];
      if (r?.practice != null) { pS += r.practice; pN++; if (r.practice >= goals.practice) pC++; }
      if (r?.study != null) { sS += r.study; sN++; if (r.study >= goals.study) sC++; }
    }
    const keys = Object.keys(records).sort();
    let streak = 0;
    if (keys.length) {
      const cur = fromKey(keys[keys.length - 1]);
      while (records[toKey(cur)]) { streak++; cur.setDate(cur.getDate() - 1); }
    }
    return { pAvg: pN ? pS / pN : null, sAvg: sN ? sS / sN : null, pS, sS, pN, sN, pC, sC, streak };
  }, [records, windowDays, goals]);

  const chart = useMemo(() => buildChart(records, scale, statMonth), [records, scale, statMonth]);

  const shiftAnchor = (delta) => {
    const [y, m] = statMonth.split("-").map(Number);
    const step = scale === "月" ? 12 : scale === "週" ? 3 : 1; // 週は3ヶ月ずつ
    const d = new Date(y, m - 1 + delta * step, 1);
    setStatMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };

  const rec = records[selected] || {};

  const input = {
    border: `1px solid ${C.line}`, borderRadius: 8, padding: "7px 9px",
    fontSize: 14, color: C.ink, background: C.card, outline: "none",
    width: "100%", boxSizing: "border-box",
  };
  const btn = (bg) => ({
    background: bg, color: "#fff", border: "none", borderRadius: 10,
    padding: "9px 18px", fontSize: 14, fontWeight: 700, cursor: "pointer",
  });
  const card = { background: C.card, borderRadius: 16, padding: 16, border: `1px solid ${C.line}`, marginBottom: 12 };
  const h3 = { fontSize: 12, fontWeight: 700, color: C.muted, letterSpacing: "0.08em", margin: "0 0 10px" };

  return (
    <div style={{
      minHeight: "100vh", background: C.paper, color: C.ink,
      fontFamily: '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic Medium","Yu Gothic",sans-serif',
    }}>
      {/* ---- header ---- */}
      <header style={{ position: "sticky", top: 0, zIndex: 10 }}>
        <div style={{
          background: C.card, display: "flex", alignItems: "center",
          justifyContent: "space-between", padding: "12px 16px 4px",
        }}>
          <h1 style={{ fontSize: 16, fontWeight: 800, margin: 0, letterSpacing: "0.04em" }}>
            勉強と練習の記録
          </h1>
          <button onClick={() => setShowImport(true)} aria-label="ポストを取り込む" style={{
            border: "none", background: "transparent", color: C.muted, cursor: "pointer",
            display: "flex", alignItems: "center", gap: 4, fontSize: 12, padding: 4,
          }}>
            <ClipboardPaste size={17} /> 取り込み
          </button>
        </div>
        <CalendarStrip
          days={days} selected={selected} onSelect={setSelected}
          records={records} onExtend={extend} scrollRef={scrollRef}
        />
      </header>

      {/* ---- main ---- */}
      <main style={{ maxWidth: 640, margin: "0 auto", padding: "22px 14px 120px" }}>
        <div style={{ textAlign: "center", marginBottom: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            {fmtLong(selected)}
            {selected === todayKey() && (
              <span style={{
                marginLeft: 8, fontSize: 11, background: C.ink, color: "#fff",
                borderRadius: 99, padding: "2px 8px", verticalAlign: "2px",
              }}>今日</span>
            )}
          </div>
          {selected !== todayKey() && (
            <button onClick={() => setSelected(todayKey())} style={{
              marginTop: 4, background: "none", border: "none", color: C.study,
              fontSize: 12, cursor: "pointer", textDecoration: "underline",
            }}>今日にもどる</button>
          )}
        </div>

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <MetricCard label="練習" color={C.practice} soft={C.practiceSoft}
            value={rec.practice ?? null} goal={goals.practice}
            onChange={(v) => setMinutes("practice", v)} />
          <MetricCard label="勉強" color={C.study} soft={C.studySoft}
            value={rec.study ?? null} goal={goals.study}
            onChange={(v) => setMinutes("study", v)} />
        </div>

        {windowStat.streak > 1 && (
          <div style={{ textAlign: "center", marginTop: 18, fontSize: 13, color: C.gold, fontWeight: 700 }}>
            {windowStat.streak}日連続で記録中
          </div>
        )}
      </main>

      {/* ---- FAB ---- */}
      <button
        onClick={() => { setStatMonth(selected.slice(0, 7)); setShowStats(true); }}
        aria-label="統計とトレンドを見る"
        style={{
          position: "fixed", right: 20, bottom: 24, width: 58, height: 58,
          borderRadius: 29, background: C.ink, color: "#fff", border: "none",
          cursor: "pointer", boxShadow: "0 6px 18px rgba(38,36,46,0.35)",
          display: "flex", alignItems: "center", justifyContent: "center", zIndex: 40,
        }}
      >
        <BarChart3 size={24} />
      </button>

      {/* ---- stats & trend sheet ---- */}
      {showStats && (
        <Sheet title="統計とトレンド" onClose={() => setShowStats(false)}>
          {/* rings：直近n日の移動窓。目標到達を意識するためのビュー */}
          <section style={card}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 15 }}>直近</div>
              <div style={{
                display: "flex", background: C.paper, borderRadius: 99,
                border: `1px solid ${C.line}`, padding: 2,
              }}>
                {[7, 14, 30, 90].map((n) => (
                  <button key={n} onClick={() => setWindowDays(n)} style={{
                    border: "none", borderRadius: 99, padding: "4px 12px",
                    fontSize: 12, fontWeight: 700, cursor: "pointer",
                    background: windowDays === n ? C.ink : "transparent",
                    color: windowDays === n ? "#fff" : C.muted,
                    transition: "background .15s",
                  }}>{n}日</button>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
              <Ring label="練習" avg={windowStat.pAvg} goal={goals.practice}
                color={C.practice} soft={C.practiceSoft}
                clearDays={windowStat.pC} recordedDays={windowStat.pN}
                onGoalChange={(g) => setGoals({ ...goals, practice: g })} />
              <Ring label="勉強" avg={windowStat.sAvg} goal={goals.study}
                color={C.study} soft={C.studySoft}
                clearDays={windowStat.sC} recordedDays={windowStat.sN}
                onGoalChange={(g) => setGoals({ ...goals, study: g })} />
            </div>
            <div style={{ textAlign: "center", fontSize: 12, color: C.muted, marginTop: 12 }}>
              直近{windowDays}日合計　練習 {Math.round(windowStat.pS / 6) / 10}時間 ・ 勉強 {Math.round(windowStat.sS / 6) / 10}時間
            </div>
          </section>

          {/* trend chart with scale switch */}
          <section style={card}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <h3 style={{ ...h3, margin: 0 }}>うつりかわり</h3>
              <div style={{
                display: "flex", background: C.paper, borderRadius: 99,
                border: `1px solid ${C.line}`, padding: 2,
              }}>
                {SCALES.map((s) => (
                  <button key={s} onClick={() => setScale(s)} style={{
                    border: "none", borderRadius: 99, padding: "4px 12px",
                    fontSize: 12, fontWeight: 700, cursor: "pointer",
                    background: scale === s ? C.ink : "transparent",
                    color: scale === s ? "#fff" : C.muted,
                    transition: "background .15s",
                  }}>{s}</button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, marginBottom: 6 }}>
              {scale !== "年" && (
                <button onClick={() => shiftAnchor(-1)} style={{ ...btn(C.card), color: C.muted, border: `1px solid ${C.line}`, padding: "2px 10px", fontSize: 12 }}>←</button>
              )}
              <div style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>{chart.title}</div>
              {scale !== "年" && (
                <button onClick={() => shiftAnchor(1)} style={{ ...btn(C.card), color: C.muted, border: `1px solid ${C.line}`, padding: "2px 10px", fontSize: 12 }}>→</button>
              )}
            </div>

            <div style={{ width: "100%", height: 210 }}>
              <ResponsiveContainer>
                <BarChart data={chart.data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barGap={0}>
                  <CartesianGrid stroke={C.line} vertical={false} />
                  <XAxis dataKey="x" tick={{ fontSize: 10, fill: C.muted }} tickLine={false}
                    axisLine={{ stroke: C.line }} interval={chart.interval} />
                  <YAxis tick={{ fontSize: 10, fill: C.muted }} tickLine={false} axisLine={false} />
                  <Tooltip
                    formatter={(v, name) => [`${v}分`, name]}
                    contentStyle={{ borderRadius: 10, border: `1px solid ${C.line}`, fontSize: 13 }}
                  />
                  <ReferenceLine y={goals.practice} stroke={C.practice} strokeDasharray="4 4" strokeOpacity={0.5} />
                  <ReferenceLine y={goals.study} stroke={C.study} strokeDasharray="4 4" strokeOpacity={0.5} />
                  <Bar dataKey="練習" fill={C.practice} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="勉強" fill={C.study} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div style={{ fontSize: 11, color: C.muted, textAlign: "center", marginTop: 4 }}>
              {chart.note} ・ 点線＝目標ライン
            </div>
          </section>
        </Sheet>
      )}

      {/* ---- import sheet ---- */}
      {showImport && (
        <Sheet title="Xのポストを取り込む" onClose={() => { setShowImport(false); setPending(null); }}>
          {/* ① Xから自動取得 */}
          <section style={card}>
            <h3 style={h3}>Xから自動取得</h3>
            <label style={{ fontSize: 12, color: C.muted }}>取得サーバーのURL</label>
            <input
              type="url" value={xEndpoint} placeholder="https://….onrender.com/●●●/posts"
              style={{ ...input, marginBottom: 10 }}
              onChange={(e) => setXEndpoint(e.target.value)}
            />
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button onClick={fetchFromX} disabled={xBusy}
                style={{ ...btn(C.ink), opacity: xBusy ? 0.5 : 1 }}>
                {xBusy ? "取得中…" : "新しいポストを取得"}
              </button>
              {xSinceId && (
                <button onClick={() => { setXSinceId(null); setXStatus("次回はさかのぼって取得します"); }}
                  style={{ background: "none", border: "none", color: C.study, fontSize: 12, cursor: "pointer", textDecoration: "underline" }}>
                  さかのぼって取得し直す
                </button>
              )}
            </div>
            {xStatus && (
              <div style={{ fontSize: 12, color: xStatus.startsWith("取得に失敗") ? C.practice : C.muted, marginTop: 8 }}>
                {xStatus}
              </div>
            )}
          </section>

          {/* ② 手動貼り付け */}
          <section style={card}>
            <h3 style={h3}>手動で貼り付け</h3>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"ポストを空行で区切って貼り付けてください\n\n練習は130分勉強は50分？かな\n\n練習は100分して勉強は80分やった"}
              style={{ ...input, height: 110, resize: "vertical", fontFamily: "inherit" }}
            />
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginTop: 10 }}>
              <div>
                <label style={{ fontSize: 12, color: C.muted }}>いちばん上のポストの日付</label>
                <input type="date" value={baseDate} style={input}
                  onChange={(e) => setBaseDate(e.target.value)} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: C.muted }}>並び順</label>
                <select value={newestFirst ? "new" : "old"} style={input}
                  onChange={(e) => setNewestFirst(e.target.value === "new")}>
                  <option value="new">新しい順（Xのコピペ）</option>
                  <option value="old">古い順</option>
                </select>
              </div>
              <button onClick={() => pasteText.trim() && setPending(parsePosts(pasteText, baseDate, newestFirst))}
                style={btn(C.study)}>読み取る</button>
            </div>

            {pending && (
              <div style={{ marginTop: 14, borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>読み取り結果の確認</div>
                {pending.map((p, i) => (
                  <div key={i} style={{
                    display: "flex", gap: 10, fontSize: 13, padding: "6px 0",
                    borderBottom: `1px dashed ${C.line}`, alignItems: "baseline",
                  }}>
                    <span style={{ fontVariantNumeric: "tabular-nums", minWidth: 76, color: C.muted }}>
                      {fromKey(p.date).getMonth() + 1}/{fromKey(p.date).getDate()}（{WD[fromKey(p.date).getDay()]}）
                    </span>
                    <span style={{ color: C.practice, fontWeight: 700, minWidth: 64 }}>
                      練習 {p.practice ?? "—"}{p.practice != null && "分"}
                    </span>
                    <span style={{ color: C.study, fontWeight: 700, minWidth: 64 }}>
                      勉強 {p.study ?? "—"}{p.study != null && "分"}
                    </span>
                    <span style={{ color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{p.text}</span>
                  </div>
                ))}
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <button
                    onClick={() => {
                      setRecords((prev) => {
                        const next = { ...prev };
                        pending.forEach((p) => {
                          if (p.practice == null && p.study == null) return;
                          next[p.date] = {
                            practice: p.practice ?? next[p.date]?.practice ?? null,
                            study: p.study ?? next[p.date]?.study ?? null,
                          };
                        });
                        return next;
                      });
                      if (pendingNewestId) { setXSinceId(pendingNewestId); setPendingNewestId(null); }
                      setPending(null); setPasteText(""); setShowImport(false);
                    }}
                    style={btn(C.ink)}>この内容で取り込む</button>
                  <button onClick={() => setPending(null)}
                    style={{ ...btn(C.card), color: C.muted, border: `1px solid ${C.line}` }}>やり直す</button>
                </div>
              </div>
            )}
          </section>
        </Sheet>
      )}
    </div>
  );
}
