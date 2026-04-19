import express from "express";
import { WebSocketServer } from "ws";
import { createServer } from "http";
import { readdirSync, statSync, existsSync, writeFileSync, readFileSync, mkdirSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import os from "os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 7878;
const IMAGES_DIR = path.join(__dirname, "images");
const STATE_FILE = path.join(__dirname, "state.json");
const IMG_EXT = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

if (!existsSync(IMAGES_DIR)) mkdirSync(IMAGES_DIR, { recursive: true });

let state = {
  mode: "idle",              // "idle" | "single" | "slideshow"
  current: null,             // image filename
  playlist: [],              // array of filenames
  playlistIndex: 0,
  intervalSeconds: 300,      // 5 min default
  shuffle: false,
  fitMode: "cover",          // "cover" | "fit"
  transition: "fade",        // "fade" | "cut"
  transitionMs: 1200,
  sleeping: false,
};

if (existsSync(STATE_FILE)) {
  try { state = { ...state, ...JSON.parse(readFileSync(STATE_FILE, "utf8")) }; } catch {}
}
const saveState = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

const listImages = () => {
  try {
    return readdirSync(IMAGES_DIR)
      .filter((f) => IMG_EXT.test(f) && statSync(path.join(IMAGES_DIR, f)).isFile())
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  } catch { return []; }
};

const getLocalIPs = () => {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" && !a.internal) out.push({ name, address: a.address });
    }
  }
  return out;
};

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use("/static", express.static(path.join(__dirname, "public")));
app.use("/images", express.static(IMAGES_DIR, { maxAge: "1h" }));

app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.get("/api/images", (_req, res) => {
  res.json({ images: listImages() });
});

app.get("/api/state", (_req, res) => {
  res.json({ state, clients: tvClients.size, server: getLocalIPs() });
});

app.post("/api/command", (req, res) => {
  const cmd = req.body;
  applyCommand(cmd);
  res.json({ ok: true, state });
});

const http = createServer(app);
const wss = new WebSocketServer({ server: http, path: "/tv" });
const tvClients = new Set();
const uiClients = new Set();
const wssUi = new WebSocketServer({ server: http, path: "/ui" });

const broadcastToTVs = (msg) => {
  const payload = JSON.stringify(msg);
  for (const c of tvClients) { try { c.send(payload); } catch {} }
};
const broadcastToUi = (msg) => {
  const payload = JSON.stringify(msg);
  for (const c of uiClients) { try { c.send(payload); } catch {} }
};

wss.on("connection", (ws, req) => {
  tvClients.add(ws);
  console.log(`[TV] connected from ${req.socket.remoteAddress} (${tvClients.size} total)`);
  ws.send(JSON.stringify({ type: "state", state: renderState() }));
  broadcastToUi({ type: "tvs", count: tvClients.size });

  ws.on("message", (buf) => {
    try {
      const msg = JSON.parse(buf.toString());
      if (msg.type === "heartbeat") ws.send(JSON.stringify({ type: "pong" }));
    } catch {}
  });
  ws.on("close", () => {
    tvClients.delete(ws);
    console.log(`[TV] disconnected (${tvClients.size} remaining)`);
    broadcastToUi({ type: "tvs", count: tvClients.size });
  });
});

wssUi.on("connection", (ws) => {
  uiClients.add(ws);
  ws.send(JSON.stringify({ type: "state", state, tvs: tvClients.size }));
  ws.on("close", () => uiClients.delete(ws));
});

let slideshowTimer = null;
const stopSlideshow = () => { if (slideshowTimer) { clearTimeout(slideshowTimer); slideshowTimer = null; } };

const advanceSlideshow = () => {
  if (state.mode !== "slideshow" || state.playlist.length === 0) return;
  if (state.shuffle) {
    state.playlistIndex = Math.floor(Math.random() * state.playlist.length);
  } else {
    state.playlistIndex = (state.playlistIndex + 1) % state.playlist.length;
  }
  state.current = state.playlist[state.playlistIndex];
  pushShow();
  scheduleNext();
};

const scheduleNext = () => {
  stopSlideshow();
  if (state.mode !== "slideshow") return;
  const ms = Math.max(5, state.intervalSeconds) * 1000;
  slideshowTimer = setTimeout(advanceSlideshow, ms);
};

const pushShow = () => {
  broadcastToTVs({
    type: "show",
    image: state.current,
    fitMode: state.fitMode,
    transition: state.transition,
    transitionMs: state.transitionMs,
  });
  broadcastToUi({ type: "state", state, tvs: tvClients.size });
  saveState();
};

const renderState = () => ({ ...state });

const applyCommand = (cmd) => {
  switch (cmd.type) {
    case "show": {
      state.mode = "single";
      state.current = cmd.image;
      stopSlideshow();
      state.sleeping = false;
      pushShow();
      break;
    }
    case "slideshow_start": {
      state.mode = "slideshow";
      state.playlist = Array.isArray(cmd.playlist) ? cmd.playlist.filter(Boolean) : [];
      state.playlistIndex = 0;
      if (cmd.intervalSeconds) state.intervalSeconds = Math.max(5, +cmd.intervalSeconds);
      if (typeof cmd.shuffle === "boolean") state.shuffle = cmd.shuffle;
      state.sleeping = false;
      if (state.playlist.length) {
        state.current = state.shuffle
          ? state.playlist[Math.floor(Math.random() * state.playlist.length)]
          : state.playlist[0];
        pushShow();
        scheduleNext();
      }
      break;
    }
    case "slideshow_stop": {
      state.mode = state.current ? "single" : "idle";
      stopSlideshow();
      broadcastToUi({ type: "state", state, tvs: tvClients.size });
      saveState();
      break;
    }
    case "next": { advanceSlideshow(); break; }
    case "prev": {
      if (state.playlist.length) {
        state.playlistIndex = (state.playlistIndex - 1 + state.playlist.length) % state.playlist.length;
        state.current = state.playlist[state.playlistIndex];
        pushShow();
        scheduleNext();
      }
      break;
    }
    case "set_display": {
      if (cmd.fitMode === "cover" || cmd.fitMode === "fit") state.fitMode = cmd.fitMode;
      if (cmd.transition === "fade" || cmd.transition === "cut") state.transition = cmd.transition;
      if (cmd.transitionMs) state.transitionMs = Math.max(0, Math.min(10000, +cmd.transitionMs));
      if (state.current) pushShow();
      else { broadcastToUi({ type: "state", state, tvs: tvClients.size }); saveState(); }
      break;
    }
    case "sleep": {
      state.sleeping = true;
      stopSlideshow();
      broadcastToTVs({ type: "sleep" });
      broadcastToUi({ type: "state", state, tvs: tvClients.size });
      saveState();
      break;
    }
    case "wake": {
      state.sleeping = false;
      if (state.current) pushShow();
      if (state.mode === "slideshow") scheduleNext();
      broadcastToUi({ type: "state", state, tvs: tvClients.size });
      saveState();
      break;
    }
  }
};

http.listen(PORT, () => {
  console.log(`\nFire TV Wall Art — serveur démarré`);
  console.log(`Interface :   http://localhost:${PORT}`);
  const ips = getLocalIPs();
  if (ips.length) {
    console.log(`Sur la Fire TV, configurer le serveur avec :`);
    for (const { name, address } of ips) console.log(`  ${address}:${PORT}  (${name})`);
  }
  console.log(`Dossier images : ${IMAGES_DIR}\n`);
});
