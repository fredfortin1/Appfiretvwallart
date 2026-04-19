const $ = (id) => document.getElementById(id);
const gallery = $("gallery");
const playlistEl = $("playlist");
let images = [];
let selected = [];
let state = null;

const api = async (url, opts) => (await fetch(url, opts)).json();
const cmd = (body) => api("/api/command", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function loadImages() {
  const { images: imgs } = await api("/api/images");
  images = imgs;
  renderGallery();
}

function renderGallery() {
  gallery.innerHTML = "";
  for (const name of images) {
    const div = document.createElement("div");
    div.className = "thumb";
    if (selected.includes(name)) div.classList.add("selected");
    if (state?.current === name) div.classList.add("current");
    div.innerHTML = `
      <img src="/images/${encodeURIComponent(name)}" loading="lazy" />
      <div class="name">${name}</div>
      <div class="check">✓</div>
    `;
    div.querySelector("img").onclick = (e) => {
      e.stopPropagation();
      cmd({ type: "show", image: name });
    };
    div.querySelector(".check").onclick = (e) => {
      e.stopPropagation();
      toggleSelect(name);
    };
    gallery.appendChild(div);
  }
}

function toggleSelect(name) {
  const i = selected.indexOf(name);
  if (i >= 0) selected.splice(i, 1); else selected.push(name);
  renderGallery();
  renderPlaylist();
}

function renderPlaylist() {
  playlistEl.innerHTML = "";
  $("playlist-count").textContent = selected.length;
  selected.forEach((name, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<span class="idx">${i + 1}</span><span>${name}</span><button class="rm">✕</button>`;
    li.querySelector(".rm").onclick = () => toggleSelect(name);
    playlistEl.appendChild(li);
  });
}

function applyState(s) {
  state = s;
  $("mode-badge").textContent =
    s.sleeping ? "en veille"
    : s.mode === "slideshow" ? `diaporama · ${s.intervalSeconds}s`
    : s.mode === "single" ? "image unique"
    : "inactif";
  $("fit-mode").value = s.fitMode;
  $("transition").value = s.transition;
  $("transition-ms").value = s.transitionMs;
  $("shuffle").checked = s.shuffle;
  $("interval").value = String(s.intervalSeconds);
  renderGallery();
}

$("refresh").onclick = loadImages;
$("start-slideshow").onclick = () => {
  if (!selected.length) return alert("Coche au moins une image pour la playlist.");
  cmd({
    type: "slideshow_start",
    playlist: selected,
    intervalSeconds: +$("interval").value,
    shuffle: $("shuffle").checked,
  });
};
$("stop-slideshow").onclick = () => cmd({ type: "slideshow_stop" });
$("next").onclick = () => cmd({ type: "next" });
$("prev").onclick = () => cmd({ type: "prev" });
$("apply-display").onclick = () => cmd({
  type: "set_display",
  fitMode: $("fit-mode").value,
  transition: $("transition").value,
  transitionMs: +$("transition-ms").value,
});
$("sleep").onclick = () => cmd({ type: "sleep" });
$("wake").onclick = () => cmd({ type: "wake" });

const wsProto = location.protocol === "https:" ? "wss" : "ws";
const ws = new WebSocket(`${wsProto}://${location.host}/ui`);
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.type === "state") { applyState(msg.state); if (msg.tvs !== undefined) updateTvCount(msg.tvs); }
  if (msg.type === "tvs") updateTvCount(msg.count);
};
const updateTvCount = (n) => {
  const b = $("tv-count");
  b.textContent = `${n} TV${n > 1 ? "s" : ""} connectée${n > 1 ? "s" : ""}`;
  b.classList.toggle("live", n > 0);
};

loadImages();
api("/api/state").then(({ state, clients }) => { applyState(state); updateTvCount(clients); });
