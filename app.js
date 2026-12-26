"use strict";
/* Just Us – Erinnerungs-App. Alle Daten bleiben auf dem Gerät (IndexedDB). */

const CFG = window.LOVE_CONFIG || {};
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, "0");
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const nf = new Intl.NumberFormat("de-DE");
const D = s => new Date(s);
const localISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const fmtDay = d => d.toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" });
const fmtShort = d => d.toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" });
const monthLabel = d => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const dayNum = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
const flag = cc => cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map(c => 0x1F1E6 + c.charCodeAt(0) - 65)) : "";
const plural = (n, one, many) => `${nf.format(n)} ${n === 1 ? one : many}`;
function fmtRange(a, b) {
  if (a.toDateString() === b.toDateString()) return fmtDay(a);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${a.getDate()}.–${fmtDay(b)}`;
  if (a.getFullYear() === b.getFullYear()) return `${a.getDate()}. ${MONTHS[a.getMonth()]} – ${fmtDay(b)}`;
  return `${fmtShort(a)} – ${fmtShort(b)}`;
}
function km(a, b) {
  const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lon - a.lon) * t;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const HEART_SVG = `<svg viewBox="0 0 32 29" aria-hidden="true"><path d="M16 28.5C6 20.6 0 15 0 8.6 0 3.8 3.7 0 8.4 0c3.2 0 5.9 1.7 7.6 4.3C17.7 1.7 20.4 0 23.6 0 28.3 0 32 3.8 32 8.6 32 15 26 20.6 16 28.5z"/></svg>`;

/* ---------- Speicher ---------- */
const DB = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open("unsere-liebe", 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore("photos", { keyPath: "id" }).createIndex("eventId", "eventId");
      d.createObjectStore("blobs", { keyPath: "id" });
      d.createObjectStore("events", { keyPath: "id" });
      d.createObjectStore("meta", { keyPath: "key" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = (stores, mode, fn) => open().then(d => new Promise((res, rej) => {
    const t = d.transaction(stores, mode); let out;
    const r = fn(...[].concat(stores).map(s => t.objectStore(s)));
    if (r && "onsuccess" in r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error);
  }));
  return {
    all: s => run(s, "readonly", st => st.getAll()),
    get: (s, k) => run(s, "readonly", st => st.get(k)),
    put: (s, v) => run(s, "readwrite", st => { [].concat(v).forEach(x => st.put(x)); }),
    del: (s, k) => run(s, "readwrite", st => { [].concat(k).forEach(x => st.delete(x)); }),
    clear: () => run(["photos", "blobs", "events", "meta"], "readwrite", (...ss) => { ss.forEach(s => s.clear()); }),
  };
})();

const S = { settings: { names: ["", ""], since: "", letterSeen: false }, events: [], photos: [], tab: "home", memMode: "time", mapYear: "all" };
let _idx = null;
const byEvent = () => {
  if (_idx) return _idx;
  _idx = new Map();
  S.photos.forEach(p => { if (!_idx.has(p.eventId)) _idx.set(p.eventId, []); _idx.get(p.eventId).push(p); });
  _idx.forEach(a => a.sort((x, y) => x.taken.localeCompare(y.taken)));
  return _idx;
};
const photosOf = id => byEvent().get(id) || [];
const evById = id => S.events.find(e => e.id === id);
function evRange(ev) { const ps = photosOf(ev.id); return ps.length ? [D(ps[0].taken), D(ps[ps.length - 1].taken)] : [D(ev.created), D(ev.created)]; }
const evCover = ev => (ev.cover && photosOf(ev.id).some(p => p.id === ev.cover)) ? ev.cover : (photosOf(ev.id)[0] || {}).id;
const sortedEvents = () => S.events.map(e => ({ e, r: evRange(e) })).sort((a, b) => b.r[0] - a.r[0]);
const saveSettings = () => DB.put("meta", { key: "settings", value: S.settings });
async function load() {
  const [m, ev, ph] = await Promise.all([DB.get("meta", "settings"), DB.all("events"), DB.all("photos")]);
  if (m) Object.assign(S.settings, m.value);
  S.firstRun = !m;
  if (!S.settings.since && CFG.since) S.settings.since = CFG.since;
  S.events = ev; S.photos = ph; _idx = null;
}

/* ---------- Bilder anzeigen ---------- */
const urlCache = new Map();
function blobURL(id, kind = "thumb") {
  const k = kind + ":" + id;
  if (!urlCache.has(k)) urlCache.set(k, DB.get("blobs", id).then(b => b && b[kind] ? URL.createObjectURL(b[kind]) : ""));
  return urlCache.get(k);
}
function forgetURLs(id) { ["thumb", "full"].forEach(k => { const p = urlCache.get(k + ":" + id); if (p) p.then(u => u && URL.revokeObjectURL(u)); urlCache.delete(k + ":" + id); }); }
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  const img = e.target; io.unobserve(img);
  blobURL(img.dataset.thumb, img.dataset.kind || "thumb").then(u => { if (u) { img.onload = () => img.classList.add("ok"); img.src = u; } });
}), { rootMargin: "400px" });
const hydrate = root => $$("img[data-thumb]", root).forEach(i => { if (!i.src) io.observe(i); });
const thumb = (id, kind = "thumb", cls = "") => id ? `<img class="${cls}" data-thumb="${esc(id)}" data-kind="${kind}" alt="">` : `<div class="${cls} noimg">♥</div>`;

/* ---------- UI-Grundbausteine ---------- */
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 2600); }
function openLayer(html, cls = "sheet") {
  const el = document.createElement("div");
  el.className = "layer " + cls;
  el.innerHTML = html;
  $("#layers").appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("open")));
  el.addEventListener("click", e => { if (e.target.closest("[data-close]")) closeLayer(el); });
  hydrate(el);
  return el;
}
function closeLayer(el) { if (!el || el._closing) return; el._closing = true; el.classList.remove("open"); setTimeout(() => { el.dispatchEvent(new Event("closed")); el.remove(); }, 280); }
const sheet = (inner, extra = "") => `<div class="backdrop" data-close></div><div class="panel ${extra}"><div class="grab"></div>${inner}</div>`;
function progress(text) {
  const el = openLayer(`<div class="prog-box"><div class="spin">${HEART_SVG}</div><div class="prog-text">${esc(text)}</div></div>`, "progress");
  return { set: t => { $(".prog-text", el).textContent = t; }, done: () => closeLayer(el) };
}
function ask(title, text, okLabel = "Ja", danger = false) {
  return new Promise(res => {
    const el = openLayer(sheet(`<h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>
      <div class="row-btns"><button class="btn ghost" data-a="no">Abbrechen</button><button class="btn ${danger ? "danger" : "primary"}" data-a="yes">${esc(okLabel)}</button></div>`));
    let v = false;
    el.addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b) { v = b.dataset.a === "yes"; closeLayer(el); } });
    el.addEventListener("closed", () => res(v));
  });
}
function refresh() {
  _idx = null;
  render();
  $$("#layers .layer").forEach(l => l._refresh && l._refresh());
  if (MAP) mapDirty = true;
}
function heartRain(n = 26) {
  const box = document.createElement("div"); box.className = "heart-rain";
  for (let i = 0; i < n; i++) {
    const s = document.createElement("span"); s.innerHTML = HEART_SVG;
    s.style.left = Math.random() * 100 + "%"; s.style.animationDelay = Math.random() * 1.6 + "s";
    s.style.setProperty("--sz", 14 + Math.random() * 22 + "px"); s.style.setProperty("--dx", (Math.random() * 80 - 40) + "px");
    box.appendChild(s);
  }
  document.body.appendChild(box); setTimeout(() => box.remove(), 5200);
}

/* ---------- Navigation ---------- */
function setTab(t) {
  S.tab = t;
  $$("#tabbar button").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
  $$(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + t));
  document.body.dataset.view = t;
  render();
  window.scrollTo(0, 0);
}
function render() { if (S.tab === "home") renderHome(); else if (S.tab === "map") renderMap(); else renderMemories(); }

/* ---------- Liebes-Zähler ---------- */
function diffParts(from, to) {
  if (to < from) return { y: 0, m: 0, d: 0, h: 0, mi: 0, s: 0 };
  let y = to.getFullYear() - from.getFullYear(), m = to.getMonth() - from.getMonth(), d = to.getDate() - from.getDate();
  let h = to.getHours() - from.getHours(), mi = to.getMinutes() - from.getMinutes(), s = to.getSeconds() - from.getSeconds();
  if (s < 0) { s += 60; mi--; } if (mi < 0) { mi += 60; h--; } if (h < 0) { h += 24; d--; }
  if (d < 0) { m--; d += new Date(to.getFullYear(), to.getMonth(), 0).getDate(); }
  if (m < 0) { m += 12; y--; }
  return { y, m, d, h, mi, s };
}
const MILESTONES = [100, 111, 200, 222, 300, 333, 365, 444, 500, 555, 666, 730, 777, 888, 999, 1000, 1111, 1212, 1500, 2000, 2222, 2500, 3000, 3333, 4000, 4444, 5000, 5555, 6000, 6666, 7000, 7777, 8000, 8888, 9000, 9999, 10000, 11111, 12345, 15000, 20000];

/* ---------- Engelszahlen & Vorhersage ---------- */
const ANGELS = {
  "000": ["Neuanfang", "Ein Kreis ohne Anfang und Ende – wie eure Liebe. Alles ist möglich, ihr steht am Beginn von etwas Großem."],
  "111": ["Wünsche werden wahr", "Eure Gedanken werden gerade Wirklichkeit. Denkt heute ganz bewusst an das, was ihr euch gemeinsam wünscht."],
  "222": ["Vertrauen", "Gleichgewicht und Harmonie: Ihr seid genau da, wo ihr sein sollt – zusammen. Vertraut darauf."],
  "333": ["Schutz", "Ihr seid nicht allein. Rückenwind und gute Kräfte begleiten euch auf eurem Weg."],
  "444": ["Fundament", "Was ihr zusammen aufbaut, steht auf festem Boden. Eure Liebe ist ein sicherer Ort."],
  "555": ["Veränderung", "Etwas Neues liegt in der Luft – und es wird schön. Bleibt offen für Überraschungen."],
  "666": ["Fürsorge", "Ein Zeichen, sich heute besonders liebevoll umeinander zu kümmern. Kleine Gesten zählen jetzt doppelt."],
  "777": ["Glück", "Fügung und Glück: Ihr habt euch nicht zufällig gefunden. Das Universum ist auf eurer Seite."],
  "888": ["Fülle", "Liebe, Freude und Gutes fließen zu euch. Was ihr einander schenkt, kommt vielfach zurück."],
  "999": ["Erfüllung", "Ein Kapitel rundet sich ab, damit ein noch schöneres beginnen kann."],
  "1111": ["Seelenverbindung", "Das stärkste Zeichen für Seelenverwandte. Wünsch dir was – jetzt hört jemand zu."],
  "1212": ["Gemeinsam wachsen", "Bleibt neugierig aufeinander. Ihr wachst aneinander und miteinander."]
};
const FORECASTS = [
  "Ein kleines Kompliment bringt heute mehr Freude, als du denkst.",
  "Eine Umarmung von mindestens 20 Sekunden macht heute alles leichter.",
  "Ein Lied wird dich heute ganz plötzlich an euch erinnern.",
  "Plant heute etwas Kleines fürs Wochenende – Vorfreude zählt doppelt.",
  "Ein gemeinsames Lachen wartet heute auf euch.",
  "Die Sterne stehen günstig für einen Spaziergang zu zweit.",
  "Heute ist ein guter Tag für ein neues Foto auf eurer Weltkarte.",
  "Jemand denkt gerade an dich – und lächelt dabei.",
  "Ein Kuss am Morgen bringt heute Glück für den ganzen Tag.",
  "Schau dir heute eine alte Erinnerung an – sie hat dir etwas zu sagen.",
  "Eine kleine Überraschung liegt in der Luft.",
  "Kocht heute zusammen – das Universum empfiehlt etwas mit viel Käse.",
  "Ein Traum, den ihr teilt, rückt heute ein Stück näher.",
  "Heute ist ein Tag für Geduld, Decken und Kuscheln.",
  "Sag heute einmal öfter „Ich liebe dich“ als sonst.",
  "Ein Reiseziel geht dir heute nicht aus dem Kopf – schreib es auf.",
  "Eure Energie ist heute besonders harmonisch.",
  "Ein ruhiger Abend zu zweit ist heute genau richtig.",
  "Ein kleines Missverständnis löst sich heute mit einem Lächeln.",
  "Das Glück versteckt sich heute im Kleinen – im Kaffee, im Blick, in der Hand, die du hältst.",
  "Die Karten sagen: Heute gewinnt, wer zuerst kuschelt.",
  "Ein Ort, an dem ihr noch nie wart, ruft nach euch.",
  "Heute ist ein perfekter Tag für einen kleinen Liebeszettel.",
  "Was du heute gibst, kommt doppelt zurück.",
  "Ein Gespräch heute Abend wird euch noch näher zusammenbringen.",
  "Heute bringt jemand dein Herz zum Hüpfen – rate mal, wer.",
  "Eine Nachricht von deinem Schatz macht heute deinen Tag.",
  "Die Sterne raten: Heute keine Diskussion übers Essen – einfach bestellen."
];
const isAngel = n => /^(\d)\1{2,}$/.test(String(n)) || n === 1212;
function dailySeed(salt) {
  const t = new Date(), s = `${t.getFullYear()}-${t.getMonth()}-${t.getDate()}|${S.settings.since}|${salt}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function todayAngel() {
  const keys = Object.keys(ANGELS), k = keys[dailySeed("a") % keys.length];
  return { num: k, title: ANGELS[k][0], text: ANGELS[k][1], fc: FORECASTS[dailySeed("f") % FORECASTS.length], energy: 82 + dailySeed("e") % 19 };
}
const angelKey = () => "angel-" + new Date().toDateString();
function angelCard() {
  const open = localStorage.getItem(angelKey()), a = todayAngel();
  if (!open) return `<button class="card angel closed" id="angel"><span class="angel-spark">✨</span><span><b>Deine Engelszahl für heute</b><span class="muted">Tippe, um deine Botschaft aufzudecken</span></span></button>`;
  return `<div class="card angel open" id="angel-open">
    <div class="card-label">Engelszahl des Tages <button class="link" id="angel-all">Alle Zahlen</button></div>
    <div class="angel-row"><div class="angel-num">${a.num}</div><div><b>${a.title}</b><p>${a.text}</p></div></div>
    <div class="angel-fc"><span>🔮 Liebesvorhersage</span><p>${a.fc}</p></div>
    <div class="mini-row"><span>Liebesenergie heute</span><b>${a.energy} %</b></div>
    <div class="bar"><i style="width:${a.energy}%"></i></div>
  </div>`;
}
function angelList() {
  openLayer(sheet(`<h3>Engelszahlen ✨</h3><p class="muted">Wiederholte Zahlen gelten als kleine Botschaften. Achtet mal darauf, wann sie euch begegnen – auf der Uhr, auf Schildern oder in eurem Zähler.</p>
    <div class="angel-list">${Object.entries(ANGELS).sort((a, b) => +a[0] - +b[0]).map(([k, [t, x]]) => `<div><b>${k}</b><span><strong>${t}</strong> – ${x}</span></div>`).join("")}</div>
    <div class="row-btns"><button class="btn primary" data-close>Schön ♥</button></div>`, "tall"));
}
let _lastMagic = "";
function checkMagicTime(now) {
  const hh = pad(now.getHours()), mm = pad(now.getMinutes()), t = hh + mm;
  const magic = hh === mm || t === "1234";
  if (!magic || _lastMagic === t) return;
  _lastMagic = t;
  toast(`${hh}:${mm} ✨ Engelszeit – wünsch dir was!`);
}
function loveInfo(now = new Date()) {
  const since = D(S.settings.since);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const sinceDay = new Date(since.getFullYear(), since.getMonth(), since.getDate());
  const days = Math.max(0, dayNum(today) - dayNum(sinceDay));
  let ann = new Date(now.getFullYear(), since.getMonth(), since.getDate());
  if (ann < today) ann = new Date(now.getFullYear() + 1, since.getMonth(), since.getDate());
  const annN = ann.getFullYear() - since.getFullYear(), annIn = dayNum(ann) - dayNum(today);
  const dim = (y, m) => new Date(y, m + 1, 0).getDate();
  let mo = new Date(now.getFullYear(), now.getMonth(), Math.min(since.getDate(), dim(now.getFullYear(), now.getMonth())));
  if (mo < today) { const nm = new Date(now.getFullYear(), now.getMonth() + 1, 1); mo = new Date(nm.getFullYear(), nm.getMonth(), Math.min(since.getDate(), dim(nm.getFullYear(), nm.getMonth()))); }
  const moN = (mo.getFullYear() - since.getFullYear()) * 12 + mo.getMonth() - since.getMonth(), moIn = dayNum(mo) - dayNum(today);
  const reached = MILESTONES.filter(n => n <= days), next = MILESTONES.find(n => n > days);
  const msDate = n => new Date(since.getFullYear(), since.getMonth(), since.getDate() + n);
  return { since, days, ann, annN, annIn, mo, moN, moIn, reached, next, msDate, future: sinceDay > today };
}
const CELLS = [["y", "Jahr", "Jahre"], ["m", "Monat", "Monate"], ["d", "Tag", "Tage"], ["h", "Stunde", "Stunden"], ["mi", "Minute", "Minuten"], ["s", "Sekunde", "Sekunden"]];
function tick() {
  if (!document.hidden) checkMagicTime(new Date());
  if (S.tab !== "home" || !S.settings.since || !$("#c-grid")) return;
  const now = new Date(), since = D(S.settings.since), p = diffParts(since, now);
  CELLS.forEach(([k, one, many]) => { const c = $("#c-" + k); if (c) { c.firstElementChild.textContent = p[k]; c.lastElementChild.textContent = p[k] === 1 ? one : many; } });
  const ms = Math.max(0, now - since);
  const t = $("#c-total"); if (t) t.textContent = `= ${nf.format(Math.floor(ms / 36e5))} Stunden · ${nf.format(Math.floor(ms / 6e4))} Minuten · ${nf.format(Math.floor(ms / 1e3))} Sekunden`;
}
setInterval(tick, 1000);

/* ---------- Start: "Wir" ---------- */
function renderHome() {
  const v = $("#view-home"), st = S.settings;
  const names = st.names.filter(Boolean).map(esc).join(` <span class="amp">&amp;</span> `);
  const countries = new Set(S.events.map(e => e.place && e.place.cc).filter(Boolean));
  const places = new Set(S.events.map(e => e.place && e.place.name).filter(Boolean));
  let h = `<header class="top"><span></span><button class="icon-btn" id="btn-settings" aria-label="Einstellungen">⚙︎</button></header>
  <div class="hero"><div class="hero-hearts">${Array.from({ length: 9 }, (_, i) => `<span style="--i:${i}">${HEART_SVG}</span>`).join("")}</div>
    <h1 class="script">Just Us</h1>${names ? `<div class="names">${names}</div>` : ""}`;
  let special = "";
  if (st.since) {
    const L = loveInfo();
    h += `<div class="bigheart">${HEART_SVG}<div class="bh-in"><div class="bh-num">${nf.format(L.days)}</div><div class="bh-lbl">${L.days === 1 ? "Tag" : "Tage"} zusammen</div></div></div>
      <div class="since">${L.future ? "Euer Start ist am" : "seit dem"} ${fmtDay(L.since)}</div></div>
      <div class="card counter"><div class="grid6" id="c-grid">${CELLS.map(([k]) => `<div class="cell" id="c-${k}"><b>0</b><span></span></div>`).join("")}</div><div class="total" id="c-total"></div></div>`;
    if (L.annIn === 0 && L.annN > 0) special = `Heute ist euer ${L.annN}. Jahrestag!`;
    else if (L.reached.length && dayNum(L.msDate(L.reached[L.reached.length - 1])) === dayNum(new Date())) {
      const n = L.reached[L.reached.length - 1];
      special = isAngel(n) ? `Heute: ${nf.format(n)} Tage – eine Engelszahl ✨` : `Heute: ${nf.format(n)} Tage zusammen!`;
    }
    const angelSub = L.days && ANGELS[String(L.days)] ? `${ANGELS[String(L.days)][0]}: ${ANGELS[String(L.days)][1]}` : "Alles Liebe für euch beide ♥";
    if (special) h += `<div class="card celebrate">${HEART_SVG}<div><b>${special}</b><span>${angelSub}</span></div></div>`;
    h += angelCard();
    const ap = Math.round((1 - L.annIn / 365) * 100);
    h += `<div class="card ann">
        <div class="card-label">Nächster Jahrestag</div>
        <div class="ann-row"><div class="ann-big">${L.annIn === 0 ? "Heute" : `${nf.format(L.annIn)}<small>${L.annIn === 1 ? " Tag" : " Tage"}</small>`}</div>
        <div class="ann-txt">${L.annN}. Jahrestag<br><span class="muted">${fmtDay(L.ann)}</span></div></div>
        <div class="bar"><i style="width:${Math.max(3, Math.min(100, ap))}%"></i></div>
        <div class="mini-row"><span>Nächster Monatstag</span><b>${L.moIn === 0 ? "heute" : `in ${plural(L.moIn, "Tag", "Tagen")}`} · ${L.moN} ${L.moN === 1 ? "Monat" : "Monate"}</b></div>
      </div>`;
    if (L.next) {
      const prev = L.reached.length ? L.reached[L.reached.length - 1] : 0, pct = Math.round((L.days - prev) / (L.next - prev) * 100);
      h += `<div class="card ms"><div class="card-label">Nächster Meilenstein</div>
        <div class="ms-next"><span class="ms-num">${nf.format(L.next)}</span><span>Tage zusammen${isAngel(L.next) ? ` <span class="angel-tag">✨ Engelszahl</span>` : ""}<br><span class="muted">am ${fmtDay(L.msDate(L.next))} · noch ${plural(L.next - L.days, "Tag", "Tage")}</span></span></div>
        <div class="bar"><i style="width:${Math.max(3, pct)}%"></i></div>
        ${L.reached.length ? `<div class="ms-done">${L.reached.slice().reverse().map(n => `<span class="chip done">${isAngel(n) ? "✨" : "✓"} ${nf.format(n)} Tage <small>${fmtShort(L.msDate(n))}</small></span>`).join("")}</div>` : ""}
      </div>`;
    }
  } else {
    h += `<p class="since">Tragt ein, seit wann ihr zusammen seid – dann zählt die App jeden Tag mit.</p><button class="btn primary" id="btn-setup">Startdatum eintragen ♥</button></div>`;
  }
  h += `<div class="stats">
      <button class="stat" data-go="memories"><b>${nf.format(S.events.length)}</b><span>Erlebnisse</span></button>
      <button class="stat" data-go="memories"><b>${nf.format(S.photos.length)}</b><span>Fotos</span></button>
      <button class="stat" data-go="map"><b>${nf.format(countries.size)}</b><span>${countries.size === 1 ? "Land" : "Länder"}</span></button>
      <button class="stat" data-go="map"><b>${nf.format(places.size)}</b><span>Orte</span></button></div>`;
  // Heute vor X Jahren
  const now = new Date(), md = `-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T`;
  const otd = S.photos.filter(p => p.taken.slice(4, 11) === md && +p.taken.slice(0, 4) < now.getFullYear());
  if (otd.length) {
    const yrs = [...new Set(otd.map(p => now.getFullYear() - +p.taken.slice(0, 4)))].sort((a, b) => a - b);
    h += `<div class="card otd"><div class="card-label">Heute vor ${yrs.map(y => y === 1 ? "1 Jahr" : y + " Jahren").join(" & ")}</div>
      <div class="otd-strip">${otd.slice(0, 12).map(p => `<button data-photo="${p.id}">${thumb(p.id)}</button>`).join("")}</div></div>`;
  }
  if (S.photos.length) {
    h += `<div class="card rnd" id="rnd"></div>`;
  } else {
    h += `<div class="card empty">${HEART_SVG}<h3>Eure erste Erinnerung</h3><p>Tippe auf <b>+</b> und wähle Fotos aus. Die App erkennt Datum und – wenn möglich – den Ort und sortiert alles nach Jahren, Monaten, Ländern und auf der Weltkarte.</p><button class="btn primary" id="btn-first">Fotos auswählen</button></div>`;
  }
  v.innerHTML = h;
  hydrate(v); tick();
  if (S.photos.length) randomMemory();
  if (special && !sessionStorage.getItem("rain" + new Date().toDateString())) { sessionStorage.setItem("rain" + new Date().toDateString(), 1); setTimeout(() => heartRain(), 400); }
}
function randomMemory() {
  const box = $("#rnd"); if (!box || !S.photos.length) return;
  const p = S.photos[Math.floor(Math.random() * S.photos.length)], ev = evById(p.eventId) || {};
  box.innerHTML = `<div class="card-label">Zufällige Erinnerung <button class="link" id="rnd-next">Noch eine ↻</button></div>
    <button class="rnd-img" data-photo="${p.id}">${thumb(p.id, "full")}<div class="rnd-cap"><b>${esc(ev.title || "")}</b><span>${fmtDay(D(p.taken))}${ev.place ? " · " + flag(ev.place.cc) + " " + esc(ev.place.name) : ""}</span></div></button>`;
  hydrate(box);
}

/* ---------- Weltkarte ---------- */
let MAP, MARKERS, COUNTRY_LAYER, WORLD, mapDirty = true, mapFitted = false;
// Weltkarte: Hintergrund ohne Beschriftung, Ländernamen setzt die App selbst auf Deutsch
const TILE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Terrain_Base/MapServer/tile/{z}/{y}/{x}";
const TILE_ATTR = 'Karte © Esri, USGS, NOAA · Grenzen © Natural Earth';
// Ortswahl: normale Karte mit Städten und Straßen
const PICK_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ISO_N2A = Object.fromEntries(("004AF 008AL 010AQ 012DZ 016AS 020AD 024AO 028AG 031AZ 032AR 036AU 040AT 044BS 048BH 050BD 051AM 052BB 056BE 060BM 064BT 068BO 070BA 072BW 074BV 076BR 084BZ 086IO 090SB 092VG 096BN 100BG 104MM 108BI 112BY 116KH 120CM 124CA 132CV 136KY 140CF 144LK 148TD 152CL 156CN 158TW 162CX 166CC 170CO 174KM 175YT 178CG 180CD 184CK 188CR 191HR 192CU 196CY 203CZ 204BJ 208DK 212DM 214DO 218EC 222SV 226GQ 231ET 232ER 233EE 234FO 238FK 239GS 242FJ 246FI 248AX 250FR 254GF 258PF 260TF 262DJ 266GA 268GE 270GM 275PS 276DE 288GH 292GI 296KI 300GR 304GL 308GD 312GP 316GU 320GT 324GN 328GY 332HT 334HM 336VA 340HN 344HK 348HU 352IS 356IN 360ID 364IR 368IQ 372IE 376IL 380IT 384CI 388JM 392JP 398KZ 400JO 404KE 408KP 410KR 414KW 417KG 418LA 422LB 426LS 428LV 430LR 434LY 438LI 440LT 442LU 446MO 450MG 454MW 458MY 462MV 466ML 470MT 474MQ 478MR 480MU 484MX 492MC 496MN 498MD 499ME 500MS 504MA 508MZ 512OM 516NA 520NR 524NP 528NL 531CW 533AW 534SX 540NC 548VU 554NZ 558NI 562NE 566NG 570NU 574NF 578NO 580MP 583FM 584MH 585PW 586PK 591PA 598PG 600PY 604PE 608PH 612PN 616PL 620PT 624GW 626TL 630PR 634QA 638RE 642RO 643RU 646RW 652BL 654SH 659KN 660AI 662LC 663MF 666PM 670VC 674SM 678ST 682SA 686SN 688RS 690SC 694SL 702SG 703SK 704VN 705SI 706SO 710ZA 716ZW 724ES 728SS 729SD 732EH 740SR 744SJ 748SZ 752SE 756CH 760SY 762TJ 764TH 768TG 772TK 776TO 780TT 784AE 788TN 792TR 795TM 796TC 798TV 800UG 804UA 807MK 818EG 826GB 831GG 832JE 833IM 834TZ 840US 850VI 854BF 858UY 860UZ 862VE 876WF 882WS 887YE 894ZM").split(" ").map(s => [s.slice(0, 3), s.slice(3)]));
const NAME_FIX = { "Kosovo": "Kosovo", "N. Cyprus": "Nordzypern", "Somaliland": "Somaliland", "Siachen Glacier": "", "Indian Ocean Ter.": "", "Ashmore and Cartier Is.": "" };
const SHORT_DE = { "Vereinigte Staaten": "USA", "Vereinigtes Königreich": "Großbritannien", "Palästinensische Autonomiegebiete": "Palästina", "Bosnien und Herzegowina": "Bosnien-Herzeg.", "Zentralafrikanische Republik": "Zentralafrika", "Demokratische Republik Kongo": "DR Kongo", "Kongo-Kinshasa": "DR Kongo", "Kongo-Brazzaville": "Kongo" };
let deNames;
function countryNameDe(f) {
  if (f.id && ISO_N2A[f.id]) {
    try { deNames = deNames || new Intl.DisplayNames(["de"], { type: "region" }); const n = deNames.of(ISO_N2A[f.id]); return SHORT_DE[n] || n; } catch (e) { }
  }
  return f.name in NAME_FIX ? NAME_FIX[f.name] : (f.name || "");
}
const WORLD_URL ="https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json";
function initMap() {
  MAP = L.map("map", { zoomControl: false, worldCopyJump: true, minZoom: 2, maxZoom: 18 }).setView([35, 15], 2);
  L.tileLayer(TILE_URL, {
    maxZoom: 16, maxNativeZoom: 13, attribution: TILE_ATTR
  }).addTo(MAP);
  MAP.attributionControl.setPrefix(false);
  MARKERS = L.layerGroup().addTo(MAP);
  // Farbverlauf zwischen Karte und Ländern, bleibt beim Verschieben ruhig stehen
  MAP.createPane("wash").style.zIndex = 250;
  const wash = L.DomUtil.create("div", "map-wash", MAP.getPane("wash"));
  const placeWash = () => { const s = MAP.getSize(); wash.style.width = s.x + "px"; wash.style.height = s.y + "px"; L.DomUtil.setPosition(wash, MAP.containerPointToLayerPoint([0, 0])); };
  MAP.on("move zoom resize viewreset", placeWash); placeWash();
  const zoomCls = () => $("#map").classList.toggle("zoomed", MAP.getZoom() >= 5);
  MAP.on("zoomend", zoomCls); zoomCls();
  MAP.createPane("labels").style.zIndex = 450;
  MAP.getPane("labels").style.pointerEvents = "none";
  LABELS = L.layerGroup().addTo(MAP);
  MAP.on("zoomend", drawLabels);
  MAP.createPane("borders").style.zIndex = 260;
  MAP.getPane("borders").style.pointerEvents = "none";
  loadWorld().then(w => {
    if (!w) return;
    L.geoJSON(w.map(f => ({ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: f.polys } })),
      { pane: "borders", interactive: false, style: { color: "#ffffff", weight: .8, opacity: .75, fill: false } }).addTo(MAP);
    drawLabels();
  });
}
let LABELS, labelData = null;
async function loadWorld() {
  if (!WORLD) { try { WORLD = topoFeatures(await (await fetch(WORLD_URL)).json(), "countries"); } catch (e) { return null; } }
  return WORLD;
}
// Deutsche Ländernamen: beim Herauszoomen nur große Länder, beim Hineinzoomen alle
function drawLabels() {
  if (!WORLD || !LABELS) return;
  if (!labelData) {
    labelData = WORLD.map(f => {
      let best = null, bestA = 0;
      f.polys.forEach(pl => {
        const r = pl[0]; if (!r || r.length < 3) return;
        let a = 0, cx = 0, cy = 0;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const k = r[j][0] * r[i][1] - r[i][0] * r[j][1]; a += k; cx += (r[j][0] + r[i][0]) * k; cy += (r[j][1] + r[i][1]) * k; }
        a /= 2; if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = [cy / (6 * a), cx / (6 * a)]; }
      });
      const name = countryNameDe(f);
      return best && name ? { f, name, pos: best, area: bestA * Math.cos(best[0] * Math.PI / 180) } : null;
    }).filter(Boolean);
  }
  const z = MAP.getZoom(), min = z <= 2 ? 250 : z === 3 ? 40 : z === 4 ? 6 : z === 5 ? 0.8 : 0;
  const visited = new Set(COUNTRY_LAYER ? COUNTRY_LAYER._visited || [] : []);
  LABELS.clearLayers();
  labelData.filter(d => d.area >= min).forEach(d => {
    const cls = "country-label" + (d.area > 250 && z <= 3 ? " big" : "") + (visited.has(d.f.id) ? " visited" : "");
    L.marker(d.pos, { pane: "labels", interactive: false, keyboard: false, icon: L.divIcon({ className: cls, iconSize: [0, 0], html: `<span>${esc(d.name)}</span>` }) }).addTo(LABELS);
  });
}
function topoFeatures(topo, name) {
  const tf = topo.transform;
  const arcs = topo.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(p => tf ? (x += p[0], y += p[1], [x * tf.scale[0] + tf.translate[0], y * tf.scale[1] + tf.translate[1]]) : p);
  });
  const arcPts = i => i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
  const ring = ids => {
    const out = []; ids.forEach((i, k) => { const p = arcPts(i); out.push(...(k ? p.slice(1) : p)); });
    // Sprünge über die Datumsgrenze glätten (sonst Striche quer über die Karte)
    for (let k = 1; k < out.length; k++) { let x = out[k][0]; while (x - out[k - 1][0] > 180) x -= 360; while (out[k - 1][0] - x > 180) x += 360; if (x !== out[k][0]) out[k] = [x, out[k][1]]; }
    return out;
  };
  return topo.objects[name].geometries.map(g => {
    const polys = g.type === "Polygon" ? [g.arcs.map(ring)] : g.type === "MultiPolygon" ? g.arcs.map(pl => pl.map(ring)) : [];
    const bb = [180, 90, -180, -90];
    polys.forEach(pl => pl[0] && pl[0].forEach(([x, y]) => { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }));
    return { id: g.id, name: g.properties && g.properties.name, polys, bb };
  });
}
function inRing(r, x, y) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function featureAt(lat, lon) {
  for (const f of WORLD) {
    if (lon < f.bb[0] || lon > f.bb[2] || lat < f.bb[1] || lat > f.bb[3]) continue;
    for (const pl of f.polys) { let inside = false; pl.forEach(r => { if (inRing(r, lon, lat)) inside = !inside; }); if (inside) return f; }
  }
  return null;
}
function featureNear(lat, lon) {
  let f = featureAt(lat, lon); if (f) return f;
  for (const r of [0.06, 0.15, 0.35]) for (let a = 0; a < 8; a++) {
    const g = a * Math.PI / 4;
    f = featureAt(lat + r * Math.sin(g), lon + r * Math.cos(g) / Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    if (f) return f;
  }
  return null;
}
async function drawCountries(evs) {
  if (!(await loadWorld())) return;
  const hit = new Map();
  evs.forEach(e => { const f = featureNear(e.place.lat, e.place.lon); if (f) { if (!hit.has(f)) hit.set(f, []); hit.get(f).push(e); } });
  if (COUNTRY_LAYER) COUNTRY_LAYER.remove();
  // Länder, die neu dazugekommen sind, leuchten beim ersten Anzeigen extra auf
  let lit = []; try { lit = JSON.parse(localStorage.getItem("litCountries") || "[]"); } catch (e) { }
  const fresh = new Set([...hit.keys()].filter(f => !lit.includes(String(f.id))).map(f => f.id));
  if (fresh.size) localStorage.setItem("litCountries", JSON.stringify([...new Set([...lit, ...[...hit.keys()].map(f => String(f.id))])]));
  COUNTRY_LAYER = L.featureGroup().addTo(MAP);
  hit.forEach((list, f) => {
    const layer = L.geoJSON({ type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: f.polys } }, {
      style: { color: "#fff4ff", weight: 1.3, opacity: .9, fillColor: "#a98be6", fillOpacity: .82, className: "lit-country" + (fresh.has(f.id) ? " fresh" : "") }
    }).addTo(COUNTRY_LAYER);
    layer.eachLayer(l => {
      const path = l.getElement(); if (!path) return;
      const pt = e => e.touches ? e.touches[0] : e;
      path.addEventListener("mouseenter", () => l.bringToFront());
      path.addEventListener("mousemove", e => tiltTo(path, e.clientX, e.clientY));
      path.addEventListener("mouseleave", () => untilt(path));
      path.addEventListener("touchstart", e => { l.bringToFront(); tiltTo(path, pt(e).clientX, pt(e).clientY); }, { passive: true });
    });
    layer.on("click", ev => {
      L.DomEvent.stopPropagation(ev);
      const path = ev.layer.getElement && ev.layer.getElement(), oe = ev.originalEvent;
      if (path) { ev.layer.bringToFront(); tiltTo(path, oe.clientX, oe.clientY); setTimeout(() => untilt(path), 900); }
      const p = list[0].place;
      setTimeout(() => list.length === 1 ? openEvent(list[0].id) : openEventList(`${flag(p.cc)} ${p.country || p.name}`, list), 420);
    });
  });
  COUNTRY_LAYER.bringToBack();
  COUNTRY_LAYER._visited = [...hit.keys()].map(f => f.id);
  ensureGradient();
  drawLabels();
}
// Land hebt sich an und neigt sich dem Finger / der Maus entgegen
function tiltTo(path, x, y) {
  const r = path.getBoundingClientRect();
  const dx = Math.max(-1, Math.min(1, (x - (r.left + r.width / 2)) / (r.width / 2 || 1)));
  const dy = Math.max(-1, Math.min(1, (y - (r.top + r.height / 2)) / (r.height / 2 || 1)));
  path.style.transform = `translate(${(dx * 5).toFixed(1)}px, ${(dy * 5 - 4).toFixed(1)}px) scale(1.04)`;
  path.style.filter = `drop-shadow(${(-dx * 3).toFixed(1)}px ${(5 - dy * 2).toFixed(1)}px 4px rgba(80,55,140,.2)) drop-shadow(${(-dx * 8).toFixed(1)}px ${(15 - dy * 5).toFixed(1)}px 18px rgba(80,55,140,.2))`;
}
function untilt(path) { path.style.transform = ""; path.style.filter = ""; }
function ensureGradient() {
  const svg = MAP.getPanes().overlayPane.querySelector("svg");
  if (!svg || svg.querySelector("#litGrad")) return;
  const ns = "http://www.w3.org/2000/svg", defs = document.createElementNS(ns, "defs");
  defs.innerHTML = `<linearGradient id="litGrad" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f4b6d2"/><stop offset=".55" stop-color="#cdb3f0"/><stop offset="1" stop-color="#a48ae4"/></linearGradient>`;
  svg.insertBefore(defs, svg.firstChild);
}
function renderMap() {
  if (!MAP) initMap();
  setTimeout(() => MAP.invalidateSize(), 60);
  const all = S.events.filter(e => e.place && isFinite(e.place.lat));
  const years = [...new Set(all.map(e => evRange(e)[0].getFullYear()))].sort((a, b) => b - a);
  if (S.mapYear !== "all" && !years.includes(+S.mapYear)) S.mapYear = "all";
  const evs = all.filter(e => S.mapYear === "all" || evRange(e)[0].getFullYear() === +S.mapYear);
  const cc = new Set(evs.map(e => e.place.cc).filter(Boolean));
  $("#map-chips").innerHTML = `<div class="map-stat">${HEART_SVG}${(n => `<b>${nf.format(n)}</b> ${n === 1 ? "Ort" : "Orte"}`)(new Set(evs.map(e => e.place.name)).size)} ·<b>${cc.size}</b> ${cc.size === 1 ? "Land" : "Länder"}</div>
    ${years.length > 1 ? `<div class="chip-row"><button class="chip ${S.mapYear === "all" ? "on" : ""}" data-year="all">Alle</button>${years.map(y => `<button class="chip ${String(y) === String(S.mapYear) ? "on" : ""}" data-year="${y}">${y}</button>`).join("")}</div>` : ""}
    ${!all.length ? `<div class="map-empty">Noch keine Orte. Füge Fotos hinzu – jedes Erlebnis bekommt hier ein Herz.</div>` : ""}`;
  if (!mapDirty && MAP._lastYear === S.mapYear) return;
  mapDirty = false; MAP._lastYear = S.mapYear;
  MARKERS.clearLayers();
  const groups = new Map();
  evs.forEach(e => { const k = e.place.lat.toFixed(2) + "," + e.place.lon.toFixed(2); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); });
  groups.forEach(list => {
    const e = list[0];
    const icon = L.divIcon({ className: "pin-wrap", iconSize: [56, 64], iconAnchor: [28, 62],
      html: `<div class="pin">${thumb(evCover(e))}${list.length > 1 ? `<span class="pin-n">${list.length}</span>` : ""}</div><div class="pin-heart">${HEART_SVG}</div>` });
    L.marker([e.place.lat, e.place.lon], { icon }).addTo(MARKERS).on("click", () => list.length === 1 ? openEvent(e.id) : openEventList(`${flag(e.place.cc)} ${e.place.name}`, list));
  });
  setTimeout(() => hydrate($("#map")), 50);
  if (evs.length && (!mapFitted || S.mapYear !== "all")) {
    mapFitted = true;
    MAP.fitBounds(L.latLngBounds(evs.map(e => [e.place.lat, e.place.lon])), { padding: [70, 70], maxZoom: 5 });
  }
  if (evs.length) drawCountries(evs); else if (COUNTRY_LAYER) { COUNTRY_LAYER.remove(); COUNTRY_LAYER = null; }
}

