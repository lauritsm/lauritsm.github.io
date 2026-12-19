// shared by the three preview versions in /v/a, /v/b and /v/c.
// reads the same projects.json and site.json as the live site.

const ROOT = "../../";
const GROUP_ORDER = ["solo", "band", "production", "mastering", "sound design"];
const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];

export function prettyDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d} ${y}`;
}

const fresh = path => fetch(`${ROOT}${path}?t=${Date.now()}`, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);

export async function loadProjects() {
  const list = (await fresh("projects.json")) || [];
  for (const p of list) {
    if (!/^https?:/.test(p.cover)) p.cover = ROOT + p.cover;
    p.group = p.group || "other";
  }
  list.sort((a, b) => b.date.localeCompare(a.date));
  return list;
}

export function groupProjects(list) {
  const groups = new Map();
  for (const name of GROUP_ORDER) groups.set(name, []);
  for (const p of list) {
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group).push(p);
  }
  return [...groups].filter(([, ps]) => ps.length);
}

export const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

/* ---------- soft background tint taken from a cover ---------- */
const tintCache = new Map();
export function tintFor(p, paper = [253, 253, 251], strength = 0.18) {
  if (tintCache.has(p.cover)) return Promise.resolve(tintCache.get(p.cover));
  const blend = ([r, g, b]) => `rgb(${paper.map((base, i) => Math.round(base + ([r, g, b][i] - base) * strength)).join(", ")})`;
  // some image hosts (bandcamp) don't let us read pixels, so projects.json can carry the colour
  if (p.rgb) return Promise.resolve(blend(p.rgb));
  return new Promise(ok => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 12;
        const g = c.getContext("2d");
        g.drawImage(img, 0, 0, 12, 12);
        const d = g.getImageData(0, 0, 12, 12).data;
        let r = 0, gg = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
        const n = d.length / 4;
        const mix = (v, base) => Math.round(base + (v / n - base) * strength);
        const col = `rgb(${mix(r, paper[0])}, ${mix(gg, paper[1])}, ${mix(b, paper[2])})`;
        tintCache.set(p.cover, col); ok(col);
      } catch { ok(null); }
    };
    img.onerror = () => ok(null);
    img.src = p.cover;
  });
}
export function preload(list) { for (const p of list) { new Image().src = p.cover; tintFor(p); } }

/* ---------- small detail card ---------- */
let card;
export function openCard(p) {
  if (!card) {
    card = el("dialog", "card");
    card.innerHTML = `
      <button class="card-close" aria-label="close">close</button>
      <img alt="">
      <p class="card-title"></p>
      <dl>
        <dt>artist</dt><dd class="card-artist"></dd>
        <dt>role</dt><dd class="card-role"></dd>
        <dt>released</dt><dd class="card-date"></dd>
      </dl>
      <a class="card-link" target="_blank" rel="noopener"></a>`;
    document.body.append(card);
    card.querySelector(".card-close").addEventListener("click", () => card.close());
    card.addEventListener("click", e => { if (e.target === card) card.close(); });
  }
  card.querySelector("img").src = p.cover;
  card.querySelector("img").alt = `cover of ${p.title}`;
  card.querySelector(".card-title").textContent = p.title;
  card.querySelector(".card-artist").textContent = p.artist || "";
  card.querySelector(".card-role").textContent = p.role;
  card.querySelector(".card-date").textContent = prettyDate(p.date);
  const a = card.querySelector(".card-link");
  a.href = p.link; a.hidden = !p.link;
  a.textContent = /spotify|bandcamp|apple|youtube|tidal|soundcloud|deezer/.test(p.link || "") ? "listen" : "visit";
  card.showModal();
}

/* ---------- background music with a live waveform ----------
   browsers block sound until the visitor does something, so we try,
   and otherwise start on the first click or key press. */
export async function initPlayer(canvas, button, color = "#d7141a") {
  const site = (await fresh("site.json")) || {};
  const g = canvas.getContext("2d");
  const dpr = devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr; g.scale(dpr, dpr);

  let analyser = null, data = null, t = 0, level = 0.05;
  const audio = new Audio();
  audio.loop = true;
  const hasMusic = !!site.music;
  if (hasMusic) audio.src = ROOT + site.music;
  button.dataset.state = hasMusic ? "off" : "none";
  button.title = hasMusic ? "sound" : "music coming soon";

  function draw() {
    g.clearRect(0, 0, W, H);
    g.strokeStyle = color; g.lineWidth = 1;
    g.beginPath();
    if (analyser && !audio.paused) {
      analyser.getByteTimeDomainData(data);
      // quiet music would draw an almost flat line, so scale it up to fill the space
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128) / 128);
      level += (peak - level) * 0.08;
      const gain = Math.min(14, 0.9 / Math.max(level, 0.01));
      for (let i = 0; i < data.length; i++) {
        const x = (i / (data.length - 1)) * W;
        const y = H / 2 + Math.max(-1, Math.min(1, ((data[i] - 128) / 128) * gain)) * (H / 2) * 0.95;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
    } else {
      // resting: a very slow, faint breathing line
      t += 0.02;
      for (let x = 0; x <= W; x += 2) {
        const y = H / 2 + Math.sin(x / 9 + t) * 1.2;
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
    }
    g.stroke();
    requestAnimationFrame(draw);
  }
  draw();
  if (!hasMusic) return;

  function setupGraph() {
    if (analyser) return;
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const src = ac.createMediaElementSource(audio);
    analyser = ac.createAnalyser();
    analyser.fftSize = 512;
    data = new Uint8Array(analyser.fftSize);
    src.connect(analyser); analyser.connect(ac.destination);
    audio._ac = ac;
  }
  async function play() {
    try {
      setupGraph();
      await audio._ac.resume();
      audio.volume = 0.35;
      await audio.play();
      button.dataset.state = "on";
    } catch { button.dataset.state = "off"; }
  }
  const muted = localStorage.getItem("muted") === "1";
  button.addEventListener("click", () => {
    if (audio.paused) { localStorage.removeItem("muted"); play(); }
    else { localStorage.setItem("muted", "1"); audio.pause(); button.dataset.state = "off"; }
  });
  if (!muted) {
    audio.play().then(() => { audio.pause(); play(); }).catch(() => {
      const kick = e => {
        if (e.target.closest && e.target.closest("[data-player]")) return;
        play();
        removeEventListener("pointerdown", kick); removeEventListener("keydown", kick);
      };
      addEventListener("pointerdown", kick); addEventListener("keydown", kick);
    });
  }
}

/* ---------- subtle cursor: a small red ring that follows softly ---------- */
export function softCursor(color = "#d7141a") {
  if (matchMedia("(pointer: coarse)").matches) return;
  const dot = el("div", "cursor");
  Object.assign(dot.style, {
    position: "fixed", left: 0, top: 0, width: "14px", height: "14px",
    border: `1px solid ${color}`, borderRadius: "50%", pointerEvents: "none",
    zIndex: 99, transition: "width .2s, height .2s, background .2s", mixBlendMode: "multiply",
  });
  document.body.append(dot);
  let x = -50, y = -50, cx = x, cy = y;
  addEventListener("pointermove", e => { x = e.clientX; y = e.clientY; });
  addEventListener("pointerover", e => {
    const on = !!e.target.closest("a, button, [data-hover]");
    dot.style.width = dot.style.height = on ? "26px" : "14px";
    dot.style.background = on ? color + "22" : "transparent";
  });
  (function loop() {
    cx += (x - cx) * 0.22; cy += (y - cy) * 0.22;
    const s = parseFloat(dot.style.width);
    dot.style.transform = `translate(${cx - s / 2}px, ${cy - s / 2}px)`;
    requestAnimationFrame(loop);
  })();
}
