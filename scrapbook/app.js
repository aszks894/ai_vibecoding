/* Paper Trail — a digital scrapbook.
   Everything is stored locally in the browser (IndexedDB), including uploaded images. */

const $ = (s, el = document) => el.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------------- storage ---------------- */
const DB = {
  _db: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const req = indexedDB.open("paper-trail", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("books", { keyPath: "id" });
      req.onsuccess = () => res((this._db = req.result));
      req.onerror = () => rej(req.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction("books", mode);
      const r = fn(t.objectStore("books"));
      t.oncomplete = () => res(r && r.result);
      t.onerror = () => rej(t.error);
    });
  },
  all() { return this.tx("readonly", (s) => s.getAll()); },
  put(book) { return this.tx("readwrite", (s) => s.put(book)); },
  del(id) { return this.tx("readwrite", (s) => s.delete(id)); },
};

/* ---------------- presets ---------------- */
const BG_PRESETS = {
  kraft: { name: "Kraft", css: "radial-gradient(rgba(120,80,40,.10) 1px, transparent 1.5px) 0 0/7px 7px, radial-gradient(rgba(255,255,255,.12) 1px, transparent 1.5px) 3px 4px/9px 9px, #c9a77c" },
  grid: { name: "Grid", css: "linear-gradient(#d9e6ef 1px, transparent 1px) 0 0/24px 24px, linear-gradient(90deg, #d9e6ef 1px, transparent 1px) 0 0/24px 24px, #fffdf7" },
  dots: { name: "Dots", css: "radial-gradient(#e2c6a4 1.3px, transparent 1.6px) 0 0/22px 22px, #fdf6ec" },
  lined: { name: "Notebook", css: "linear-gradient(90deg, transparent 58px, #f2a7a7 58px, #f2a7a7 60px, transparent 60px), repeating-linear-gradient(#fffef9 0 27px, #bfd6ea 27px 28px)" },
  gingham: { name: "Gingham", css: "linear-gradient(90deg, rgba(240,150,170,.35) 50%, transparent 50%) 0 0/36px 36px, linear-gradient(rgba(240,150,170,.35) 50%, transparent 50%) 0 0/36px 36px, #fff7f8" },
  cork: { name: "Cork", css: "radial-gradient(#8b5e34 1px, transparent 2px) 0 0/11px 13px, radial-gradient(#e0b582 1.5px, transparent 2px) 5px 6px/14px 10px, #c08a55" },
  night: { name: "Starry", css: "radial-gradient(#fff 1px, transparent 1.6px) 0 0/90px 70px, radial-gradient(rgba(255,255,255,.7) 1px, transparent 1.5px) 40px 30px/120px 110px, radial-gradient(circle at 30% 20%, #3b4a7a, #1b2140 70%)" },
  sage: { name: "Sage linen", css: "repeating-linear-gradient(0deg, rgba(255,255,255,.08) 0 2px, transparent 2px 4px), repeating-linear-gradient(90deg, rgba(0,0,0,.03) 0 2px, transparent 2px 4px), #c8d5b9" },
  blush: { name: "Blush", css: "radial-gradient(circle at 20% 20%, #ffe3ea, transparent 50%), radial-gradient(circle at 80% 80%, #ffd9c7, transparent 50%), #fdeee9" },
  lavender: { name: "Lavender", css: "linear-gradient(160deg, #e9defa, #fbe4f1)" },
  sky: { name: "Sky", css: "radial-gradient(ellipse at 20% 30%, #fff 0 8%, transparent 9%), radial-gradient(ellipse at 70% 20%, #fff 0 6%, transparent 7%), linear-gradient(#a8d8f0, #e3f4fb)" },
  stripes: { name: "Candy stripe", css: "repeating-linear-gradient(45deg, #fff5e6 0 18px, #ffe0c2 18px 36px)" },
};

