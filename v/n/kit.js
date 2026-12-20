// shared by the three "fuller site + about page" previews in /v/n1, /v/n2, /v/n3.
import { setRoot, prettyDate, loadProjects, groupProjects, el, tintFor, paint, preload } from "../../app.js?v=9";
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

  // waveform: still when off, scaled up so quiet parts still move.
  // P.wave(canvas, colourFrom, when) draws another one, e.g. in the info box.
  P.wave = (canvas, colourFrom, when = () => true) => {
    const g = canvas.getContext("2d"), dpr = devicePixelRatio || 1;
    let W = 0, H = 0, level = 0;
    (function draw() {
      if (canvas.clientWidth !== W || canvas.clientHeight !== H) {
        W = canvas.clientWidth; H = canvas.clientHeight;
        canvas.width = W * dpr; canvas.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      g.clearRect(0, 0, W, H);
      g.strokeStyle = getComputedStyle(colourFrom).getPropertyValue("--accent").trim() || "#d7141a";
      g.lineWidth = 1; g.beginPath();
      if (P.analyser && !audio.paused && when()) {
        P.analyser.getByteTimeDomainData(P.data);
        let peak = 0;
        for (const v of P.data) peak = Math.max(peak, Math.abs(v - 128) / 128);
        level += (peak - level) * 0.08;
        const gain = Math.min(14, 0.9 / Math.max(level, 0.01));
        P.data.forEach((v, i) => {
          const x = (i / (P.data.length - 1)) * W;
          const y = H / 2 + Math.max(-1, Math.min(1, ((v - 128) / 128) * gain)) * (H / 2) * 0.95;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        });
      } else { g.moveTo(0, H / 2); g.lineTo(W, H / 2); level *= 0.9; }
      g.stroke();
      requestAnimationFrame(draw);
    })();
  };
  P.wave(canvas, button);
  P.play = play;
  P.pause = () => { audio.pause(); button.dataset.state = "off"; };
  return P;
}

