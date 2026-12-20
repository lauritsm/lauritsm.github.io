// shared by the three "fuller site + about page" previews in /v/n1, /v/n2, /v/n3.
import { setRoot, prettyDate, loadProjects, groupProjects, el, tintFor, paint, preload } from "../../app.js?v=8";
setRoot(new URL("../../", import.meta.url).href);   // works from the live page and the previews
export { prettyDate, el };

const ROOT = new URL("../../", import.meta.url).href;
const isMusicLink = l => /spotify|bandcamp|apple|youtube|tidal|soundcloud|deezer/.test(l || "");

/* ---------- player: one track at a time, and it can switch ----------
   each project can have its own song ("track" in projects.json). until one
   is uploaded, the project plays the site's background track. */
export async function createPlayer(canvas, button, label) {
  const site = await fetch(`${ROOT}site.json?t=${Date.now()}`, { cache: "no-store" }).then(r => r.json()).catch(() => ({}));
  const fallback = site.music ? ROOT + site.music : null;
  const audio = new Audio();
  audio.loop = true; audio.crossOrigin = "anonymous";
  if (fallback) audio.src = fallback;

  const P = { audio, analyser: null, filter: null, gain: null, ac: null, data: null, freq: null, level: 0 };
  function graph() {
    if (P.ac) return;
    P.ac = new (window.AudioContext || window.webkitAudioContext)();
    const src = P.ac.createMediaElementSource(audio);
    P.filter = P.ac.createBiquadFilter(); P.filter.type = "lowpass"; P.filter.frequency.value = 20000;
    P.gain = P.ac.createGain(); P.gain.gain.value = 1;
    P.analyser = P.ac.createAnalyser(); P.analyser.fftSize = 512;
    P.data = new Uint8Array(P.analyser.fftSize); P.freq = new Uint8Array(P.analyser.frequencyBinCount);
    src.connect(P.filter); P.filter.connect(P.gain); P.gain.connect(P.analyser); P.analyser.connect(P.ac.destination);
  }
  async function play() {
    try { audio.volume = 0.35; await audio.play(); graph(); P.ac.resume(); button.dataset.state = "on"; }
    catch { button.dataset.state = "off"; }
  }
  P.playing = () => !audio.paused;
  P.switchTo = async (p) => {
    const src = p && p.track ? ROOT + p.track : fallback;
    if (label) label.textContent = p && p.track ? (p.trackName ? `${p.trackName} · ${p.title}` : p.title) : "";
    if (!src) return;
    if (!audio.src.endsWith(src.replace(ROOT, ""))) {
      const wasOn = !audio.paused;
      audio.src = src;
      if (wasOn) play();
    }
  };
  button.dataset.state = fallback ? "off" : "none";
  button.addEventListener("click", () => audio.paused ? play() : (audio.pause(), button.dataset.state = "off"));
  play();
  const kick = e => {
    if (e.target.closest && e.target.closest("[data-player]")) return;
    if (P.ac) P.ac.resume();
    if (audio.paused) play();
    for (const ev of ["pointerdown", "keydown", "touchend"]) removeEventListener(ev, kick, true);
  };
  for (const ev of ["pointerdown", "keydown", "touchend"]) addEventListener(ev, kick, true);

  // waveform: still when off, scaled up so quiet parts still move
  const g = canvas.getContext("2d"), dpr = devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr; g.scale(dpr, dpr);
  (function draw() {
    g.clearRect(0, 0, W, H);
    g.strokeStyle = getComputedStyle(button).getPropertyValue("--accent").trim() || "#d7141a";
    g.lineWidth = 1; g.beginPath();
    if (P.analyser && !audio.paused) {
      P.analyser.getByteTimeDomainData(P.data);
      P.analyser.getByteFrequencyData(P.freq);
      let peak = 0;
      for (const v of P.data) peak = Math.max(peak, Math.abs(v - 128) / 128);
      P.level += (peak - P.level) * 0.08;
      const gain = Math.min(14, 0.9 / Math.max(P.level, 0.01));
      P.data.forEach((v, i) => {
        const x = (i / (P.data.length - 1)) * W;
        const y = H / 2 + Math.max(-1, Math.min(1, ((v - 128) / 128) * gain)) * (H / 2) * 0.95;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      });
    } else { g.moveTo(0, H / 2); g.lineTo(W, H / 2); P.level *= 0.9; }
    g.stroke();
    requestAnimationFrame(draw);
  })();
  return P;
}