const FRAMES = [
  ["polaroid", "Polaroid"], ["tape", "Taped"], ["classic", "Wood"],
  ["film", "Film"], ["vintage", "Vintage"], ["stamp", "Stamp"],
  ["circle", "Circle"], ["heart", "Heart"], ["none", "None"],
];
const TEXT_STYLES = [
  ["sticky", "Sticky"], ["pink", "Pink"], ["paper", "Lined"],
  ["plain", "Plain"], ["label", "Label"], ["ticket", "Ticket"],
];
const STICKERS = ["🌸", "🌷", "🌻", "🍀", "⭐", "✨", "🌙", "☀️", "🌈", "❤️", "💌", "🎀", "🦋", "🐝", "🍓", "🍒", "☕", "🎈", "📸", "✈️", "🐚", "🌊", "🎵", "🍰", "🧸"];

/* ---------------- state ---------------- */
let books = [];
let book = null;      // current scrapbook
let pageIdx = 0;
let selectedId = null;
let saveTimer = null;

const page = () => book.pages[pageIdx];
const findItem = (id) => page().items.find((i) => i.id === id);
const selected = () => (selectedId ? findItem(selectedId) : null);

function save() {
  if (!book) return;
  book.updated = Date.now();
  clearTimeout(saveTimer);
  const snapshot = book;
  saveTimer = setTimeout(() => DB.put(snapshot).catch((e) => alert("Could not save: " + e.message)), 300);
}

function newPage(bg = { type: "preset", value: "dots" }) {
  return { id: uid(), bg, items: [] };
}

/* ---------------- images ---------------- */
function readFile(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
}

/** Downscale big images so the scrapbook stays light. Returns {src, ratio}. */
async function loadImage(file, max = 1600) {
  const url = await readFile(file);
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("Not a readable image: " + file.name));
    i.src = url;
  });
  const ratio = img.naturalHeight / img.naturalWidth;
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  if (scale === 1 && file.size < 900_000) return { src: url, ratio };
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const keepAlpha = file.type === "image/png" || file.type === "image/webp" || file.type === "image/gif";
  return { src: keepAlpha ? c.toDataURL("image/webp", 0.9) : c.toDataURL("image/jpeg", 0.86), ratio };
}

/* ---------------- rendering ---------------- */
function bgCss(bg) {
  if (bg.type === "preset") return (BG_PRESETS[bg.value] || BG_PRESETS.dots).css;
  if (bg.type === "color") return bg.value;
  if (bg.type === "image") return `center / cover no-repeat url("${bg.value}")`;
  return "#fff";
}

function applyStyle(el, item) {
  el.style.left = item.x + "%";
  el.style.top = item.y + "%";
  el.style.width = item.w + "%";
  el.style.transform = `rotate(${item.rot}deg)`;
  el.style.zIndex = item.z;
  if (item.type === "sticker") el.querySelector(".body").style.fontSize = item.w * 0.82 + "cqw";
}

function renderItem(item) {
  const el = document.createElement("div");
  el.className = "item " + item.type;
  el.dataset.id = item.id;
  const body = document.createElement("div");
  body.className = "body";

  if (item.type === "photo") {
    el.classList.add("frame-" + item.frame);
    const img = document.createElement("img");
    img.src = item.src;
    img.alt = item.title || "photo";
    img.draggable = false;
    body.appendChild(img);
    const cap = document.createElement("div");
    cap.className = "caption";
    cap.textContent = item.title || "";
    body.appendChild(cap);
  } else if (item.type === "text") {
    el.classList.add("text-" + item.style);
    body.textContent = item.text;
  } else if (item.type === "sticker") {
    body.textContent = item.emoji;
  }
  el.appendChild(body);

  // hover bubble: title + note
  const title = item.type === "photo" ? item.title : item.type === "text" ? item.title : "";
  const note = item.note || "";
  if (title || note) {
    const b = document.createElement("div");
    b.className = "bubble";
    if (title) { const t = document.createElement("b"); t.textContent = title; b.appendChild(t); }
    if (note) b.appendChild(document.createTextNode(note));
    el.appendChild(b);
  }

  const rz = document.createElement("div"); rz.className = "handle resize"; el.appendChild(rz);
  const rt = document.createElement("div"); rt.className = "handle rotate"; el.appendChild(rt);

  applyStyle(el, item);
  if (item.id === selectedId) el.classList.add("selected");
  return el;
}

function renderPageInto(el, pg) {
  el.style.background = bgCss(pg.bg);
  el.innerHTML = "";
  [...pg.items].sort((a, b) => a.z - b.z).forEach((it) => el.appendChild(renderItem(it)));
}

