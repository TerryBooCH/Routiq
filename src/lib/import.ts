/* ------------------------------------------------------------------ *
 * Import a trip pasted from Google Docs.
 *
 * Understands the usual layout:
 *   Title line, optional "Todo" bullets (with "Book" links, prices, dates)
 *   2-column table: left = "24 Dec Thu" + "Osaka -> Shiga"
 *                   right = "2:15am: Flight from … 6h 20m", "12:00pm: Nagoya to Inuyama",
 *                           "- spot (¥1,000)" bullets, sub-bullets as notes
 *   After the table: "City" headings + bullets → lists (e.g. food to try)
 *
 * Pasting from Google Docs gives HTML (best: table/list structure is kept);
 * plain text works too, with a few more guesses.
 * ------------------------------------------------------------------ */
import {
  type Activity, type Day, type Entry, type Extras, type Item, type List, type Todo, type Travel, type TravelMode,
  newActivity, newDay, newItem, newTravel, parseDuration, parseTime, uid,
} from "./itinerary";

export type Line = { text: string; depth: number; bullet: boolean; links: string[] };
export type DocModel = { before: Line[]; rows: { left: Line[]; right: Line[] }[]; after: Line[] };
export type ImportResult = { title: string; startDate: string | null; days: Day[]; extras: Extras; warnings: string[] };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const CURRENCY = /[¥$€£₩฿]|S\$|RM|NT\$|HK\$/;

/* ---------- small parsers ---------- */

/** "24 Dec Thu", "Thu 24 Dec", "Dec 24", "24 December 2026" → {month, day, weekday?, year?} */
export function parseDateLabel(s: string): { m: number; d: number; wd?: number; y?: number } | null {
  const t = s.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  const wdM = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/.exec(t);
  const yM = /\b(20\d\d)\b/.exec(t);
  let m = -1, d = -1;
  let r = /\b(\d{1,2})(?:st|nd|rd|th)?\s*([a-z]{3})[a-z]*\b/.exec(t);
  if (r && MONTHS.includes(r[2])) { d = +r[1]; m = MONTHS.indexOf(r[2]); }
  else if ((r = /\b([a-z]{3})[a-z]*\s*(\d{1,2})(?:st|nd|rd|th)?\b/.exec(t)) && MONTHS.includes(r[1])) { m = MONTHS.indexOf(r[1]); d = +r[2]; }
  if (m < 0 || d < 1 || d > 31) return null;
  // must be mostly a date (avoid matching "Hotel 3 Dec Street…")
  const rest = t.replace(r![0], "").replace(wdM?.[0] ?? "", "").replace(yM?.[0] ?? "", "").trim();
  if (rest.length > 3) return null;
  return { m, d, wd: wdM ? WEEKDAYS.indexOf(wdM[1]) : undefined, y: yM ? +yM[1] : undefined };
}

