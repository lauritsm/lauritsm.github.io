// shared by the three "fuller site + about page" previews in /v/n1, /v/n2, /v/n3.
import { setRoot, prettyDate, loadProjects, groupProjects, el, tintFor, paint, preload } from "../../app.js?v=10";
setRoot(new URL("../../", import.meta.url).href);   // works from the live page and the previews
export { prettyDate, el };

const ROOT = new URL("../../", import.meta.url).href;
const isMusicLink = l => /spotify|bandcamp|apple|youtube|tidal|soundcloud|deezer/.test(l || "");

/* ---------- player: one track at a time, and it can switch ----------
   each project can have its own song ("track" in projects.json). until one
   is uploaded, the project plays the site's background track. */
export async function createPlayer(canvas, button, label, opts = {}) {
  const auto = opts.autoplay !== false;   // the live site starts music only on the about page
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
  P.trackOnly = !auto;
  P.background = () => {
    if (label) label.textContent = "";
    if (!fallback) return;
    if (!audio.src.endsWith(fallback.replace(ROOT, ""))) audio.src = fallback;
    if (audio.paused) play();
  };
  P.isBackground = () => !!fallback && audio.src.endsWith(fallback.replace(ROOT, ""));
  P.switchTo = async (p) => {
    if (p && !p.track && !auto) { audio.pause(); button.dataset.state = "off"; if (label) label.textContent = ""; return; }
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
  if (auto) button.addEventListener("click", () => audio.paused ? play() : (audio.pause(), button.dataset.state = "off"));
  if (auto) play();
  const kick = e => {
    if (e.target.closest && e.target.closest("[data-player]")) return;
    if (P.ac) P.ac.resume();
    if (audio.paused) play();
    for (const ev of ["pointerdown", "keydown", "touchend"]) removeEventListener(ev, kick, true);
  };
  if (auto) for (const ev of ["pointerdown", "keydown", "touchend"]) addEventListener(ev, kick, true);

  // waveform: still when off, scaled up so quiet parts still move.
  // P.wave(canvas, colourFrom, when) draws another one, e.g. in the info box.
  P.wave = (canvas, colourFrom, when = () => true) => {
    const g = canvas.getContext("2d"), dpr = devicePixelRatio || 1;
    let W = 0, H = 0, level = 0, sm = null;
    (function draw() {
      if (canvas.clientWidth !== W || canvas.clientHeight !== H) {
        W = canvas.clientWidth; H = canvas.clientHeight;
        canvas.width = W * dpr; canvas.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      g.clearRect(0, 0, W, H);
      g.strokeStyle = getComputedStyle(colourFrom).getPropertyValue("--accent").trim() || "#d7141a";
      g.lineWidth = 1; g.beginPath();
      g.lineWidth = Math.max(1, Math.min(2, H / 60)); g.lineJoin = g.lineCap = "round";
      // smooth: fewer points, eased from frame to frame, drawn as one soft curve
      const N = 40;
      if (!sm) sm = new Float32Array(N);
      let target = null;
      if (P.analyser && !audio.paused && when()) {
        P.analyser.getByteTimeDomainData(P.data);
        const per = Math.floor(P.data.length / N), avg = new Float32Array(N);
        let peak = 0;
        for (let i = 0; i < N; i++) { let s = 0; for (let j = 0; j < per; j++) s += P.data[i * per + j] - 128; avg[i] = s / per / 128; peak = Math.max(peak, Math.abs(avg[i])); }
        level += (peak - level) * 0.08;
        const gain = Math.min(14, 0.9 / Math.max(level, 0.01));
        target = i => Math.max(-1, Math.min(1, avg[i] * gain));
      } else level *= 0.9;
      for (let i = 0; i < N; i++) sm[i] += ((target ? target(i) : 0) - sm[i]) * 0.1;
      for (let pass = 0; pass < 2; pass++) for (let i = 1; i < N - 1; i++) sm[i] = (sm[i - 1] + 2 * sm[i] + sm[i + 1]) / 4;   // soften neighbours
      const pt = i => [(i / (N - 1)) * W, H / 2 + sm[i] * Math.sin(Math.PI * i / (N - 1)) * (H / 2) * 0.92];
      let [x0, y0] = pt(0); g.moveTo(x0, y0);
      for (let i = 1; i < N - 1; i++) { const [x, y] = pt(i), [nx, ny] = pt(i + 1); g.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2); }
      const [xl, yl] = pt(N - 1); g.lineTo(xl, yl);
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
export { inkFor } from "../../app.js?v=10";
export async function buildWork({ featured, list, stage, player, covers = false }) {
  const all = await loadProjects();
  preload(all);
  const imgs = new Map(), rows = new Map();
  // the featured album already shows its cover, so it gets none in the left column
  const featuredP = all.find(p => p.group === "band");
  for (const p of all) { if (p === featuredP) continue; const i = el("img"); i.src = p.cover; i.alt = ""; stage.append(i); imgs.set(p, i); }

  // the info box: opens right by the project you clicked, over the list
  const box = el("div", "box"); box.hidden = true; box.setAttribute("aria-live", "polite");
  box.innerHTML = `<p class="b-ttl"></p><p class="b-artist"></p><p class="b-role"></p><p class="b-facts"></p><ol class="b-tracks"></ol>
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
    const ref = picked.querySelector(".t").getBoundingClientRect();   // centred on the title
    const gx = list.closest("main").getBoundingClientRect().left - 12.5;   // the dot's x, in the gutter
    const y1 = ref.top + ref.height / 2;
    const b = box.getBoundingClientRect();
    const blocks = [...textBits()].map(n => n.getBoundingClientRect())
      .filter(r => r.width && r.right > gx && r.left < b.left && r.bottom > b.top && r.top < b.bottom);
    const free = y => blocks.every(r => y < r.top - 4 || y > r.bottom + 4);
    const allText = [...textBits()].map(n => n.getBoundingClientRect()).filter(q => q.width);
    const hits = (x, y) => allText.some(q => x > q.left - 3 && x < q.right + 3 && y > q.top - 3 && y < q.bottom + 3);
    // the empty strip between the left column and the list
    const inkRight = n => { const rg = document.createRange(); rg.selectNodeContents(n); return rg.getBoundingClientRect().right; };
    const L = Math.max(0, ...[...document.querySelectorAll("aside > *:not(.player)")].map(n => n.matches(".stage") ? n.getBoundingClientRect().right : inkRight(n))) + 18;
    const band = Math.max(10, gx - L);
    // free gaps beside the box, grouped into runs
    const runs = []; let run = null;
    for (let y = b.top + 8; y < b.bottom - 8; y += 2) {
      if (free(y)) { if (run && y - run[1] <= 2) run[1] = y; else runs.push(run = [y, y]); }
    }
    if (!shape) {
      shape = { pick: Math.random(), r: 20 + Math.random() * 80, waves: 1 + Math.floor(Math.random() * 2),
                amp: .35 + Math.random() * .45, loop: -1,   // no loops: clearly curvy, not wild
               
                loopR: .25 + Math.random() * .2, xt: Math.random(), hw: 1 + Math.floor(Math.random() * 4), phase: Math.random() * 6.28, born: performance.now() };
    }
    let gap = runs.length ? runs[Math.floor(shape.pick * runs.length)] : [b.top + 14, b.top + 14];
    // join the box at its nearest edge: the top or bottom when the project is above
    // or below it (if a gap runs right along that edge), otherwise the left side
    let edge = "left", xEnd = b.left, edgeY = 0;
    if (y1 < b.top || y1 > b.bottom) {
      const top = y1 < b.top, xt = b.left + 24 + shape.xt * Math.max(0, b.width - 48);
      const ey = top ? b.top : b.bottom;
      const freeX = y => allText.every(q => q.right < gx - 2 || q.left > xt + 3 || y < q.top - 4 || y > q.bottom + 4);
      const near = []; let rn = null;
      for (let i = 2; i <= 70; i += 2) {
        const y = top ? ey - i : ey + i;
        if (freeX(y)) { if (rn && Math.abs(y - rn[1]) <= 2) rn[1] = y; else near.push(rn = [y, y]); }
        else if (near.length) break;
      }
      if (near.length) {
        const g = near[0].slice().sort((a, b) => a - b), yg = (g[0] + g[1]) / 2;
        let clear = true;
        for (let y = Math.min(yg, ey) + 2; y < Math.max(yg, ey) - 1; y += 2) if (hits(xt, y)) clear = false;
        if (clear) { edge = top ? "top" : "bottom"; gap = g; xEnd = xt; edgeY = ey; }
      }
    }
    const y2 = (gap[0] + gap[1]) / 2, gapAmp = Math.max(0, Math.min(6, (gap[1] - gap[0]) / 2 - 3));
    const dy = y2 - y1, sgn = Math.sign(dy) || 1;
    // the bend must not touch any text either: shrink it until it is clear
    let r = Math.max(0, Math.min(shape.r, Math.abs(dy) * .7, xEnd - gx - 30));
    const bendHits = rr => { for (let i = 1; i <= 16; i++) { const a = i / 16 * Math.PI / 2; if (hits(gx + rr * (1 - Math.cos(a)), y2 - sgn * rr + sgn * rr * Math.sin(a))) return true; } return false; };
    while (r > 3 && bendHits(r)) r *= .8;
    const ym = y2 - sgn * r;
    const pts = [];
    // 1. wander through the empty strip, with waves and sometimes a loop
    const n = Math.max(12, Math.ceil(Math.abs(ym - y1) / 3));
    for (let i = 0; i <= n; i++) {
      const t = i / n, env = Math.sin(Math.PI * t);
      let x = gx - band * .9 * shape.amp * env * (.5 - .5 * Math.cos(2 * Math.PI * shape.waves * t + shape.phase * 0)) ;
      const y = y1 + (ym - y1) * t;
      pts.push([x, y]);
      if (shape.loop > 0 && Math.abs(t - shape.loop) < .5 / n) {
        const lr = Math.min(band * shape.loopR, Math.abs(ym - y1) / 4, 30);
        const cx = Math.max(L + lr, x - lr);
        if (lr >= 10) for (let j = 1; j < 24; j++) { const a = j / 24 * 2 * Math.PI; pts.push([cx + lr * Math.cos(a), y - sgn * lr * Math.sin(a)]); }
      }
    }
    // 2. a soft bend
    for (let i = 1; i <= 12; i++) {
      const t = i / 12, a = t * Math.PI / 2;
      pts.push([gx + r * (1 - Math.cos(a)), ym + sgn * r * Math.sin(a)]);
    }
    // 3. along the gap to the box, with a small wave that stays inside the gap
    const r2 = edge === "left" ? 0 : Math.min(14, Math.abs(edgeY - y2));
    const x0 = gx + r, span = Math.max(1, xEnd - r2 - x0), m = Math.max(4, Math.ceil(span / 4));
    for (let i = 1; i <= m; i++) {
      const s = i / m;
      pts.push([x0 + span * s, y2 + gapAmp * Math.sin(2 * Math.PI * shape.hw * s + shape.phase) * Math.sin(Math.PI * s)]);
    }
    // 4. for the top or bottom edge: a small turn into the box
    if (edge !== "left") {
      const sg = Math.sign(edgeY - y2) || 1;
      for (let i = 1; i <= 8; i++) { const a = i / 8 * Math.PI / 2; pts.push([xEnd - r2 + r2 * Math.sin(a), y2 + sg * r2 * (1 - Math.cos(a))]); }
      pts.push([xEnd, edgeY]);
    }
    line.setAttribute("d", "M " + pts.map(p => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L "));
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
    // big screens: a loose random spot around the anchor row. smaller windows:
    // calm and predictable, right beside the project you clicked.
    const small = innerWidth < 1100 || innerHeight < 760;
    const rnd = s => small ? 0 : (Math.random() * 2 - 1) * s;
    const nr = node.getBoundingClientRect();
    let left = small ? innerWidth - w - 24 : r.left + r.width * .45 + rnd(260);
    let top = small ? nr.top - 12 : r.bottom + 6 + rnd(170);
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
    $(".b-facts").textContent = [p.type, prettyDate(p.date), p.label, p.tracks ? `${p.tracks} tracks` : null].filter(Boolean).join(" · ");
    const ol = $(".b-tracks"); ol.replaceChildren(...(p.tracklist || []).map(t => el("li", "", t))); ol.hidden = !(p.tracklist || []).length;
    $(".b-play").hidden = !p.track;
    const go = $(".b-go");
    go.href = p.link || "#"; go.hidden = !p.link; go.textContent = isMusicLink(p.link) ? "listen ↗" : "visit ↗";
    box.classList.remove("in"); box.hidden = false; place(node);
    if (player) { await player.switchTo(p); if (p.track || !player.trackOnly) player.play(); }
    const c = await tintFor(p);
    if (!(isOpen && current === p)) return;
    if (c) {
      lastTint = paint(c, p.invert, p.bg && p.ink ? { bg: p.bg, ink: p.ink } : null);
      // the box is the page reversed: text colour as background, page colour as text
      box.style.background = lastTint.ink;
      box.style.setProperty("--ink", lastTint.bg); box.style.setProperty("--accent", lastTint.bg);
      box.style.setProperty("--muted", lastTint.bg.replace(/\)$/, " / .75)").replace("rgb(", "rgba("));
      box.style.borderColor = lastTint.ink;
    }
    picked?.classList.remove("picked"); picked = node; node.classList.add("picked"); shape = null;
    box.offsetWidth; box.classList.add("in");     // fades in together with the page colour
  }
  // the old box and its line linger and fade out slowly
  function ghost() {
    return;   // boxes now disappear at once
    if (box.hidden || !box.classList.contains("in")) return;
    for (const n of [box]) {        // the dot goes at once; only the box lingers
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
    isOpen = false; box.hidden = true; box.classList.remove("in"); picked?.classList.remove("picked"); picked = null; for (const v of ["background", "border-color", "--ink", "--accent", "--muted"]) box.style.removeProperty(v); paint(null); rest(); player && player.pause();   // leaving the project stops its song
  }
  addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  addEventListener("click", e => { if (isOpen && !e.target.closest(".box, .row, .feat, [data-player]")) close(); });
  addEventListener("resize", () => { if (isOpen) close(); });
  addEventListener("scroll", () => { if (isOpen && scrollY > innerHeight * .6) close(); }, { passive: true });
  // a dot by the title when you hover, so it's clear the projects can be pressed
  const hdot = el("span", "hdot"); document.body.append(hdot);
  function hoverDot(node) {
    if (!node || node === picked) { hdot.style.display = "none"; return; }
    const t = node.querySelector(".t").getBoundingClientRect();
    hdot.style.left = list.closest("main").getBoundingClientRect().left - 12.5 + "px";
    hdot.style.top = t.top + t.height / 2 + "px";
    hdot.style.display = "block";
  }
  addEventListener("scroll", () => hoverDot(null), { passive: true });
  const hook = (node, p) => {
    if (!rows.has(p)) rows.set(p, []);
    rows.get(p).push(node);
    node.addEventListener("mouseenter", () => { if (!isOpen) show(p); hoverDot(node); });
    node.addEventListener("mouseleave", () => { if (!isOpen) rest(); hoverDot(null); });
    node.addEventListener("click", () => { hoverDot(null); if (isOpen && current === p) close(); else open(p, node); });
  };
  const row = p => {
    const b = el("button", "row");
    if (covers) { const c = el("img", "rc"); c.src = p.cover; c.alt = `cover of ${p.title}`; c.loading = "lazy"; b.append(c); }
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
    let img;
    if (p.back) {
      // record mockup: back sleeve behind, the front sleeve with the vinyl sliding out
      img = el("span", "mock");
      const bk = el("img", "bk"); bk.src = (/^https?:/.test(p.back) ? "" : ROOT) + p.back; bk.alt = `back cover of ${p.title}`;
      const vin = el("span", "vinyl"); vin.style.setProperty("--vinyl", p.vinyl || "#5b84c4");
      const lab = el("span", "vlabel"); lab.style.backgroundImage = `url("${p.cover}")`; vin.append(lab);
      const fr = el("img", "fr"); fr.src = p.cover; fr.alt = `cover of ${p.title}`;
      img.append(bk, vin, fr);
      b.classList.add("has-mock");
    } else { img = el("img"); img.src = p.cover; img.alt = `cover of ${p.title}`; }
    const txt = el("span", "txt");
    txt.append(el("span", "t", p.title), el("span", "a", p.artist || ""), el("span", "y", p.date.slice(0, 4)), el("span", "l", p.line || ""));
    if (p.press) {
      const q = el("span", "press");
      q.append(el("span", "q", `“${p.press.quote}”`), el("span", "src", p.press.source));
      txt.append(q);
    }
    b.append(img, txt);
    hook(b, p); featured.append(b);
  });
  // the rest, grouped by what you did
  const groups = [];
  for (const [name, ps] of groupProjects(all.filter(p => p.group !== "band"))) {
    const g = el("section", "group");
    const h = el("h2", null, name);
    g.append(h);
    for (const p of ps) g.append(row(p));
    list.append(g);
    groups.push([name, h, g]);
  }
  // the headings can be pressed: a short text about that kind of work unfolds
  // slowly under it, and everything else fades back a little
  const site = await fetch(`${ROOT}site.json?t=${Date.now()}`, { cache: "no-store" }).then(r => r.json()).catch(() => ({}));
  const texts = site.groups || {};
  const label = featured.previousElementSibling?.matches(".label") ? featured.previousElementSibling : null;
  if (label) groups.unshift(["tigeroak", label, featured]);
  let active = null;
  for (const [name, h, g] of groups) {
    h.classList.add("gh"); h.tabIndex = 0; h.setAttribute("role", "button"); h.setAttribute("aria-expanded", "false");
    const fold = el("div", "gfold"), inner = el("div"), txt = el("p", "gtext", texts[name] || `[a few lines about your ${name} work go here. send me the text and I'll put it in.]`);
    inner.append(txt); fold.append(inner); h.after(fold);
    const toggle = () => {
      const on = active !== h;
      if (active) { active.classList.remove("open"); active.setAttribute("aria-expanded", "false"); active.nextElementSibling.classList.remove("open"); }
      active = on ? h : null;
      if (on) { h.classList.add("open"); h.setAttribute("aria-expanded", "true"); fold.classList.add("open"); }
      const keep = on ? g : null;
      document.querySelectorAll(".row, .feat").forEach(n => n.classList.toggle("dim", !!keep && !keep.contains(n)));
    };
    h.addEventListener("click", toggle);
    h.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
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