function rerenderItem(item) {
  const old = $(`#page .item[data-id="${item.id}"]`);
  if (old) old.replaceWith(renderItem(item));
}

/* ---------------- library ---------------- */
async function showLibrary() {
  book = null;
  selectedId = null;
  $("#editor").classList.add("hidden");
  $("#library").classList.remove("hidden");
  books = (await DB.all()).sort((a, b) => b.updated - a.updated);
  const shelf = $("#shelf");
  shelf.innerHTML = "";
  $("#emptyShelf").classList.toggle("hidden", books.length > 0);

  for (const b of books) {
    const card = document.createElement("article");
    card.className = "book";
    card.innerHTML = `
      <div class="book-cover"><div class="page"></div></div>
      <div class="book-info">
        <div><h2></h2><small></small></div>
        <div class="book-actions">
          <button data-act="rename" title="Rename">✏️</button>
          <button data-act="delete" title="Delete">🗑️</button>
        </div>
      </div>`;
    renderPageInto($(".page", card), b.pages[0]);
    $("h2", card).textContent = b.title;
    const n = b.pages.length;
    const photos = b.pages.reduce((s, p) => s + p.items.filter((i) => i.type === "photo").length, 0);
    $("small", card).textContent = `${n} page${n > 1 ? "s" : ""} · ${photos} photo${photos !== 1 ? "s" : ""} · ${new Date(b.updated).toLocaleDateString()}`;

    card.addEventListener("click", async (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "rename") {
        const t = prompt("Rename scrapbook:", b.title);
        if (t && t.trim()) { b.title = t.trim(); b.updated = Date.now(); await DB.put(b); showLibrary(); }
      } else if (act === "delete") {
        if (confirm(`Delete "${b.title}"? This can't be undone.`)) { await DB.del(b.id); showLibrary(); }
      } else {
        openBook(b);
      }
    });
    shelf.appendChild(card);
  }
}

/* new scrapbook dialog */
let newBg = "dots";
function buildSwatches(container, active, onPick) {
  container.innerHTML = "";
  for (const [key, p] of Object.entries(BG_PRESETS)) {
    const s = document.createElement("button");
    s.type = "button";
    s.className = "swatch" + (key === active ? " active" : "");
    s.title = p.name;
    s.style.background = p.css;
    s.addEventListener("click", () => {
      container.querySelectorAll(".swatch").forEach((x) => x.classList.remove("active"));
      s.classList.add("active");
      onPick(key);
    });
    container.appendChild(s);
  }
}

$("#newBookBtn").addEventListener("click", () => {
  $("#newTitle").value = "";
  newBg = "dots";
  buildSwatches($("#newBgPresets"), newBg, (k) => (newBg = k));
  $("#newDialog").showModal();
});

$("#newDialog").addEventListener("close", async () => {
  if ($("#newDialog").returnValue !== "ok") return;
  const b = {
    id: uid(),
    title: $("#newTitle").value.trim() || "Untitled scrapbook",
    created: Date.now(),
    updated: Date.now(),
    pages: [newPage({ type: "preset", value: newBg })],
  };
  await DB.put(b);
  openBook(b);
});

/* ---------------- editor ---------------- */
const pageEl = $("#page");
pageEl.classList.add("editor-page");

function openBook(b) {
  book = b;
  pageIdx = 0;
  selectedId = null;
  $("#library").classList.add("hidden");
  $("#editor").classList.remove("hidden");
  $("#bookTitle").value = book.title;
  renderEditor();
}

function renderEditor(flip) {
  renderPageInto(pageEl, page());
  if (page().items.length === 0) {
    const h = document.createElement("div");
    h.className = "page-empty-hint";
    h.textContent = "drop photos here or use the tools on the left ✿";
    pageEl.appendChild(h);
  }
  if (flip) {
    pageEl.classList.remove("flip-next", "flip-prev");
    void pageEl.offsetWidth;
    pageEl.classList.add(flip);
  }
  $("#pageLabel").textContent = `Page ${pageIdx + 1} / ${book.pages.length}`;
  $("#prevPage").disabled = pageIdx === 0;
  $("#nextPage").disabled = pageIdx === book.pages.length - 1;
  $("#delPage").disabled = book.pages.length === 1;
  markBgSwatch();
  updateInspector();
}

