// Steam + Epic fırsatlarını çeker, TL fiyatlarıyla games.json yazar. Node 18+ gerekir.
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";

const H = { headers: { "User-Agent": "Mozilla/5.0" } };
const getJson = async (u) => { const r = await fetch(u, H); if (!r.ok) throw new Error(r.status + " " + u); return r.json(); };
function epicImgs(k) { k = k || []; const seen = new Set(); return k.filter((i) => /Wide|Screenshot|Thumbnail|Tall/i.test(i.type) && i.url && !seen.has(i.url) && seen.add(i.url)).map((i) => i.url).slice(0, 5); }
function epicImg(k) { k = k || []; return (k.find((i) => /OfferImageWide|DieselStoreFrontWide/i.test(i.type)) || k.find((i) => /Thumbnail/i.test(i.type)) || k[0])?.url; }
const steamImg = (id) => `https://cdn.akamai.steamstatic.com/steam/apps/${id}/header.jpg`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (s = "") => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const short = (s, n = 160) => (s.length > n ? s.slice(0, n).replace(/\s\S*$/, "") + "…" : s);

const RULES = {
  "hayatta kalma": /hayatta kal|survival/i,
  hikaye: /hikaye|story|narrative|anlatı/i,
  aksiyon: /aksiyon|action|shooter|nişancı/i,
  rpg: /\brpg\b|role-playing|rol yapma/i,
  macera: /macera|adventure/i,
  bulmaca: /bulmaca|puzzle/i,
  korku: /korku|horror/i,
  simülasyon: /simülasyon|simulation|simulator|simülatör/i,
  strateji: /strateji|strategy/i,
};
function cats(text, catIds = []) {
  const c = [];
  if (catIds.some((i) => [9, 38, 39, 48].includes(i)) || /co-?op|kooperatif|birlikte oyna/i.test(text)) c.push("coop");
  for (const [k, re] of Object.entries(RULES)) if (re.test(text)) c.push(k);
  return c;
}

async function usdTry() {
  try { const d = await getJson("https://open.er-api.com/v6/latest/USD"); return d.rates.TRY; } catch { return null; }
}

async function steam() {
  const RATE = await usdTry();
  console.log("USD/TRY kuru:", RATE);
  const d = await getJson("https://store.steampowered.com/api/featuredcategories?cc=tr&l=turkish");
  const items = (d.specials?.items || []).filter((x) => x.discount_percent > 0 || x.final_price === 0);
  const out = [];
  for (const x of items) {
    let desc = "", c = [];
    try {
      const a = await getJson(`https://store.steampowered.com/api/appdetails?appids=${x.id}&cc=tr&l=turkish`);
      const info = a[x.id]?.data;
      if (info) {
        desc = short(strip(info.short_description));
        const text = desc + " " + (info.genres || []).map((g) => g.description).join(" ");
        c = cats(text, (info.categories || []).map((k) => k.id));
      }
    } catch {}
    let o = x.original_price / 100, p = x.final_price / 100, cur = x.currency || "USD", pu;
    if (cur === "USD" && RATE) { pu = p; o = Math.round(o * RATE * 100) / 100; p = Math.round(p * RATE * 100) / 100; cur = "TRY"; }
    out.push({
      n: x.name, s: "steam", img: steamImg(x.id), o, p, cur, pu, c, d: desc,
      x: x.discount_expiration ? x.discount_expiration * 1000 : undefined,
      e: x.discount_expiration ? "Bitiş: " + new Date(x.discount_expiration * 1000).toLocaleDateString("tr-TR") : "",
      u: `https://store.steampowered.com/app/${x.id}`,
    });
    await sleep(1500); // Steam hız sınırına takılmamak için
  }
  return out;
}

