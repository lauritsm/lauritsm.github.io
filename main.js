// the site reads projects.json and site.json. nothing to build.

const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
function prettyDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${months[m - 1]} ${d} ${y}`;
}

async function loadJSON(path, fallback) {
  try {
    const r = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" }); // always fresh, so new projects show up right away
    if (!r.ok) throw 0;
    return await r.json();
  } catch { return fallback; }
}

/* ---------- projects ---------- */
const list = document.getElementById("projects");
const dlg = document.getElementById("detail");

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function openDetail(p) {
  document.getElementById("d-cover").src = p.cover;
  document.getElementById("d-cover").alt = `cover of ${p.title}`;
  document.getElementById("d-title").textContent = p.title;
  document.getElementById("d-artist").textContent = p.artist || "";
  document.getElementById("d-role").textContent = p.role;
  document.getElementById("d-date").textContent = prettyDate(p.date);
  const a = document.getElementById("d-link");
  a.href = p.link;
  const music = /spotify|bandcamp|apple|youtube|tidal|soundcloud|deezer/.test(p.link || "");
  a.textContent = music ? "listen →" : "visit →";
  a.hidden = !p.link;
  dlg.showModal();
}
dlg.querySelector(".close").addEventListener("click", () => dlg.close());
dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });

loadJSON("projects.json", []).then(projects => {
  projects.sort((a, b) => b.date.localeCompare(a.date)); // newest first
  for (const p of projects) {
    const li = el("li");
    const b = el("button");
    const img = el("img");
    img.src = p.cover; img.alt = ""; img.loading = "lazy";
    const mid = el("span");
    mid.append(el("span", "t", p.title));
    if (p.artist) mid.append(el("span", "a", p.artist));
    mid.append(el("span", "r", p.role));
    b.append(img, mid, el("span", "d", prettyDate(p.date)));
    b.addEventListener("click", () => openDetail(p));
    li.append(b);
    list.append(li);
  }
});

/* ---------- background music ----------
   browsers don't allow sound to start on its own, so: try to play,
   and if that's blocked, start on the visitor's first click or key. */
const audio = document.getElementById("bgm");
const btn = document.getElementById("sound");
const label = btn.querySelector("span");
let userMuted = localStorage.getItem("muted") === "1";

function setUI(playing) {
  btn.setAttribute("aria-pressed", String(playing));
  label.textContent = playing ? "sound on" : "sound off";
}

// fade in gently instead of starting at full volume
function fadeIn(target = 0.35) {
  audio.volume = 0;
  const step = () => {
    audio.volume = Math.min(target, audio.volume + 0.02);
    if (audio.volume < target && !audio.paused) setTimeout(step, 80);
  };
  step();
}

async function tryPlay() {
  try { await audio.play(); fadeIn(); setUI(true); return true; }
  catch { setUI(false); return false; }
}

loadJSON("site.json", {}).then(async site => {
  if (!site.music) return;
  audio.src = site.music;
  btn.hidden = false;
  if (userMuted) return;
  if (await tryPlay()) return;
  const kick = e => {
    if (e.target.closest && e.target.closest("#sound")) return; // the button handles itself
    if (!userMuted) tryPlay();
    removeEventListener("pointerdown", kick);
    removeEventListener("keydown", kick);
  };
  addEventListener("pointerdown", kick);
  addEventListener("keydown", kick);
});

btn.addEventListener("click", () => {
  if (audio.paused) {
    userMuted = false; localStorage.removeItem("muted"); tryPlay();
  } else {
    userMuted = true; localStorage.setItem("muted", "1"); audio.pause(); setUI(false);
  }
});
