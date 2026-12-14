"use strict";
/* Mini app storefront. One build, per-girl by ?girl= config.
   Data: same-origin API when the house server hosts the app
   (api/catalog, api/owned); static fallback catalog.<girl>.json when
   the app is hosted as plain files (badges then stay hidden unless
   window.APP_API_BASE points at the API). Buy: Telegram sendData back
   to the bot, which runs its normal buy gate and forwards her paid
   channel post into the chat. The delivery pipe never changes.

   Fortune 2026-12-15 spec (he tested the bots himself): every item
   shows its Stars price, content is categorized (all the tit pics
   together, all the nudes together), sortable by price, searchable,
   captions/descriptions visible - like picking content to send a
   customer on Fanvue. Content classes are DERIVED from the item
   titles the catalog already carries (the titles are the recorded
   content names from her channel census) - nothing is invented:
   a title with no class word in it simply has no class and shows
   under "all". Prices were rendered by the first build and were
   stripped by the 2026-12-15 copy pass; restored here on Fortune's
   explicit order - prices live on the items inside the app. */
const tg = (window.Telegram && window.Telegram.WebApp) || null;
const params = new URLSearchParams(location.search);
const GIRL = params.get("girl") || "mae";
const IS_TMC = GIRL === "tmc";
const API_BASE = window.APP_API_BASE || "";

let ITEMS = [];
let OWNED = new Set();
let mediaFilter = "all";
let classFilter = "all";
let sortMode = "new";
let current = null;

function applyTheme() {
  if (!tg) return;
  const p = tg.themeParams || {};
  const map = {
    "--bg": p.bg_color, "--text": p.text_color, "--hint": p.hint_color,
    "--card": p.secondary_bg_color, "--button": p.button_color,
    "--button-text": p.button_text_color,
  };
  for (const [k, v] of Object.entries(map)) {
    if (v) document.documentElement.style.setProperty(k, v);
  }
}
if (tg) {
  tg.ready();
  tg.expand();
  applyTheme();
  if (tg.onEvent) tg.onEvent("themeChanged", applyTheme);
}

function hueFor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
}
function tileStyle(item) {
  const h = hueFor(item.id);
  return `background:linear-gradient(150deg,hsl(${h},55%,62%),hsl(${(h + 40) % 360},60%,38%))`;
}
function kindLabel(item) {
  return item.media_type === "video" ? "video" : "pic";
}
function catOf(item) {
  if (item.category === "bundle") return "bundle";
  return item.media_type === "video" ? "video" : "photo";
}

/* Content classes from her recorded titles, most specific first. */
const CLASS_ORDER = ["spread", "wand", "touching", "feet", "ass",
                     "pussy", "tits", "nudes", "tease", "lingerie"];
function classOf(item) {
  const t = (item.title || "").toLowerCase();
  if (t.includes("spread")) return "spread";
  if (t.includes("wand")) return "wand";
  if (t.includes("touching")) return "touching";
  if (t.includes("feet")) return "feet";
  if (/\bass\b/.test(t)) return "ass";
  if (t.includes("pussy")) return "pussy";
  if (t.includes("tits") || /\btit\b/.test(t) ||
      t.includes("topless")) return "tits";
  if (t.includes("nude")) return "nudes";
  if (t.includes("tease")) return "tease";
  if (t.includes("lingerie")) return "lingerie";
  return null;
}
function priceLabel(item) {
  return (item.stars == null) ? "" : item.stars + " Stars";
}

async function fetchJson(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error("http " + r.status);
  return r.json();
}

async function loadCatalog() {
  try {
    return await fetchJson(`${API_BASE}api/catalog?girl=${GIRL}`);
  } catch (e) {
    return await fetchJson(`catalog.${GIRL}.json`);
  }
}