async function epic() {
  const d = await getJson("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=tr&country=TR&allowCountries=TR");
  const out = [];
  for (const el of d.data.Catalog.searchStore.elements) {
    const offer = el.promotions?.promotionalOffers?.[0]?.promotionalOffers?.[0];
    if (!offer) continue; // şu an aktif değil
    const tp = el.price.totalPrice, div = 10 ** (tp.currencyInfo?.decimals ?? 2);
    const slug = el.offerMappings?.[0]?.pageSlug || el.productSlug || el.urlSlug;
    const desc = short(strip(el.description));
    out.push({
      n: el.title, s: "epic", img: epicImg(el.keyImages), _im: epicImgs(el.keyImages), _full: strip(el.description), o: tp.originalPrice / div, p: tp.discountPrice / div, cur: tp.currencyCode || "TRY",
      c: cats(el.title + " " + desc), d: desc,
      e: "Bitiş: " + new Date(offer.endDate).toLocaleDateString("tr-TR"), x: Date.parse(offer.endDate),
      u: slug ? `https://store.epicgames.com/tr/p/${slug}` : "https://store.epicgames.com/tr/free-games",
    });
  }
  return out;
}

const FEEDS = [
  ["PC Gamer", "https://www.pcgamer.com/rss/"],
  ["Rock Paper Shotgun", "https://www.rockpapershotgun.com/feed"],
  ["Eurogamer", "https://www.eurogamer.net/feed"],
];
const dec = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&#8217;|&#039;/g, "’").replace(/&#8211;/g, "–").replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&lt;|&gt;/g, "").trim();
async function news() {
  const out = [];
  for (const [src, url] of FEEDS) {
    try {
      const r = await fetch(url, H); if (!r.ok) throw new Error(r.status);
      const xml = await r.text();
      const items = [...xml.matchAll(/<(item|entry)[ >][\s\S]*?<\/\1>/g)].slice(0, 6);
      for (const m of items) {
        const b = m[0];
        const t = b.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1];
        const l = b.match(/<link[^>]*href="([^"]+)"/)?.[1] || b.match(/<link[^>]*>\s*(?:<!\[CDATA\[)?\s*(https?:[^<\s\]]+)/)?.[1];
        const dt = b.match(/<(?:pubDate|published|updated)>([\s\S]*?)<\/(?:pubDate|published|updated)>/)?.[1];
        if (t && l) out.push({ t: dec(t), u: l, s: src, d: dt ? new Date(dt).toISOString() : "" });
      }
    } catch (e) { console.error(src, "haber hatası:", e.message); }
  }
  return out.sort((a, b) => (b.d || "").localeCompare(a.d || "")).slice(0, 20);
}

// Steam: yorum puanına göre sıralı daha fazla indirim (resmi olmayan arama sayfası)
async function steamMore() {
  const RATE = await usdTry();
  const r = await fetch("https://store.steampowered.com/search/results/?query&start=0&count=50&sort_by=Reviews_DESC&specials=1&category1=998&cc=tr&l=turkish&infinite=1", H);
  if (!r.ok) throw new Error(r.status + " steam search");
  const html = (await r.json()).results_html || "";
  const out = [];
  for (const b of html.split('<a href="').slice(1)) {
    const id = b.match(/data-ds-appid="(\d+)"/)?.[1];
    const n = dec(b.match(/<span class="title">([^<]*)/)?.[1] || "");
    const m = b.match(/data-price-final="(\d+)"[^>]*data-discount="(\d+)"/);
    if (!id || !n || !m) continue;
    const pct = +m[2]; if (!pct || pct >= 100) continue;
    let p = +m[1] / 100, o = p / (1 - pct / 100), pu;
    if (/TL|₺/.test(b)) { o = Math.round(o * 100) / 100; }
    else { if (!RATE) continue; pu = p; p = Math.round(p * RATE * 100) / 100; o = Math.round(o * RATE * 100) / 100; }
    out.push({ id, n, s: "steam", img: steamImg(id), o, p, cur: "TRY", pu, c: [], d: "", e: "", u: `https://store.steampowered.com/app/${id}` });
  }
  for (const g of out) {
    for (let t = 0; t < 2 && !g.d; t++) {
      try {
        const a = await getJson(`https://store.steampowered.com/api/appdetails?appids=${g.id}&cc=tr&l=turkish`);
        const info = a[g.id]?.data;
        if (info) {
          g.d = short(strip(info.short_description));
          g.c = cats(g.d + " " + (info.genres || []).map((x) => x.description).join(" "), (info.categories || []).map((k) => k.id));
        }
      } catch {}
      if (!g.d) await sleep(4000);
    }
    await sleep(1500);
  }
  return out.map(({ id, ...rest }) => rest);
}

