#!/usr/bin/osascript -l JavaScript
// <xbar.title>AI usage meter</xbar.title>
// <xbar.version>v1.0</xbar.version>
// <xbar.desc>ChatGPT, Claude and Grok usage from the Hermes agent, in the menu bar.</xbar.desc>
// <xbar.dependencies>hermes</xbar.dependencies>
// <swiftbar.hideAbout>true</swiftbar.hideAbout>
// <swiftbar.hideRunInTerminal>true</swiftbar.hideRunInTerminal>
// <swiftbar.hideLastUpdated>false</swiftbar.hideLastUpdated>
//
// What it shows:
//  - ChatGPT and Claude: your plan's real limits, from `hermes usage --json`
//    (Hermes asks OpenAI/Anthropic with the logins it already has).
//  - Grok, and anything else: requests and tokens counted from Hermes's
//    local database (~/.hermes/state.db), read-only. xAI has no usage endpoint.
// It refreshes every 5 minutes (the ".5m." in the file name).

/* ---------- settings: edit these if you need to ---------- */
const HERMES_CMD = "hermes";               // full path if `hermes` isn't found, e.g. "/Users/you/.local/bin/hermes"
const HERMES_HOME = "~/.hermes";           // where Hermes keeps state.db
const GROK_WINDOW_HOURS = 2;               // rolling window for the Grok count
const GROK_LIMIT = 0;                      // requests allowed in that window; 0 = just count
const SHELL = "/bin/zsh -lc";              // login shell, so `hermes` is on PATH
const SQLITE = "/usr/bin/sqlite3";
/* ---------------------------------------------------------- */

const ACCOUNTS = [["gpt", "ChatGPT", "openai-codex"], ["cl", "Claude", "anthropic"]];
const NAMES = { gpt: "ChatGPT", cl: "Claude", gk: "Grok", ot: "Other" };
const SHORT = { gpt: "GPT", cl: "CL", gk: "GK", ot: "OT" };

function q(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }

function makeShell() {
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  // Runs a command and always returns its combined output and exit code.
  return (cmd) => {
    const out = app.doShellScript("(" + cmd + ") 2>&1; printf '\\n__EXIT:%s' $?", { alteringLineEndings: false });
    const m = out.match(/\n?__EXIT:(\d+)$/);
    return { code: m ? +m[1] : 1, out: out.replace(/\n?__EXIT:\d+$/, "").trim() };
  };
}

function classify(r) {
  const p = (r.billing_provider || "").toLowerCase(), u = (r.billing_base_url || "").toLowerCase(), m = (r.model || "").toLowerCase();
  if (/codex|openai|chatgpt/.test(p) || /chatgpt\.com|openai\.com/.test(u)) return "gpt";
  if (/anthropic|claude/.test(p) || /anthropic\.com/.test(u)) return "cl";
  if (/xai|grok/.test(p) || /x\.ai/.test(u)) return "gk";
  if (/claude|opus|sonnet|haiku|fable/.test(m)) return "cl";
  if (/grok/.test(m)) return "gk";
  if (/gpt|astra|codex|^o\d/.test(m)) return "gpt";
  return "ot";
}

function fmt(n) {
  return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(Math.round(n));
}

function resetIn(iso) {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (!(ms > 0)) return "resets soon";
  const mins = Math.round(ms / 60000), h = Math.floor(mins / 60), m = mins % 60;
  return "resets in " + (h >= 48 ? Math.round(h / 24) + " days" : h ? h + "h " + m + "m" : m + "m");
}

function clean(s) { return String(s).replace(/\|/g, "/").replace(/\s+/g, " ").trim(); }

