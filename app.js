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
const scene = $("#scene");
const room3d = $(".room-3d");
const notesLayer = $("#notesLayer");

let mode = "local";
let fb = null;
let identity = null;
let pendingInvite = null;
let currentRoom = null;
let currentRoomId = null;
let roomsUnsub = null;
let roomUnsub = null;
let newNoteId = null;
let soundOn = localStorage.getItem("amorium.sound") === "on";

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

function createHeartParticles() {
  if (notesLayer.parentElement.querySelector(".hearts-layer")?.childElementCount) return;
  const layer = $("#heartsLayer");
  layer.innerHTML = "";
  for (let i = 0; i < 12; i++) {
    const heart = document.createElement("span");
    heart.className = "floating-heart";
    heart.textContent = ["♥", "✦", "♡"][i % 3];
    heart.style.setProperty("--left", `${5 + Math.random() * 90}%`);
    heart.style.setProperty("--size", `${9 + Math.random() * 13}px`);
    heart.style.setProperty("--dur", `${9 + Math.random() * 9}s`);
    heart.style.setProperty("--delay", `${-Math.random() * 14}s`);
    layer.appendChild(heart);
  }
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
  const columns = window.innerWidth < 600 ? 2 : 3;
  const visible = notes.slice(0, 12);
  const rows = Math.ceil(visible.length / columns);
  notesLayer.innerHTML = visible.map(([id, note], index) => noteCardMarkup(note, id, index, columns, rows)).join("");
  if (notes.length > 12) {
    notesLayer.insertAdjacentHTML("beforeend", `<button type="button" class="btn btn-ghost btn-small" data-all-notes style="position:absolute;left:50%;bottom:5%;transform:translateX(-50%);z-index:8">+ ${notes.length - 12} more letters</button>`);
  }
  createHeartParticles();
  if (newNoteId) setTimeout(() => { newNoteId = null; }, 800);
}

function openRoom(id, isNew = false) {
  if (roomUnsub) roomUnsub();
  currentRoomId = id;
  showScreen("room");
  updateStatusPill();
  if (isNew) toast("Make yourself at home ✦");
  roomUnsub = watch(`rooms/${id}`, renderRoom);
}

function openComposeModal(room) {
  let selectedPaper = PAPERS[0];
  openModal(`${modalHead("Leave a letter", "Write from the heart. It will stay right here.")}
    <div class="prompt-row">${PROMPTS.map((prompt) => `<button type="button" class="prompt-chip" data-prompt="${esc(prompt)}">${esc(prompt.slice(0, 26))}…</button>`).join("")}</div>
    <textarea id="letterText" class="compose-textarea" maxlength="800" placeholder="Dear you…"></textarea>
    <div class="compose-foot"><span class="char-count" id="charCount">0 / 800</span><span class="tiny muted">handwritten with love</span></div>
    <p class="field-label">Paper</p>
    <div class="palette-row">${PAPERS.map((paper) => `<button type="button" class="palette-swatch${paper === selectedPaper ? " is-selected" : ""}" data-paper="${paper}" style="--swatch:${paper}" aria-label="Paper color"></button>`).join("")}</div>
    <div class="schedule-row">
      <label><input type="checkbox" id="sealLater"> 🔒 Seal it for later</label>
      <input type="date" id="revealDate" disabled min="${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}">
    </div>
    <div class="compose-actions"><button class="btn btn-ghost" data-close type="button">Keep thinking</button><button class="btn btn-primary" id="sendLetter" type="button">Seal & send ♡</button></div>
    <p class="seal-note">Sealed letters appear locked until the day you choose.</p>`,
  (dialog, close) => {
    const textarea = dialog.querySelector("#letterText");
    const count = dialog.querySelector("#charCount");
    const later = dialog.querySelector("#sealLater");
    const dateInput = dialog.querySelector("#revealDate");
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
    later.addEventListener("change", () => { dateInput.disabled = !later.checked; if (later.checked) dateInput.focus(); });
    dialog.querySelector("#sendLetter").addEventListener("click", async () => {
      const text = textarea.value.trim();
      if (!text) { toast("Write a little something first ♡"); textarea.focus(); return; }
      let revealAt = null;
      if (later.checked && dateInput.value) {
        revealAt = new Date(`${dateInput.value}T23:59:59`).getTime();
        if (revealAt <= Date.now()) { toast("Pick a day in the future for your surprise."); return; }
      }
      const id = randomId("note");
      const note = {
        id, authorId: identity.id, authorName: identity.name, avatar: identity.avatar,
        text: text.slice(0, 800), paper: selectedPaper, createdAt: Date.now(),
        revealAt, hearts: { [identity.id]: false }
      };
      await update(`rooms/${room.id}/notes/${id}`, note);
      newNoteId = id;
      close();
      confetti();
      chime();
      toast(revealAt ? "Sealed with love 🔒" : "Your letter is on the wall ♡");
    });
  });
}

