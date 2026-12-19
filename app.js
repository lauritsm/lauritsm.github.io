// the site. reads projects.json (the work) and site.json (the music).

let ROOT = "./";
export function setRoot(r) { ROOT = r; }
const GROUP_ORDER = ["solo", "band", "production", "mixing", "mastering", "sound design"];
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

/* ---------- page colour taken from a cover ----------
   we take the cover's average colour, keep its hue, lift the saturation
   and set it light enough that black text still reads well. */
function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > .5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function pageColour(rgb) {
  const [h, s] = toHsl(rgb);
  if (s < 0.06) return `hsl(40 6% 86%)`;                 // grey covers get a warm grey
  return `hsl(${Math.round(h)} ${Math.round(Math.min(85, 35 + s * 70))}% 84%)`;
}
const tintCache = new Map();
export function tintFor(p) {
  if (tintCache.has(p.cover)) return Promise.resolve(tintCache.get(p.cover));
  // some image hosts (bandcamp) don't let us read pixels, so projects.json can carry the colour
  if (p.rgb) { const c = pageColour(p.rgb); tintCache.set(p.cover, c); return Promise.resolve(c); }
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
        const col = pageColour([r / n, gg / n, b / n]);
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

  let analyser = null, data = null, level = 0.05;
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
      // sound off: a still, straight line
      g.moveTo(0, H / 2); g.lineTo(W, H / 2);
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
      audio.volume = 0.35;
      await audio.play();
      setupGraph();
      audio._ac.resume();
      button.dataset.state = "on";
    } catch { button.dataset.state = "off"; }
  }
  button.addEventListener("click", () => {
    if (audio.paused) play();
    else { audio.pause(); button.dataset.state = "off"; }
  });
  // browsers only allow sound after the visitor has done something on the page.
  // so: try right away (works for returning visitors in some browsers),
  // and otherwise start on the first click, tap or key press anywhere.
  play();
  const kick = e => {
    if (e.target.closest && e.target.closest("[data-player]")) return;
    if (audio._ac) audio._ac.resume();
    if (audio.paused) play();
    for (const ev of ["pointerdown", "keydown", "touchend"]) removeEventListener(ev, kick, true);
  };
  for (const ev of ["pointerdown", "keydown", "touchend"]) addEventListener(ev, kick, true);
}

/* ---------- cursor: a small solid red dot that sits right on the pointer.
   over anything you can click it opens up into a thin ring. ---------- */
export function dotCursor(color = "#d7141a") {
  if (matchMedia("(pointer: coarse)").matches) return;
  document.documentElement.style.cursor = "none";
  const st = document.createElement("style");
  st.textContent = "a, button, [data-hover] { cursor: none; }";
  document.head.append(st);
  const dot = el("div", "cursor");
  Object.assign(dot.style, {
    position: "fixed", left: 0, top: 0, width: "8px", height: "8px", margin: "-4px 0 0 -4px",
    borderRadius: "50%", background: color, pointerEvents: "none", zIndex: 99,
    transition: "width .18s ease, height .18s ease, margin .18s ease, background .18s ease, border-color .18s ease",
    border: `1px solid ${color}`, boxSizing: "border-box", opacity: 0,
  });
  document.body.append(dot);
  addEventListener("pointermove", e => {
    dot.style.opacity = 1;
    dot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  });
  document.addEventListener("pointerleave", () => dot.style.opacity = 0);
  addEventListener("pointerover", e => {
    const on = !!e.target.closest("a, button, [data-hover]");
    const s = on ? 22 : 8;
    Object.assign(dot.style, { width: s + "px", height: s + "px", margin: `-${s / 2}px 0 0 -${s / 2}px`, background: on ? "transparent" : color });
  });
}