/* ---------- the work: Tigeroak featured at the top, the rest grouped below ---------- */
export let lastTint = null;   // {bg, ink} of the last project clicked
export { inkFor } from "../../app.js?v=9";
export async function buildWork({ featured, list, stage, player }) {
  const all = await loadProjects();
  preload(all);
  const imgs = new Map(), rows = new Map();
  // the featured album already shows its cover, so it gets none in the left column
  const featuredP = all.find(p => p.group === "band");
  for (const p of all) { if (p === featuredP) continue; const i = el("img"); i.src = p.cover; i.alt = ""; stage.append(i); imgs.set(p, i); }

  // the info box: opens right by the project you clicked, over the list
  const box = el("div", "box"); box.hidden = true; box.setAttribute("aria-live", "polite");
  box.innerHTML = `<p class="b-ttl"></p><p class="b-artist"></p><p class="b-role"></p><p class="b-facts"></p>
    <div class="b-play"><canvas></canvas></div>
    <a class="b-go" target="_blank" rel="noopener"></a>`;
  document.body.append(box);
  // a dot marks the project you pressed, and a thin line runs from it to its box.
  // the line keeps to the empty gutter left of the list and the gaps between
  // rows, so it never crosses any text.
  const svgNS = "http://www.w3.org/2000/svg";
  const wire = document.createElementNS(svgNS, "svg"); wire.classList.add("wire");
  const line = document.createElementNS(svgNS, "path");
  const dotEl = document.createElementNS(svgNS, "circle"); dotEl.setAttribute("r", 4.5);
  wire.append(line, dotEl);
  document.body.append(wire);
  let picked = null, shape = null;
  const textBits = () => list.closest("main").querySelectorAll(".row .top, .row .l, .feat img, .feat .txt > span, h2, .label");
  function route() {
    const isFeat = picked.classList.contains("feat");
    const ref = (isFeat ? picked.querySelector(".t") : picked).getBoundingClientRect();
    const gx = list.closest("main").getBoundingClientRect().left - 12.5;   // the dot's x, in the gutter
    const y1 = ref.top + (isFeat ? ref.height / 2 : 11);
    const b = box.getBoundingClientRect();
    const blocks = [...textBits()].map(n => n.getBoundingClientRect())
      .filter(r => r.width && r.right > gx && r.left < b.left && r.bottom > b.top && r.top < b.bottom);
    const free = y => blocks.every(r => y < r.top - 4 || y > r.bottom + 4);
    // every free gap beside the box, then a random one (kept for as long as the box is open)
    const gaps = [];
    for (let y = b.top + 10; y < b.bottom - 10; y += 2) if (free(y)) gaps.push(y);
    if (!shape) shape = { pick: Math.random(), r: 25 + Math.random() * 70, sway: (Math.random() * 2 - 1), bend: Math.random() };
    const y2 = gaps.length ? gaps[Math.floor(shape.pick * gaps.length)] : b.top + 14;
    // down the empty strip left of the list with a random sway, a soft random bend, then across
    const dy = y2 - y1, sgn = Math.sign(dy) || 1;
    const r = Math.max(0, Math.min(shape.r, Math.abs(dy) * .8, b.left - gx - 10));
    const swayX = gx - 8 - Math.abs(shape.sway) * Math.min(70, Math.abs(dy) * .25);
    const ym = y2 - sgn * r;
    const k1 = .2 + shape.bend * .6;
    line.setAttribute("d", `M ${gx} ${y1} C ${swayX} ${y1 + (ym - y1) * .33}, ${swayX} ${y1 + (ym - y1) * .66}, ${gx} ${ym} C ${gx} ${y2 - sgn * r * (1 - k1)}, ${gx + r * k1} ${y2}, ${gx + r} ${y2} L ${b.left} ${y2}`);
    dotEl.setAttribute("cx", gx); dotEl.setAttribute("cy", y1);
  }
  const tie = () => {
    if (isOpen && picked && box.classList.contains("in")) { route(); wire.classList.add("on"); }
    else wire.classList.remove("on");
    requestAnimationFrame(tie);
  };
  queueMicrotask(tie);
  const $ = s => box.querySelector(s);
  let current = null, idle, isOpen = false;
  const mine = () => player && current && current.track && player.audio.src.endsWith(current.track);
  player && player.wave($("canvas"), box, mine);

  function show(p) {
    clearTimeout(idle);
    if (current === p) return;
    if (current) { imgs.get(current)?.classList.remove("show"); rows.get(current)?.forEach(r => r.classList.remove("on")); }
    current = p;
    imgs.get(p)?.classList.add("show"); rows.get(p)?.forEach(r => r.classList.add("on"));
  }
  function rest() {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (!current || isOpen) return;
      imgs.get(current)?.classList.remove("show"); rows.get(current)?.forEach(r => r.classList.remove("on"));
      current = null;
    }, 2500);
  }
  // every box lands somewhere random around where "The words around me" opens
  const anchorP = all.find(p => /words around me/i.test(p.title));
  function place(node) {
    const a = (anchorP && rows.get(anchorP)?.[0]) || node;
    const r = a.getBoundingClientRect();
    const w = Math.min(320, innerWidth - 32);
    box.style.width = w + "px";
    const h = box.offsetHeight || 200;
    const rnd = s => (Math.random() * 2 - 1) * s;
    let left = r.left + r.width * .45 + rnd(260);
    let top = r.bottom + 6 + rnd(170);
    const minLeft = list.closest("main").getBoundingClientRect().left + 40;
    left = Math.max(minLeft, Math.min(left, innerWidth - w - 16));
    top = Math.max(16, Math.min(top, innerHeight - h - 16));
    box.style.left = left + "px"; box.style.top = top + "px";
  }
  async function open(p, node) {
    if (isOpen) ghost();
    isOpen = false; show(p); isOpen = true;
    $(".b-ttl").textContent = p.title;
    $(".b-artist").textContent = p.artist || "";
    $(".b-role").textContent = p.role;
    $(".b-facts").textContent = [prettyDate(p.date), p.label, p.tracks ? `${p.tracks} tracks` : null].filter(Boolean).join(" · ");
    $(".b-play").hidden = !p.track;
    const go = $(".b-go");
    go.href = p.link || "#"; go.hidden = !p.link; go.textContent = isMusicLink(p.link) ? "listen to all of it ↗" : "visit ↗";
    box.classList.remove("in"); box.hidden = false; place(node);
    if (player) { await player.switchTo(p); player.play(); }
    const c = await tintFor(p);
    if (!(isOpen && current === p)) return;
    if (c) { lastTint = paint(c, p.invert); box.style.background = lastTint.bg; }
    document.querySelectorAll(".box.ghost").forEach(g => g.style.backgroundColor = box.style.background);
    picked?.classList.remove("picked"); picked = node; node.classList.add("picked"); shape = null;
    box.offsetWidth; box.classList.add("in");     // fades in together with the page colour
  }
  // the old box and its line linger and fade out slowly
  function ghost() {
    if (box.hidden || !box.classList.contains("in")) return;
    for (const n of [box, wire]) {
      const g = n.cloneNode(true);
      g.classList.add("ghost"); g.removeAttribute("aria-live");
      document.body.append(g);
      requestAnimationFrame(() => requestAnimationFrame(() => g.classList.remove("in", "on")));
      setTimeout(() => g.remove(), 5000);
    }
  }
  function close() {
    if (!isOpen) return;
    ghost();
    document.querySelectorAll(".box.ghost").forEach(g => g.style.backgroundColor = "#fdfdfb");
    isOpen = false; box.hidden = true; box.classList.remove("in"); picked?.classList.remove("picked"); picked = null; box.style.background = ""; paint(null); rest();
  }
  addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  addEventListener("click", e => { if (isOpen && !e.target.closest(".box, .row, .feat, [data-player]")) close(); });
  addEventListener("resize", () => { if (isOpen) close(); });
  addEventListener("scroll", () => { if (isOpen && scrollY > innerHeight * .6) close(); }, { passive: true });
  const hook = (node, p) => {
    if (!rows.has(p)) rows.set(p, []);
    rows.get(p).push(node);
    node.addEventListener("mouseenter", () => { if (!isOpen) show(p); });
    node.addEventListener("mouseleave", () => { if (!isOpen) rest(); });
    node.addEventListener("click", () => { if (isOpen && current === p) close(); else open(p, node); });
  };
  const row = p => {
    const b = el("button", "row");
    const top = el("span", "top");
    top.append(el("span", "t", p.title), el("span", "a", p.artist || ""), el("span", "y", p.date.slice(0, 4)));
    b.append(top, el("span", "l", p.line || ""));
    hook(b, p); return b;
  };

  // Tigeroak: the newest album with its cover and a press line, the rest as plain rows
  const band = all.filter(p => p.group === "band");
  band.forEach((p, i) => {
    if (i > 0) { featured.append(row(p)); return; }
    const b = el("button", "feat big");
    const img = el("img"); img.src = p.cover; img.alt = `cover of ${p.title}`;
    const txt = el("span", "txt");
    txt.append(el("span", "t", p.title), el("span", "y", p.date.slice(0, 4)), el("span", "l", p.line || ""));
    if (p.press) {
      const q = el("span", "press");
      q.append(el("span", "q", `“${p.press.quote}”`), el("span", "src", p.press.source));
      txt.append(q);
    }
    b.append(img, txt);
    hook(b, p); featured.append(b);
  });
  // the rest, grouped by what you did
  for (const [name, ps] of groupProjects(all.filter(p => p.group !== "band"))) {
    const g = el("section", "group");
    g.append(el("h2", null, name));
    for (const p of ps) g.append(row(p));
    list.append(g);
  }
  return { close };
}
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
