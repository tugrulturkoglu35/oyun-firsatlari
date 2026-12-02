// Steam + Epic fırsatlarını çeker, TL fiyatlarıyla games.json yazar. Node 18+ gerekir.
import { writeFileSync } from "node:fs";

const H = { headers: { "User-Agent": "Mozilla/5.0" } };
const getJson = async (u) => { const r = await fetch(u, H); if (!r.ok) throw new Error(r.status + " " + u); return r.json(); };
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
      n: x.name, s: "steam", o, p, cur, pu, c, d: desc,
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
      n: el.title, s: "epic", o: tp.originalPrice / div, p: tp.discountPrice / div, cur: tp.currencyCode || "TRY",
      c: cats(el.title + " " + desc), d: desc,
      e: "Bitiş: " + new Date(offer.endDate).toLocaleDateString("tr-TR"),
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

const games = [];
for (const fn of [epic, steam]) { try { games.push(...(await fn())); } catch (e) { console.error(fn.name, "hata:", e.message); } }
if (!games.length) { console.error("Hiç veri alınamadı, games.json değiştirilmedi."); process.exit(1); }
const newsList = await news();
writeFileSync("games.json", JSON.stringify({ updated: new Date().toISOString(), games, news: newsList }, null, 1));
console.log(games.length + " oyun, " + newsList.length + " haber yazıldı.");