/* ---------- Erinnerungen ---------- */
function evCard(e, r) {
  const n = photosOf(e.id).length;
  return `<button class="ev-card" data-ev="${e.id}">${thumb(evCover(e), "thumb", "ev-img")}
    <div class="ev-shade"></div><div class="ev-txt"><b>${esc(e.title)}</b><span>${e.place ? flag(e.place.cc) + " " + esc(e.place.name) + " · " : ""}${fmtRange(r[0], r[1])}</span></div><span class="ev-n">${n}</span></button>`;
}
function renderMemories() {
  const v = $("#view-memories");
  let h = `<header class="page-head"><h2 class="script">Erinnerungen</h2>
    <div class="seg"><button data-mode="time" class="${S.memMode === "time" ? "on" : ""}">Zeit</button><button data-mode="country" class="${S.memMode === "country" ? "on" : ""}">Länder</button></div></header>`;
  const list = sortedEvents();
  if (!list.length) {
    h += `<div class="card empty">${HEART_SVG}<h3>Noch leer</h3><p>Tippe auf <b>+</b>, um eure Fotos hinzuzufügen. Sie werden automatisch nach Jahr, Monat und Erlebnis sortiert.</p></div>`;
  } else if (S.memMode === "time") {
    const years = new Map();
    list.forEach(x => { const y = x.r[0].getFullYear(); if (!years.has(y)) years.set(y, []); years.get(y).push(x); });
    years.forEach((items, y) => {
      const ph = items.reduce((s, x) => s + photosOf(x.e.id).length, 0);
      h += `<section class="year"><div class="year-head"><span class="year-num">${y}</span><span class="muted">${plural(items.length, "Erlebnis", "Erlebnisse")} · ${plural(ph, "Foto", "Fotos")}</span></div>`;
      let lastM = -1;
      items.forEach(x => {
        const m = x.r[0].getMonth();
        if (m !== lastM) { if (lastM !== -1) h += `</div>`; h += `<div class="month-head">${MONTHS[m]}</div><div class="ev-grid">`; lastM = m; }
        h += evCard(x.e, x.r);
      });
      h += `</div></section>`;
    });
  } else {
    const byC = new Map();
    list.forEach(x => { const k = x.e.place && x.e.place.cc ? x.e.place.cc : "?"; if (!byC.has(k)) byC.set(k, []); byC.get(k).push(x); });
    const arr = [...byC.entries()].sort((a, b) => a[0] === "?" ? 1 : b[0] === "?" ? -1 : b[1].length - a[1].length);
    h += `<div class="country-list">` + arr.map(([cc, items]) => {
      const name = cc === "?" ? "Ohne Ort" : items[0].e.place.country || cc;
      const first = items.reduce((m, x) => x.r[0] < m ? x.r[0] : m, items[0].r[0]);
      const ph = items.reduce((s, x) => s + photosOf(x.e.id).length, 0);
      return `<button class="country" data-cc="${esc(cc)}"><span class="cflag">${cc === "?" ? "📍" : flag(cc)}</span><span class="ctxt"><b>${esc(name)}</b><span>${plural(items.length, "Erlebnis", "Erlebnisse")} · ${plural(ph, "Foto", "Fotos")}${cc !== "?" ? ` · zuerst ${monthLabel(first)}` : ""}</span></span>${thumb(evCover(items[0].e), "thumb", "cthumb")}</button>`;
    }).join("") + `</div>`;
  }
  v.innerHTML = h;
  hydrate(v);
}
function openEventList(title, events) {
  const items = events.map(e => ({ e, r: evRange(e) })).sort((a, b) => b.r[0] - a.r[0]);
  const el = openLayer(sheet(`<h3>${esc(title)}</h3><div class="ev-grid">${items.map(x => evCard(x.e, x.r)).join("")}</div>`, "tall"));
  el.addEventListener("click", e => { const b = e.target.closest("[data-ev]"); if (b) openEvent(b.dataset.ev); });
}