async function loadOwned() {
  if (!tg || !tg.initData) return;
  try {
    const d = await fetchJson(`${API_BASE}api/owned`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ girl: GIRL, init_data: tg.initData }),
    });
    OWNED = new Set(d.owned || []);
  } catch (e) { /* badges stay hidden; the bot gate still protects buys */ }
}

function chip(label, on, onclick) {
  const b = document.createElement("button");
  b.className = "chip" + (on ? " on" : "");
  b.textContent = label;
  b.onclick = onclick;
  return b;
}

function renderChips() {
  const cats = [["all", "all"], ["photo", "pics"], ["video", "videos"],
                ["bundle", "bundles"]];
  const present = new Set(ITEMS.map(catOf));
  const nav = document.getElementById("chips");
  nav.innerHTML = "";
  for (const [key, label] of cats) {
    if (key !== "all" && !present.has(key)) continue;
    nav.appendChild(chip(label, mediaFilter === key,
      () => { mediaFilter = key; renderChips(); renderGrid(); }));
  }
  const counts = {};
  for (const item of ITEMS) {
    const c = classOf(item);
    if (c) counts[c] = (counts[c] || 0) + 1;
  }
  const cnav = document.getElementById("classchips");
  cnav.innerHTML = "";
  cnav.appendChild(chip("all of it", classFilter === "all",
    () => { classFilter = "all"; renderChips(); renderGrid(); }));
  for (const key of CLASS_ORDER) {
    if (!counts[key]) continue;
    cnav.appendChild(chip(key, classFilter === key,
      () => { classFilter = key; renderChips(); renderGrid(); }));
  }
  const sbar = document.getElementById("sortbar");
  sbar.innerHTML = "";
  const lab = document.createElement("span");
  lab.className = "slabel";
  lab.textContent = "sort";
  sbar.appendChild(lab);
  for (const [key, label] of [["new", "newest"],
                              ["lo", "price: low to high"],
                              ["hi", "price: high to low"]]) {
    sbar.appendChild(chip(label, sortMode === key,
      () => { sortMode = key; renderChips(); renderGrid(); }));
  }
}

function visibleItems() {
  const q = (document.getElementById("search").value || "").toLowerCase();
  const out = [];
  for (const item of ITEMS) {
    if (mediaFilter !== "all" && catOf(item) !== mediaFilter) continue;
    if (classFilter !== "all" && classOf(item) !== classFilter) continue;
    if (q && !(item.title + " " + item.description + " " +
               (item.girl_name || "") + " " +
               (classOf(item) || "")).toLowerCase().includes(q)) continue;
    out.push(item);
  }
  if (sortMode === "lo") {
    out.sort((a, b) => (a.stars || 0) - (b.stars || 0));
  } else if (sortMode === "hi") {
    out.sort((a, b) => (b.stars || 0) - (a.stars || 0));
  }
  return out;
}