const isEn = (t) => t && !/[çğıöşüÇĞİÖŞÜ]/.test(t) && /\b(the|and|of|to|with|your|you|is|are|in|for)\b/i.test(t);
const SITE = "https://turrux.github.io/oyun-firsatlari/";

// Epic indirimleri (resmi olmayan GraphQL; engellenirse atlanır)
async function epicSale() {
  const query = `query q($allowCountries:String,$count:Int,$country:String!,$locale:String,$onSale:Boolean,$sortBy:String,$sortDir:String){Catalog{searchStore(allowCountries:$allowCountries,count:$count,country:$country,locale:$locale,onSale:$onSale,sortBy:$sortBy,sortDir:$sortDir){elements{title description productSlug urlSlug keyImages{type url} offerMappings{pageSlug} price(country:$country){totalPrice{discountPrice originalPrice currencyCode currencyInfo{decimals}}}}}}}`;
  const variables = { country: "TR", allowCountries: "TR", locale: "tr", count: 60, onSale: true, sortBy: "releaseDate", sortDir: "DESC" };
  const r = await fetch("https://store.epicgames.com/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0", Referer: "https://store.epicgames.com/tr/browse" },
    body: JSON.stringify({ query, variables }),
  });
  if (!r.ok) throw new Error(r.status + " epic graphql");
  const d = await r.json();
  const out = [];
  for (const el of d.data.Catalog.searchStore.elements) {
    const tp = el.price?.totalPrice; if (!tp || !(tp.originalPrice > tp.discountPrice)) continue;
    const div = 10 ** (tp.currencyInfo?.decimals ?? 2);
    const slug = el.offerMappings?.[0]?.pageSlug || el.productSlug || el.urlSlug;
    const desc = short(strip(el.description));
    out.push({
      n: el.title, s: "epic", img: epicImg(el.keyImages), _im: epicImgs(el.keyImages), _full: strip(el.description), o: tp.originalPrice / div, p: tp.discountPrice / div, cur: tp.currencyCode || "TRY",
      c: cats(el.title + " " + desc), d: desc, e: "",
      u: slug ? `https://store.epicgames.com/tr/p/${slug.replace(/\/home$/, "")}` : "https://store.epicgames.com/tr/",
    });
  }
  return out;
}

// İngilizce -> Türkçe çeviri (anahtarsız, ücretsiz servisler; olmazsa null)
async function tr(text) {
  try {
    const d = await getJson("https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t&q=" + encodeURIComponent(text));
    const t = d[0].map((x) => x[0]).join("");
    if (t) return t;
  } catch {}
  try {
    const d = await getJson("https://api.mymemory.translated.net/get?q=" + encodeURIComponent(text) + "&langpair=en|tr");
    const t = d.responseData?.translatedText;
    if (t && !/MYMEMORY|QUERY LENGTH/i.test(t)) return t;
  } catch {}
  return null;
}

