const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCqzoQQ1-xJyB9b9TgIAG6h_QNSpZE2DDg",
  authDomain: "share-it-f7896.firebaseapp.com",
  databaseURL: "https://share-it-f7896-default-rtdb.firebaseio.com",
  projectId: "share-it-f7896",
  storageBucket: "share-it-f7896.firebasestorage.app",
  messagingSenderId: "403523823894",
  appId: "1:403523823894:web:a8e0e0018d15b5c03d4837",
  measurementId: "G-4MKK4NMRNE"
};

const AVATARS = ["🌙", "🌸", "🦋", "🐻", "🌊", "🍓", "✨", "🐝"];
const THEMES = [
  { id: "sunset", name: "Sunset Loft", swatch: "linear-gradient(140deg,#4b2b78,#c7587d 55%,#ffb583)" },
  { id: "starlight", name: "Starlight Room", swatch: "linear-gradient(140deg,#0b1030,#2c3576,#6a5aa8)" },
  { id: "garden", name: "Secret Garden", swatch: "linear-gradient(140deg,#20465e,#5d9e87,#d5e6a8)" },
  { id: "neon", name: "Neon Hideaway", swatch: "linear-gradient(140deg,#180b3a,#5b1c75,#ff5fa2)" }
];
const PAPERS = ["#fff1dc", "#f7dced", "#dfeaff", "#e5f4df", "#fff4c9"];
const PROMPTS = [
  "Today I loved you when ",
  "A little thing I want to remember: ",
  "If I could bottle this moment, ",
  "I keep thinking about ",
  "You made me smile today when "
];
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const $ = (selector) => document.querySelector(selector);
const modalRoot = $("#modalRoot");
const toastRoot = $("#toastRoot");
const notesLayer = $("#notesLayer");

let mode = "local";
let fb = null;
let identity = loadIdentity();
let pendingInvite = null;
let currentRoom = null;
let currentRoomId = null;
let roomsUnsub = null;
let roomUnsub = null;
let newNoteId = null;
let soundOn = localStorage.getItem("amorium.sound") === "on";

const THREE_THEMES = {
  sunset: { wall: 0x40203c, floor: 0x39203a, accent: 0xffae9c, glow: 0xffc39a, sky: ["#4b2b78", "#c7587d", "#ffb583"], night: false },
  starlight: { wall: 0x181d43, floor: 0x1b2046, accent: 0xaab8ff, glow: 0x9faeff, sky: ["#080d2c", "#2c3576", "#6a5aa8"], night: true },
  garden: { wall: 0x1c3d34, floor: 0x244337, accent: 0xa5e4bd, glow: 0xd6e9a8, sky: ["#20465e", "#5d9e87", "#d5e6a8"], night: false },
  neon: { wall: 0x27163c, floor: 0x241536, accent: 0xff8ae2, glow: 0xff77c4, sky: ["#180b3a", "#5b1c75", "#ff5fa2"], night: true }
};
const DRAW_COLORS = ["#3c2733", "#e36b7b", "#f4a261", "#e9c46a", "#6fbf9b", "#6fa8dc", "#a98bd8", "#ffffff"];
const DRAW_SIZES = [2, 5, 12];
const FRAME_SLOTS = [
  { p: [-3.3, 1.65, -4.62], ry: 0 }, { p: [-2.1, 1.65, -4.62], ry: 0 },
  { p: [2.1, 1.65, -4.62], ry: 0 }, { p: [3.3, 1.65, -4.62], ry: 0 },
  { p: [-4.62, 1.55, -2.9], ry: Math.PI / 2 }, { p: [-4.62, 1.55, -1.1], ry: Math.PI / 2 },
  { p: [-4.62, 1.55, 0.7], ry: Math.PI / 2 }, { p: [-4.62, 1.55, 2.5], ry: Math.PI / 2 },
  { p: [4.62, 1.55, -2.9], ry: -Math.PI / 2 }, { p: [4.62, 1.55, -1.1], ry: -Math.PI / 2 },
  { p: [4.62, 1.55, 0.7], ry: -Math.PI / 2 }, { p: [4.62, 1.55, 2.5], ry: -Math.PI / 2 },
  { p: [-3.3, 2.9, -4.62], ry: 0 }, { p: [3.3, 2.9, -4.62], ry: 0 },
  { p: [-4.62, 2.85, -2.0], ry: Math.PI / 2 }, { p: [4.62, 2.85, -2.0], ry: -Math.PI / 2 }
];

let THREE = null;
let threeReady = false;
let renderer = null;
let scene3d = null;
let camera = null;
let clock = null;
let roomGroup = null;
let framesGroup = null;
let heartSprites = [];
let builtKey = "";
let yaw = 0;
let pitch = 0;
let lookDrag = null;
const keysDown = new Set();
const stick = { x: 0, y: 0, pointerId: null };
let walkPhase = 0;

const localKey = "amorium.data.v1";
let localDB = {};
try { localDB = JSON.parse(localStorage.getItem(localKey) || "{}") || {}; } catch (_) { localDB = {}; }
const localWatchers = [];

function persistLocal() {
  try { localStorage.setItem(localKey, JSON.stringify(localDB)); } catch (_) {}
}

function localGet(path) {
  const parts = path.split("/").filter(Boolean);
  let cursor = localDB;
  for (const part of parts) {
    if (cursor === null || cursor === undefined || typeof cursor !== "object") return null;
    cursor = cursor[part];
  }
  return cursor === undefined ? null : cursor;
}

function localApply(path, value) {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return;
  let cursor = localDB;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (!cursor[part] || typeof cursor[part] !== "object") cursor[part] = {};
    cursor = cursor[part];
  }
  const last = parts[parts.length - 1];
  if (value === null) delete cursor[last];
  else cursor[last] = value;
}

function localUpdate(path, patch) {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return;
  let cursor = localDB;
  for (const part of parts) {
    if (!cursor[part] || typeof cursor[part] !== "object") cursor[part] = {};
    cursor = cursor[part];
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete cursor[key];
    else cursor[key] = value;
  }
}

function checkLocalWatchers() {
  for (const watcher of localWatchers) {
    const value = localGet(watcher.path);
    const serialized = JSON.stringify(value) || "null";
    if (serialized !== watcher.last) {
      watcher.last = serialized;
      watcher.cb(value);
    }
  }
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("connection timeout")), ms))
  ]);
}

async function initStore() {
  try {
    const [appMod, dbMod] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js")
    ]);
    const app = appMod.initializeApp(FIREBASE_CONFIG);
    const db = dbMod.getDatabase(app);
    await withTimeout(dbMod.get(dbMod.ref(db, "/")), 7000);
    fb = { dbMod, db };
    mode = "firebase";
  } catch (error) {
    console.warn("Amorium: Firebase unavailable, using local storage.", error);
    mode = "local";
  }
  updateStatusPill();
}

async function initThree() {
  try {
    THREE = await import("./three.module.js");
    setupThreeRenderer();
    threeReady = true;
  } catch (error) {
    console.warn("Amorium: 3D engine unavailable, showing flat wall view.", error);
    threeReady = false;
  }
}

async function read(path) {
  if (mode === "firebase") {
    try { return (await fb.dbMod.get(fb.dbMod.ref(fb.db, path))).val(); }
    catch (error) { console.warn("read failed", path, error); return null; }
  }
  return localGet(path);
}

async function write(path, value) {
  if (mode === "firebase") return fb.dbMod.set(fb.dbMod.ref(fb.db, path), value);
  localApply(path, value);
  persistLocal();
  checkLocalWatchers();
}

async function update(path, patch) {
  if (mode === "firebase") return fb.dbMod.update(fb.dbMod.ref(fb.db, path), patch);
  localUpdate(path, patch);
  persistLocal();
  checkLocalWatchers();
}

function watch(path, cb) {
  if (mode === "firebase") {
    const reference = fb.dbMod.ref(fb.db, path);
    const unsubscribe = fb.dbMod.onValue(reference, (snapshot) => cb(snapshot.val()));
    return unsubscribe;
  }
  const watcher = { path, cb, last: JSON.stringify(localGet(path)) || "null" };
  localWatchers.push(watcher);
  cb(localGet(path));
  return () => {
    const index = localWatchers.indexOf(watcher);
    if (index > -1) localWatchers.splice(index, 1);
  };
}

