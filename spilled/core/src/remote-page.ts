/**
 * The page a phone opens after scanning the TV's code. Looks as it did in the
 * Rust server; what is playing now arrives over an event stream.
 */
export const REMOTE_SCRIPT = `
    const token = new URLSearchParams(location.search).get("token") || "";
    const status = document.getElementById("status");
    async function send(body) {
      try {
        const response = await fetch("/api/remote/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, ...body }) });
        if (response.status === 401) { status.textContent = "This code expired. Scan the QR code on the TV again."; return; }
        const result = await response.json().catch(() => ({}));
        status.textContent = result.delivered === false ? "The TV is not listening. Open Spilled Cinema on it." : "";
        if (navigator.vibrate) navigator.vibrate(12);
      } catch { status.textContent = "Cannot reach the server."; }
    }
    document.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", () => send({ kind: "action", action: button.dataset.action })));
    document.getElementById("type").addEventListener("submit", (event) => {
      event.preventDefault();
      const input = document.getElementById("text");
      if (input.value.trim()) send({ kind: "text", text: input.value.trim() });
      input.blur();
    });
    const now = document.getElementById("now");
    const fmt = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
    let state = null;
    let since = 0;
    function show() {
      const s = state;
      now.firstChild.textContent = s && s.title ? [s.title, s.episode].filter(Boolean).join(" · ") : "Not playing";
      const time = s && s.duration ? Math.min(s.duration, s.time + (s.playing ? (Date.now() - since) / 1000 : 0)) : 0;
      now.querySelector("span").style.width = s && s.duration ? (time / s.duration) * 100 + "%" : "0";
      now.title = s && s.duration ? fmt(time) + " / " + fmt(s.duration) : "";
    }
    // Moves the bar between updates; the server sends only what changed.
    setInterval(() => { if (state && state.playing && !document.hidden) show(); }, 1000);
    function watch() {
      const events = new EventSource("/api/remote/watch?token=" + encodeURIComponent(token));
      events.addEventListener("state", (event) => { state = JSON.parse(event.data); since = Date.now(); show(); });
      events.onerror = () => { if (events.readyState === EventSource.CLOSED) setTimeout(watch, 5000); };
    }
    send({ kind: "action", action: "phone" });
    watch();
  `;

export const REMOTE_PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
  <meta name="theme-color" content="#111310">
  <title>Spilled Remote</title>
  <style>
    :root { color-scheme: dark; --base: #111310; --surface: #1d211b; --line: #343a30; --ink: #f5f2e8; --muted: #aeb5a6; --accent: #d9f680; font-family: "Segoe UI", system-ui, sans-serif; }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body { margin: 0; min-height: 100dvh; background: var(--base); color: var(--ink); display: flex; flex-direction: column; padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom)); gap: 18px; user-select: none; }
    header { display: flex; align-items: center; gap: .6rem; font-weight: 700; }
    header span { width: .8rem; height: .8rem; background: var(--accent); border-radius: 3px; transform: skew(-12deg); }
    #now { min-height: 3.2rem; color: var(--muted); }
    #now strong { display: block; color: var(--ink); font-size: 1.05rem; }
    #bar { height: 4px; background: var(--line); border-radius: 2px; overflow: hidden; margin-top: .5rem; }
    #bar span { display: block; height: 100%; width: 0; background: var(--accent); }
    button { font: inherit; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 14px; min-height: 56px; touch-action: manipulation; }
    button:active { background: var(--line); }
    .pad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; width: min(100%, 340px); margin: 0 auto; aspect-ratio: 1; }
    .pad button { font-size: 1.6rem; }
    .pad .ok { background: var(--accent); color: #172005; font-weight: 700; font-size: 1.1rem; border-radius: 50%; }
    .row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .row button { font-size: .95rem; }
    .primary { background: var(--accent); color: #172005; font-weight: 600; }
    form { display: flex; gap: 10px; }
    input { flex: 1; font: inherit; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 14px; min-height: 52px; padding: 0 1rem; }
    #status { color: var(--muted); text-align: center; min-height: 1.4em; margin: 0; }
  </style>
</head>
<body>
  <header><span aria-hidden="true"></span>Spilled Remote</header>
  <div id="now" aria-live="polite"><strong>Not playing</strong><div id="bar"><span></span></div></div>
  <div class="pad">
    <span></span><button data-action="up" aria-label="Up">▲</button><span></span>
    <button data-action="left" aria-label="Left">◀</button><button class="ok" data-action="confirm">OK</button><button data-action="right" aria-label="Right">▶</button>
    <span></span><button data-action="down" aria-label="Down">▼</button><span></span>
  </div>
  <div class="row">
    <button data-action="back">Back</button>
    <button data-action="home">Home</button>
    <button data-action="captions">Subs</button>
    <button data-action="fullscreen">Full</button>
  </div>
  <div class="row">
    <button data-action="seekBack" aria-label="Back 10 seconds">−10 s</button>
    <button class="primary" data-action="playPause">Play / Pause</button>
    <button data-action="seekForward" aria-label="Forward 30 seconds">+30 s</button>
    <button data-action="next">Next ep</button>
  </div>
  <div class="row">
    <button data-action="volumeDown" aria-label="Volume down">Vol −</button>
    <button data-action="mute">Mute</button>
    <button data-action="volumeUp" aria-label="Volume up">Vol +</button>
    <span></span>
  </div>
  <form id="type">
    <input id="text" placeholder="Search on the TV" autocomplete="off" enterkeyhint="search" aria-label="Search on the TV">
    <button class="primary" type="submit">Send</button>
  </form>
  <p id="status" role="status"></p>
  <script>${REMOTE_SCRIPT}</script>
</body>
</html>
`;
