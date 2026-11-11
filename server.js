// Zippy local server: serves index.html, fetches prices for it, and works out the market-wide
// top performers and top losers. No packages to install. Needs Node 18 or newer.
//
//   node server.js
//   then open http://localhost:3000

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const ALLOWED_HOSTS = new Set([
  "query1.finance.yahoo.com",
  "query2.finance.yahoo.com",
  "data-api.binance.vision",
  "api.binance.com",
  "api.mfapi.in"
]);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Simple pass-through used by the page for charts and search ---------- */
const memo = new Map(); // url -> { at, status, body }
const TTL_MS = 8 * 1000;
async function proxy(target) {
  const hit = memo.get(target);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const r = await fetch(target, { headers: { "User-Agent": UA, Accept: "application/json" } });
  const entry = { at: Date.now(), status: r.status, body: await r.text() };
  if (r.ok) memo.set(target, entry);
  return entry;
}

/* ---------- Market-wide top performers and losers ---------- */
// The pools below are approximate lists of the biggest companies. A symbol that has changed or
// was delisted simply fails to load and is skipped.
const US = ("AAPL MSFT AMZN NVDA GOOGL META BRK-B TSLA AVGO JPM LLY V UNH XOM MA COST HD PG JNJ NFLX ABBV BAC CRM ORCL CVX WMT KO MRK AMD PEP TMO ADBE LIN MCD ACN CSCO ABT WFC GE IBM DIS INTU TXN QCOM CAT VZ AMGN PM ISRG DHR NOW GS CMCSA SPGI UBER PFE AXP RTX NEE T LOW HON UNP MS BKNG AMAT PGR BLK TJX SYK LMT COP VRTX BA ETN PLD MDT C SCHW ADP MU CB MMC BSX DE ANET GILD SBUX PANW INTC KLAC LRCX ADI TMUS BMY MO SO CI DUK NKE PLTR UPS CVS MCK ELV").split(" ");
const INDIA = ("RELIANCE HDFCBANK ICICIBANK INFY TCS BHARTIARTL ITC SBIN LT HINDUNILVR KOTAKBANK AXISBANK BAJFINANCE MARUTI SUNPHARMA ASIANPAINT HCLTECH M&M NTPC TITAN ULTRACEMCO WIPRO ONGC POWERGRID TATAMOTORS TATASTEEL JSWSTEEL ADANIENT ADANIPORTS COALINDIA BAJAJFINSV NESTLEIND TECHM INDUSINDBK HINDALCO GRASIM CIPLA DRREDDY EICHERMOT APOLLOHOSP BPCL BRITANNIA DIVISLAB HEROMOTOCO SBILIFE HDFCLIFE TATACONSUM BAJAJ-AUTO SHRIRAMFIN TRENT BEL ETERNAL JIOFIN ADANIGREEN ADANIPOWER AMBUJACEM BANKBARODA BERGEPAINT BOSCHLTD CANBK CHOLAFIN COLPAL DLF DABUR GAIL GODREJCP HAVELLS HAL ICICIGI ICICIPRULI INDIGO IOC IRCTC JINDALSTEL LICI LODHA MARICO MOTHERSON NAUKRI PIDILITIND PFC PNB RECLTD SIEMENS SRF TVSMOTOR TORNTPHARM VBL VEDL ZYDUSLIFE ABB DMART MAXHEALTH POLYCAB").split(" ").map(s => s + ".NS");