function markBgSwatch() {
  const bg = page().bg;
  $("#bgPresets").querySelectorAll(".swatch").forEach((s, i) => {
    s.classList.toggle("active", bg.type === "preset" && Object.keys(BG_PRESETS)[i] === bg.value);
  });
  if (bg.type === "color") $("#bgColor").value = bg.value;
}

$("#bookTitle").addEventListener("input", (e) => { book.title = e.target.value || "Untitled scrapbook"; save(); });
$("#backBtn").addEventListener("click", async () => {
  clearTimeout(saveTimer);
  if (book) await DB.put(book);
  showLibrary();
});

$("#prevPage").addEventListener("click", () => { if (pageIdx > 0) { pageIdx--; selectedId = null; renderEditor("flip-prev"); } });
$("#nextPage").addEventListener("click", () => { if (pageIdx < book.pages.length - 1) { pageIdx++; selectedId = null; renderEditor("flip-next"); } });
$("#addPage").addEventListener("click", () => {
  book.pages.splice(pageIdx + 1, 0, newPage({ ...page().bg }));
  pageIdx++;
  selectedId = null;
  save();
  renderEditor("flip-next");
});
$("#delPage").addEventListener("click", () => {
  if (book.pages.length < 2) return;
  if (page().items.length && !confirm("Delete this page and everything on it?")) return;
  book.pages.splice(pageIdx, 1);
  pageIdx = Math.max(0, pageIdx - 1);
  selectedId = null;
  save();
  renderEditor("flip-prev");
});

/* --- tools: background --- */
buildSwatches($("#bgPresets"), null, (key) => {
  page().bg = { type: "preset", value: key };
  pageEl.style.background = bgCss(page().bg);
  save();
});
$("#bgColor").addEventListener("input", (e) => {
  page().bg = { type: "color", value: e.target.value };
  pageEl.style.background = bgCss(page().bg);
  markBgSwatch();
  save();
});
$("#bgInput").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const { src } = await loadImage(f, 2000);
    page().bg = { type: "image", value: src };
    pageEl.style.background = bgCss(page().bg);
    markBgSwatch();
    save();
  } catch (err) { alert(err.message); }
});

/* --- tools: add stuff --- */
function topZ() { return page().items.reduce((m, i) => Math.max(m, i.z), 0) + 1; }
const randRot = (n = 6) => Math.round((Math.random() * 2 - 1) * n);

function addItem(item) {
  page().items.push(item);
  selectedId = item.id;
  save();
  renderEditor();
}

async function addPhotos(files, at) {
  const imgs = [...files].filter((f) => f.type.startsWith("image/"));
  let k = 0;
  for (const f of imgs) {
    try {
      const { src, ratio } = await loadImage(f);
      const w = 28;
      const hPct = w * ratio * (4 / 3); // approximate height as % of page height
      const x = at ? at.x - w / 2 + k * 3 : 10 + ((page().items.length * 9) % 55);
      const y = at ? at.y - hPct / 2 + k * 3 : 10 + ((page().items.length * 7) % 40);
      addItem({
        id: uid(), type: "photo", src, ratio,
        x: clamp(x, -5, 95), y: clamp(y, -5, 90), w, rot: randRot(),
        z: topZ(), frame: "polaroid",
        title: f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 40),
        note: "",
      });
      k++;
    } catch (err) { alert(err.message); }
  }
}

$("#photoInput").addEventListener("change", (e) => { addPhotos(e.target.files); e.target.value = ""; });

$("#addText").addEventListener("click", () => addItem({
  id: uid(), type: "text", text: "write something sweet…", style: "sticky",
  x: 35, y: 35, w: 26, rot: randRot(4), z: topZ(), title: "", note: "",
}));

STICKERS.forEach((emoji) => {
  const b = document.createElement("button");
  b.textContent = emoji;
  b.title = "Add sticker";
  b.addEventListener("click", () => addItem({
    id: uid(), type: "sticker", emoji,
    x: 40 + Math.random() * 20, y: 35 + Math.random() * 20, w: 8, rot: randRot(15), z: topZ(), note: "",
  }));
  $("#stickers").appendChild(b);
});