/* ---------- Ein Erlebnis ---------- */
function openEvent(id) {
  const el = openLayer(`<div class="panel page-panel"></div>`, "page");
  const draw = () => {
    const ev = evById(id); if (!ev) { closeLayer(el); return; }
    const ps = photosOf(id), r = evRange(ev);
    $(".page-panel", el).innerHTML = `
      <div class="ev-hero">${thumb(evCover(ev), "full", "hero-img")}<div class="hero-shade"></div>
        <button class="icon-btn back" data-close aria-label="Zurück">‹</button>
        <button class="icon-btn edit" data-act="edit" aria-label="Bearbeiten">✎</button>
        <div class="hero-txt"><h2>${esc(ev.title)}</h2>
          <div>${ev.place ? `${flag(ev.place.cc)} ${esc(ev.place.name)}${ev.place.country ? ", " + esc(ev.place.country) : ""}` : `<button class="link light" data-act="place">📍 Ort hinzufügen</button>`}</div>
          <div class="hero-date">${fmtRange(r[0], r[1])} · ${plural(ps.length, "Foto", "Fotos")}</div></div></div>
      <div class="ev-body">
        <button class="note ${ev.note ? "" : "empty"}" data-act="edit">${ev.note ? esc(ev.note).replace(/\n/g, "<br>") : "✎ Schreibt auf, was ihr hier erlebt habt …"}</button>
        <div class="grid3">${ps.map(p => `<button data-photo="${p.id}">${thumb(p.id)}</button>`).join("")}</div>
        <button class="btn soft wide" data-act="add">+ Weitere Fotos hinzufügen</button>
      </div>`;
    hydrate(el);
  };
  el._refresh = draw; draw();
  el.addEventListener("click", async e => {
    const a = e.target.closest("[data-act]"), ph = e.target.closest("[data-photo]");
    if (ph) return openViewer(photosOf(id).map(p => p.id), ph.dataset.photo);
    if (!a) return;
    if (a.dataset.act === "edit") editEvent(id);
    if (a.dataset.act === "add") pickFiles(id);
    if (a.dataset.act === "place") { const pl = await pickPlace(); if (pl) { const ev = evById(id); ev.place = pl; await DB.put("events", ev); refresh(); } }
  });
}
function editEvent(id) {
  const ev = evById(id);
  let place = ev.place;
  const el = openLayer(sheet(`<h3>Erlebnis bearbeiten</h3>
    <label class="lbl">Name</label><input class="inp" id="ee-title" value="${esc(ev.title)}" maxlength="80">
    <label class="lbl">Ort</label><button class="inp place-pick" id="ee-place"></button>
    <label class="lbl">Eure Notiz</label><textarea class="inp" id="ee-note" rows="5" placeholder="Was habt ihr erlebt? Was war besonders?">${esc(ev.note || "")}</textarea>
    <div class="row-btns"><button class="btn ghost" data-close>Abbrechen</button><button class="btn primary" id="ee-save">Speichern</button></div>
    <button class="link danger-link" id="ee-del">Erlebnis mit allen Fotos löschen</button>`, "tall"));
  const showPlace = () => { $("#ee-place", el).innerHTML = place ? `${flag(place.cc)} ${esc(place.name)}${place.country ? ", " + esc(place.country) : ""} <span class="muted">ändern</span>` : `📍 Ort wählen`; };
  showPlace();
  $("#ee-place", el).onclick = async () => { const p = await pickPlace(place); if (p !== undefined) { place = p; showPlace(); } };
  $("#ee-save", el).onclick = async () => {
    ev.title = $("#ee-title", el).value.trim() || ev.title; ev.note = $("#ee-note", el).value.trim(); ev.place = place;
    await DB.put("events", ev); closeLayer(el); refresh(); toast("Gespeichert ♥");
  };
  $("#ee-del", el).onclick = async () => {
    const n = photosOf(id).length;
    if (!(await ask("Erlebnis löschen?", `„${ev.title}“ und ${plural(n, "Foto", "Fotos")} werden von diesem Handy gelöscht. Das kann nicht rückgängig gemacht werden.`, "Löschen", true))) return;
    const ids = photosOf(id).map(p => p.id);
    await DB.del("photos", ids); await DB.del("blobs", ids); await DB.del("events", id);
    ids.forEach(forgetURLs);
    S.photos = S.photos.filter(p => p.eventId !== id); S.events = S.events.filter(e => e.id !== id);
    closeLayer(el); refresh(); toast("Gelöscht");
  };
}