window.addEventListener("storage", (event) => {
  if (event.key !== localKey) return;
  try { localDB = JSON.parse(event.newValue || "{}") || {}; } catch (_) { return; }
  checkLocalWatchers();
});

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

const randomId = (prefix) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function dateLabel(timestamp) {
  const date = new Date(timestamp);
  const today = new Date();
  const isToday = date.toDateString() === today.toDateString();
  return isToday
    ? `today at ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function daysSince(timestamp) {
  return Math.max(1, Math.floor((Date.now() - timestamp) / 86400000));
}

function countdown(timestamp) {
  const ms = timestamp - Date.now();
  if (ms <= 0) return "any moment now";
  const days = Math.floor(ms / 86400000);
  if (days > 0) return `in ${days} day${days === 1 ? "" : "s"}`;
  const hours = Math.max(1, Math.ceil(ms / 3600000));
  return `in ${hours} hour${hours === 1 ? "" : "s"}`;
}

function hashNumber(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return hash;
}

function themeById(id) { return THEMES.find((theme) => theme.id === id) || THEMES[0]; }

function loadIdentity() {
  try {
    const stored = JSON.parse(localStorage.getItem("amorium.identity") || "null");
    if (stored && stored.id && stored.name) return stored;
  } catch (_) {}
  return null;
}

function saveIdentity(next) {
  identity = next;
  localStorage.setItem("amorium.identity", JSON.stringify(next));
}

function showScreen(id) {
  document.querySelectorAll(".screen").forEach((screen) => screen.classList.toggle("is-active", screen.id === id));
  window.scrollTo({ top: 0, behavior: "instant" });
}

function updateStatusPill() {
  const pill = $("#statusBtn");
  pill.classList.toggle("is-online", mode === "firebase");
  pill.classList.toggle("is-local", mode === "local");
  $("#statusText").textContent = mode === "firebase" ? "Synced" : "On this device";
}

function updateIdentityChip() {
  if (!identity) return;
  $("#identityAvatar").textContent = identity.avatar;
  $("#identityName").textContent = identity.name;
}

function toast(message) {
  const element = document.createElement("div");
  element.className = "toast";
  element.textContent = message;
  toastRoot.appendChild(element);
  setTimeout(() => element.remove(), 2600);
}

function chime() {
  if (!soundOn) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + index * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + index * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + index * 0.11 + 0.5);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(ctx.currentTime + index * 0.11);
      oscillator.stop(ctx.currentTime + index * 0.11 + 0.55);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch (_) {}
}

function confetti() {
  const colors = ["#ff91a8", "#c99bff", "#ffd6a5", "#9ce0b5", "#ffffff"];
  for (let i = 0; i < 34; i++) {
    const piece = document.createElement("span");
    piece.className = "confetti-piece";
    piece.style.left = `${10 + Math.random() * 80}%`;
    piece.style.top = `${-10 - Math.random() * 25}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.45}s`;
    piece.style.transform = `rotate(${Math.random() * 180}deg)`;
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 2200);
  }
}

let closeActiveModal = null;

function openModal(html, setup) {
  if (closeActiveModal) closeActiveModal();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => {
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
    document.body.style.overflow = "";
    if (closeActiveModal === close) closeActiveModal = null;
  };
  const onKey = (event) => { if (event.key === "Escape") close(); };
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop || event.target.closest("[data-close]")) close();
  });
  document.addEventListener("keydown", onKey);
  document.body.style.overflow = "hidden";
  modalRoot.appendChild(backdrop);
  closeActiveModal = close;
  const dialog = backdrop.querySelector(".modal");
  if (setup) setup(dialog, close);
  return close;
}

function modalHead(title, subtitle) {
  return `<div class="modal-head"><div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ""}</div><button class="modal-close" data-close type="button" aria-label="Close">×</button></div>`;
}

function avatarPicker(selected) {
  return AVATARS.map((avatar) => `<button type="button" class="avatar-choice${avatar === selected ? " is-selected" : ""}" data-avatar="${avatar}" role="radio" aria-checked="${avatar === selected}">${avatar}</button>`).join("");
}

function bindAvatarPicker(container, getSelected, setSelected) {
  container.addEventListener("click", (event) => {
    const button = event.target.closest("[data-avatar]");
    if (!button) return;
    container.querySelectorAll(".avatar-choice").forEach((choice) => {
      const active = choice === button;
      choice.classList.toggle("is-selected", active);
      choice.setAttribute("aria-checked", String(active));
    });
    setSelected(button.dataset.avatar);
  });
  void getSelected;
}

function generateCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

function makeRoomLink(room) {
  const base = `${location.origin}${location.pathname}?room=${room.code}`;
  if (mode !== "local") return base;
  const seed = {
    id: room.id, code: room.code, name: room.name, theme: room.theme,
    createdBy: room.createdBy, createdAt: room.createdAt
  };
  return `${base}#seed=${encodeURIComponent(btoa(encodeURIComponent(JSON.stringify(seed))))}`;
}

async function importSeedIfPresent() {
  if (!location.hash.includes("seed=")) return;
  try {
    const raw = location.hash.split("seed=")[1].split("&")[0];
    const seed = JSON.parse(decodeURIComponent(atob(decodeURIComponent(raw))));
    if (!seed || !seed.id || !seed.code) return;
    const existing = await read(`rooms/${seed.id}`);
    if (!existing) {
      await write(`rooms/${seed.id}`, { ...seed, members: {}, notes: {} });
      await write(`codes/${seed.code}`, seed.id);
    }
  } catch (_) {}
}

async function enterWithInvite(code) {
  const normalized = String(code || "").toUpperCase().trim();
  if (!identity || !normalized) return false;
  const roomId = await read(`codes/${normalized}`);
  if (!roomId) return false;
  const room = await read(`rooms/${roomId}`);
  if (!room) return false;
  if (!room.members?.[identity.id]) {
    await update(`rooms/${roomId}/members/${identity.id}`, {
      name: identity.name, avatar: identity.avatar, joinedAt: Date.now()
    });
    await update(`users/${identity.id}/rooms/${roomId}`, true);
  }
  openRoom(roomId);
  return true;
}

function renderRoomList(rooms) {
  const list = $("#roomList");
  const mine = Object.values(rooms || {}).filter((room) => room && room.members?.[identity?.id]);
  mine.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  $("#roomCount").textContent = String(mine.length);
  if (!mine.length) {
    list.innerHTML = `<div class="empty-state"><span class="empty-icon">🕯️</span><h3>No rooms yet</h3><p>Make a little room and invite the person you want to write to.</p><button class="btn btn-primary" type="button" data-empty-create>Create your first room</button></div>`;
    return;
  }
  list.innerHTML = mine.map((room) => {
    const theme = themeById(room.theme);
    const notes = Object.values(room.notes || {});
    const members = Object.values(room.members || {});
    return `<article class="room-card" data-room="${esc(room.id)}" tabindex="0" role="button" aria-label="Enter ${esc(room.name)}">
      <div class="room-preview" style="--pv:${theme.swatch};--sky:${theme.swatch}"><div class="p-window"></div><div class="p-note one"></div><div class="p-note two"></div><div class="p-floor"></div></div>
      <div class="room-card-body">
        <h3>${esc(room.name)}</h3>
        <div class="room-card-meta"><div class="room-card-avatars">${members.slice(0, 4).map((member) => `<span title="${esc(member.name)}">${esc(member.avatar)}</span>`).join("")}</div><span>${members.length} ${members.length === 1 ? "person" : "people"} · ${notes.length} ${notes.length === 1 ? "letter" : "letters"}</span></div>
        <div class="room-card-foot"><span class="code">${esc(room.code || "------")}</span><button class="btn btn-ghost btn-small" type="button" data-enter="${esc(room.id)}">Enter ✦</button></div>
      </div>
    </article>`;
  }).join("");
}

async function showHome() {
  showScreen("home");
  updateIdentityChip();
  updateStatusPill();
  if (roomUnsub) { roomUnsub(); roomUnsub = null; }
  if (roomsUnsub) roomsUnsub();
  roomsUnsub = watch("rooms", renderRoomList);
}