const COIN_NAMES = { BTC: "Bitcoin", ETH: "Ethereum", BNB: "BNB", SOL: "Solana", XRP: "XRP", DOGE: "Dogecoin", ADA: "Cardano", AVAX: "Avalanche", LINK: "Chainlink", TRX: "TRON", DOT: "Polkadot", POL: "Polygon", LTC: "Litecoin", SHIB: "Shiba Inu", BCH: "Bitcoin Cash", UNI: "Uniswap", ATOM: "Cosmos", XLM: "Stellar", NEAR: "NEAR Protocol", APT: "Aptos", ARB: "Arbitrum", OP: "Optimism", SUI: "Sui", PEPE: "Pepe", FIL: "Filecoin", ETC: "Ethereum Classic", HBAR: "Hedera", INJ: "Injective", AAVE: "Aave", TON: "Toncoin" };
const NOT_COINS = /^(USDC|FDUSD|TUSD|USDP|DAI|BUSD|USDE|EURI|EUR|AEUR|XUSD|USD1|RLUSD|BFUSD|USDS|USDT)$|(UP|DOWN|BULL|BEAR)$/;

const FUND_QUERIES = [
  "UTI Nifty 50 Index Fund Direct Growth", "HDFC Index Fund Nifty 50 Plan Direct Growth", "UTI Nifty Next 50 Index Fund Direct Growth",
  "Motilal Oswal Nifty Midcap 150 Index Fund Direct Growth",
  "Parag Parikh Flexi Cap Fund Direct Growth", "HDFC Flexi Cap Fund Direct Growth", "Kotak Flexicap Fund Direct Growth",
  "Nippon India Large Cap Fund Direct Growth", "SBI Large Cap Fund Direct Growth", "ICICI Prudential Large Cap Fund Direct Growth", "Mirae Asset Large Cap Fund Direct Growth",
  "Kotak Emerging Equity Fund Direct Growth", "HDFC Mid Cap Fund Direct Growth", "Motilal Oswal Midcap Fund Direct Growth", "Nippon India Growth Mid Cap Fund Direct Growth",
  "SBI Small Cap Fund Direct Growth", "Nippon India Small Cap Fund Direct Growth", "Quant Small Cap Fund Direct Growth", "Axis Small Cap Fund Direct Growth",
  "Quant ELSS Tax Saver Fund Direct Growth", "Mirae Asset ELSS Tax Saver Fund Direct Growth", "Bandhan ELSS Tax Saver Fund Direct Growth", "Axis ELSS Tax Saver Fund Direct Growth",
  "HDFC Balanced Advantage Fund Direct Growth", "ICICI Prudential Balanced Advantage Fund Direct Growth", "SBI Equity Hybrid Fund Direct Growth", "ICICI Prudential Multi Asset Fund Direct Growth",
  "Motilal Oswal Nasdaq 100 Fund of Fund Direct Growth", "Nippon India Gold Savings Fund Direct Growth",
  "ICICI Prudential Liquid Fund Direct Growth", "HDFC Liquid Fund Direct Growth", "SBI Liquid Fund Direct Growth"
];

const Y_RANGE = { "1D": ["1d", "1d"], "1W": ["5d", "1d"], "1M": ["1mo", "1d"], "3M": ["3mo", "1d"], "1Y": ["1y", "1d"], "3Y": ["5y", "1wk"], "5Y": ["5y", "1wk"] };
const DAYS = { "1D": 1, "1W": 7, "1M": 30, "3M": 91, "1Y": 365, "3Y": 1096, "5Y": 1826 };
const K_RANGE = { "1W": ["1d", 8], "1M": ["1d", 31], "3M": ["1d", 91], "1Y": ["1d", 366], "3Y": ["1w", 157], "5Y": ["1w", 262] };
const DAY_MS = 864e5;

async function getJSON(url) {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
      if (r.ok) return await r.json();
      if (r.status !== 429 && r.status < 500) return null;
    } catch (e) { /* try once more */ }
    await sleep(400);
  }
  return null;
}
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) {
      const k = next++;
      try { out[k] = await fn(items[k]); } catch (e) { out[k] = null; }
    }
  }));
  return out;
}