/* ---------- Foto-Ansicht ---------- */
function openViewer(ids, startId) {
  let i = Math.max(0, ids.indexOf(startId));
  const el = openLayer(`<div class="vw-top"><button class="icon-btn dark" data-close aria-label="Schließen">✕</button><span class="vw-count"></span><button class="icon-btn dark" data-act="menu" aria-label="Mehr">•••</button></div>
    <div class="vw-stage"><img class="vw-img" alt=""></div><div class="vw-cap"></div>`, "viewer");
  const show = () => {
    if (!ids.length) { closeLayer(el); return; }
    i = (i + ids.length) % ids.length;
    const p = S.photos.find(x => x.id === ids[i]), ev = p && evById(p.eventId);
    if (!p) { ids.splice(i, 1); return show(); }
    $(".vw-count", el).textContent = ids.length > 1 ? `${i + 1} / ${ids.length}` : "";
    $(".vw-cap", el).innerHTML = `<b>${esc(ev ? ev.title : "")}</b><span>${fmtDay(D(p.taken))}${ev && ev.place ? " · " + flag(ev.place.cc) + " " + esc(ev.place.name) : ""}</span>${ev && !$(".page") ? `<button class="link light" data-act="open">Erlebnis öffnen ›</button>` : ""}`;
    const img = $(".vw-img", el); img.classList.remove("ok");
    blobURL(p.id, "full").then(u => { if (ids[i] === p.id) { img.onload = () => img.classList.add("ok"); img.src = u; } });
  };
  show();
  let x0 = null, y0 = null;
  const stage = $(".vw-stage", el);
  stage.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener("touchend", e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { i += dx < 0 ? 1 : -1; show(); }
    else if (dy > 90) closeLayer(el);
  });
  stage.addEventListener("click", e => { if (e.pointerType === "touch") return; const w = stage.clientWidth; if (e.clientX < w * .3) { i--; show(); } else if (e.clientX > w * .7) { i++; show(); } });
  const key = e => { if (e.key === "ArrowRight") { i++; show(); } if (e.key === "ArrowLeft") { i--; show(); } if (e.key === "Escape") closeLayer(el); };
  document.addEventListener("keydown", key);
  el.addEventListener("closed", () => document.removeEventListener("keydown", key));
  el._refresh = show;
  el.addEventListener("click", async e => {
    const a = e.target.closest("[data-act]"); if (!a) return;
    const p = S.photos.find(x => x.id === ids[i]); if (!p) return;
    if (a.dataset.act === "open") { closeLayer(el); openEvent(p.eventId); }
    if (a.dataset.act === "menu") photoMenu(p, () => { ids.splice(i, 1); show(); });
  });
}
function photoMenu(p, onRemoved) {
  const el = openLayer(sheet(`<div class="menu">
    <button data-m="share">Teilen / Sichern</button>
    <button data-m="cover">Als Titelbild des Erlebnisses</button>
    <button data-m="move">In anderes Erlebnis verschieben</button>
    <button data-m="del" class="danger-text">Foto löschen</button>
    <button data-close class="muted">Abbrechen</button></div>`));
  el.addEventListener("click", async e => {
    const b = e.target.closest("[data-m]"); if (!b) return;
    const m = b.dataset.m; closeLayer(el);
    if (m === "cover") { const ev = evById(p.eventId); ev.cover = p.id; await DB.put("events", ev); refresh(); toast("Titelbild gesetzt"); }
    if (m === "share") {
      const b2 = await DB.get("blobs", p.id); const f = new File([b2.full], `JustUs-${p.taken.slice(0, 10)}.jpg`, { type: "image/jpeg" });
      if (navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f] }).catch(() => { });
      else { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); }
    }
    if (m === "move") {
      const target = await chooseEvent(p.eventId); if (!target) return;
      const old = p.eventId; p.eventId = target; await DB.put("photos", p);
      await cleanupEmpty(old); refresh(); onRemoved(); toast("Verschoben");
    }
    if (m === "del") {
      if (!(await ask("Foto löschen?", "Das Foto wird aus der App gelöscht. Das kann nicht rückgängig gemacht werden.", "Löschen", true))) return;
      await DB.del("photos", p.id); await DB.del("blobs", p.id); forgetURLs(p.id);
      S.photos = S.photos.filter(x => x.id !== p.id); _idx = null;
      await cleanupEmpty(p.eventId); refresh(); onRemoved(); toast("Foto gelöscht");
    }
  });
}
async function cleanupEmpty(evId) {
  _idx = null;
  if (photosOf(evId).length) return;
  await DB.del("events", evId); S.events = S.events.filter(e => e.id !== evId);
}
function chooseEvent(exclude) {
  return new Promise(res => {
    const items = sortedEvents().filter(x => x.e.id !== exclude);
    const el = openLayer(sheet(`<h3>Wohin verschieben?</h3><div class="pick-list">${items.map(x => `<button data-ev="${x.e.id}">${thumb(evCover(x.e), "thumb", "pl-img")}<span><b>${esc(x.e.title)}</b><small>${fmtRange(x.r[0], x.r[1])}</small></span></button>`).join("") || `<p class="muted">Keine anderen Erlebnisse vorhanden.</p>`}</div>`, "tall"));
    let v = null;
    el.addEventListener("click", e => { const b = e.target.closest("[data-ev]"); if (b) { v = b.dataset.ev; closeLayer(el); } });
    el.addEventListener("closed", () => res(v));
  });
}