/* ---------- the work: Tigeroak featured at the top, the rest grouped below ---------- */
export let lastTint = null;   // {bg, ink} of the last project clicked
export { inkFor } from "../../app.js?v=8";
export async function buildWork({ featured, list, stage, more, player }) {
  const all = await loadProjects();
  preload(all);
  const imgs = new Map(), rows = new Map();
  for (const p of all) { const i = el("img"); i.src = p.cover; i.alt = ""; stage.append(i); imgs.set(p, i); }

  let current = null, idle, isOpen = false;
  function show(p) {
    clearTimeout(idle);
    if (current === p) return;
    if (current) { imgs.get(current).classList.remove("show"); rows.get(current)?.forEach(r => r.classList.remove("on")); }
    current = p;
    imgs.get(p).classList.add("show"); rows.get(p)?.forEach(r => r.classList.add("on"));
  }
  function rest() {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (!current || isOpen) return;
      imgs.get(current).classList.remove("show"); rows.get(current)?.forEach(r => r.classList.remove("on"));
      current = null;
    }, 2500);
  }
  async function open(p) {
    isOpen = false; show(p); isOpen = true;
    more.querySelector(".ttl").textContent = p.title;
    more.querySelector(".artist").textContent = p.artist || "";
    more.querySelector(".role").textContent = p.role;
    more.querySelector(".date").textContent = prettyDate(p.date);
    const go = more.querySelector(".go");
    go.href = p.link || "#"; go.hidden = !p.link; go.textContent = isMusicLink(p.link) ? "listen" : "visit";
    more.classList.add("open");
    player && player.switchTo(p);
    const c = await tintFor(p);
    if (isOpen && current === p && c) lastTint = paint(c, p.invert);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; more.classList.remove("open"); paint(null); rest();
  }
  addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  addEventListener("click", e => { if (isOpen && !e.target.closest(".go, .row, .feat, [data-player]")) close(); });
  const hook = (node, p) => {
    if (!rows.has(p)) rows.set(p, []);
    rows.get(p).push(node);
    node.addEventListener("mouseenter", () => { if (!isOpen) show(p); });
    node.addEventListener("mouseleave", () => { if (!isOpen) rest(); });
    node.addEventListener("click", () => { if (isOpen && current === p) close(); else open(p); });
  };

  const role = p => el("span", "role", p.role);
  // Tigeroak: the newest album large with a press line, the others smaller underneath
  const band = all.filter(p => p.group === "band");
  band.forEach((p, i) => {
    const b = el("button", i === 0 ? "feat big" : "feat");
    const img = el("img"); img.src = p.cover; img.alt = `cover of ${p.title}`; img.loading = i ? "lazy" : "eager";
    const txt = el("span", "txt");
    txt.append(el("span", "t", p.title), el("span", "y", p.date.slice(0, 4)), role(p), el("span", "l", p.line || ""));
    if (i === 0 && p.press) {
      const q = el("span", "press");
      q.append(el("span", "q", `“${p.press.quote}”`), el("span", "src", p.press.source));
      txt.append(q);
    }
    b.append(img, txt);
    hook(b, p);
    (i === 0 ? featured : (featured.querySelector(".small") || featured.appendChild(el("div", "small")))).append(b);
  });
  // the rest, grouped by what you did
  for (const [name, ps] of groupProjects(all.filter(p => p.group !== "band"))) {
    const g = el("section", "group");
    g.append(el("h2", null, name));
    for (const p of ps) {
      const b = el("button", "row");
      const top = el("span", "top");
      top.append(el("span", "t", p.title), el("span", "a", p.artist || ""), el("span", "y", p.date.slice(0, 4)));
      b.append(top, role(p), el("span", "l", p.line || ""));
      hook(b, p); g.append(b);
    }
    list.append(g);
  }
  return { close };
}

/* ---------- scroll progress through a tall section, 0 → 1 ---------- */
export function progressOf(section) {
  const r = section.getBoundingClientRect();
  const span = r.height - innerHeight;
  return Math.max(0, Math.min(1, -r.top / Math.max(1, span)));
}
export const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
export function loadPhoto(src) {
  return new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}
// draw an image into a canvas area like css object-fit: cover
export function coverRect(img, W, H) {
  const s = Math.max(W / img.width, H / img.height);
  const w = img.width * s, h = img.height * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h, s };
}
