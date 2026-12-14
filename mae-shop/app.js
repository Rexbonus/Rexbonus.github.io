"use strict";
/* Mae mini app storefront. One build, per-girl by ?girl= config.
   Data: same-origin API when the house server hosts the app
   (api/catalog, api/owned); static fallback catalog.<girl>.json when
   the app is hosted as plain files (badges then stay hidden unless
   window.APP_API_BASE points at the API). Buy: Telegram sendData back
   to the bot, which runs its normal buy gate and forwards her paid
   channel post into the chat. The delivery pipe never changes. */
const tg = (window.Telegram && window.Telegram.WebApp) || null;
const params = new URLSearchParams(location.search);
const GIRL = params.get("girl") || "mae";
const IS_TMC = GIRL === "tmc";
const API_BASE = window.APP_API_BASE || "";

let ITEMS = [];
let OWNED = new Set();
let filter = "all";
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

function renderChips() {
  const cats = [["all", "all"], ["photo", "pics"], ["video", "videos"],
                ["bundle", "bundles"]];
  const present = new Set(ITEMS.map(catOf));
  const nav = document.getElementById("chips");
  nav.innerHTML = "";
  for (const [key, label] of cats) {
    if (key !== "all" && !present.has(key)) continue;
    const b = document.createElement("button");
    b.className = "chip" + (filter === key ? " on" : "");
    b.textContent = label;
    b.onclick = () => { filter = key; renderChips(); renderGrid(); };
    nav.appendChild(b);
  }
}

function renderGrid() {
  const q = (document.getElementById("search").value || "").toLowerCase();
  const grid = document.getElementById("grid");
  grid.innerHTML = "";
  let shown = 0;
  for (const item of ITEMS) {
    if (filter !== "all" && catOf(item) !== filter) continue;
    if (q && !(item.title + " " + item.description + " " +
               (item.girl_name || "")).toLowerCase().includes(q)) continue;
    shown++;
    const owned = OWNED.has(item.id);
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="tile" style="${tileStyle(item)}">
        <span class="kind">${kindLabel(item)}</span>
        ${owned ? '<span class="owned">owned</span>' : ""}
        <span class="t-title"></span>
      </div>
      <div class="meta">
        <span class="name"></span>
        ${item.girl_name ? '<span class="gname"></span>' : ""}
        <span class="price ${owned ? "owned" : ""}">${owned ? "owned" : item.stars + " Stars"}</span>
      </div>`;
    card.querySelector(".t-title").textContent = item.title;
    card.querySelector(".name").textContent = item.title;
    if (item.girl_name) {
      card.querySelector(".gname").textContent =
        item.girl_name + " " + (item.girl_heart || "");
    }
    card.onclick = () => openDetail(item);
    grid.appendChild(card);
  }
  document.getElementById("empty").hidden = shown > 0;
}

function openDetail(item) {
  current = item;
  const owned = OWNED.has(item.id);
  const tile = document.getElementById("d-tile");
  tile.setAttribute("style", tileStyle(item));
  tile.innerHTML = `<span class="kind">${kindLabel(item)}</span>` +
    (owned ? '<span class="owned">owned</span>' : "") +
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
    owned ? "u already own this one" : item.stars + " Stars";
  const buy = document.getElementById("buy");
  if (IS_TMC) {
    buy.textContent = owned ? "open it in her chat"
                            : `get it from ${item.girl_name} - ${item.stars} Stars`;
    buy.className = "buy" + (owned ? " owned" : "");
    buy.disabled = !item.buyable || !item.bot;
    document.getElementById("buy-note").textContent = item.buyable
      ? "her own shop opens in her bot chat, same piece, same price"
      : "checkout for this one is not open here yet";
  } else {
    buy.textContent = owned ? "open it in our chat" : `buy - ${item.stars} Stars`;
    buy.className = "buy" + (owned ? " owned" : "");
    buy.disabled = !item.buyable;
    document.getElementById("buy-note").textContent = item.buyable
      ? "it lands right here in our chat, locked until u unlock it"
      : "checkout for this one is not open here yet";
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
    note.textContent = "her shop is opening in her bot chat now";
    return;
  }
  if (!tg || !tg.initData) {
    note.textContent = "open this shop from my bot chat to buy";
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
      "every girl and every catalog in one place. tap a piece, and her own shop opens in her bot chat to finish the buy";
    document.title = "The Model Collective";
  }
  try {
    const data = await loadCatalog();
    ITEMS = data.items || [];
    document.getElementById("heart").textContent = data.heart || "";
    if (!IS_TMC) document.title = "my catalog";
  } catch (e) {
    const n = document.getElementById("note");
    n.hidden = false;
    n.textContent = IS_TMC
      ? "the catalogs could not load just now - try again in a moment"
      : "my catalog could not load just now - the Catalog button in the chat still works";
    return;
  }
  renderChips();
  renderGrid();
  await loadOwned();
  renderGrid();
})();