/* ---------- Orte (OpenStreetMap / Nominatim) ---------- */
let nomiChain = Promise.resolve();
function nomi(path) {
  const p = nomiChain.then(() => fetch(`https://nominatim.openstreetmap.org/${path}&format=jsonv2&accept-language=de`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));
  nomiChain = p.catch(() => { }).then(() => new Promise(r => setTimeout(r, 1100)));
  return p;
}
function toPlace(j, lat, lon) {
  const a = j.address || {};
  const name = a.city || a.town || a.village || a.municipality || a.hamlet || a.suburb || a.county || a.state || j.name || a.country || "Unbekannter Ort";
  return { name, country: a.country || "", cc: (a.country_code || "").toUpperCase(), lat: +(lat ?? j.lat), lon: +(lon ?? j.lon) };
}
async function reverse(lat, lon) {
  try { return toPlace(await nomi(`reverse?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&zoom=10&addressdetails=1`), lat, lon); }
  catch (e) { return { name: "", country: "", cc: "", lat, lon, pending: true }; }
}
async function searchPlaces(q) {
  const j = await nomi(`search?q=${encodeURIComponent(q)}&limit=6&addressdetails=1`);
  const seen = new Set();
  return j.map(r => { const p = toPlace(r, +r.lat, +r.lon); if (r.name) p.name = r.name; p.label = r.display_name; return p; })
    .filter(p => !seen.has(p.label) && seen.add(p.label));
}
function recentPlaces() {
  const seen = new Set(), out = [];
  sortedEvents().forEach(x => { const p = x.e.place; if (p && p.name && !seen.has(p.name + p.cc)) { seen.add(p.name + p.cc); out.push(p); } });
  return out.slice(0, 8);
}
// Liefert Ort, null (= ohne Ort) oder undefined (= abgebrochen)
function pickPlace(current) {
  return new Promise(resolve => {
    const rec = recentPlaces();
    const el = openLayer(sheet(`<h3>Wo war das?</h3>
      <div class="search-row"><input class="inp" id="pp-q" placeholder="Stadt, Land oder Ort suchen …" enterkeyhint="search" autocomplete="off"><button class="btn primary" id="pp-go">Suchen</button></div>
      <div id="pp-res" class="pp-res"></div>
      <button class="btn soft wide" id="pp-here">📍 Mein aktueller Standort</button>
      ${rec.length ? `<div class="lbl">Schon besucht</div><div class="chip-row wrap">${rec.map((p, i) => `<button class="chip" data-rec="${i}">${flag(p.cc)} ${esc(p.name)}</button>`).join("")}</div>` : ""}
      <div class="lbl">Oder auf die Karte tippen</div><div id="pp-map"></div><div id="pp-sel" class="pp-sel"></div>
      <div class="row-btns"><button class="btn ghost" id="pp-none">Ohne Ort</button><button class="btn primary" id="pp-ok" disabled>Übernehmen</button></div>`, "tall"));
    let result, sel = current || null, mk = null;
    const m = L.map($("#pp-map", el), { zoomControl: false, attributionControl: false }).setView(current ? [current.lat, current.lon] : [40, 12], current ? 8 : 3);
    L.tileLayer(PICK_TILE_URL, { maxZoom: 19 }).addTo(m);
    setTimeout(() => m.invalidateSize(), 320);
    const pinIcon = L.divIcon({ className: "pp-pin", html: HEART_SVG, iconSize: [30, 28], iconAnchor: [15, 27] });
    const choose = (p, fly = true) => {
      sel = p;
      if (mk) mk.remove(); mk = L.marker([p.lat, p.lon], { icon: pinIcon }).addTo(m);
      if (fly) m.setView([p.lat, p.lon], Math.max(m.getZoom(), 9));
      $("#pp-sel", el).innerHTML = p.name ? `${flag(p.cc)} <b>${esc(p.name)}</b>${p.country ? ", " + esc(p.country) : ""}` : (p.pending ? "Ort gespeichert – der Name wird ergänzt, sobald Internet da ist." : "…");
      $("#pp-ok", el).disabled = false;
    };
    if (current && isFinite(current.lat)) choose(current, false);
    const doSearch = async () => {
      const q = $("#pp-q", el).value.trim(); if (!q) return;
      const box = $("#pp-res", el); box.innerHTML = `<p class="muted">Suche …</p>`;
      try {
        const r = await searchPlaces(q);
        box.innerHTML = r.length ? r.map((p, i) => `<button data-r="${i}"><b>${flag(p.cc)} ${esc(p.name)}</b><small>${esc(p.label)}</small></button>`).join("") : `<p class="muted">Nichts gefunden.</p>`;
        box.onclick = e => { const b = e.target.closest("[data-r]"); if (b) { choose(r[+b.dataset.r]); box.innerHTML = ""; } };
      } catch (e) { box.innerHTML = `<p class="muted">Keine Verbindung – bitte später erneut versuchen.</p>`; }
    };
    $("#pp-go", el).onclick = doSearch;
    $("#pp-q", el).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); doSearch(); } });
    $("#pp-here", el).onclick = () => {
      if (!navigator.geolocation) return toast("Standort nicht verfügbar");
      $("#pp-sel", el).textContent = "Standort wird ermittelt …";
      navigator.geolocation.getCurrentPosition(async pos => { const { latitude: la, longitude: lo } = pos.coords; choose({ lat: la, lon: lo, name: "" }); choose(await reverse(la, lo)); },
        () => { $("#pp-sel", el).textContent = ""; toast("Standort nicht erlaubt oder nicht gefunden"); }, { enableHighAccuracy: false, timeout: 12000 });
    };
    el.addEventListener("click", e => { const b = e.target.closest("[data-rec]"); if (b) choose(rec[+b.dataset.rec]); });
    m.on("click", async ev => { const { lat, lng } = ev.latlng; choose({ lat, lon: lng, name: "" }, false); choose(await reverse(lat, lng), false); });
    $("#pp-none", el).onclick = () => { result = null; closeLayer(el); };
    $("#pp-ok", el).onclick = () => { result = sel; closeLayer(el); };
    el.addEventListener("closed", () => { m.remove(); resolve(result); });
  });
}
async function fillPendingPlaces() {
  if (!navigator.onLine) return;
  for (const ev of S.events.filter(e => e.place && e.place.pending)) {
    const p = await reverse(ev.place.lat, ev.place.lon);
    if (!p.pending) { ev.place = p; if (!ev.title || ev.titleAuto) ev.title = p.name; await DB.put("events", ev); refresh(); }
  }
}