// Discord bildirimi (DISCORD_WEBHOOK tanımlıysa, sadece YENİ şeyler varsa)
async function notify(games, newsList, prev) {
  const hook = process.env.DISCORD_WEBHOOK;
  if (!hook) return console.log("DISCORD_WEBHOOK yok, bildirim atlandı.");
  const seen = new Set((prev.games || []).map((g) => g.s + "|" + g.n));
  const seenNews = new Set((prev.news || []).map((n) => n.u));
  const fresh = games.filter((g) => !seen.has(g.s + "|" + g.n));
  const freshNews = newsList.filter((n) => !seenNews.has(n.u)).slice(0, 3);
  if (!fresh.length && !freshNews.length) return console.log("Yeni bir şey yok, bildirim atlandı.");
  const money = (v, c) => v.toLocaleString("tr-TR", { style: "currency", currency: c || "TRY", maximumFractionDigits: v < 100 ? 2 : 0 });
  const ic = (g) => (g.s === "steam" ? "🟦 Steam" : "⬛ Epic");
  const free = fresh.filter((g) => g.p === 0);
  const sale = fresh.filter((g) => g.p > 0).sort((a, b) => a.p - b.p).slice(0, 8);
  let msg = "🎮 **Yeni oyun fırsatları**\n";
  if (free.length) msg += "\n🆓 **Ücretsiz**\n" + free.map((g) => `${ic(g)} · [${g.n}](<${g.u}>) ${g.e ? "· " + g.e : ""}`).join("\n") + "\n";
  if (sale.length) msg += "\n💸 **İndirimde**\n" + sale.map((g) => `${ic(g)} · [${g.n}](<${g.u}>) · ${money(g.p, g.cur)} (-%${Math.round((1 - g.p / g.o) * 100)})`).join("\n") + "\n";
  if (freshNews.length) msg += "\n📰 **Haberler**\n" + freshNews.map((n) => `[${n.t}](<${n.u}>)`).join("\n") + "\n";
  msg += `\n🔗 ${SITE}`;
  const r = await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: msg.slice(0, 1900) }) });
  console.log("Discord yanıtı:", r.status);
}

let prev = {};
try { prev = JSON.parse(readFileSync("games.json", "utf8")); } catch {}

const games = [];
for (const fn of [epic, epicSale, steam, steamMore]) {
  try {
    const items = await fn();
    for (const it of items) if (!games.some((g) => g.s === it.s && g.n === it.n)) games.push(it);
  } catch (e) { console.error(fn.name, "hata:", e.message); }
}
if (!games.length) { console.error("Hiç veri alınamadı, games.json değiştirilmedi."); process.exit(1); }

const prevMap = new Map((prev.games || []).map((g) => [g.s + "|" + g.n, g]));
for (const g of games) {
  const pg = prevMap.get(g.s + "|" + g.n);
  if ((!g.d || isEn(g.d)) && pg?.d && !isEn(pg.d)) { g.d = pg.d; if (!g.c.length) g.c = pg.c || []; }
  else if (isEn(g.d)) {
    const t = await tr(g.d);
    if (t) { g.d = short(t, 200); if (!g.c.length) g.c = cats(g.d); }
    await sleep(300);
  }
  if (!g.c.length) g.c = cats(g.n + " " + g.d);
}

const cache = new Map((prev.news || []).filter((n) => n.o).map((n) => [n.u, n]));
const newsList = [];
for (const n of await news()) {
  const c = cache.get(n.u);
  if (c) { newsList.push(c); continue; }
  const t = await tr(n.t);
  newsList.push(t ? { ...n, t, o: n.t } : n);
  await sleep(300);
}