async function yahooMove(sym, range) {
  const [rg, iv] = Y_RANGE[range];
  const j = await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${rg}&interval=${iv}&includePrePost=false`);
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res || !res.timestamp) return null;
  const meta = res.meta || {}, close = res.indicators.quote[0].close || [];
  let pts = [];
  res.timestamp.forEach((t, i) => { if (close[i] != null) pts.push([t * 1000, close[i]]); });
  if (!pts.length) return null;
  let last = pts[pts.length - 1][1], base;
  if (range === "1D") {
    if (typeof meta.regularMarketPrice === "number") last = meta.regularMarketPrice;
    base = meta.chartPreviousClose != null ? meta.chartPreviousClose : meta.previousClose;
  } else {
    const cutoff = Date.now() - DAYS[range] * DAY_MS;
    if (range === "3Y") pts = pts.filter(p => p[0] >= cutoff);
    if (!pts.length) return null;
    if (DAYS[range] >= 365 && pts[0][0] - cutoff > 0.1 * DAYS[range] * DAY_MS) return null; // listed too recently
    base = pts[0][1];
  }
  if (!(base > 0) || !(last > 0)) return null;
  return { kind: "yahoo", sym, name: meta.shortName || meta.longName || sym.replace(/\.NS$/, ""), price: last, pct: (last / base - 1) * 100, currency: meta.currency || "USD" };
}

async function cryptoRows(range) {
  const hosts = ["https://data-api.binance.vision", "https://api.binance.com"];
  let tickers = null;
  for (const h of hosts) { tickers = await getJSON(h + "/api/v3/ticker/24hr"); if (Array.isArray(tickers)) break; }
  if (!Array.isArray(tickers)) return [];
  const coins = tickers
    .filter(t => /USDT$/.test(t.symbol) && !NOT_COINS.test(t.symbol.slice(0, -4)) && parseFloat(t.quoteVolume) >= 20e6)
    .sort((a, b) => parseFloat(b.quoteVolume) - parseFloat(a.quoteVolume));
  const info = t => { const base = t.symbol.slice(0, -4); return { kind: "binance", sym: t.symbol, name: COIN_NAMES[base] || base, currency: "USD" }; };
  if (range === "1D") return coins.map(t => Object.assign(info(t), { price: parseFloat(t.lastPrice), pct: parseFloat(t.priceChangePercent) }));
  const [iv, limit] = K_RANGE[range];
  const rows = await pool(coins.slice(0, 60), 8, async t => {
    let k = null;
    for (const h of hosts) { k = await getJSON(`${h}/api/v3/klines?symbol=${t.symbol}&interval=${iv}&limit=${limit}`); if (Array.isArray(k)) break; }
    if (!Array.isArray(k) || k.length < limit * 0.9) return null; // listed too recently
    const first = parseFloat(k[0][4]), last = parseFloat(k[k.length - 1][4]);
    return first > 0 ? Object.assign(info(t), { price: last, pct: (last / first - 1) * 100 }) : null;
  });
  return rows.filter(Boolean);
}

const fundCodes = new Map();  // search text -> { code, full }
const fundNavs = new Map();   // code -> { at, p }
async function resolveFund(q) {
  if (fundCodes.has(q)) return fundCodes.get(q);
  const list = await getJSON("https://api.mfapi.in/mf/search?q=" + encodeURIComponent(q));
  const pick = (list || []).find(x => /direct/i.test(x.schemeName) && /growth/i.test(x.schemeName) && !/idcw|dividend|bonus|payout|reinvest/i.test(x.schemeName));
  if (!pick) return null;
  const val = { code: pick.schemeCode, full: pick.schemeName };
  fundCodes.set(q, val);
  return val;
}
function loadNav(code) {
  const hit = fundNavs.get(code);
  if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.p;
  const p = getJSON("https://api.mfapi.in/mf/" + code).then(j => {
    if (!j || !Array.isArray(j.data) || !j.data.length) throw new Error("no NAV");
    const pts = j.data.map(d => { const [dd, mm, yy] = d.date.split("-"); return [Date.UTC(+yy, +mm - 1, +dd), parseFloat(d.nav)]; }).filter(x => x[1] > 0).reverse();
    return { full: (j.meta && j.meta.scheme_name) || null, pts };
  });
  fundNavs.set(code, { at: Date.now(), p });
  p.catch(() => fundNavs.delete(code));
  return p;
}
async function fundRows(range) {
  const resolved = (await pool(FUND_QUERIES, 6, resolveFund)).filter(Boolean);
  const unique = [...new Map(resolved.map(x => [x.code, x])).values()];
  const rows = await pool(unique, 6, async f => {
    const nav = await loadNav(f.code), pts = nav.pts, lastT = pts[pts.length - 1][0], lastV = pts[pts.length - 1][1];
    const cutoff = lastT - DAYS[range] * DAY_MS;
    const i = pts.findIndex(p => p[0] >= cutoff);
    if (i < 0 || i === pts.length - 1) return null;
    if (DAYS[range] >= 365 && pts[i][0] - cutoff > 0.1 * DAYS[range] * DAY_MS) return null; // fund is younger than this range
    const years = (lastT - pts[i][0]) / (365.25 * DAY_MS);
    const full = nav.full || f.full;
    return { kind: "mf", code: f.code, full, name: full.split(" - ")[0], price: lastV, pct: (lastV / pts[i][1] - 1) * 100, cagr: years >= 0.95 ? Math.pow(lastV / pts[i][1], 1 / years) - 1 : null, currency: "INR" };
  });
  return rows.filter(Boolean);
}

const MARKETS = {
  us:     { label: "of the biggest US companies",           ttl: r => r === "1D" ? 90e3 : 5 * 60e3,  ranges: ["1D", "1W", "1M", "1Y"], rows: r => pool(US, 8, s => yahooMove(s, r)) },
  india:  { label: "of the biggest Indian companies",       ttl: r => r === "1D" ? 90e3 : 5 * 60e3,  ranges: ["1D", "1W", "1M", "1Y"], rows: r => pool(INDIA, 8, s => yahooMove(s, r)) },
  crypto: { label: "of the most-traded coins",              ttl: r => r === "1D" ? 20e3 : 2 * 60e3,  ranges: ["1D", "1W", "1M", "1Y"], rows: cryptoRows },
  funds:  { label: "popular mutual funds",                  ttl: () => 30 * 60e3, ranges: ["1M", "3M", "1Y", "3Y", "5Y"], rows: fundRows }
};
const moverCache = new Map();
function movers(market, range) {
  const key = market + ":" + range, hit = moverCache.get(key), m = MARKETS[market];
  if (hit && Date.now() - hit.at < m.ttl(range)) return hit.p;
  const p = Promise.resolve(m.rows(range)).then(list => {
    const rows = list.filter(r => r && isFinite(r.pct)).sort((a, b) => b.pct - a.pct);
    if (rows.length < 2) throw new Error("not enough data");
    const n = Math.min(5, Math.floor(rows.length / 2));
    return { market, range, count: rows.length, label: m.label, at: Date.now(), gainers: rows.slice(0, n), losers: rows.slice(-n).reverse() };
  });
  moverCache.set(key, { at: Date.now(), p });
  p.catch(() => moverCache.delete(key));
  return p;
}

/* ---------- Web server ---------- */
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const json = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };

  if (url.pathname === "/api") {
    try {
      const target = new URL(url.searchParams.get("u"));
      if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) throw new Error("blocked");
      const out = await proxy(target.href);
      json(out.status, out.body);
    } catch (e) { json(502, { error: String(e.message) }); }
    return;
  }

  if (url.pathname === "/movers") {
    const market = url.searchParams.get("market"), range = url.searchParams.get("range");
    if (!MARKETS[market] || !MARKETS[market].ranges.includes(range)) return json(400, { error: "unknown market or range" });
    try { json(200, await movers(market, range)); }
    catch (e) { json(502, { error: String(e.message) }); }
    return;
  }

  if (url.pathname === "/" || url.pathname === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(fs.readFileSync(path.join(__dirname, "index.html")));
    return;
  }

  res.writeHead(404);
  res.end("Not found");
}).listen(PORT, () => console.log(`Zippy is running at http://localhost:${PORT}`));
