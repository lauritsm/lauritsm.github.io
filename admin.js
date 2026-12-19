// small admin page. it writes straight to the github repo with your key,
// and github pages puts the change live about a minute later.

const OWNER = "lauritsm";
const REPO = "lauritsm.github.io";
const BRANCH = "main";
const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents/`;

const $ = id => document.getElementById(id);
let token = localStorage.getItem("gh_token") || "";

function headers() {
  return { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" };
}

async function getFile(path) {
  const r = await fetch(API + path + `?ref=${BRANCH}&t=${Date.now()}`, { headers: headers() });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`github said ${r.status} reading ${path}`);
  return r.json();
}

async function putFile(path, base64, message, sha) {
  const body = { message, content: base64, branch: BRANCH };
  if (sha) body.sha = sha;
  const r = await fetch(API + path, { method: "PUT", headers: headers(), body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`github said ${r.status} writing ${path}`);
  return r.json();
}

async function deleteFile(path, message) {
  const f = await getFile(path);
  if (!f) return;
  await fetch(API + path, { method: "DELETE", headers: headers(),
    body: JSON.stringify({ message, sha: f.sha, branch: BRANCH }) });
}

const toB64 = str => btoa(unescape(encodeURIComponent(str)));
const fromB64 = b64 => decodeURIComponent(escape(atob(b64.replace(/\n/g, ""))));

function blobToB64(blob) {
  return new Promise((ok, fail) => {
    const fr = new FileReader();
    fr.onload = () => ok(fr.result.split(",")[1]);
    fr.onerror = fail;
    fr.readAsDataURL(blob);
  });
}

// shrink covers to 800px jpgs so the site stays quick
async function shrinkCover(file) {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 800 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, "image/jpeg", 0.86));
}

// titles are written "Like this": capital first letter, the rest small
const sentenceCase = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

const slug = s => s.toLowerCase().normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "") || "project";

async function readProjects() {
  const f = await getFile("projects.json");
  return { sha: f.sha, list: JSON.parse(fromB64(f.content)) };
}

async function saveProjects(list, sha, message) {
  list.sort((a, b) => b.date.localeCompare(a.date));
  return putFile("projects.json", toB64(JSON.stringify(list, null, 2) + "\n"), message, sha);
}

async function renderList() {
  const { list } = await readProjects();
  const rows = $("rows"); rows.replaceChildren();
  for (const p of list) {
    const row = document.createElement("div"); row.className = "row";
    const img = document.createElement("img"); img.src = p.cover.startsWith("http") ? p.cover : "./" + p.cover;
    const t = document.createElement("span"); t.textContent = `${p.title} · ${p.date}`;
    const del = document.createElement("button"); del.textContent = "remove";
    del.addEventListener("click", async () => {
      if (!confirm(`remove "${p.title}" from the site?`)) return;
      del.disabled = true;
      const cur = await readProjects();
      const keep = cur.list.filter(x => !(x.title === p.title && x.date === p.date));
      await saveProjects(keep, cur.sha, `remove ${p.title}`);
      if (p.cover.startsWith("covers/")) await deleteFile(p.cover, `remove cover for ${p.title}`);
      renderList();
    });
    row.append(img, t, del); rows.append(row);
  }
}

async function renderMusic() {
  const f = await getFile("site.json");
  const site = f ? JSON.parse(fromB64(f.content)) : {};
  $("music-now").textContent = site.music ? `playing now: ${site.music.split("/").pop()}` : "no music yet.";
}

function showAdmin() {
  $("login").hidden = !!token;
  for (const id of ["add", "list", "music", "logout"]) $(id).hidden = !token;
  if (token) renderList().then(renderMusic).catch(e => { $("status").textContent = e.message + ". check the key."; });
}

$("save-token").addEventListener("click", () => {
  token = $("token").value.trim();
  if (!token) return;
  localStorage.setItem("gh_token", token);
  showAdmin();
});
$("logout").addEventListener("click", e => {
  e.preventDefault(); localStorage.removeItem("gh_token"); token = ""; showAdmin();
});

$("form").addEventListener("submit", async e => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const btn = e.target.querySelector("button");
  btn.disabled = true;
  const say = t => $("status").textContent = t;
  try {
    const p = {
      title: sentenceCase(fd.get("title").trim()),
      artist: fd.get("artist").trim(),
      group: fd.get("group"),
      date: fd.get("date"),
      role: fd.get("role").trim(),
      link: fd.get("link").trim(),
    };
    say("shrinking the cover…");
    const cover = await shrinkCover(fd.get("cover"));
    p.cover = `covers/${p.date}-${slug(p.title)}.jpg`;
    say("uploading the cover…");
    const existing = await getFile(p.cover);
    await putFile(p.cover, await blobToB64(cover), `cover for ${p.title}`, existing && existing.sha);
    say("adding it to the list…");
    const cur = await readProjects();
    cur.list.push(p);
    await saveProjects(cur.list, cur.sha, `add ${p.title}`);
    say(`done. "${p.title}" will be on the site in about a minute.`);
    e.target.reset();
    renderList();
  } catch (err) {
    say("that didn't work: " + err.message);
  } finally { btn.disabled = false; }
});

$("music-go").addEventListener("click", async () => {
  const file = $("music-file").files[0];
  const say = t => $("music-status").textContent = t;
  if (!file) return say("pick a file first.");
  const btn = $("music-go"); btn.disabled = true;
  try {
    const ext = (file.name.split(".").pop() || "mp3").toLowerCase();
    const path = `music/background.${ext}`;
    say("uploading… big files take a bit");
    const existing = await getFile(path);
    await putFile(path, await blobToB64(file), "new background music", existing && existing.sha);
    const sf = await getFile("site.json");
    const site = sf ? JSON.parse(fromB64(sf.content)) : {};
    site.music = `${path}?v=${Date.now()}`;
    await putFile("site.json", toB64(JSON.stringify(site, null, 2) + "\n"), "point to new background music", sf && sf.sha);
    say("done. it'll play on the site in about a minute.");
    renderMusic();
  } catch (err) {
    say("that didn't work: " + err.message);
  } finally { btn.disabled = false; }
});

showAdmin();