/** Picks the year: explicit, else the one (near `now`) where the weekday matches, else the next occurrence. */
export function resolveYear(p: { m: number; d: number; wd?: number; y?: number }, now = new Date()): string {
  const iso = (y: number) => `${y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  if (p.y) return iso(p.y);
  const cy = now.getFullYear();
  const cands = [cy, cy + 1, cy - 1, cy + 2];
  if (p.wd != null) { const hit = cands.find((y) => new Date(Date.UTC(y, p.m, p.d)).getUTCDay() === p.wd); if (hit) return iso(hit); }
  const today = Date.UTC(cy, now.getMonth(), now.getDate());
  return iso(Date.UTC(cy, p.m, p.d) >= today - 30 * 86_400_000 ? cy : cy + 1);
}

const TIME_RE = String.raw`\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?`;
const TIME_LINE = new RegExp(String.raw`^(maybe\s+|optional\s+)?(${TIME_RE})(?:\s*(?:-|–|to)\s*(${TIME_RE}))?\s*(?::\s*|$)(.*)$`, "i");
const normTime = (s?: string) => (s ? parseTime(s.replace(/(\d)\.(\d{2})/, "$1:$2").replace(/\./g, "")) : null);

/** "Lift (¥2,200)" → {text: "Lift", cost: 2200, currency: "¥"} */
export function splitPrice(s: string): { text: string; cost: number | null; currency: string } {
  const m = new RegExp(String.raw`\s*\(\s*(${CURRENCY.source})\s*([\d,]+(?:\.\d+)?)\s*\)\s*$`).exec(s)
    ?? new RegExp(String.raw`\s+[-–]?\s*(${CURRENCY.source})\s*([\d,]+(?:\.\d+)?)\s*$`).exec(s);
  if (!m) return { text: s.trim(), cost: null, currency: "" };
  return { text: s.slice(0, m.index).trim(), cost: Number(m[2].replace(/,/g, "")), currency: m[1] };
}

const DUR_RE = /\s*\(?\s*(\d+(?:\.\d+)?\s*(?:h|hr|hrs|hours?)(?:\s*\d+\s*(?:m|min|mins)?)?|\d+\s*(?:m|min|mins|minutes))\s*\)?\s*$/i;
function splitDuration(s: string): { text: string; minutes: number | null } {
  const m = DUR_RE.exec(s);
  if (!m) return { text: s.trim(), minutes: null };
  const v = parseDuration(m[1]);
  return { text: s.slice(0, m.index).trim(), minutes: typeof v === "number" ? v : null };
}

export function guessMode(s: string): TravelMode {
  const t = s.toLowerCase();
  if (/\bflight|\bfly\b|airport|airlines?\b/.test(t)) return "flight";
  if (/shinkansen|bullet train/.test(t)) return "shinkansen";
  if (/ropeway|cable ?car|gondola/.test(t)) return "cablecar";
  if (/\bbus\b|willer|nohi|coach/.test(t)) return "bus";
  if (/ferry|boat/.test(t)) return "ferry";
  if (/\btaxi|uber|grab/.test(t)) return "taxi";
  if (/\bwalk/.test(t)) return "walk";
  if (/\bdrive|\bcar\b/.test(t)) return "car";
  if (/subway|metro|\bmrt\b/.test(t)) return "subway";
  return "train";
}

/** "Nagoya to Takayama (3hrs)", "Flight from Changi T2 6h 20m", "Go to Hotel", "Depart from A to B" → travel; else null. */
export function parseTravel(raw: string): Pick<Travel, "from" | "to" | "mode" | "minutes"> | null {
  const { text, minutes } = splitDuration(raw);
  let s = text.replace(/^(depart(?:ing)?|leave|head|go)\s+(from\s+)?/i, (m) => (/^go/i.test(m) ? "go " : ""));
  const flight = /^(?:take\s+)?flight\s+(?:from\s+)?(.+?)(?:\s+to\s+(.+))?$/i.exec(s);
  if (flight) return { from: flight[1].trim(), to: (flight[2] ?? "").trim(), mode: "flight", minutes };
  if (/^go\s+to\s+/i.test(s)) return { from: "", to: s.replace(/^go\s+to\s+/i, "").trim(), mode: guessMode(raw), minutes };
  const m = /^(.+?)\s+(?:to|->|→|=>)\s+(.+)$/i.exec(s);
  if (!m) return null;
  const from = m[1].trim(), to = m[2].trim();
  if (from.split(/\s+/).length > 4 || to.split(/\s+/).length > 6) return null; // a sentence, not a route
  // "Arrive and check in to hotel", "Full day to explore osaka", "Take train back to osaka"
  if (/\b(and|arrive|check|day|take|time|back)\b/i.test(from) || /^(explore|see|visit|eat|watch|do|check|relax|rest)\b/i.test(to)) return null;
  return { from, to, mode: guessMode(raw), minutes };
}

/* ---------- builders ---------- */

function parseRight(lines: Line[], cur: { currency: string }, warnings: string[]): Entry[] {
  const out: Entry[] = [];
  let block: Activity | null = null;
  let lastItem: Item | null = null;
  let blockOptional = false;
  const last = () => out[out.length - 1];

  const startBlock = (time = "", end = "", title = "") => {
    block = newActivity(time, title); block.endTime = end; out.push(block); lastItem = null; return block;
  };

  for (const ln of lines) {
    const t = ln.text.trim();
    if (!t) continue;
    const link = ln.links.find((l) => /^https?:\/\//i.test(l));
    if (/^https?:\/\/\S+$/i.test(t)) {
      const prev = last();
      if (prev?.kind === "travel" && !prev.link) prev.link = t.slice(0, 2000);
      else if (prev) prev.notes = [prev.notes, t].filter(Boolean).join("\n");
      continue;
    }

    if (ln.bullet) {
      if (ln.depth > 0 && lastItem) { // sub-bullet → note on the spot
        (lastItem as Item).note = [(lastItem as Item).note, t].filter(Boolean).join("; ").slice(0, 1000);
        continue;
      }
      const prev = last();
      if (!block || prev?.kind === "travel") startBlock("", "", prev?.kind === "travel" ? prev.to : "");
      const p = splitPrice(t.replace(/^[-•*–·]\s*/, ""));
      if (p.currency && !cur.currency) cur.currency = p.currency;
      if (!p.text) continue;
      const it = newItem(p.text.slice(0, 300)); it.cost = p.cost; it.optional = blockOptional;
      (block as unknown as Activity).items.push(it); lastItem = it;
      continue;
    }

    const tm = TIME_LINE.exec(t);
    const time = tm ? normTime(tm[2]) : null;
    if (tm && time != null && time !== "") {
      const end = normTime(tm[3]) ?? "";
      const rest = (tm[4] ?? "").trim();
      blockOptional = !!tm[1];
      const arrive = /^arriv(?:e|ing|al)\s+(?:at|in)\s+(.+)$/i.exec(rest);
      const prev = last();
      if (arrive && prev?.kind === "travel" && !prev.arrive) {
        prev.arrive = time; if (!prev.to) prev.to = arrive[1].trim(); block = null; lastItem = null; continue;
      }
      const tr = rest ? parseTravel(rest) : null;
      if (tr) {
        const leg = newTravel(time, tr.from, tr.mode); leg.to = tr.to; leg.minutes = tr.minutes;
        if (link) leg.link = link;
        out.push(leg); block = null; lastItem = null; continue;
      }
      startBlock(time, end || "", rest);
      continue;
    }

    // untimed text line
    const opt = /^(if (?:got|have|there'?s) time[^:]*|maybe|optional)\s*:\s*(.+)$/i.exec(t);
    if (opt) {
      const b = block && last() === block ? block : startBlock();
      const p = splitPrice(opt[2]); const it = newItem(p.text); it.cost = p.cost; it.optional = true;
      (b as Activity).items.push(it); lastItem = it; continue;
    }
    const tr = /->|→/.test(t) ? parseTravel(t) : null; // untimed lines only count as travel with an explicit arrow
    if (tr) {
      const leg = newTravel("", tr.from, tr.mode); leg.to = tr.to; leg.minutes = tr.minutes; out.push(leg); block = null; lastItem = null; continue;
    }
    const b = block && last() === block ? (block as Activity) : null;
    if (b && !b.title) b.title = t.slice(0, 300);
    else if (b && b.items.length === 0) b.notes = [b.notes, t].filter(Boolean).join("\n").slice(0, 2000);
    else { blockOptional = false; startBlock("", "", t.slice(0, 300)); }
  }
  if (lines.length && !out.length) warnings.push("A day had text I couldn't read as times or bullets.");
  return out;
}

function parseLeft(lines: Line[], now: Date): { date: string | null; city: string; hotel: string } {
  let date: string | null = null;
  const rest: string[] = [];
  let hotel = "";
  for (const ln of lines) {
    const t = ln.text.trim(); if (!t) continue;
    const p = !date ? parseDateLabel(t) : null;
    if (p) { date = resolveYear(p, now); continue; }
    const h = /^(?:🏨|hotel|stay|accommodation)\s*[:\-]?\s*(.+)$/i.exec(t);
    if (h) { hotel = h[1].trim(); continue; }
    rest.push(t);
  }
  return { date, city: rest.join(" ").replace(/\s*<->\s*/g, " ⇄ ").replace(/\s*->\s*/g, " → ").slice(0, 200), hotel: hotel.slice(0, 300) };
}

/**
 * A to-do date without a year ("28 Nov Book buses") is something to do before the trip, so it gets the
 * latest year that puts it on or before the first day, not the year it happens to be now.
 */
export function dueYear(p: { m: number; d: number; wd?: number; y?: number }, tripStart: string | null, now: Date): string {
  if (p.y || !tripStart) return resolveYear(p, now);
  const sy = Number(tripStart.slice(0, 4));
  const iso = (y: number) => `${y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  return iso(iso(sy) <= tripStart ? sy : sy - 1);
}

function parseTodos(lines: Line[], cur: { currency: string }, now: Date, tripStart: string | null): Todo[] {
  const todos: Todo[] = [];
  for (const ln of lines) {
    let t = ln.text.trim().replace(/^[-•*–·]\s*/, "");
    if (!t) continue;
    let due = "";
    const dm = /^(\d{1,2}\s+[a-z]{3,9}|[a-z]{3,9}\s+\d{1,2})\b\s*/i.exec(t);
    const pd = dm ? parseDateLabel(dm[1]) : null;
    if (pd) { due = dueYear(pd, tripStart, now); t = t.slice(dm![0].length); }
    const p = splitPrice(t);
    p.text = p.text.replace(/\s+book$/i, "").trim() || p.text; // "… Book" was the link label
    if (p.currency && !cur.currency) cur.currency = p.currency;
    todos.push({ id: uid(), text: p.text.slice(0, 300), done: false, due, link: ln.links.find((l) => /^https?:\/\//i.test(l))?.slice(0, 2000) ?? "", cost: p.cost });
  }
  return todos.slice(0, 300);
}

function parseLists(lines: Line[]): List[] {
  const lists: List[] = [];
  let curList: List | null = null;
  for (const ln of lines) {
    const t = ln.text.trim().replace(/^[-•*–·]\s*/, "");
    if (!t) continue;
    if (ln.bullet) {
      if (!curList) { curList = { id: uid(), title: "Notes", items: [], shops: [] }; lists.push(curList); }
      curList.items.push({ id: uid(), text: t.slice(0, 300), done: false });
    } else { curList = { id: uid(), title: t.slice(0, 120), items: [], shops: [] }; lists.push(curList); }
  }
  return lists.filter((l) => l.items.length).slice(0, 60);
}

const niceDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Core: structured doc → trip. */
export function buildTrip(doc: DocModel, now = new Date()): ImportResult {
  const warnings: string[] = [];
  const cur = { currency: "" };

  // title + todo section from the part before the table
  let title = "";
  const todoLines: Line[] = [];
  let inTodo = false;
  for (const ln of doc.before) {
    const t = ln.text.trim(); if (!t) continue;
    if (!title) { title = t.slice(0, 200); continue; }
    if (/^(to ?-?do|bookings?|checklist)\s*:?$/i.test(t)) { inTodo = true; continue; }
    if (inTodo && (ln.bullet || ln.depth > 0)) todoLines.push(ln);
    else if (inTodo && !ln.bullet) inTodo = false;
  }

  // days
  type Parsed = { date: string | null; city: string; hotel: string; entries: Entry[] };
  const parsed: Parsed[] = doc.rows.map((r) => {
    const left = parseLeft(r.left, now);
    return { ...left, entries: parseRight(r.right, cur, warnings) };
  }).filter((p) => p.date || p.city || p.entries.length);

  // continuation rows (no date/city, e.g. a table row split across pages) join the previous day
  const merged: Parsed[] = [];
  for (const p of parsed) {
    const prev = merged[merged.length - 1];
    if (prev && !p.date && !p.city) { prev.entries.push(...p.entries); continue; }
    merged.push(p);
  }

  const dated = merged.filter((p) => p.date);
  let startDate: string | null = null;
  let days: Day[];
  if (dated.length) {
    const sorted = [...new Set(dated.map((p) => p.date!))].sort();
    startDate = sorted[0];
    const span = Math.round((Date.parse(sorted[sorted.length - 1]) - Date.parse(startDate)) / 86_400_000) + 1;
    if (span > 120) { warnings.push("Dates span more than 120 days, so the days were kept in document order instead."); startDate = null; }
  }
  if (startDate) {
    const byIdx = new Map<number, Day>();
    let lastIdx = -1;
    for (const p of merged) {
      const idx = p.date ? Math.round((Date.parse(p.date) - Date.parse(startDate)) / 86_400_000) : lastIdx;
      if (idx < 0) continue;
      lastIdx = idx;
      const existing = byIdx.get(idx);
      if (existing) {
        // the same date twice = an alternative plan for that day
        const marker = newActivity("", `Alternative plan${p.city ? `: ${p.city}` : ""}`);
        existing.entries.push(marker, ...p.entries);
        if (!existing.hotel && p.hotel) existing.hotel = p.hotel;
        warnings.push(`${niceDate(p.date!)} appears twice. The second version was added below the first as an "Alternative plan".`);
      } else {
        const d = newDay(p.city, p.hotel); d.entries = p.entries; byIdx.set(idx, d);
      }
    }
    const max = Math.max(...byIdx.keys());
    days = Array.from({ length: max + 1 }, (_, i) => byIdx.get(i) ?? newDay());
  } else {
    days = merged.map((p) => { const d = newDay(p.city, p.hotel); d.entries = p.entries; return d; });
  }

  // a hotel for the night from "Check in X" lines when the left column had none
  for (const d of days) {
    if (d.hotel) continue;
    for (const e of d.entries) {
      const ci = e.kind === "activity" ? /^check(?:\s|-)?in\s+(?:at\s+|to\s+)?(.+)$/i.exec(e.title) : null;
      if (ci && !/^(to )?(the )?hotel$/i.test(ci[1].trim())) d.hotel = ci[1].trim().slice(0, 300);
    }
  }

  const extras: Extras = { currency: cur.currency, travellers: 1, todos: parseTodos(todoLines, cur, now, startDate), lists: parseLists(doc.after) };
  if (!days.length) warnings.push("No days found. Copy the whole Google Doc (Ctrl/⌘+A, then Ctrl/⌘+C) and paste again.");
  return { title: title || "Imported trip", startDate, days: days.slice(0, 120), extras, warnings };
}

/* ---------- plain text → DocModel (fallback when there is no HTML) ---------- */

export function textToModel(text: string): DocModel {
  const raw = text.replace(/\r/g, "").split("\n");
  const lines: Line[] = raw.map((l) => {
    const indent = (/^[\t ]*/.exec(l)?.[0] ?? "").replace(/\t/g, "    ").length;
    const s = l.trim();
    const bullet = /^[-•*–·◦▪●○]\s+/.test(s) || /^[-•*–·◦▪●○]$/.test(s);
    return { text: bullet ? s.replace(/^[-•*–·◦▪●○]\s*/, "") : s, depth: bullet ? Math.min(3, Math.floor(indent / 4)) : 0, bullet, links: (s.match(/https?:\/\/\S+/g) ?? []) };
  }).filter((l) => l.text || l.bullet);

  const model: DocModel = { before: [], rows: [], after: [] };
  let row: { left: Line[]; right: Line[] } | null = null;
  let expectLeft = 0;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln.bullet && parseDateLabel(ln.text)) {
      row = { left: [ln], right: [] }; model.rows.push(row); expectLeft = 1; continue;
    }
    if (!row) { model.before.push(ln); continue; }
    // the line right after the date is the route/city ("Osaka -> Shiga") unless it's a time or bullet
    if (expectLeft && !ln.bullet && !TIME_LINE.exec(ln.text)?.[2]?.match(/\d/)) { row.left.push(ln); expectLeft = 0; continue; }
    expectLeft = 0;
    row.right.push(ln);
  }

  // after the last day: an untimed heading followed by 4+ plain bullets starts the "lists" part (e.g. food per city)
  const lastRow = model.rows[model.rows.length - 1];
  if (lastRow) {
    const r = lastRow.right;
    for (let i = 0; i < r.length; i++) {
      if (r[i].bullet || TIME_LINE.test(r[i].text) && /^\d/.test(r[i].text)) continue;
      let n = 0; while (r[i + 1 + n]?.bullet && r[i + 1 + n].depth === 0) n++;
      const timedAfter = r.slice(i + 1).some((l) => !l.bullet && /^\d/.test(l.text) && TIME_LINE.test(l.text));
      if (n >= 4 && !timedAfter) { model.after = r.slice(i); lastRow.right = r.slice(0, i); break; }
    }
  }
  return model;
}

/* ---------- HTML (Google Docs clipboard) → DocModel ---------- */

/** Needs a DOM (browser). Google Docs puts bold/italic in inline styles and list levels in aria-level / margin-left. */
export function htmlToModel(doc: Document): DocModel {
  const model: DocModel = { before: [], rows: [], after: [] };
  const body = doc.body;
  const linksIn = (el: Element) => Array.from(el.querySelectorAll("a[href]")).map((a) => a.getAttribute("href") || "").filter(Boolean);

  const linesOf = (root: Element): Line[] => {
    const out: Line[] = [];
    const walk = (el: Element, listDepth: number) => {
      for (const child of Array.from(el.children)) {
        const tag = child.tagName.toLowerCase();
        if (tag === "ul" || tag === "ol") { walk(child, listDepth + 1); continue; }
        if (tag === "li") {
          const aria = Number(child.getAttribute("aria-level"));
          const depth = aria ? aria - 1 : Math.max(0, listDepth - 1);
          // text of this li without nested lists
          const clone = child.cloneNode(true) as Element;
          clone.querySelectorAll("ul,ol").forEach((n) => n.remove());
          const text = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
          out.push({ text, depth, bullet: true, links: linksIn(clone) });
          const nested = Array.from(child.children).filter((c) => /^(ul|ol)$/i.test(c.tagName));
          nested.forEach((n) => walk(n, listDepth + 1));
          continue;
        }
        if (tag === "table") continue; // handled separately
        if (/^(p|h[1-6]|div|span|b|i|em|strong)$/.test(tag) && child.querySelector("p,li,table,h1,h2,h3,div") && tag !== "p") { walk(child, listDepth); continue; }
        if (tag === "br") continue;
        const text = (child.textContent ?? "").replace(/\s+/g, " ").trim();
        if (text || tag === "p") {
          // split on <br> inside a paragraph
          const parts = (child as HTMLElement).innerHTML ? (child as HTMLElement).innerHTML.split(/<br\s*\/?>/i) : [text];
          if (parts.length > 1) {
            for (const part of parts) { const tmp = doc.createElement("div"); tmp.innerHTML = part; const tx = (tmp.textContent ?? "").replace(/\s+/g, " ").trim(); if (tx) out.push({ text: tx, depth: 0, bullet: false, links: linksIn(tmp) }); }
          } else if (text) out.push({ text, depth: 0, bullet: false, links: linksIn(child) });
        }
      }
    };
    walk(root, 0);
    return out;
  };

  // Top-level flow: walk body children in order; tables become rows.
  const tables = Array.from(body.querySelectorAll("table")).filter((t) => !t.parentElement?.closest("table"));
  if (!tables.length) return textToModel(body.innerText || body.textContent || "");

  let phase: "before" | "after" = "before";
  const visit = (el: Element) => {
    for (const child of Array.from(el.children)) {
      if (child.tagName.toLowerCase() === "table") {
        for (const tr of Array.from(child.querySelectorAll(":scope > tbody > tr, :scope > tr"))) {
          const tds = Array.from(tr.children).filter((c) => /^t[dh]$/i.test(c.tagName));
          if (tds.length < 2) continue;
          const left = linesOf(tds[0]), right = linesOf(tds[tds.length - 1]);
          if (!left.length && !right.length) continue;
          model.rows.push({ left, right });
        }
        phase = "after";
        continue;
      }
      if (child.querySelector("table")) { visit(child); continue; }
      const ls = linesOf({ children: [child] } as unknown as Element);
      model[phase].push(...ls);
    }
  };
  visit(body);
  return model;
}