function openCreateModal() {
  let selectedTheme = THEMES[0].id;
  openModal(`${modalHead("Make a love room", "Give it a name and pick how it feels inside.")}
    <label class="field-label" for="roomNameInput">Room name</label>
    <div class="input-wrap"><input id="roomNameInput" maxlength="32" placeholder="e.g. Our little universe" autocomplete="off"></div>
    <p class="field-label">Pick the feeling</p>
    <div class="theme-grid">${THEMES.map((theme) => `<button type="button" class="theme-choice${theme.id === selectedTheme ? " is-selected" : ""}" data-theme-choice="${theme.id}"><span class="theme-swatch" style="--swatch:${theme.swatch}"></span><strong>${esc(theme.name)}</strong></button>`).join("")}</div>
    <div class="compose-actions"><button class="btn btn-ghost" data-close type="button">Cancel</button><button class="btn btn-primary" id="createSubmit" type="button">Build our room ✦</button></div>`,
  (dialog, close) => {
    dialog.querySelector(".theme-grid").addEventListener("click", (event) => {
      const button = event.target.closest("[data-theme-choice]");
      if (!button) return;
      selectedTheme = button.dataset.themeChoice;
      dialog.querySelectorAll(".theme-choice").forEach((choice) => choice.classList.toggle("is-selected", choice === button));
    });
    dialog.querySelector("#createSubmit").addEventListener("click", async () => {
      const name = dialog.querySelector("#roomNameInput").value.trim().slice(0, 32) || "Our little universe";
      let code = generateCode();
      let attempt = 0;
      while (await read(`codes/${code}`) && attempt++ < 5) code = generateCode();
      const id = randomId("room");
      const room = {
        id, code, name, theme: selectedTheme, createdBy: identity.id, createdAt: Date.now(),
        members: { [identity.id]: { name: identity.name, avatar: identity.avatar, joinedAt: Date.now() } },
        notes: {}
      };
      await write(`rooms/${id}`, room);
      await write(`codes/${code}`, id);
      await update(`users/${identity.id}/rooms/${id}`, true);
      close();
      confetti();
      chime();
      toast("Your room is ready ✦");
      openRoom(id, true);
    });
  });
}

function openJoinModal() {
  openModal(`${modalHead("Join a love room", "Type the code your favorite person shared with you.")}
    <label class="field-label" for="joinCodeInput">Room code</label>
    <div class="input-wrap"><input id="joinCodeInput" maxlength="6" placeholder="ABC123" autocomplete="off" spellcheck="false" style="text-transform:uppercase;letter-spacing:.24em;font-weight:700;text-align:center"></div>
    <p class="hint" id="joinHint"></p>
    <div class="compose-actions"><button class="btn btn-ghost" data-close type="button">Cancel</button><button class="btn btn-primary" id="joinSubmit" type="button">Come inside ✦</button></div>`,
  (dialog, close) => {
    const input = dialog.querySelector("#joinCodeInput");
    const hint = dialog.querySelector("#joinHint");
    const submit = async () => {
      const code = input.value.toUpperCase().trim();
      if (code.length < 4) { hint.textContent = "That code looks too short."; hint.classList.add("error"); return; }
      hint.textContent = "Looking for the room…";
      hint.classList.remove("error");
      const joined = await enterWithInvite(code);
      if (!joined) { hint.textContent = "No room with that code yet. Double-check it with your person."; hint.classList.add("error"); return; }
      close();
      toast("You're in. Welcome home ♡");
    };
    dialog.querySelector("#joinSubmit").addEventListener("click", submit);
    input.addEventListener("keydown", (event) => { if (event.key === "Enter") submit(); });
    input.focus();
  });
}

function openInviteModal(room) {
  const link = makeRoomLink(room);
  openModal(`${modalHead("Invite your person", "Send this code or link and they can step inside.")}
    <p class="eyebrow">Room code</p>
    <div class="code-display">${esc(room.code)}</div>
    <div class="share-row"><button class="btn btn-primary" id="copyLinkBtn" type="button">⧉ Copy invite link</button><button class="btn btn-ghost" id="nativeShareBtn" type="button">↗ Share</button></div>
    <p class="invite-tip">${mode === "local"
      ? "Your letters are stored in this browser. Your person can open this room layout with the link; live sync starts when the Firebase database is reactivated."
      : "Anyone with this link can enter the room, so keep it between the two of you."}</p>`,
  (dialog) => {
    const copy = async () => {
      try { await navigator.clipboard.writeText(link); toast("Invite link copied ♡"); }
      catch (_) { toast("Copy this link: " + link); }
    };
    dialog.querySelector("#copyLinkBtn").addEventListener("click", copy);
    dialog.querySelector("#nativeShareBtn").addEventListener("click", async () => {
      if (navigator.share) {
        try { await navigator.share({ title: "Come into our love room", text: "I made us a little room for letters.", url: link }); }
        catch (_) {}
      } else copy();
    });
  });
}

function makeTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeBox(width, height, depth, color, options = {}) {
  return new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color, roughness: 0.82, ...options })
  );
}

function floorTexture() {
  return makeTexture(512, 512, (ctx, width, height) => {
    ctx.fillStyle = "#3a2434";
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 12; i++) {
      const y = i * (height / 12);
      ctx.fillStyle = i % 2 ? "rgba(255,220,200,.045)" : "rgba(0,0,0,.08)";
      ctx.fillRect(0, y, width, height / 12 - 2);
      ctx.strokeStyle = "rgba(0,0,0,.22)";
      ctx.beginPath();
      ctx.moveTo(0, y + height / 12 - 1);
      ctx.lineTo(width, y + height / 12 - 1);
      ctx.stroke();
      const offset = i % 2 ? 0 : 120;
      for (let x = offset; x < width; x += 240) {
        ctx.strokeStyle = "rgba(0,0,0,.18)";
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + height / 12 - 2);
        ctx.stroke();
      }
    }
  });
}