// ---- Oyun ayrıntıları (details.json): resimler, Türkçe açıklama, puan ve yorumlar ----
const LBL = { 9: "Aşırı Olumlu", 8: "Çok Olumlu", 7: "Olumlu", 6: "Çoğunlukla Olumlu", 5: "Karışık", 4: "Çoğunlukla Olumsuz", 3: "Olumsuz", 2: "Çok Olumsuz", 1: "Aşırı Olumsuz" };
const BADSUB = ["orospu", "siktir", "yarrak", "pezevenk", "fuck", "nigg", "fagg", "cunt", "bitch", "whore", "retard", "amına", "amina", "http", "www."];
const BADTOK = new Set(["amk", "aq", "amq", "sik", "ibne", "piç", "pic", "kahpe", "shit", "dick", "slut"]);
const dirty = (t) => { const l = t.toLowerCase(); return BADSUB.some((w) => l.includes(w)) || l.split(/[^a-zçğıöşü0-9]+/).some((w) => BADTOK.has(w)); };
const cleanRev = (t) => short(t.replace(/\[\/?[a-z0-9*=_#]+[^\]]*\]/gi, " ").replace(/https?:\S+/g, "").replace(/\s+/g, " ").trim(), 380);
const normName = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, "");

const reqLines = (html) => (html || "").replace(/<(br|\/li|\/p|\/ul)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "").split("\n").map((l) => dec(l).replace(/\s+/g, " ").trim()).filter((l, i) => l && !(i === 0 && l.length <= 14 && l.endsWith(":"))).slice(0, 10).map((l) => short(l, 130));
async function steamDetail(id) {
  const d = {};
  const a = await getJson(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=tr&l=turkish`);
  const info = a[id]?.data;
  if (info) {
    d.img = info.header_image;
    d.shots = (info.screenshots || []).slice(0, 6).map((s) => [s.path_thumbnail, s.path_full]);
    d.about = short(strip(info.about_the_game || info.detailed_description || info.short_description || ""), 700);
    d.date = info.release_date?.date;
    const pr = info.pc_requirements;
    if (pr && !Array.isArray(pr) && pr.minimum) {
      const min = reqLines(pr.minimum), rec = reqLines(pr.recommended);
      if (min.length) d.req = { min, rec };
    }
    d.plat = Object.entries(info.platforms || {}).filter(([, v]) => v).map(([k]) => ({ windows: "Windows", mac: "macOS", linux: "Linux" }[k] || k));
  }
  await sleep(1000);
  try {
    const all = await getJson(`https://store.steampowered.com/appreviews/${id}?json=1&language=all&purchase_type=all&num_per_page=1`);
    const q = all.query_summary;
    if (q?.total_reviews) d.rate = { p: Math.round((100 * q.total_positive) / q.total_reviews), n: q.total_reviews, l: LBL[q.review_score] || "" };
  } catch {}
  await sleep(1000);
  d.revs = [];
  for (const lang of ["turkish", "english"]) {
    if (d.revs.length >= 3) break;
    try {
      const r = await getJson(`https://store.steampowered.com/appreviews/${id}?json=1&language=${lang}&purchase_type=all&filter=all&num_per_page=12`);
      for (const rv of r.reviews || []) {
        const t = cleanRev(rv.review || "");
        if (t.length < 25 || dirty(t)) continue;
        d.revs.push({ up: !!rv.voted_up, h: Math.round((rv.author?.playtime_forever || 0) / 6) / 10, t, lang: lang === "turkish" ? "tr" : "en" });
        if (d.revs.length >= 3) break;
      }
    } catch {}
    await sleep(1000);
  }
  return d;
}

let prevDet = {};
try { prevDet = JSON.parse(readFileSync("details.json", "utf8")); } catch {}
const det = {};
let budget = 60; // bir çalıştırmada en fazla bu kadar oyunun ayrıntısı yenilenir
for (const g of games) {
  const key = g.s + "|" + g.n, old = prevDet[key];
  if (old && old.v === 2 && Date.now() - old.at < 3 * 864e5) { det[key] = old; continue; }
  if (budget-- <= 0) { if (old) det[key] = old; continue; }
  try {
    let id = g.s === "steam" ? g.u.match(/\/app\/(\d+)/)?.[1] : null, via = "steam";
    if (g.s === "epic") {
      const s = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(g.n)}&l=turkish&cc=tr`);
      const hit = (s.items || []).find((i) => normName(i.name) && normName(i.name) === normName(g.n));
      id = hit ? String(hit.id) : null; via = "steam-esles";
      await sleep(1000);
    }
    const d = id ? await steamDetail(id) : {};
    if (g.s === "epic") {
      d.img = g.img || d.img;
      if ((g._im || []).length >= 2) d.shots = g._im.map((u) => [u, u]);
      if (g._full) d.about = short(g._full, 700);
    }
    if (id) d.via = via;
    if (d.about && isEn(d.about)) { const t = await tr(d.about); if (t) d.about = t; await sleep(300); }
    for (const r of d.revs || []) { if (r.lang === "en") { const t = await tr(r.t); if (t) r.tr = t; await sleep(300); } }
    d.at = Date.now(); d.v = 2;
    det[key] = d;
  } catch (e) { console.error("ayrıntı hatası:", g.n, e.message); if (old) det[key] = old; }
}
for (const g of games) { const d = det[g.s + "|" + g.n]; if (d?.rate) { g.rp = d.rate.p; g.rn = d.rate.n; } }
writeFileSync("details.json", JSON.stringify(det));

// ---- Çoklu dil içeriği (tx/<dil>.json): oyun açıklamaları ve haber başlıkları ----
const TLANGS = ["en", "de", "es", "fr", "ru", "pt", "ar"];
const hsh = (s) => { let h = 5381; for (const c of s) h = ((h << 5) + h + c.charCodeAt(0)) | 0; return String(h); };
let tbudget = 3000, tfail = 0, tlogged = false; // bir çalıştırmada en fazla bu kadar çeviri isteği
async function trTo(text, lang, from = "auto") {
  if (!text || tbudget <= 0 || tfail >= 10) return null;
  tbudget--;
  try {
    const d = await getJson("https://translate.googleapis.com/translate_a/single?client=gtx&sl=" + from + "&tl=" + lang + "&dt=t&q=" + encodeURIComponent(text));
    const t = d[0].map((x) => x[0]).join("");
    if (t) { tfail = 0; return t; }
  } catch (e) { if (!tlogged) { tlogged = true; console.error("çeviri hatası (ilk):", e.message); } }
  tfail++;
  await sleep(2000);
  return null;
}
mkdirSync("tx", { recursive: true });
for (const L of TLANGS) {
  let old = { g: {}, n: {} };
  try { old = JSON.parse(readFileSync(`tx/${L}.json`, "utf8")); } catch {}
  const cur = { g: {}, n: {} };
  for (const g of games) {
    const key = g.s + "|" + g.n, about = det[key]?.about || "";
    if (!g.d && !about) continue;
    const h = hsh(g.d + "|" + about), o = old.g?.[key];
    if (o && o.h === h) { cur.g[key] = o; continue; }
    const d = g.d ? await trTo(g.d, L) : "";
    const a = about ? await trTo(about, L) : "";
    if (d || a) { cur.g[key] = { h, d: d || "", a: a || "" }; await sleep(150); }
    else if (o) cur.g[key] = o;
  }
  for (const n of newsList) {
    if (old.n?.[n.u]) { cur.n[n.u] = old.n[n.u]; continue; }
    const t = await trTo(n.o || n.t, L, "en");
    if (t) { cur.n[n.u] = t; await sleep(150); }
  }
  writeFileSync(`tx/${L}.json`, JSON.stringify(cur));
  console.log(`tx/${L}.json: ${Object.keys(cur.g).length}/${games.length} oyun, ${Object.keys(cur.n).length}/${newsList.length} haber (kalan istek hakkı: ${tbudget}, ardışık hata: ${tfail})`);
}

// Fiyat geçmişi (history.json): her gün her oyunun indirimli fiyatı kaydedilir
let hist = {};
try { hist = JSON.parse(readFileSync("history.json", "utf8")); } catch {}
const today = new Date().toISOString().slice(0, 10);
for (const g of games) {
  const k = g.s + "|" + g.n, v = g.pu ?? g.p, a = hist[k] || [];
  if (a.length && a[a.length - 1][0] === today) a[a.length - 1][1] = v; else a.push([today, v]);
  hist[k] = a.slice(-120);
}
const cutoff = new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
for (const k of Object.keys(hist)) if (hist[k][hist[k].length - 1][0] < cutoff) delete hist[k];
writeFileSync("history.json", JSON.stringify(hist));
writeFileSync("games.json", JSON.stringify({ updated: new Date().toISOString(), games: games.map(({ _im, _full, ...g }) => g), news: newsList }, null, 1));
console.log(games.length + " oyun, " + newsList.length + " haber yazıldı.");
try { await notify(games, newsList, prev); } catch (e) { console.error("Discord hatası:", e.message); }