function openLetterModal(room, noteId) {
  const note = room.notes?.[noteId];
  if (!note) return;
  const locked = note.revealAt && note.revealAt > Date.now();
  if (locked) {
    openModal(`${modalHead("A sealed letter", `From ${note.authorName}`)}
      <div class="letter-sheet locked-letter"><div><span class="lock-icon">🔒</span><h2>This one is waiting.</h2><p>It opens ${esc(countdown(note.revealAt))}.<br>Patience is part of the surprise.</p></div></div>`);
    return;
  }
  const hearts = Object.values(note.hearts || {}).filter(Boolean).length;
  const liked = Boolean(note.hearts?.[identity?.id]);
  openModal(`${modalHead("A letter for you", `Left by ${note.authorName}`)}
    <div class="letter-sheet" style="--paper:${esc(note.paper || PAPERS[0])}">
      <div class="letter-stamp">${esc(note.avatar || "♡")}</div>
      <div class="letter-to">Dear you,</div>
      <div class="letter-body">${esc(note.text)}</div>
      <div class="letter-sign">— ${esc(note.authorName)}</div>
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
  if (!notes.length) { toast("No letters here yet — write the first one ♡"); return; }
  openModal(`${modalHead("All our letters", `${notes.length} little pieces of us`)}
    <div class="letter-list">${notes.map(([id, note]) => {
      const locked = note.revealAt && note.revealAt > Date.now();
      return `<button type="button" class="list-letter" data-open-note="${esc(id)}"><span class="list-avatar">${esc(note.avatar || "♡")}</span><span class="list-main"><strong>${esc(note.authorName)} · ${esc(dateLabel(note.createdAt || Date.now()))}</strong><span>${locked ? "🔒 sealed letter" : esc(note.text)}</span></span><span class="list-arrow">›</span></button>`;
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

function setupSceneInteraction() {
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let baseX = 0;
  let baseY = 0;
  let rx = 0;
  let ry = 0;
  const apply = () => {
    room3d.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
    room3d.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
  };
  scene.addEventListener("pointerdown", (event) => {
    if (event.target.closest(".note-card, [data-all-notes]")) return;
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    baseX = rx;
    baseY = ry;
    scene.setPointerCapture?.(event.pointerId);
  });
  scene.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    ry = Math.max(-18, Math.min(18, baseY + (event.clientX - startX) * 0.11));
    rx = Math.max(-12, Math.min(12, baseX - (event.clientY - startY) * 0.07));
    apply();
    $("#sceneHint").classList.add("is-hidden");
  });
  const stop = () => { dragging = false; };
  scene.addEventListener("pointerup", stop);
  scene.addEventListener("pointercancel", stop);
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

  setupSceneInteraction();
}

async function init() {
  bindEvents();
  const params = new URLSearchParams(location.search);
  const code = params.get("room");
  if (code) pendingInvite = code.toUpperCase();
  await initStore();
  await importSeedIfPresent();
  if (!identity) {
    showScreen("onboarding");
    return;
  }
  updateIdentityChip();
  if (pendingInvite) {
    const joined = await enterWithInvite(pendingInvite);
    pendingInvite = null;
    if (joined) return;
    toast("We couldn't find that room — you can join it later with the code.");
  }
  showHome();
}

init();