function rugTexture() {
  return makeTexture(512, 384, (ctx, width, height) => {
    const gradient = ctx.createRadialGradient(width / 2, height / 2, 20, width / 2, height / 2, width / 2);
    gradient.addColorStop(0, "rgba(255,175,160,.55)");
    gradient.addColorStop(0.55, "rgba(201,155,255,.28)");
    gradient.addColorStop(1, "rgba(201,155,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "rgba(255,255,255,.18)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(width / 2, height / 2, width / 2 - 24, height / 2 - 24, 0, 0, Math.PI * 2);
    ctx.stroke();
  });
}

function skyTexture(theme) {
  return makeTexture(512, 320, (ctx, width, height) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, theme.sky[0]);
    gradient.addColorStop(0.6, theme.sky[1]);
    gradient.addColorStop(1, theme.sky[2]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    if (theme.night) {
      for (let i = 0; i < 70; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.3 + Math.random() * 0.7})`;
        const size = Math.random() * 2 + 0.6;
        ctx.beginPath();
        ctx.arc(Math.random() * width, Math.random() * height * 0.7, size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = theme.night ? "#fff6d8" : "#fff1b8";
    ctx.shadowColor = theme.night ? "#fff6d8" : "#ffb56e";
    ctx.shadowBlur = 40;
    ctx.beginPath();
    ctx.arc(width * 0.74, height * 0.34, theme.night ? 26 : 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  });
}

function letterTexture(note, locked) {
  return makeTexture(512, 380, (ctx, width, height) => {
    ctx.fillStyle = note.paper || PAPERS[0];
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "rgba(120,70,85,.12)";
    ctx.fillRect(0, 0, width, 8);
    ctx.font = "bold 24px sans-serif";
    ctx.fillStyle = "rgba(95,55,70,.8)";
    ctx.fillText(String(note.authorName || "someone"), 26, 46);
    ctx.font = "18px sans-serif";
    ctx.fillStyle = "rgba(95,55,70,.45)";
    ctx.fillText(dateLabel(note.createdAt || Date.now()), 26, 70);
    if (locked) {
      ctx.font = "60px serif";
      ctx.textAlign = "center";
      ctx.fillText("🔒", width / 2, height / 2 - 10);
      ctx.font = "bold 25px sans-serif";
      ctx.fillText("Sealed with love", width / 2, height / 2 + 35);
      ctx.font = "19px sans-serif";
      ctx.fillText(countdown(note.revealAt), width / 2, height / 2 + 68);
      ctx.textAlign = "left";
      return;
    }
    ctx.font = "31px Caveat, cursive";
    ctx.fillStyle = "#4a303e";
    const words = String(note.text || "").split(/\s+/);
    const lines = [];
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > width - 52 && line) { lines.push(line); line = word; }
      else line = test;
      if (lines.length >= 8) break;
    }
    if (line && lines.length < 8) lines.push(line);
    lines.forEach((text, index) => ctx.fillText(text, 26, 116 + index * 32));
    ctx.font = "26px Caveat, cursive";
    ctx.fillStyle = "rgba(95,55,70,.75)";
    ctx.textAlign = "right";
    ctx.fillText(`— ${note.authorName || "someone"}`, width - 26, height - 24);
    ctx.textAlign = "left";
  });
}

function heartTexture() {
  return makeTexture(96, 96, (ctx, width) => {
    ctx.fillStyle = "#ff91a8";
    ctx.shadowColor = "#ff91a8";
    ctx.shadowBlur = 18;
    ctx.font = "64px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("♥", width / 2, width / 2);
  });
}

function disposeObject(object) {
  object.traverse((child) => {
    child.geometry?.dispose?.();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material) => {
      material?.map?.dispose?.();
      material?.dispose?.();
    });
  });
}

function resetView() {
  if (!camera) return;
  const portrait = camera.aspect < 1.1;
  camera.position.set(0, portrait ? 1.72 : 1.62, portrait ? 3.25 : 2.9);
  yaw = 0;
  pitch = portrait ? 0.03 : -0.02;
  camera.rotation.set(pitch, yaw, 0, "YXZ");
  stick.x = 0;
  stick.y = 0;
  $("#joystickKnob").style.transform = "translate(0px,0px)";
}

function resizeThree() {
  if (!renderer || !camera) return;
  const element = $("#scene");
  const width = element.clientWidth;
  const height = element.clientHeight;
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.fov = camera.aspect < 1.1 ? 88 : camera.aspect < 1.4 ? 80 : 72;
  camera.updateProjectionMatrix();
}

function setupThreeRenderer() {
  const canvas = $("#roomCanvas");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene3d = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(72, 1, 0.05, 80);
  camera.rotation.order = "YXZ";
  clock = new THREE.Clock();
  scene3d.add(new THREE.AmbientLight(0xffffff, 0.85));
  scene3d.add(new THREE.HemisphereLight(0xffd9c6, 0x2a1830, 0.75));
  resetView();
  resizeThree();
  window.addEventListener("resize", resizeThree);
  setupFirstPersonControls();
  requestAnimationFrame(animateThree);
}

function updateWalk(delta) {
  if (!camera || modalRoot.childElementCount) { keysDown.clear(); return; }
  let forward = 0;
  let strafe = 0;
  if (keysDown.has("w") || keysDown.has("arrowup")) forward += 1;
  if (keysDown.has("s") || keysDown.has("arrowdown")) forward -= 1;
  if (keysDown.has("a") || keysDown.has("arrowleft")) strafe -= 1;
  if (keysDown.has("d") || keysDown.has("arrowright")) strafe += 1;
  forward -= stick.y;
  strafe += stick.x;
  const length = Math.hypot(forward, strafe);
  if (length > 1) { forward /= length; strafe /= length; }
  if (Math.abs(forward) + Math.abs(strafe) > 0.02) {
    const speed = 2.7 * delta;
    camera.position.x += (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * speed;
    camera.position.z += (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * speed;
    camera.position.x = Math.max(-4.05, Math.min(4.05, camera.position.x));
    camera.position.z = Math.max(-4.05, Math.min(4.05, camera.position.z));
    walkPhase += delta * 9;
    camera.position.y = 1.62 + Math.sin(walkPhase) * 0.025;
  } else {
    camera.position.y += (1.62 - camera.position.y) * 0.1;
  }
}

function animateThree() {
  requestAnimationFrame(animateThree);
  if (!threeReady || !$("#room").classList.contains("is-active")) return;
  const delta = Math.min(clock.getDelta(), 0.05);
  updateWalk(delta);
  heartSprites.forEach((sprite) => {
    sprite.position.y += sprite.userData.speed * delta;
    sprite.position.x += Math.sin(Date.now() * 0.001 + sprite.userData.seed) * 0.004;
    if (sprite.position.y > 3.5) {
      sprite.position.y = 0.15;
      sprite.position.x = (Math.random() - 0.5) * 8;
      sprite.position.z = (Math.random() - 0.5) * 8;
    }
  });
  renderer.render(scene3d, camera);
}

function buildRoomScene(room) {
  const key = `${room.id}:${room.theme}`;
  if (builtKey === key || !threeReady) return;
  builtKey = key;
  if (roomGroup) { scene3d.remove(roomGroup); disposeObject(roomGroup); }
  roomGroup = new THREE.Group();
  scene3d.add(roomGroup);
  const theme = THREE_THEMES[room.theme] || THREE_THEMES.sunset;
  scene3d.background = new THREE.Color(theme.wall).multiplyScalar(0.42);
  scene3d.fog = new THREE.Fog(theme.wall, 13, 30);

  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(9.4, 3.8, 9.4),
    new THREE.MeshStandardMaterial({ color: theme.wall, side: THREE.BackSide, roughness: 0.95 })
  );
  shell.position.y = 1.9;
  roomGroup.add(shell);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(9.3, 9.3),
    new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.95 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.02;
  roomGroup.add(floor);

  for (let i = -3; i <= 3; i++) {
    const beam = makeBox(9.2, 0.09, 0.09, theme.wall, { emissive: theme.accent, emissiveIntensity: 0.12 });
    beam.position.set(0, 3.66, i * 1.3);
    roomGroup.add(beam);
  }

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 3.4),
    new THREE.MeshBasicMaterial({ map: rugTexture(), transparent: true, depthWrite: false })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.04, 0.5);
  roomGroup.add(rug);

  const windowPane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 1.65),
    new THREE.MeshBasicMaterial({ map: skyTexture(theme) })
  );
  windowPane.position.set(0, 2.15, -4.67);
  roomGroup.add(windowPane);
  const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x1d1222, roughness: 0.7 });
  [[0, 2.15 + 0.88, -4.64, 2.95, 0.12, 0.12], [0, 2.15 - 0.88, -4.64, 2.95, 0.12, 0.12], [-1.41, 2.15, -4.64, 0.12, 1.8, 0.12], [1.41, 2.15, -4.64, 0.12, 1.8, 0.12], [0, 2.15, -4.63, 0.09, 1.7, 0.1]].forEach(([x, y, z, w, h, d]) => {
    const piece = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMaterial);
    piece.position.set(x, y, z);
    roomGroup.add(piece);
  });
  [-1.72, 1.72].forEach((x) => {
    const curtain = makeBox(0.42, 2.15, 0.16, theme.accent, { roughness: 0.95 });
    curtain.position.set(x, 2.1, -4.5);
    roomGroup.add(curtain);
  });
  const windowGlow = new THREE.PointLight(theme.glow, 14, 9, 2);
  windowGlow.position.set(0, 2.1, -4.0);
  roomGroup.add(windowGlow);

  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffd6a5, emissiveIntensity: 2.4 })
    );
    bulb.position.set(-4.2 + t * 8.4, 3.15 - Math.sin(t * Math.PI) * 0.28, -3.6 + Math.sin(t * Math.PI) * 0.5);
    roomGroup.add(bulb);
  }
  const lampLight = new THREE.PointLight(theme.glow, 12, 10, 2);
  lampLight.position.set(0, 3.0, -2.4);
  roomGroup.add(lampLight);

  const shelf = makeBox(2.2, 0.12, 0.5, 0x5a3a46);
  shelf.position.set(-4.35, 1.05, 1.5);
  shelf.rotation.y = Math.PI / 2;
  roomGroup.add(shelf);
  [0xc98bf0, 0xff91a8, 0x9ce0b5, 0xffd6a5].forEach((color, index) => {
    const book = makeBox(0.2, 0.48 + (index % 2) * 0.1, 0.32, color);
    book.position.set(-4.32, 1.32, 0.85 + index * 0.32);
    roomGroup.add(book);
  });

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.42, 10), new THREE.MeshStandardMaterial({ color: 0xc7796c, roughness: 0.9 }));
  pot.position.set(-3.6, 0.21, -3.2);
  roomGroup.add(pot);
  for (let i = 0; i < 7; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshStandardMaterial({ color: 0x6fae87, roughness: 0.9 }));
    leaf.position.set(-3.6 + Math.cos(i * 1.2) * 0.22, 0.65 + (i % 3) * 0.16, -3.2 + Math.sin(i * 1.2) * 0.22);
    roomGroup.add(leaf);
  }

  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 24), new THREE.MeshStandardMaterial({ color: 0x6b4350, roughness: 0.7 }));
  tableTop.position.set(2.3, 0.78, 1.9);
  roomGroup.add(tableTop);
  const tableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.76, 12), new THREE.MeshStandardMaterial({ color: 0x4a2c38, roughness: 0.8 }));
  tableLeg.position.set(2.3, 0.39, 1.9);
  roomGroup.add(tableLeg);
  const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.36, 12), new THREE.MeshStandardMaterial({ color: 0xf1d7c4, roughness: 0.5 }));
  vase.position.set(2.3, 1.0, 1.9);
  roomGroup.add(vase);
  [0xff91a8, 0xffd6a5, 0xc99bff].forEach((color, index) => {
    const flower = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.3 }));
    flower.position.set(2.3 + Math.cos(index * 2) * 0.12, 1.32 + (index % 2) * 0.12, 1.9 + Math.sin(index * 2) * 0.12);
    roomGroup.add(flower);
  });

  const floorLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 8), new THREE.MeshStandardMaterial({ color: 0x6b5260 }));
  floorLamp.position.set(3.6, 0.9, -2.6);
  roomGroup.add(floorLamp);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.44, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xffd6a5, side: THREE.DoubleSide, emissive: 0xffb97a, emissiveIntensity: 0.5 }));
  shade.position.set(3.6, 1.9, -2.6);
  roomGroup.add(shade);
  const readingLight = new THREE.PointLight(0xffd6a5, 7, 6, 2);
  readingLight.position.set(3.6, 1.75, -2.6);
  roomGroup.add(readingLight);

  const heartMap = heartTexture();
  heartSprites.forEach((sprite) => scene3d.remove(sprite));
  heartSprites = [];
  for (let i = 0; i < 10; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: heartMap, transparent: true, opacity: 0.45, depthWrite: false }));
    sprite.scale.set(0.28, 0.28, 1);
    sprite.position.set((Math.random() - 0.5) * 8, Math.random() * 3.4, (Math.random() - 0.5) * 8);
    sprite.userData = { speed: 0.18 + Math.random() * 0.28, seed: Math.random() * 6 };
    heartSprites.push(sprite);
    scene3d.add(sprite);
  }
}

function paperTextureFor(note, locked, paperMesh) {
  if (note.type === "drawing" && note.image) {
    const placeholder = makeTexture(512, 380, (ctx, width, height) => {
      ctx.fillStyle = "#fff8ec";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#b98a9c";
      ctx.font = "bold 30px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("loading drawing…", width / 2, height / 2);
      ctx.textAlign = "left";
    });
    new THREE.TextureLoader().load(note.image, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      paperMesh.material.map?.dispose?.();
      paperMesh.material.map = texture;
      paperMesh.material.needsUpdate = true;
    });
    return placeholder;
  }
  return letterTexture(note, locked);
}

function updateNoteObjects(room) {
  if (!threeReady) return;
  if (framesGroup) { scene3d.remove(framesGroup); disposeObject(framesGroup); }
  framesGroup = new THREE.Group();
  scene3d.add(framesGroup);
  const notes = Object.entries(room.notes || {}).sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0)).slice(0, FRAME_SLOTS.length);
  notes.forEach(([id, note], index) => {
    const slot = FRAME_SLOTS[index];
    const locked = note.revealAt && note.revealAt > Date.now();
    const seed = hashNumber(id);
    const group = new THREE.Group();
    const isDrawing = note.type === "drawing" && note.image;
    const frame = makeBox(1.32, 1.0, 0.07, isDrawing ? 0xd8a7a0 : 0xcab9a8, { emissive: isDrawing ? 0x4a2a35 : 0x2a1f28, emissiveIntensity: 0.2 });
    const paper = new THREE.Mesh(
      new THREE.PlaneGeometry(1.17, 0.85),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
    );
    paper.position.z = 0.042;
    paper.material.map = paperTextureFor(note, locked, paper);
    paper.material.needsUpdate = true;
    const hitArea = new THREE.Mesh(
      new THREE.PlaneGeometry(1.62, 1.24),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
    );
    hitArea.position.z = 0.06;
    frame.userData.noteId = id;
    paper.userData.noteId = id;
    hitArea.userData.noteId = id;
    group.add(frame, paper, hitArea);
    group.position.set(slot.p[0], slot.p[1], slot.p[2]);
    group.rotation.y = slot.ry;
    group.rotation.z = ((seed % 7) - 3) * 0.012;
    framesGroup.add(group);
  });
}

function setupFirstPersonControls() {
  const canvas = $("#roomCanvas");
  const joystick = $("#joystick");
  const knob = $("#joystickKnob");

  const raycastNote = (event) => {
    if (!framesGroup || !currentRoom) return;
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(framesGroup.children, true);
    const hit = hits.find((item) => item.object.userData.noteId);
    if (hit) { chime(); openLetterModal(currentRoom, hit.object.userData.noteId); }
  };

  let suppressTap = false;
  canvas.addEventListener("pointerdown", (event) => {
    suppressTap = false;
    lookDrag = { x: event.clientX, y: event.clientY, startYaw: yaw, startPitch: pitch, moved: 0 };
    canvas.setPointerCapture?.(event.pointerId);
    $("#sceneHint").textContent = "Drag to look · WASD or joystick to walk";
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!lookDrag) return;
    const dx = event.clientX - lookDrag.x;
    const dy = event.clientY - lookDrag.y;
    lookDrag.moved = Math.max(lookDrag.moved, Math.hypot(dx, dy));
    if (lookDrag.moved > 3) {
      if (lookDrag.moved > 12) suppressTap = true;
      yaw = lookDrag.startYaw - dx * 0.0032;
      pitch = Math.max(-1.1, Math.min(1.1, lookDrag.startPitch - dy * 0.0028));
      camera.rotation.set(pitch, yaw, 0, "YXZ");
    }
  });
  canvas.addEventListener("pointerup", () => { lookDrag = null; });
  canvas.addEventListener("pointercancel", () => { lookDrag = null; suppressTap = true; });
  canvas.addEventListener("click", (event) => {
    if (suppressTap) { suppressTap = false; return; }
    raycastNote(event);
  });

  const moveStick = (event) => {
    const rect = joystick.getBoundingClientRect();
    const radius = rect.width * 0.36;
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const distance = Math.hypot(dx, dy);
    if (distance > radius) { dx = (dx / distance) * radius; dy = (dy / distance) * radius; }
    stick.x = dx / radius;
    stick.y = dy / radius;
    knob.style.transform = `translate(${dx}px,${dy}px)`;
  };
  joystick.addEventListener("pointerdown", (event) => {
    stick.pointerId = event.pointerId;
    joystick.setPointerCapture?.(event.pointerId);
    moveStick(event);
  });
  joystick.addEventListener("pointermove", (event) => { if (stick.pointerId === event.pointerId) moveStick(event); });
  const releaseStick = () => {
    stick.pointerId = null;
    stick.x = 0;
    stick.y = 0;
    knob.style.transform = "translate(0px,0px)";
  };
  joystick.addEventListener("pointerup", releaseStick);
  joystick.addEventListener("pointercancel", releaseStick);

  $("#resetViewBtn").addEventListener("click", resetView);
  $("#hudWriteBtn").addEventListener("click", () => { if (currentRoom) openComposeModal(currentRoom); });
  $("#hudListBtn").addEventListener("click", () => { if (currentRoom) openListModal(currentRoom); });
  document.addEventListener("keydown", (event) => {
    if (!$("#room").classList.contains("is-active") || modalRoot.childElementCount) return;
    if (["INPUT", "TEXTAREA"].includes(event.target.tagName)) return;
    const key = event.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
      keysDown.add(key);
      event.preventDefault();
    }
  });
  document.addEventListener("keyup", (event) => keysDown.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => keysDown.clear());
}

function notePosition(noteId, index, columns, rows) {
  const seed = hashNumber(noteId);
  const column = index % columns;
  const row = Math.floor(index / columns);
  const rowHeight = Math.min(23, 58 / Math.max(rows, 1));
  const x = columns === 1 ? 50 : 22 + column * (56 / (columns - 1)) + ((seed % 7) - 3);
  const y = Math.min(82, 25 + row * rowHeight + ((Math.floor(seed / 7) % 5) - 2));
  return {
    x, y,
    z: 18 + (seed % 4) * 6,
    tilt: ((seed % 9) - 4) * 1.4,
    delay: -((seed % 60) / 10)
  };
}

function noteCardMarkup(note, noteId, index, columns, rows) {
  const position = notePosition(noteId, index, columns, rows);
  const locked = note.revealAt && note.revealAt > Date.now();
  const hearts = Object.values(note.hearts || {}).filter(Boolean).length;
  const liked = Boolean(note.hearts?.[identity?.id]);
  const preview = locked
    ? `<div class="note-locked"><span>🔒</span>${esc(countdown(note.revealAt))}</div>`
    : note.type === "drawing"
      ? `<div class="note-text">🎨 ${esc(note.text || "a little drawing")}</div>`
      : `<div class="note-text">${esc(note.text)}</div>`;
  return `<div class="note-card${newNoteId === noteId ? " is-new" : ""}" role="button" tabindex="0" data-note="${esc(noteId)}" style="--x:${position.x}%;--y:${position.y}%;--z:${position.z}px;--tilt:${position.tilt}deg;--delay:${position.delay}s;--paper:${esc(note.paper || PAPERS[0])}">
    <div class="note-top"><span class="note-avatar">${esc(note.avatar || "♡")}</span><span class="note-author">${esc(note.authorName || "someone")}</span></div>
    ${preview}
    <div class="note-bottom"><span>${esc(dateLabel(note.createdAt || Date.now()))}</span>${locked ? "<span>sealed</span>" : `<button type="button" class="note-heart${liked ? " is-liked" : ""}" data-heart="${esc(noteId)}" aria-label="Love this letter">${liked ? "♥" : "♡"} ${hearts || ""}</button>`}</div>
  </div>`;
}

function renderRoom(room) {
  if (!room) { showHome(); return; }
  currentRoom = room;
  document.body.dataset.theme = room.theme || "sunset";
  $("#roomTitle").textContent = room.name;
  const theme = themeById(room.theme);
  $("#roomMeta").textContent = `${theme.name} · ${Object.keys(room.members || {}).length} hearts inside`;
  $("#roomCodeText").textContent = room.code || "------";
  const notes = Object.entries(room.notes || {}).sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
  $("#noteCount").textContent = String(notes.length);
  const days = daysSince(room.createdAt || Date.now());
  $("#roomSince").textContent = days === 1 ? "Our room opened today." : `Our room has been ours for ${days} days.`;
  const members = Object.values(room.members || {});
  $("#memberList").innerHTML = members.map((member) => `<div class="member${member.name === identity?.name ? " you" : ""}"><span class="member-avatar">${esc(member.avatar)}</span><span class="member-name">${esc(member.name)}</span><span class="member-dot"></span></div>`).join("") || "<p class='muted tiny'>Just you for now — invite someone ♡</p>";
  if (threeReady) {
    buildRoomScene(room);
    resizeThree();
    updateNoteObjects(room);
    notesLayer.hidden = true;
    if ($(".scene-hud")) $(".scene-hud").hidden = false;
    if ($(".crosshair")) $(".crosshair").hidden = false;
    $("#sceneHint").textContent = "Drag to look · WASD or joystick to walk";
  } else {
    notesLayer.hidden = false;
    if ($(".scene-hud")) $(".scene-hud").hidden = true;
    if ($(".crosshair")) $(".crosshair").hidden = true;
    const columns = window.innerWidth < 600 ? 2 : 3;
    const visible = notes.slice(0, 12);
    const rows = Math.ceil(visible.length / columns);
    notesLayer.innerHTML = visible.map(([id, note], index) => noteCardMarkup(note, id, index, columns, rows)).join("") || "<p class='muted' style='grid-column:1/-1'>No letters on the walls yet. Write the first one ♡</p>";
    if (notes.length > 12) {
      notesLayer.insertAdjacentHTML("beforeend", `<button type="button" class="btn btn-ghost btn-small" data-all-notes style="grid-column:1/-1;justify-self:center">+ ${notes.length - 12} more</button>`);
    }
  }
  if (newNoteId) setTimeout(() => { newNoteId = null; }, 800);
}

function openRoom(id, isNew = false) {
  const changedRoom = currentRoomId !== id;
  if (roomUnsub) roomUnsub();
  currentRoomId = id;
  showScreen("room");
  if (threeReady && changedRoom) { resizeThree(); resetView(); }
  updateStatusPill();
  if (isNew) toast("Make yourself at home ✦");
  roomUnsub = watch(`rooms/${id}`, renderRoom);
}

function openComposeModal(room) {
  let selectedPaper = PAPERS[0];
  let composeMode = "letter";
  let drawColor = DRAW_COLORS[0];
  let drawSize = DRAW_SIZES[1];
  let erasing = false;
  let hasDrawn = false;
  const undoStack = [];
  openModal(`${modalHead("Leave something lovely", "Write a letter or draw a little picture for them.")}
    <div class="compose-tabs"><button type="button" class="compose-tab is-active" data-mode="letter">✎ Letter</button><button type="button" class="compose-tab" data-mode="drawing">🎨 Drawing</button></div>
    <div id="letterPanel">
      <div class="prompt-row">${PROMPTS.map((prompt) => `<button type="button" class="prompt-chip" data-prompt="${esc(prompt)}">${esc(prompt.slice(0, 26))}…</button>`).join("")}</div>
      <textarea id="letterText" class="compose-textarea" maxlength="800" placeholder="Dear you…"></textarea>
      <div class="compose-foot"><span class="char-count" id="charCount">0 / 800</span><span class="tiny muted">handwritten with love</span></div>
      <p class="field-label">Paper</p>
      <div class="palette-row">${PAPERS.map((paper) => `<button type="button" class="palette-swatch${paper === selectedPaper ? " is-selected" : ""}" data-paper="${paper}" style="--swatch:${paper}" aria-label="Paper color"></button>`).join("")}</div>
    </div>
    <div id="drawingPanel" hidden>
      <div class="draw-toolbar">
        ${DRAW_COLORS.map((color) => `<button type="button" class="draw-color${color === drawColor ? " is-selected" : ""}" data-color="${color}" style="--swatch:${color}" aria-label="Ink color"></button>`).join("")}
        ${DRAW_SIZES.map((size) => `<button type="button" class="draw-size${size === drawSize ? " is-selected" : ""}" data-size="${size}">${size === 2 ? "·" : size === 5 ? "●" : "⬤"}</button>`).join("")}
        <button type="button" class="draw-tool-btn" id="eraserBtn">⌫ Erase</button>
        <button type="button" class="draw-tool-btn" id="undoBtn">↶ Undo</button>
        <button type="button" class="draw-tool-btn" id="clearBtn">✕ Clear</button>
      </div>
      <canvas id="drawCanvas" class="draw-canvas" width="640" height="400"></canvas>
      <input id="drawCaption" class="draw-caption" maxlength="80" placeholder="A few words about your drawing…">
    </div>
    <div class="schedule-row">
      <label><input type="checkbox" id="sealLater"> 🔒 Seal it for later</label>
      <input type="date" id="revealDate" disabled min="${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}">
    </div>
    <div class="compose-actions"><button class="btn btn-ghost" data-close type="button">Keep thinking</button><button class="btn btn-primary" id="sendLetter" type="button">Seal & send ♡</button></div>
    <p class="seal-note">Sealed pieces stay locked until the day you choose.</p>`,
  (dialog, close) => {
    const textarea = dialog.querySelector("#letterText");
    const count = dialog.querySelector("#charCount");
    const later = dialog.querySelector("#sealLater");
    const dateInput = dialog.querySelector("#revealDate");
    const letterPanel = dialog.querySelector("#letterPanel");
    const drawingPanel = dialog.querySelector("#drawingPanel");
    const canvas = dialog.querySelector("#drawCanvas");
    const ctx = canvas.getContext("2d");

    const clearCanvas = () => {
      ctx.fillStyle = "#fff8ec";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      hasDrawn = false;
    };
    const snapshot = () => {
      undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (undoStack.length > 12) undoStack.shift();
    };
    const point = (event) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) * (canvas.width / rect.width),
        y: (event.clientY - rect.top) * (canvas.height / rect.height)
      };
    };
    clearCanvas();
    let drawing = false;
    let last = null;
    canvas.addEventListener("pointerdown", (event) => {
      snapshot();
      drawing = true;
      hasDrawn = true;
      last = point(event);
      canvas.setPointerCapture?.(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!drawing) return;
      const current = point(event);
      ctx.strokeStyle = erasing ? "#fff8ec" : drawColor;
      ctx.lineWidth = erasing ? drawSize * 4 : drawSize;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(current.x, current.y);
      ctx.stroke();
      last = current;
    });
    const stopDrawing = () => { drawing = false; last = null; };
    canvas.addEventListener("pointerup", stopDrawing);
    canvas.addEventListener("pointercancel", stopDrawing);

    dialog.querySelector(".compose-tabs").addEventListener("click", (event) => {
      const tab = event.target.closest("[data-mode]");
      if (!tab) return;
      composeMode = tab.dataset.mode;
      dialog.querySelectorAll(".compose-tab").forEach((item) => item.classList.toggle("is-active", item === tab));
      letterPanel.hidden = composeMode !== "letter";
      drawingPanel.hidden = composeMode !== "drawing";
      if (composeMode === "drawing") dialog.querySelector("#drawCaption").focus();
      else textarea.focus();
    });
    textarea.addEventListener("input", () => { count.textContent = `${textarea.value.length} / 800`; });
    textarea.focus();
    dialog.querySelector(".prompt-row").addEventListener("click", (event) => {
      const chip = event.target.closest("[data-prompt]");
      if (!chip) return;
      textarea.value = chip.dataset.prompt;
      count.textContent = `${textarea.value.length} / 800`;
      textarea.focus();
    });
    dialog.querySelector(".palette-row").addEventListener("click", (event) => {
      const swatch = event.target.closest("[data-paper]");
      if (!swatch) return;
      selectedPaper = swatch.dataset.paper;
      dialog.querySelectorAll(".palette-swatch").forEach((item) => item.classList.toggle("is-selected", item === swatch));
    });
    dialog.querySelector(".draw-toolbar").addEventListener("click", (event) => {
      const color = event.target.closest("[data-color]");
      const size = event.target.closest("[data-size]");
      if (color) {
        drawColor = color.dataset.color;
        erasing = false;
        dialog.querySelector("#eraserBtn").classList.remove("is-selected");
        dialog.querySelectorAll(".draw-color").forEach((item) => item.classList.toggle("is-selected", item === color));
      }
      if (size) {
        drawSize = Number(size.dataset.size);
        dialog.querySelectorAll(".draw-size").forEach((item) => item.classList.toggle("is-selected", item === size));
      }
      if (event.target.closest("#eraserBtn")) {
        erasing = !erasing;
        dialog.querySelector("#eraserBtn").classList.toggle("is-selected", erasing);
      }
      if (event.target.closest("#undoBtn")) {
        const previous = undoStack.pop();
        if (previous) ctx.putImageData(previous, 0, 0);
        hasDrawn = undoStack.length > 0;
      }
      if (event.target.closest("#clearBtn")) { clearCanvas(); undoStack.length = 0; }
    });
    later.addEventListener("change", () => { dateInput.disabled = !later.checked; if (later.checked) dateInput.focus(); });
    dialog.querySelector("#sendLetter").addEventListener("click", async () => {
      const isDrawing = composeMode === "drawing";
      const text = isDrawing ? dialog.querySelector("#drawCaption").value.trim() : textarea.value.trim();
      if (isDrawing && !hasDrawn) { toast("Draw a little something first ♡"); return; }
      if (!isDrawing && !text) { toast("Write a little something first ♡"); textarea.focus(); return; }
      let revealAt = null;
      if (later.checked && dateInput.value) {
        revealAt = new Date(`${dateInput.value}T23:59:59`).getTime();
        if (revealAt <= Date.now()) { toast("Pick a day in the future for your surprise."); return; }
      }
      const id = randomId("note");
      const note = {
        id, authorId: identity.id, authorName: identity.name, avatar: identity.avatar,
        text: text.slice(0, 80), paper: isDrawing ? "#fff8ec" : selectedPaper,
        createdAt: Date.now(), revealAt, hearts: { [identity.id]: false }, type: isDrawing ? "drawing" : "letter"
      };
      if (isDrawing) note.image = canvas.toDataURL("image/jpeg", 0.82);
      else note.text = text.slice(0, 800);
      await update(`rooms/${room.id}/notes/${id}`, note);
      newNoteId = id;
      close();
      confetti();
      chime();
      toast(revealAt ? "Sealed with love 🔒" : isDrawing ? "Your drawing is on the wall ♡" : "Your letter is on the wall ♡");
    });
  });
}

function openLetterModal(room, noteId) {
  const note = room.notes?.[noteId];
  if (!note) return;
  const isDrawing = note.type === "drawing" && note.image;
  const locked = note.revealAt && note.revealAt > Date.now();
  if (locked) {
    openModal(`${modalHead(isDrawing ? "A sealed surprise" : "A sealed letter", `From ${note.authorName}`)}
      <div class="letter-sheet locked-letter"><div><span class="lock-icon">🔒</span><h2>This one is waiting.</h2><p>It opens ${esc(countdown(note.revealAt))}.<br>Patience is part of the surprise.</p></div></div>`);
    return;
  }
  const hearts = Object.values(note.hearts || {}).filter(Boolean).length;
  const liked = Boolean(note.hearts?.[identity?.id]);
  const content = isDrawing
    ? `<div class="letter-to">A little drawing for you</div><img class="drawing-image" src="${esc(note.image)}" alt="Drawing left by ${esc(note.authorName)}">${note.text ? `<div class="drawing-caption">${esc(note.text)}</div>` : ""}`
    : `<div class="letter-to">Dear you,</div><div class="letter-body">${esc(note.text)}</div><div class="letter-sign">— ${esc(note.authorName)}</div>`;
  openModal(`${modalHead(isDrawing ? "A drawing for you" : "A letter for you", `Left by ${note.authorName}`)}
    <div class="letter-sheet" style="--paper:${esc(note.paper || PAPERS[0])}">
      <div class="letter-stamp">${esc(note.avatar || "♡")}</div>
      ${content}
      <div class="letter-date"><span>${esc(dateLabel(note.createdAt || Date.now()))}</span><button type="button" class="letter-heart${liked ? " is-liked" : ""}" id="letterHeart">${liked ? "♥" : "♡"} ${hearts || ""} ${hearts === 1 ? "heart" : "hearts"}</button></div>
    </div>`,
  (dialog, close) => {
    dialog.querySelector("#letterHeart").addEventListener("click", async () => {
      const nextLiked = !liked;
      await update(`rooms/${room.id}/notes/${noteId}/hearts/${identity.id}`, nextLiked ? true : null);
      chime();
      close();
      openLetterModal(currentRoom, noteId);
    });
  });
}

function openListModal(room) {
  const notes = Object.entries(room.notes || {}).sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
  if (!notes.length) { toast("Nothing here yet — write the first one ♡"); return; }
  openModal(`${modalHead("Everything on our walls", `${notes.length} little pieces of us`)}
    <div class="letter-list">${notes.map(([id, note]) => {
      const locked = note.revealAt && note.revealAt > Date.now();
      const isDrawing = note.type === "drawing" && note.image;
      const thumbnail = isDrawing
        ? `<img class="list-thumb" src="${esc(note.image)}" alt="">`
        : `<span class="list-avatar">${esc(note.avatar || "♡")}</span>`;
      const summary = locked ? "🔒 sealed surprise" : isDrawing ? `🎨 ${note.text || "a little drawing"}` : note.text;
      return `<button type="button" class="list-letter" data-open-note="${esc(id)}">${thumbnail}<span class="list-main"><strong>${esc(note.authorName)} · ${esc(dateLabel(note.createdAt || Date.now()))}</strong><span>${esc(summary)}</span></span><span class="list-arrow">›</span></button>`;
    }).join("")}</div>`,
  (dialog, close) => {
    dialog.querySelector(".letter-list").addEventListener("click", (event) => {
      const button = event.target.closest("[data-open-note]");
      if (!button) return;
      close();
      openLetterModal(room, button.dataset.openNote);
    });
  });
}

function openProfileModal() {
  let avatar = identity.avatar;
  openModal(`${modalHead("Your little profile", "This is how you sign your letters.")}
    <div class="profile-preview" id="profilePreview">${avatar}</div>
    <label class="field-label" for="profileName">Username</label>
    <div class="input-wrap"><input id="profileName" maxlength="18" value="${esc(identity.name)}" autocomplete="off"></div>
    <p class="field-label">Choose your little icon</p>
    <div id="profileAvatars" class="avatar-picker">${avatarPicker(avatar)}</div>
    <div class="compose-actions"><button class="btn btn-ghost" data-close type="button">Cancel</button><button class="btn btn-primary" id="saveProfile" type="button">Save ♡</button></div>`,
  (dialog, close) => {
    const picker = dialog.querySelector("#profileAvatars");
    const preview = dialog.querySelector("#profilePreview");
    bindAvatarPicker(picker, () => avatar, (value) => { avatar = value; preview.textContent = value; });
    dialog.querySelector("#saveProfile").addEventListener("click", async () => {
      const name = dialog.querySelector("#profileName").value.trim().replace(/[^A-Za-z0-9_]/g, "_").slice(0, 18);
      if (name.length < 2) { toast("Usernames need at least 2 characters."); return; }
      saveIdentity({ ...identity, name, avatar });
      updateIdentityChip();
      const allRooms = (await read("rooms")) || {};
      for (const [roomId, room] of Object.entries(allRooms)) {
        if (!room?.members?.[identity.id]) continue;
        await update(`rooms/${roomId}/members/${identity.id}`, { name, avatar });
      }
      await update(`users/${identity.id}`, { name, avatar });
      close();
      toast("All yours ♡");
      if (currentRoomId) renderRoom((await read(`rooms/${currentRoomId}`)) || currentRoom);
    });
  });
}

function openStatusModal() {
  const online = mode === "firebase";
  openModal(`${modalHead(online ? "Letters are syncing" : "Letters live on this device", online ? "Your room is connected to Firebase." : "Amorium could not reach the Firebase database.")}
    <p class="muted" style="font-size:13px">${online
      ? "Notes, hearts and rooms are saved in your Firebase Realtime Database. Open the invite link on another device to write to each other in real time."
      : "The Firebase project in the config is currently deactivated, so everything works privately in this browser. You can still create rooms, write letters and share the room layout with a link. Reactivate the Firebase Realtime Database in the Firebase console and this same site will sync automatically."}</p>
    <ul class="info-list"><li>Keep your invite link private.</li><li>Letters are never sent anywhere else.</li><li>Clearing browser data removes local letters — save a copy of anything precious.</li></ul>
    <div class="compose-actions"><button class="btn btn-primary" data-close type="button">Got it</button></div>`);
}

function bindEvents() {
  $("#avatarPicker").innerHTML = avatarPicker("🌙");
  let chosenAvatar = "🌙";
  bindAvatarPicker($("#avatarPicker"), () => chosenAvatar, (value) => { chosenAvatar = value; });

  $("#usernameInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("#startBtn").click();
  });

  $("#startBtn").addEventListener("click", async () => {
    const name = $("#usernameInput").value.trim();
    const hint = $("#usernameHint");
    if (!/^[A-Za-z0-9_]{2,18}$/.test(name)) {
      hint.textContent = "Use 2–18 letters, numbers or underscores.";
      hint.classList.add("error");
      return;
    }
    hint.textContent = "2–18 letters, numbers or underscores.";
    hint.classList.remove("error");
    saveIdentity({ id: randomId("user"), name, avatar: chosenAvatar, joinedAt: Date.now() });
    await update(`users/${identity.id}`, { name, avatar: chosenAvatar, joinedAt: identity.joinedAt });
    if (pendingInvite) {
      const joined = await enterWithInvite(pendingInvite);
      pendingInvite = null;
      if (joined) return;
      toast("We couldn't find that room — you can join it later with the code.");
    }
    showHome();
  });

  $("#createRoomBtn").addEventListener("click", openCreateModal);
  $("#roomList").addEventListener("click", (event) => {
    if (event.target.closest("[data-empty-create]")) { openCreateModal(); return; }
    const enter = event.target.closest("[data-enter]");
    if (enter) { openRoom(enter.dataset.enter); return; }
    const card = event.target.closest("[data-room]");
    if (card) openRoom(card.dataset.room);
  });
  $("#roomList").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest("[data-room]");
    if (card) { event.preventDefault(); openRoom(card.dataset.room); }
  });
  $("#joinRoomBtn").addEventListener("click", openJoinModal);
  $("#profileBtn").addEventListener("click", openProfileModal);
  $("#statusBtn").addEventListener("click", openStatusModal);
  $("#backBtn").addEventListener("click", showHome);
  $("#inviteBtn").addEventListener("click", () => { if (currentRoom) openInviteModal(currentRoom); });
  $("#copyCodeBtn").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(currentRoom?.code || ""); toast("Room code copied ♡"); }
    catch (_) { toast(`Room code: ${currentRoom?.code}`); }
  });
  $("#writeBtn").addEventListener("click", () => { if (currentRoom) openComposeModal(currentRoom); });
  $("#listBtn").addEventListener("click", () => { if (currentRoom) openListModal(currentRoom); });
  $("#soundBtn").addEventListener("click", (event) => {
    soundOn = !soundOn;
    localStorage.setItem("amorium.sound", soundOn ? "on" : "off");
    event.currentTarget.classList.toggle("is-off", !soundOn);
    if (soundOn) chime();
  });
  $("#soundBtn").classList.toggle("is-off", !soundOn);

  notesLayer.addEventListener("click", (event) => {
    const heart = event.target.closest("[data-heart]");
    if (heart) {
      event.stopPropagation();
      const noteId = heart.dataset.heart;
      const note = currentRoom?.notes?.[noteId];
      if (!note) return;
      const nextLiked = !note.hearts?.[identity.id];
      update(`rooms/${currentRoomId}/notes/${noteId}/hearts/${identity.id}`, nextLiked ? true : null);
      if (nextLiked) chime();
      return;
    }
    if (event.target.closest("[data-all-notes]")) { openListModal(currentRoom); return; }
    const card = event.target.closest("[data-note]");
    if (card && currentRoom) openLetterModal(currentRoom, card.dataset.note);
  });
  notesLayer.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const card = event.target.closest("[data-note]");
    if (card && currentRoom) { event.preventDefault(); openLetterModal(currentRoom, card.dataset.note); }
  });

  window.addEventListener("resize", () => {
    if (currentRoom && $("#room").classList.contains("is-active")) renderRoom(currentRoom);
  });

}

let reportedFailure = false;
function reportFailure(error) {
  if (reportedFailure) return;
  reportedFailure = true;
  console.error("Amorium recovered from an error:", error);
  try {
    if (currentRoom) {
      notesLayer.hidden = false;
      if ($(".scene-hud")) $(".scene-hud").hidden = true;
      if ($(".crosshair")) $(".crosshair").hidden = true;
      const notes = Object.entries(currentRoom.notes || {});
      notesLayer.innerHTML = notes.length
        ? notes.map(([id, note]) => noteCardMarkup(note, id, 0, 1, 1)).join("")
        : "<p class='muted'>Your room is here — use “Write or draw a note” to leave something ♡</p>";
    }
    toast("Switched to the simple view so you can keep writing ♡");
  } catch (_) {}
}

window.addEventListener("error", (event) => reportFailure(event.error || event.message));
window.addEventListener("unhandledrejection", (event) => reportFailure(event.reason));

async function init() {
  bindEvents();
  const params = new URLSearchParams(location.search);
  const code = params.get("room");
  if (code) pendingInvite = code.toUpperCase();
  if (identity) {
    updateIdentityChip();
    showHome();
  } else {
    showScreen("onboarding");
  }
  await Promise.all([initStore(), initThree()]);
  await importSeedIfPresent();
  if (!identity) return;
  updateIdentityChip();
  if ($("#room").classList.contains("is-active") && currentRoomId) {
    pendingInvite = null;
    openRoom(currentRoomId);
    return;
  }
  if (pendingInvite) {
    const joined = await enterWithInvite(pendingInvite);
    pendingInvite = null;
    if (joined) return;
    toast("We couldn't find that room — you can join it later with the code.");
  }
  showHome();
}

init();