function run() {
  const sh = makeShell();
  const home = sh("printf %s \"$HOME\"").out;
  const hermesHome = HERMES_HOME.replace(/^~/, home);
  const lines = [], menu = [], title = [];
  let worst = 0;

  // 1) Real plan limits through Hermes.
  const account = {};
  for (const [id, name, provider] of ACCOUNTS) {
    const r = sh(SHELL + " " + q(HERMES_CMD + " usage --provider " + provider + " --json"));
    try { account[id] = JSON.parse(r.out); }
    catch (e) {
      const last = r.out.split("\n").pop() || "no answer";
      account[id] = { error: /not found/i.test(last) ? "Hermes command not found: set HERMES_CMD in the plugin" : last };
    }
  }

  // 2) Counted usage from Hermes's database(s).
  const dbs = [hermesHome + "/state.db"];
  const prof = sh("ls -1 " + q(hermesHome + "/profiles") + " 2>/dev/null");
  if (prof.code === 0) for (const p of prof.out.split("\n")) if (p.trim()) dbs.push(hermesHome + "/profiles/" + p.trim() + "/state.db");
  const since = Math.floor(Date.now() / 1000) - 7 * 86400;
  const sqlA = "SELECT model, billing_provider, billing_base_url, api_call_count AS calls, input_tokens + output_tokens + cache_read_tokens + cache_write_tokens AS tokens, last_seen AS ts FROM session_model_usage WHERE last_seen >= " + since;
  const sqlB = "SELECT model, billing_provider, billing_base_url, COALESCE(api_call_count, message_count, 0) AS calls, input_tokens + output_tokens + cache_read_tokens + cache_write_tokens AS tokens, COALESCE(ended_at, started_at) AS ts FROM sessions WHERE COALESCE(ended_at, started_at) >= " + since;
  let rows = [], dbNote = [];
  for (const f of dbs) {
    if (sh("test -f " + q(f)).code !== 0) { if (f === dbs[0]) dbNote.push("No Hermes database at " + f); continue; }
    let got = [];
    for (const sql of [sqlA, sqlB]) {
      const r = sh(SQLITE + " -readonly -json " + q(f) + " " + q(sql));
      if (r.code === 0) { try { got = r.out ? JSON.parse(r.out) : []; } catch (e) { got = []; } }
      if (got.length) break;
    }
    rows = rows.concat(got);
  }
  rows = rows.map((r) => ({ ...r, ts: Number(r.ts) || 0, pid: classify(r) }));
  const count = (pid, hours) => {
    const cut = Date.now() / 1000 - hours * 3600;
    let c = 0, t = 0;
    for (const r of rows) if (r.pid === pid && r.ts >= cut) { c += r.calls || 0; t += r.tokens || 0; }
    return { c, t };
  };

  // 3) Menu bar title and dropdown.
  for (const [id, name] of ACCOUNTS) {
    const a = account[id];
    const wins = (a.windows || []).filter((w) => typeof w.used_percent === "number");
    menu.push(name + (a.plan ? " · " + clean(a.plan) + " plan" : "") + " | size=14");
    if (wins.length) {
      const top = Math.round(Math.max(...wins.map((w) => w.used_percent)));
      worst = Math.max(worst, top);
      title.push(SHORT[id] + " " + top + "%");
      for (const w of wins) {
        const p = Math.round(w.used_percent);
        menu.push(clean(w.label) + ": " + p + "% · " + resetIn(w.resets_at) + (p >= 100 ? " | color=#d6243a" : p >= 80 ? " | color=#e8590c" : ""));
      }
    } else {
      title.push(SHORT[id] + " –");
      menu.push("Live limits unavailable: " + clean(a.error || a.unavailable_reason || "no data") + " | color=#d6243a");
    }
    const d = count(id, 24);
    menu.push("Last 24h through Hermes: " + fmt(d.c) + " requests · " + fmt(d.t) + " tokens | size=12");
    menu.push("---");
  }
  const g = count("gk", GROK_WINDOW_HOURS), g24 = count("gk", 24);
  if (GROK_LIMIT > 0) {
    const p = Math.round((g.c / GROK_LIMIT) * 100);
    worst = Math.max(worst, p);
    title.push("GK " + p + "%");
  } else title.push("GK " + fmt(g.c));
  menu.push("Grok | size=14");
  menu.push(`Last ${GROK_WINDOW_HOURS}h: ${fmt(g.c)} requests` + (GROK_LIMIT > 0 ? ` of ${fmt(GROK_LIMIT)}` : " (no limit set)"));
  menu.push(`Last 24h: ${fmt(g24.c)} requests · ${fmt(g24.t)} tokens | size=12`);
  menu.push("Counted from Hermes; xAI has no usage endpoint | size=11");
  const o = count("ot", 24);
  if (o.c) { menu.push("---"); menu.push(`Other models, last 24h: ${fmt(o.c)} requests | size=12`); }

  // Per-model breakdown.
  const agg = {}, cut = Date.now() / 1000 - 86400;
  for (const r of rows) if (r.ts >= cut) { const k = r.model || "unknown"; agg[k] = (agg[k] || 0) + (r.calls || 0); }
  const models = Object.entries(agg).sort((a, b) => b[1] - a[1]);
  menu.push("---");
  menu.push("Models, last 24h");
  if (models.length) for (const [m, c] of models) menu.push("--" + clean(m) + ": " + fmt(c) + " requests");
  else menu.push("--No requests through Hermes in the last 24h");
  if (dbNote.length) menu.push(clean(dbNote.join("; ")) + " | color=#d6243a");
  menu.push("---");
  menu.push("Refresh now | refresh=true");
  menu.push("Open Hermes folder | bash=/usr/bin/open param1=" + q(hermesHome).replace(/'/g, "") + " terminal=false");

  const color = worst >= 100 ? " | color=#d6243a" : worst >= 80 ? " | color=#e8590c" : "";
  lines.push(title.join("  ") + color, "---", ...menu);
  return lines.join("\n");
}