function renderGrid() {
  const grid = document.getElementById("grid");
  grid.innerHTML = "";
  const items = visibleItems();
  for (const item of items) {
    const owned = OWNED.has(item.id);
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="tile" style="${tileStyle(item)}">
        <span class="kind">${kindLabel(item)}</span>
        ${owned ? '<span class="owned">urs</span>' : ""}
        <span class="t-title"></span>
      </div>
      <div class="meta">
        <span class="name"></span>
        ${item.girl_name ? '<span class="gname"></span>' : ""}
        <span class="price ${owned ? "owned" : ""}">${owned ? "urs" : ""}</span>
      </div>
      <div class="desc"></div>`;
    card.querySelector(".t-title").textContent = item.title;
    card.querySelector(".name").textContent = item.title;
    if (item.girl_name) {
      card.querySelector(".gname").textContent =
        item.girl_name + " " + (item.girl_heart || "");
    }
    if (!owned) {
      card.querySelector(".price").textContent = priceLabel(item);
    }
    card.querySelector(".desc").textContent = item.description || "";
    card.onclick = () => openDetail(item);
    grid.appendChild(card);
  }
  document.getElementById("empty").hidden = items.length > 0;
}

function openDetail(item) {
  current = item;
  const owned = OWNED.has(item.id);
  const tile = document.getElementById("d-tile");
  tile.setAttribute("style", tileStyle(item));
  tile.innerHTML = `<span class="kind">${kindLabel(item)}</span>` +
    (owned ? '<span class="owned">urs</span>' : "") +
    `<span class="t-title"></span>`;
  tile.querySelector(".t-title").textContent = item.title;
  const dg = document.getElementById("d-girl");
  if (item.girl_name) {
    dg.hidden = false;
    dg.textContent = "with " + item.girl_name + " " + (item.girl_heart || "");
  } else {
    dg.hidden = true;
    dg.textContent = "";
  }
  document.getElementById("d-title").textContent = item.title;
  document.getElementById("d-desc").textContent = item.description || "";
  document.getElementById("d-price").textContent =
    owned ? "this one is already urs" : priceLabel(item);
  const buy = document.getElementById("buy");
  if (IS_TMC) {
    buy.textContent = owned ? "open it in her chat"
                            : `see it with ${item.girl_name}`;
    buy.className = "buy" + (owned ? " owned" : "");
    buy.disabled = !item.buyable || !item.bot;
    document.getElementById("buy-note").textContent = item.buyable
      ? "her bot chat opens, and it lands right there for u"
      : "this one is not in here yet";
  } else {
    buy.textContent = owned ? "open it in our chat" : "bring it into our chat";
    buy.className = "buy" + (owned ? " owned" : "");
    buy.disabled = !item.buyable;
    document.getElementById("buy-note").textContent = item.buyable
      ? "it lands right here in our chat, locked until u unlock it"
      : "this one is not in here yet";
  }
  document.getElementById("detail").hidden = false;
  if (tg && tg.HapticFeedback) tg.HapticFeedback.selectionChanged();
}

function closeDetail() {
  document.getElementById("detail").hidden = true;
  current = null;
}

document.getElementById("close").onclick = closeDetail;
document.getElementById("detail").addEventListener("click", (e) => {
  if (e.target.id === "detail") closeDetail();
});
document.getElementById("search").addEventListener("input", renderGrid);
document.getElementById("buy").onclick = () => {
  if (!current) return;
  const note = document.getElementById("buy-note");
  if (IS_TMC) {
    if (!current.bot) return;
    const url = "https://t.me/" + current.bot;
    if (tg && tg.openLink) tg.openLink(url);
    else window.open(url, "_blank");
    note.textContent = "her bot chat is opening now";
    return;
  }
  if (!tg || !tg.initData) {
    note.textContent = "open this from my bot chat to see it";
    return;
  }
  tg.sendData(JSON.stringify(
    { action: "buy", girl: GIRL, item_id: current.id }));
  note.textContent = "sent - it is landing in our chat now";
  if (tg.HapticFeedback) tg.HapticFeedback.notificationOccurred("success");
  setTimeout(() => { if (tg.close) tg.close(); }, 700);
};

(async function init() {
  if (IS_TMC) {
    document.getElementById("title-text").textContent = "The Model Collective";
    document.getElementById("sub").textContent =
      "every girl in one place, all their naughty pics n videos. tap a piece, and she brings it right into her bot chat for u";
    document.title = "The Model Collective";
  }
  try {
    const data = await loadCatalog();
    ITEMS = data.items || [];
    document.getElementById("heart").textContent = data.heart || "";
    if (!IS_TMC) document.title = "see my naughty pics n videos";
  } catch (e) {
    const n = document.getElementById("note");
    n.hidden = false;
    n.textContent = IS_TMC
      ? "could not load just now - try again in a moment"
      : "could not load just now - the See my pics button in the chat still works";
    return;
  }
  renderChips();
  renderGrid();
  await loadOwned();
  renderGrid();
})();