/* ---------- Fotos importieren ---------- */
let importTarget = null;
function pickFiles(targetEventId = null) { importTarget = targetEventId; const i = $("#file-input"); i.value = ""; i.click(); }
function scaleTo(img, w, h, max, q) {
  const s = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => { c.width = c.height = 0; b ? res(b) : rej(new Error("Bild")); }, "image/jpeg", q));
}
async function makeVersions(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    return { full: await scaleTo(img, w, h, 2048, 0.86), thumb: await scaleTo(img, w, h, 640, 0.8), w, h };
  } finally { URL.revokeObjectURL(url); }
}
async function importFiles(files) {
  files = [...files].filter(f => !f.type || f.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
  if (!files.length) return;
  const target = importTarget; importTarget = null;
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  const pr = progress(`Fotos werden vorbereitet … 0 / ${files.length}`);
  const items = []; let failed = 0;
  for (let k = 0; k < files.length; k++) {
    const f = files[k];
    try {
      const ex = await readExif(f), v = await makeVersions(f);
      items.push({ id: uid(), taken: ex.date || localISO(new Date(f.lastModified || Date.now())), lat: ex.lat, lon: ex.lon, ...v });
    } catch (e) { failed++; }
    pr.set(`Fotos werden vorbereitet … ${k + 1} / ${files.length}`);
  }
  pr.done();
  if (failed) toast(`${failed} ${failed === 1 ? "Foto konnte" : "Fotos konnten"} nicht gelesen werden`);
  if (!items.length) return;
  if (target && evById(target)) {
    const ev = evById(target);
    await savePhotos(items, target);
    const geo = items.find(x => x.lat != null);
    if (!ev.place && geo) { ev.place = await reverse(geo.lat, geo.lon); await DB.put("events", ev); }
    refresh(); toast(`♥ ${plural(items.length, "Foto", "Fotos")} hinzugefügt`);
    return;
  }
  reviewImport(groupItems(items));
}
function groupItems(items) {
  items.sort((a, b) => a.taken.localeCompare(b.taken));
  const groups = []; let g = null;
  for (const it of items) {
    const last = g && g.items[g.items.length - 1];
    const gap = last ? (D(it.taken) - D(last.taken)) / 36e5 : Infinity;
    const lastGeo = g && [...g.items].reverse().find(x => x.lat != null);
    const far = lastGeo && it.lat != null && km(lastGeo, it) > 80;
    if (!g || gap > 48 || far) { g = { items: [] }; groups.push(g); }
    g.items.push(it);
  }
  groups.forEach(g => {
    g.start = D(g.items[0].taken); g.end = D(g.items[g.items.length - 1].taken);
    g.geo = g.items.find(x => x.lat != null);
    const match = S.events.find(e => {
      const [a, b] = evRange(e);
      const overlap = g.start - b < 864e5 * 1.5 && a - g.end < 864e5 * 1.5;
      const near = !g.geo || !e.place || km(g.geo, e.place) < 80;
      return overlap && near;
    });
    g.dest = match ? match.id : "new";
  });
  return groups;
}
async function savePhotos(items, eventId) {
  const now = localISO(new Date());
  const metas = items.map(it => ({ id: it.id, eventId, taken: it.taken, lat: it.lat ?? null, lon: it.lon ?? null, w: it.w, h: it.h, added: now }));
  for (let k = 0; k < items.length; k += 15) await DB.put("blobs", items.slice(k, k + 15).map(it => ({ id: it.id, full: it.full, thumb: it.thumb })));
  await DB.put("photos", metas);
  S.photos.push(...metas); _idx = null;
}
function reviewImport(groups) {
  const evOpts = sortedEvents();
  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const urls = [];
  const el = openLayer(sheet(`<h3>Neue Erinnerungen</h3><p class="muted">${plural(total, "Foto", "Fotos")} · ${groups.length === 1 ? "1 Erlebnis erkannt" : groups.length + " Erlebnisse erkannt"} (nach Datum${groups.some(g => g.geo) ? " und Ort" : ""} sortiert)</p>
    <div class="groups">${groups.map((g, i) => {
      const strip = g.items.slice(0, 10).map(it => { const u = URL.createObjectURL(it.thumb); urls.push(u); return `<img src="${u}" alt="">`; }).join("");
      return `<div class="grp" data-g="${i}">
        <div class="strip">${strip}${g.items.length > 10 ? `<span class="more">+${g.items.length - 10}</span>` : ""}</div>
        <div class="grp-meta"><b>${plural(g.items.length, "Foto", "Fotos")}</b> · ${fmtRange(g.start, g.end)}</div>
        <select class="inp grp-dest"><option value="new">✚ Neues Erlebnis</option>${evOpts.map(x => `<option value="${x.e.id}" ${g.dest === x.e.id ? "selected" : ""}>zu: ${esc(x.e.title)}</option>`).join("")}</select>
        <div class="grp-new" ${g.dest !== "new" ? "hidden" : ""}>
          <input class="inp grp-title" placeholder="Name, z. B. „Unser erster Urlaub“" maxlength="80">
          <button class="inp place-pick grp-place">${g.geo ? "📍 Ort wird erkannt …" : "📍 Ort wählen (optional)"}</button>
        </div></div>`;
    }).join("")}</div>
    <div class="row-btns sticky"><button class="btn ghost" data-close>Abbrechen</button><button class="btn primary" id="imp-save">Speichern ♥</button></div>`, "tall"));
  el.addEventListener("closed", () => urls.forEach(u => URL.revokeObjectURL(u)));
  const label = g => g.place ? `${flag(g.place.cc)} ${esc(g.place.name || "Ort gewählt")}${g.place.country ? ", " + esc(g.place.country) : ""} <span class="muted">ändern</span>` : `📍 Ort wählen (optional)`;
  groups.forEach(async (g, i) => {
    const box = $(`[data-g="${i}"]`, el);
    $(".grp-title", box).placeholder = monthLabel(g.start);
    $(".grp-dest", box).onchange = e => { g.dest = e.target.value; $(".grp-new", box).hidden = g.dest !== "new"; };
    $(".grp-place", box).onclick = async () => { const p = await pickPlace(g.place); if (p !== undefined) { g.place = p; g.placeTouched = true; $(".grp-place", box).innerHTML = label(g); if (p && p.name) $(".grp-title", box).placeholder = p.name; } };
    if (g.geo) {
      const p = await reverse(g.geo.lat, g.geo.lon);
      if (g.placeTouched) return;
      g.place = p; $(".grp-place", box).innerHTML = label(g);
      if (p.name) $(".grp-title", box).placeholder = p.name;
    }
  });
  $("#imp-save", el).onclick = async () => {
    $("#imp-save", el).disabled = true;
    const pr = progress("Wird gespeichert …");
    try {
      let lastEv = null;
      for (const [i, g] of groups.entries()) {
        let evId = g.dest;
        if (evId === "new" || !evById(evId)) {
          const typed = $(`[data-g="${i}"] .grp-title`, el).value.trim();
          const ev = { id: uid(), title: typed || (g.place && g.place.name) || monthLabel(g.start), titleAuto: !typed && !(g.place && g.place.name), note: "", place: g.place || null, created: localISO(new Date()) };
          await DB.put("events", ev); S.events.push(ev); evId = ev.id;
        } else {
          const ev = evById(evId);
          if (!ev.place && g.place) { ev.place = g.place; await DB.put("events", ev); }
        }
        await savePhotos(g.items, evId); lastEv = evId;
      }
      pr.done(); closeLayer(el); refresh();
      toast(`♥ ${plural(total, "Foto", "Fotos")} gespeichert`);
      if (groups.length === 1 && lastEv) setTimeout(() => openEvent(lastEv), 320);
    } catch (e) {
      pr.done(); $("#imp-save", el).disabled = false;
      toast("Speichern fehlgeschlagen – ist der Speicher voll?");
    }
  };
}

/* ---------- Einstellungen, Sicherung ---------- */
function setupSheet(first = false) {
  const st = S.settings, s = st.since ? st.since.split("T") : ["", "00:00:00"];
  const el = openLayer(sheet(`<h3>${first ? "Willkommen ♥" : "Über euch"}</h3>
    ${first ? `<p class="muted">${st.since ? "Euer Datum ist schon eingetragen – fehlen nur noch eure Namen." : "Nur zwei Angaben, dann geht's los."}</p>` : ""}
    <label class="lbl">Eure Namen</label>
    <div class="two"><input class="inp" id="su-n1" placeholder="Du" value="${esc(st.names[0])}"><input class="inp" id="su-n2" placeholder="Dein Schatz" value="${esc(st.names[1])}"></div>
    <label class="lbl">Zusammen seit</label>
    <div class="two"><input class="inp" type="date" id="su-d" value="${esc(s[0])}"><input class="inp" type="time" id="su-t" value="${esc((s[1] || "00:00").slice(0, 5))}"></div>
    <p class="hint">Die Uhrzeit ist optional – damit stimmen auch die Stunden und Minuten im Zähler.</p>
    <div class="row-btns"><button class="btn ghost" data-close>${first ? "Später" : "Abbrechen"}</button><button class="btn primary" id="su-save">Speichern</button></div>`));
  $("#su-save", el).onclick = async () => {
    st.names = [$("#su-n1", el).value.trim(), $("#su-n2", el).value.trim()];
    const d = $("#su-d", el).value, t = $("#su-t", el).value || "00:00";
    if (d) st.since = `${d}T${t}:00`;
    await saveSettings(); closeLayer(el); refresh();
    if (d && first) setTimeout(() => heartRain(18), 300);
  };
}
async function openSettings() {
  let used = "";
  try { const e = await navigator.storage.estimate(); used = `${(e.usage / 1048576).toFixed(0)} MB belegt`; } catch (e) { }
  const pending = S.events.filter(e => e.place && e.place.pending).length;
  const el = openLayer(sheet(`<h3>Einstellungen</h3>
    <div class="menu">
      <button data-s="setup">♥ Namen & Startdatum</button>
      <button data-s="letter">✉︎ Brief nochmal lesen</button>
      ${pending ? `<button data-s="places">📍 ${pending} Ortsnamen nachtragen</button>` : ""}
    </div>
    <div class="lbl">Sicherung</div>
    <p class="hint">Die Fotos sind nur auf diesem iPhone in der App gespeichert. Speichere ab und zu eine Sicherung in „Dateien“ oder iCloud – damit nichts verloren geht, falls die App gelöscht wird.</p>
    <div class="menu">
      <button data-s="export">⤓ Sicherung erstellen</button>
      <button data-s="import">⤒ Sicherung wiederherstellen</button>
    </div>
    <p class="hint">${plural(S.photos.length, "Foto", "Fotos")} · ${plural(S.events.length, "Erlebnis", "Erlebnisse")}${used ? " · " + used : ""}</p>
    <button class="link danger-link" data-s="wipe">Alle Daten löschen</button>`, "tall"));
  el.addEventListener("click", async e => {
    const b = e.target.closest("[data-s]"); if (!b) return;
    const s = b.dataset.s;
    if (s === "setup") { closeLayer(el); setupSheet(); }
    if (s === "letter") { closeLayer(el); showLetter(); }
    if (s === "places") { closeLayer(el); toast("Orte werden nachgetragen …"); fillPendingPlaces(); }
    if (s === "export") { closeLayer(el); exportBackup(); }
    if (s === "import") { closeLayer(el); const z = $("#zip-input"); z.value = ""; z.click(); }
    if (s === "wipe") {
      if (!(await ask("Wirklich alles löschen?", "Alle Fotos, Erlebnisse und Einstellungen werden von diesem Handy gelöscht. Das kann nicht rückgängig gemacht werden.", "Alles löschen", true))) return;
      if (!(await ask("Ganz sicher?", "Letzte Nachfrage: Ohne Sicherung sind die Erinnerungen danach weg.", "Ja, löschen", true))) return;
      await DB.clear(); location.reload();
    }
  });
}
async function exportBackup() {
  if (!S.photos.length) return toast("Noch nichts zu sichern");
  const pr = progress("Sicherung wird erstellt …");
  try {
    const entries = [{ name: "daten.json", data: new Blob([JSON.stringify({ app: "unsere-liebe", version: 1, exported: localISO(new Date()), settings: S.settings, events: S.events, photos: S.photos })], { type: "application/json" }) }];
    for (const p of S.photos) {
      const b = await DB.get("blobs", p.id);
      if (b) entries.push({ name: `fotos/${p.id}.jpg`, data: b.full }, { name: `mini/${p.id}.jpg`, data: b.thumb });
    }
    const zip = await makeZip(entries, (i, n) => pr.set(`Sicherung wird erstellt … ${Math.round(i / n * 100)} %`));
    const file = new File([zip], `JustUs-Sicherung-${localISO(new Date()).slice(0, 10)}.zip`, { type: "application/zip" });
    pr.done();
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      const el = openLayer(sheet(`<h3>Sicherung fertig ♥</h3><p class="muted">${(file.size / 1048576).toFixed(0)} MB. Tippe auf „Sichern“ und wähle dann <b>„In Dateien sichern“</b> (z. B. iCloud Drive).</p><div class="row-btns"><button class="btn ghost" data-close>Schließen</button><button class="btn primary" id="bk-share">Sichern</button></div>`));
      $("#bk-share", el).onclick = () => navigator.share({ files: [file], title: "Just Us – Sicherung" }).then(() => closeLayer(el)).catch(() => { });
    } else {
      const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
      toast("Sicherung heruntergeladen");
    }
  } catch (e) { pr.done(); toast("Sicherung fehlgeschlagen"); }
}
async function importBackup(file) {
  const pr = progress("Sicherung wird gelesen …");
  try {
    const files = await readZip(file);
    if (!files["daten.json"]) throw new Error("Keine Sicherung von Just Us");
    const data = JSON.parse(await files["daten.json"].text());
    if (data.app !== "unsere-liebe") throw new Error("Keine Sicherung von Just Us");
    let n = 0;
    for (let k = 0; k < data.photos.length; k += 10) {
      const chunk = data.photos.slice(k, k + 10).filter(p => files[`fotos/${p.id}.jpg`]);
      const blobs = await Promise.all(chunk.map(async p => ({ id: p.id, full: new Blob([await files[`fotos/${p.id}.jpg`].arrayBuffer()], { type: "image/jpeg" }), thumb: new Blob([await (files[`mini/${p.id}.jpg`] || files[`fotos/${p.id}.jpg`]).arrayBuffer()], { type: "image/jpeg" }) })));
      await DB.put("blobs", blobs); await DB.put("photos", chunk);
      n += chunk.length; pr.set(`Wiederherstellen … ${n} / ${data.photos.length}`);
    }
    await DB.put("events", data.events);
    const hadSince = (await DB.get("meta", "settings") || { value: {} }).value.since;
    if (!hadSince && data.settings) { Object.assign(S.settings, data.settings, { letterSeen: true }); await saveSettings(); }
    await load(); pr.done(); refresh(); toast(`♥ ${plural(n, "Foto", "Fotos")} wiederhergestellt`);
  } catch (e) { pr.done(); toast(e.message || "Wiederherstellen fehlgeschlagen"); }
}

