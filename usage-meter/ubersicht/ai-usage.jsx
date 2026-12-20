// AI usage widget for Übersicht.
// Shows your ChatGPT and Claude plan limits (5-hour session and weekly) with reset times,
// read through `hermes usage --json`, which uses the logins Hermes already has.
// Refreshes every 5 minutes. Edit HERMES below if `hermes` isn't found.

const HERMES = "hermes";

export const command = `
echo "@@gpt"; /bin/zsh -lc '${HERMES} usage --provider openai-codex --json' 2>&1
echo "@@cl"; /bin/zsh -lc '${HERMES} usage --provider anthropic --json' 2>&1
`;

export const refreshFrequency = 5 * 60 * 1000;

// Where it sits on the desktop. Change top/left to move it.
export const className = `
  top: 40px;
  left: 40px;
  width: 300px;
  font-family: -apple-system, "SF Pro Text", Helvetica, sans-serif;
  color: #fff;
`;

const PROVIDERS = [["gpt", "ChatGPT", "#3cc79f"], ["cl", "Claude", "#f08a5d"]];

function parse(output) {
  const out = {};
  for (const part of String(output || "").split("@@").slice(1)) {
    const id = part.slice(0, part.indexOf("\n") < 0 ? part.length : part.indexOf("\n")).trim();
    const body = part.slice(id.length).trim();
    try {
      out[id] = JSON.parse(body.slice(body.indexOf("{")));
    } catch (e) {
      const last = body.split("\n").pop() || "no answer";
      out[id] = { error: /not found/i.test(last) ? "Hermes not found. Set HERMES at the top of the widget." : last };
    }
  }
  return out;
}

function resetIn(iso) {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (!(ms > 0)) return "resets soon";
  const mins = Math.round(ms / 60000), h = Math.floor(mins / 60), m = mins % 60;
  if (h >= 48) return "resets in " + Math.round(h / 24) + " days";
  return "resets in " + (h ? h + "h " + m + "m" : m + "m");
}

function niceLabel(label) {
  const l = String(label || "").toLowerCase();
  if (/session|5.?h/.test(l)) return "5-hour session";
  if (/week/.test(l)) return "Weekly";
  return label;
}

const card = {
  color: "#fff",
  fontFamily: '-apple-system, "SF Pro Text", Helvetica, sans-serif',
  background: "rgba(15, 18, 30, 0.72)",
  borderRadius: 14,
  padding: "12px 14px",
  marginBottom: 10,
  boxShadow: "0 6px 20px rgba(0,0,0,0.25)",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
};

function Bar({ pct, color }) {
  const fill = pct >= 100 ? "#ff4d5e" : pct >= 80 ? "#ff8a3d" : color;
  return (
    <div style={{ height: 8, borderRadius: 4, background: "rgba(255,255,255,0.15)", overflow: "hidden", margin: "4px 0 2px" }}>
      <div style={{ width: Math.min(100, pct) + "%", height: "100%", borderRadius: 4, background: fill }} />
    </div>
  );
}

export const render = ({ output, error }) => {
  if (error) return <div style={card}>AI usage: {String(error)}</div>;
  const data = parse(output);
  return (
    <div>
      {PROVIDERS.map(([id, name, color]) => {
        const d = data[id] || {};
        const wins = (d.windows || []).filter((w) => typeof w.used_percent === "number");
        return (
          <div key={id} style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>
                <span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 5, background: color, marginRight: 7 }} />
                {name}
              </span>
              <span style={{ fontSize: 12, opacity: 0.6 }}>{d.plan ? d.plan + " plan" : ""}</span>
            </div>
            {wins.length ? wins.map((w) => {
              const pct = Math.round(w.used_percent);
              return (
                <div key={w.label} style={{ marginTop: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                    <span>{niceLabel(w.label)}</span>
                    <span style={{ fontWeight: 600 }}>{pct}%</span>
                  </div>
                  <Bar pct={pct} color={color} />
                  <div style={{ fontSize: 11, opacity: 0.65 }}>{resetIn(w.resets_at)}</div>
                </div>
              );
            }) : (
              <div style={{ fontSize: 12, color: "#ff9a9a", marginTop: 6 }}>
                {d.error || d.unavailable_reason || "Waiting for Hermes…"}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