/* drag & drop files onto the page */
pageEl.addEventListener("dragover", (e) => { e.preventDefault(); pageEl.classList.add("drop-over"); });
pageEl.addEventListener("dragleave", () => pageEl.classList.remove("drop-over"));
pageEl.addEventListener("drop", (e) => {
  e.preventDefault();
  pageEl.classList.remove("drop-over");
  const r = pageEl.getBoundingClientRect();
  addPhotos(e.dataTransfer.files, { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
});

/* --- selection, move, resize, rotate --- */
function select(id) {
  selectedId = id;
  pageEl.querySelectorAll(".item").forEach((el) => el.classList.toggle("selected", el.dataset.id === id));
  updateInspector();
}

pageEl.addEventListener("pointerdown", (e) => {
  const itemEl = e.target.closest(".item");
  if (!itemEl) {
    if (document.activeElement?.isContentEditable) document.activeElement.blur();
    select(null);
    return;
  }
  if (e.target.closest('[contenteditable="true"]')) return; // let text editing happen
  e.preventDefault();
  const item = findItem(itemEl.dataset.id);
  select(item.id);
  itemEl.classList.add("selected");

  const rect = pageEl.getBoundingClientRect();
  const mode = e.target.classList.contains("resize") ? "resize" : e.target.classList.contains("rotate") ? "rotate" : "move";
  const start = { x: e.clientX, y: e.clientY, ix: item.x, iy: item.y, iw: item.w };
  const ir = itemEl.getBoundingClientRect();
  const center = { x: ir.left + ir.width / 2, y: ir.top + ir.height / 2 };
  let moved = false;
  itemEl.setPointerCapture(e.pointerId);
  itemEl.classList.add("dragging");

  const onMove = (ev) => {
    const dxp = ev.clientX - start.x, dyp = ev.clientY - start.y;
    if (Math.abs(dxp) + Math.abs(dyp) > 2) moved = true;
    if (mode === "move") {
      item.x = clamp(start.ix + (dxp / rect.width) * 100, -20, 110);
      item.y = clamp(start.iy + (dyp / rect.height) * 100, -20, 110);
    } else if (mode === "resize") {
      const a = (item.rot * Math.PI) / 180;
      const along = dxp * Math.cos(a) + dyp * Math.sin(a); // project onto item's x-axis
      item.w = clamp(start.iw + (along / rect.width) * 100, 3, 100);
    } else {
      let deg = (Math.atan2(ev.clientY - center.y, ev.clientX - center.x) * 180) / Math.PI + 90;
      if (deg > 180) deg -= 360;
      if (Math.abs(deg) < 3) deg = 0; // snap straight
      item.rot = Math.round(deg);
    }
    applyStyle(itemEl, item);
    if (mode === "rotate") syncRot();
  };
  const onUp = () => {
    itemEl.removeEventListener("pointermove", onMove);
    itemEl.removeEventListener("pointerup", onUp);
    itemEl.removeEventListener("pointercancel", onUp);
    itemEl.classList.remove("dragging");
    if (moved) save();
  };
  itemEl.addEventListener("pointermove", onMove);
  itemEl.addEventListener("pointerup", onUp);
  itemEl.addEventListener("pointercancel", onUp);
});

/* double-click text to edit */
pageEl.addEventListener("dblclick", (e) => {
  const itemEl = e.target.closest(".item.text");
  if (!itemEl) return;
  const item = findItem(itemEl.dataset.id);
  const body = $(".body", itemEl);
  body.contentEditable = "true";
  body.focus();
  document.getSelection().selectAllChildren(body);
  body.addEventListener("blur", () => {
    body.contentEditable = "false";
    item.text = body.innerText.trim() || "…";
    save();
  }, { once: true });
});

document.addEventListener("keydown", (e) => {
  if (!book || $("#editor").classList.contains("hidden")) return;
  const typing = e.target.matches("input, textarea") || e.target.isContentEditable;
  if (typing) {
    if (e.key === "Escape") e.target.blur();
    return;
  }
  const it = selected();
  if ((e.key === "Delete" || e.key === "Backspace") && it) { e.preventDefault(); removeSelected(); }
  else if (e.key === "Escape") select(null);
  else if (it && e.key.startsWith("Arrow")) {
    e.preventDefault();
    const step = e.shiftKey ? 2 : 0.4;
    if (e.key === "ArrowLeft") it.x -= step;
    if (e.key === "ArrowRight") it.x += step;
    if (e.key === "ArrowUp") it.y -= step;
    if (e.key === "ArrowDown") it.y += step;
    applyStyle($(`#page .item[data-id="${it.id}"]`), it);
    save();
  } else if (e.key === "ArrowRight") $("#nextPage").click();
  else if (e.key === "ArrowLeft") $("#prevPage").click();
});

/* --- inspector --- */
function optionButtons(container, list, active, onPick) {
  container.innerHTML = "";
  for (const [key, label] of list) {
    const b = document.createElement("button");
    b.textContent = label;
    b.className = key === active ? "active" : "";
    b.addEventListener("click", () => {
      container.querySelectorAll("button").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      onPick(key);
    });
    container.appendChild(b);
  }
}

function syncRot() {
  const it = selected();
  if (!it) return;
  $("#itemRot").value = it.rot;
  $("#rotVal").textContent = it.rot + "°";
}

function updateInspector() {
  const it = selected();
  $("#inspEmpty").classList.toggle("hidden", !!it);
  $("#inspBody").classList.toggle("hidden", !it);
  if (!it) return;
  $("#inspKind").textContent = { photo: "Photo", text: "Text note", sticker: "Sticker" }[it.type];
  $("#inspBody").querySelectorAll("[data-for]").forEach((el) => {
    el.classList.toggle("hidden", !el.dataset.for.split(" ").includes(it.type));
  });
  $("#itemTitle").value = it.title || "";
  $("#itemNote").value = it.note || "";
  syncRot();
  if (it.type === "photo") optionButtons($("#frameOpts"), FRAMES, it.frame, (k) => { it.frame = k; rerenderItem(it); save(); });
  if (it.type === "text") optionButtons($("#textStyleOpts"), TEXT_STYLES, it.style, (k) => { it.style = k; rerenderItem(it); save(); });
}

$("#itemTitle").addEventListener("input", (e) => { const it = selected(); if (!it) return; it.title = e.target.value; rerenderItem(it); save(); });
$("#itemNote").addEventListener("input", (e) => { const it = selected(); if (!it) return; it.note = e.target.value; rerenderItem(it); save(); });
$("#itemRot").addEventListener("input", (e) => {
  const it = selected(); if (!it) return;
  it.rot = +e.target.value;
  $("#rotVal").textContent = it.rot + "°";
  applyStyle($(`#page .item[data-id="${it.id}"]`), it);
  save();
});
$("#toFront").addEventListener("click", () => { const it = selected(); if (!it) return; it.z = topZ(); renderEditor(); save(); });
$("#toBack").addEventListener("click", () => {
  const it = selected(); if (!it) return;
  const minZ = page().items.reduce((m, i) => Math.min(m, i.z), Infinity);
  it.z = minZ - 1;
  renderEditor(); save();
});
$("#dupItem").addEventListener("click", () => {
  const it = selected(); if (!it) return;
  addItem({ ...it, id: uid(), x: it.x + 3, y: it.y + 3, z: topZ() });
});
$("#replaceInput").addEventListener("change", async (e) => {
  const it = selected(); const f = e.target.files[0];
  e.target.value = "";
  if (!it || !f) return;
  try { Object.assign(it, await loadImage(f)); rerenderItem(it); save(); } catch (err) { alert(err.message); }
});
function removeSelected() {
  const it = selected(); if (!it) return;
  page().items = page().items.filter((i) => i.id !== it.id);
  selectedId = null;
  save();
  renderEditor();
}
$("#delItem").addEventListener("click", removeSelected);

/* make sure pending edits are flushed if the tab closes */
window.addEventListener("beforeunload", () => { if (book) { clearTimeout(saveTimer); DB.put(book); } });

/* ---------------- boot ---------------- */
showLibrary().catch((e) => {
  document.body.innerHTML = `<p style="padding:40px;font-family:sans-serif">Your browser blocked local storage (IndexedDB): ${e.message}</p>`;
});