/* ---------- Brief & Installationshinweis ---------- */
function showLetter() {
  return new Promise(res => {
    const el = openLayer(`<div class="letter-wrap"><div class="envelope" id="env"><div class="env-flap"></div><div class="env-seal">${HEART_SVG}</div><div class="env-hint">Tippe zum Öffnen</div></div>
      <div class="letter"><h2 class="script">${esc(CFG.letterTitle || "Für dich")}</h2><p>${esc(CFG.letterText || "").replace(/\n/g, "<br>")}</p><p class="from script">${esc(CFG.letterFrom || "")}</p>
      <button class="btn primary" data-close>Los geht's ♥</button></div></div>`, "letter-layer");
    $("#env", el).onclick = () => { el.classList.add("opened"); heartRain(22); };
    el.addEventListener("closed", res);
  });
}
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
function installHint() {
  return new Promise(res => {
    const el = openLayer(`<div class="install">${HEART_SVG}<h2 class="script">Just Us</h2>
      <p>Damit die App wie eine echte App funktioniert und eure Fotos sicher gespeichert bleiben, füge sie zuerst zum Home-Bildschirm hinzu:</p>
      <ol><li>Tippe unten in Safari auf <b>Teilen</b> <span class="share-ico">⬆︎</span></li><li>Wähle <b>„Zum Home-Bildschirm“</b></li><li>Öffne <b>Just Us</b> dann über das neue Symbol</li></ol>
      <p class="hint">Wichtig: Fotos, die du hier im Safari-Fenster hinzufügst, sind in der Home-Bildschirm-App nicht zu sehen.</p>
      <button class="link" data-close>Trotzdem hier im Browser öffnen</button></div>`, "install-layer");
    el.addEventListener("closed", res);
  });
}

/* ---------- Start ---------- */
document.addEventListener("click", e => {
  const t = e.target.closest("#tabbar [data-tab]"); if (t) return setTab(t.dataset.tab);
  if (e.target.closest("#layers")) return;
  const go = e.target.closest("[data-go]"); if (go) return setTab(go.dataset.go);
  const ev = e.target.closest("[data-ev]"); if (ev) return openEvent(ev.dataset.ev);
  const ph = e.target.closest("[data-photo]"); if (ph) { const p = S.photos.find(x => x.id === ph.dataset.photo); if (p) openViewer(photosOf(p.eventId).map(x => x.id), p.id); return; }
  const cc = e.target.closest("[data-cc]");
  if (cc) { const k = cc.dataset.cc; const list = S.events.filter(x => (x.place && x.place.cc ? x.place.cc : "?") === k); const p = list[0] && list[0].place; return openEventList(k === "?" ? "📍 Ohne Ort" : `${flag(k)} ${p.country || k}`, list); }
  const mode = e.target.closest("[data-mode]"); if (mode) { S.memMode = mode.dataset.mode; return renderMemories(); }
  const yr = e.target.closest("[data-year]"); if (yr) { S.mapYear = yr.dataset.year; mapDirty = true; return renderMap(); }
  if (e.target.closest("#btn-settings")) return openSettings();
  if (e.target.closest("#btn-setup")) return setupSheet(true);
  if (e.target.closest("#btn-first")) return pickFiles();
  if (e.target.closest("#rnd-next")) return randomMemory();
  if (e.target.closest("#angel")) { localStorage.setItem(angelKey(), 1); $("#angel").outerHTML = angelCard(); const c = $("#angel-open"); if (c) c.classList.add("reveal"); return; }
  if (e.target.closest("#angel-all")) return angelList();
});
$("#fab").onclick = () => pickFiles();
$("#file-input").onchange = e => importFiles(e.target.files);
$("#zip-input").onchange = e => { if (e.target.files[0]) importBackup(e.target.files[0]); };
window.addEventListener("online", fillPendingPlaces);

(async function start() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => { });
  await load();
  document.body.dataset.view = "home";
  render();
  if (isIOS() && !isStandalone()) await installHint();
  if (!S.settings.letterSeen) { await showLetter(); S.settings.letterSeen = true; await saveSettings(); }
  if (S.firstRun || !S.settings.since) setupSheet(true);
  fillPendingPlaces();
})();
