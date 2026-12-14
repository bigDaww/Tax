// Builds the static site from data/*.json into dist/.
// Usage: node src/build.mjs          (build)
//        node src/build.mjs --check  (validate data only, exit 1 on errors)
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "dist");
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));

const config = read("site.config.json");
const { topics, situations } = read("data/topics.json");
const { breaks } = read("data/breaks.json");
const { myths } = read("data/myths.json");

const CAPITAL_RATE = 0.26375; // 25 % Abgeltungsteuer + 5,5 % Soli darauf
const VALUE_TYPES = ["deduction", "exempt", "credit", "grant", "capital", "allowance", "none"];
const RATE_TYPES = ["deduction", "exempt"];

// ---------- validation ----------
function validate() {
  const errors = [];
  const warnings = [];
  const topicIds = new Set(topics.map((t) => t.id));
  const sitIds = new Set(situations.map((s) => s.id));
  const slugs = new Set();
  const required = ["slug", "name", "summary", "topic", "kind", "value", "for", "law", "law_url", "source", "where", "steps", "watch"];

  for (const b of breaks) {
    const id = b.slug || b.name || "(ohne slug)";
    for (const f of required) if (b[f] === undefined || b[f] === "") errors.push(`${id}: Feld "${f}" fehlt`);
    if (b.slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(b.slug)) errors.push(`${id}: slug nur a-z, 0-9 und -`);
    if (slugs.has(b.slug)) errors.push(`${id}: slug doppelt`);
    slugs.add(b.slug);
    if (b.topic && !topicIds.has(b.topic)) errors.push(`${id}: unbekanntes Thema "${b.topic}"`);
    for (const s of b.for || []) if (!sitIds.has(s)) errors.push(`${id}: unbekannte Situation "${s}"`);
    if (b.value) {
      if (!VALUE_TYPES.includes(b.value.type)) errors.push(`${id}: value.type "${b.value.type}" ungültig`);
      if (b.value.type !== "none" && !(Number(b.value.amount) > 0)) errors.push(`${id}: value.amount fehlt`);
    }
    if (b.deadline != null && (!/^\d{4}-\d{2}-\d{2}$/.test(b.deadline) || isNaN(Date.parse(b.deadline))))
      errors.push(`${id}: deadline muss JJJJ-MM-TT sein`);
    for (const f of ["law_url", "source"]) if (b[f] && !/^https:\/\//.test(b[f])) errors.push(`${id}: ${f} muss mit https:// beginnen`);
    for (const s of b.steps || []) if (!s.t || !s.d) errors.push(`${id}: Schritt ohne t oder d`);
  }
  for (const m of myths) if (!m.claim || !m.truth || !m.law_url) errors.push(`Irrtum "${m.claim}": Feld fehlt`);

  const placeholders = JSON.stringify(config).match(/\[[A-ZÄÖÜ \-]+\]/g);
  if (placeholders) warnings.push(`site.config.json enthält noch Platzhalter: ${[...new Set(placeholders)].join(", ")} (Impressum!)`);
  if (/example\.de/.test(config.url)) warnings.push("site.config.json: url ist noch example.de");
  return { errors, warnings };
}

const { errors, warnings } = validate();
for (const w of warnings) console.warn("Warnung:", w);
if (errors.length) {
  for (const e of errors) console.error("Fehler:", e);
  process.exit(1);
}
if (process.argv.includes("--check")) {
  console.log(`OK: ${breaks.length} Steuervorteile, ${myths.length} Irrtümer geprüft.`);
  process.exit(0);
}

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nf = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const eur = (n) => `${nf.format(Math.round(n))} €`;
const pct = (r) => `${String(Math.round(r * 1000) / 10).replace(".", ",")} %`;
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const dateLong = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d}. ${MONTHS[m - 1]} ${y}`;
};
const dateShort = (iso) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${d}. ${MONTHS[m - 1]}`;
};
const today = config.updated; // build reference date; the browser recomputes countdowns live
const daysUntil = (iso) => Math.round((Date.parse(iso) - Date.parse(today)) / 86400000);
const topicLabel = Object.fromEntries(topics.map((t) => [t.id, t.label]));
const sitLabel = Object.fromEntries(situations.map((s) => [s.id, s.label]));
const base = config.url.replace(/\/$/, "");
const rate = config.default_rate;

function countdown(iso) {
  const n = daysUntil(iso);
  if (n < 0) return "Frist vorbei";
  if (n === 0) return "heute";
  if (n === 1) return "morgen";
  return `in ${n} Tagen`;
}

// Value shown on cards and pages. Rate-dependent figures carry data attributes so app.js can recompute them.
function valueHtml(v, { long = false } = {}) {
  const on = v.on ? ` ${esc(v.on)}` : "";
  switch (v.type) {
    case "deduction":
    case "exempt":
      return `<span class="amt" data-amount="${v.amount}">${eur(v.amount * rate)}</span>${
        long ? `<span class="per">im Jahr${on}, bei <span class="rate-label">${pct(rate)}</span> Steuersatz</span>` : `<span class="per">im Jahr</span>`
      }`;
    case "credit":
      return `<span class="amt">${eur(v.amount)}</span><span class="per">${long ? `direkt von der Steuer${on}` : "von der Steuer"}</span>`;
    case "grant":
      return `<span class="amt">${eur(v.amount)}</span><span class="per">${long ? `Zuschuss${on}` : "Zuschuss"}</span>`;
    case "capital":
      return `<span class="amt">${eur(v.amount * CAPITAL_RATE)}</span><span class="per">${
        long ? `Abgeltungsteuer und Soli${on}` : "im Jahr"
      }</span>`;
    case "allowance":
      return `<span class="amt">${eur(v.amount)}</span><span class="per">${long ? `Freibetrag${on}` : "Freibetrag"}</span>`;
    default:
      return `<span class="amt amt-none">je nach Fall</span>`;
  }
}

function worthSentence(v) {
  switch (v.type) {
    case "deduction":
    case "exempt":
      return `Bis zu ${eur(v.amount * rate)} im Jahr ${v.on}, bei ${pct(rate)} Grenzsteuersatz, ohne Soli und Kirchensteuer.`;
    case "credit":
      return `Bis zu ${eur(v.amount)} im Jahr direkt von der Steuer, ${v.on}.`;
    case "grant":
      return `${eur(v.amount)}: ${v.on}.`;
    case "capital":
      return `Bis zu ${eur(v.amount * CAPITAL_RATE)} im Jahr an Abgeltungsteuer und Soli, ${v.on}.`;
    case "allowance":
      return `Freibetrag ${eur(v.amount)}, ${v.on}.`;
    default:
      return "Was es bringt, hängt vom Einzelfall ab.";
  }
}

const logo = `<svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#1F4D3A"/><path d="M9 17l5 5 9-12" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function layout({ title, description, path, body, extraHead = "" }) {
  const url = `${base}${path}`;
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/style.css">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(config.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:locale" content="de_DE">
<meta name="theme-color" content="#F6F3EC">
${extraHead}
</head>
<body>
<a class="skip" href="#inhalt">Zum Inhalt springen</a>
<header class="w bar">
  <a class="logo" href="/">${logo}<span>${esc(config.name)}</span></a>
  <nav class="links" aria-label="Hauptmenü">
    <a href="/#liste">Alle Steuervorteile</a>
    <a href="/checkliste/">Checkliste zum Jahresende</a>
    <a href="/irrtuemer/">Irrtümer</a>
  </nav>
</header>
<main id="inhalt">
${body}
</main>
<footer class="w foot">
  <p><strong>Information, keine Steuerberatung.</strong> Die Angaben sind allgemein und ersetzen keine Beratung durch Steuerberater, Lohnsteuerhilfeverein oder Finanzamt. Stand: ${dateLong(config.updated)}.</p>
  <p class="foot-links"><a href="/impressum/">Impressum</a> <a href="/datenschutz/">Datenschutz</a> <a href="/steuervorteile.json">Daten (JSON)</a></p>
</footer>
<script src="/assets/app.js" defer></script>
</body>
</html>
`;
}

function rateSelect(id) {
  const opts = config.rates
    .map((r) => `<option value="${r}"${r === rate ? " selected" : ""}>${pct(r)}</option>`)
    .join("");
  return `<label class="ratepick" for="${id}"><span>Ihr Steuersatz</span><select id="${id}" data-rate-select>${opts}</select></label>`;
}

function newsletterBox() {
  const form = config.newsletter_action
    ? `<form class="nl-form" method="post" action="${esc(config.newsletter_action)}">
        <label for="nl-email">E-Mail-Adresse</label>
        <div class="nl-row"><input id="nl-email" name="email" type="email" required autocomplete="email" placeholder="name@beispiel.de"><button type="submit">Eintragen</button></div>
        <p class="small">Sie bekommen zuerst eine E-Mail zur Bestätigung. Abmelden geht mit einem Klick. <a href="/datenschutz/">Datenschutz</a></p>
      </form>`
    : `<p class="small">Die Anmeldung startet in Kürze. Schreiben Sie bis dahin an <a href="mailto:${esc(config.contact_email)}?subject=Fristen-Erinnerung">${esc(config.contact_email)}</a>.</p>`;
  return `<section class="plate nl" aria-labelledby="nl-h">
    <h2 id="nl-h">Fristen per E-Mail</h2>
    <p>Einmal im Monat: welche Fristen anstehen und was sich bei Rente, Pflege und Erbe geändert hat. Kostenlos.</p>
    ${form}
  </section>`;
}

// ---------- pages ----------
function card(b) {
  const search = [b.name, b.summary, b.law, b.kind, topicLabel[b.topic]].join(" ").toLowerCase();
  const dl = b.deadline
    ? `<span class="dl${daysUntil(b.deadline) < 0 ? " past" : ""}" data-deadline="${b.deadline}">Frist ${dateShort(b.deadline)} · <span class="cd">${countdown(b.deadline)}</span></span>`
    : "";
  return `<li class="card" data-for="${esc(b.for.join(" "))}" data-search="${esc(search)}">
    <a href="/${b.slug}/">
      <span class="kind">${esc(b.kind)}</span>
      <span class="ttl">${esc(b.name)}</span>
      <span class="sum">${esc(b.summary)}</span>
      <span class="meta"><span class="val">${valueHtml(b.value)}</span>${dl}<span class="law">${esc(b.law)}</span></span>
    </a>
  </li>`;
}

function deadlineRail() {
  const groups = new Map();
  for (const b of breaks.filter((b) => b.deadline && daysUntil(b.deadline) >= 0).sort((a, b) => a.deadline.localeCompare(b.deadline))) {
    if (!groups.has(b.deadline)) groups.set(b.deadline, []);
    groups.get(b.deadline).push(b);
  }
  if (!groups.size) return "";
  const items = [...groups]
    .map(
      ([d, list]) => `<li data-deadline="${d}">
      <b>${dateShort(d)}</b>
      <span class="cd">${countdown(d)}</span>
      ${
        list.length === 1
          ? `<em><a href="/${list[0].slug}/">${esc(list[0].name)}</a></em>`
          : `<em>${list.length} Fristen</em><ul>${list.map((b) => `<li><a href="/${b.slug}/">${esc(b.name)}</a></li>`).join("")}</ul>`
      }
    </li>`
    )
    .join("");
  return `<section class="plate rail" aria-labelledby="rail-h">
    <h2 id="rail-h">Die nächsten Fristen</h2>
    <ol>${items}</ol>
    <p class="small"><a href="/checkliste/">Alle Fristen als Checkliste zum Ausdrucken</a></p>
  </section>`;
}

function home() {
  const open = breaks.filter((b) => b.deadline && daysUntil(b.deadline) >= 0).length;
  const chips = [`<button type="button" class="chip" aria-pressed="true" data-sit="">Alle</button>`]
    .concat(situations.map((s) => `<button type="button" class="chip" aria-pressed="false" data-sit="${s.id}">${esc(s.label)}</button>`))
    .join("");
  const sections = topics
    .map((t) => {
      const list = breaks.filter((b) => b.topic === t.id);
      if (!list.length) return "";
      return `<section class="topic" data-topic="${t.id}" aria-labelledby="t-${t.id}">
        <h2 id="t-${t.id}">${esc(t.label)} <span class="count">${list.length}</span></h2>
        <ul class="cards">${list.map(card).join("")}</ul>
      </section>`;
    })
    .join("");

  const lede = `${breaks.length} Wege, wie Menschen zwischen 40 und 70 in Deutschland weniger Steuern zahlen: bei Rente, Pflege, Gesundheit, Haus und Erbe. Jeder mit Betrag, Frist und Gesetz.${
    open ? ` ${open} Fristen laufen in den nächsten Wochen ab.` : ""
  }`;

  const body = `<div class="w hero">
    <h1>Jeder Steuervorteil ab 40</h1>
    <p class="lede">${esc(lede)}</p>
  </div>
  <div class="w">${deadlineRail()}</div>
  <div class="fx" id="liste">
    <div class="w">
      <div class="row">
        <label class="q"><span class="sr">Suchen</span><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7" stroke="currentColor" stroke-width="2.4" fill="none"/><path d="M16 16l5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg><input type="search" placeholder="Suchen, z. B. Pflege, Rente, Handwerker" data-search-input></label>
        ${rateSelect("rate-home")}
      </div>
      <div class="chips" role="group" aria-label="Nach Lebenslage filtern">${chips}</div>
    </div>
  </div>
  <div class="w list">
    <p class="result" aria-live="polite" data-result>${breaks.length} Steuervorteile</p>
    ${sections}
    <p class="empty" hidden data-empty>Nichts gefunden. Versuchen Sie ein anderes Wort oder „Alle“.</p>
    <p class="small note">Beträge: was der Vorteil höchstens im Jahr bringt. Bei Abzügen vom Einkommen hängt das vom Steuersatz ab, ohne Solidaritätszuschlag und Kirchensteuer. Beträge „von der Steuer“ gehen direkt von der Steuerschuld ab, unabhängig vom Steuersatz.</p>
    ${newsletterBox()}
  </div>`;

  return layout({
    title: `Jeder Steuervorteil ab 40 (${config.year}): alle ${breaks.length}, mit Betrag und Frist`,
    description: `${breaks.length} Steuervorteile für Menschen zwischen 40 und 70: Rente, Pflege, Gesundheit, Haus, Erben. Mit Betrag, Frist und Gesetz, Stand ${config.year}.`,
    path: "/",
    body,
  });
}

function breakPage(b) {
  const related = breaks.filter((x) => x.topic === b.topic && x.slug !== b.slug).slice(0, 4);
  const dl = b.deadline
    ? `<div class="fact"><span>Frist</span><b>${dateLong(b.deadline)}</b><em data-deadline="${b.deadline}" class="cd">${countdown(b.deadline)}</em></div>`
    : `<div class="fact"><span>Frist</span><b>keine feste</b></div>`;
  const body = `<article class="w page">
    <nav class="crumbs" aria-label="Pfad"><a href="/">Start</a> › <a href="/#t-${b.topic}">${esc(topicLabel[b.topic])}</a></nav>
    <p class="kind">${esc(b.kind)}</p>
    <h1 class="h1-page">${esc(b.name)}</h1>
    <p class="lede">${esc(b.summary)}</p>

    <div class="plate facts">
      <div class="fact big"><span>Bringt höchstens</span><b class="val">${valueHtml(b.value, { long: true })}</b></div>
      ${dl}
      <div class="fact"><span>Gesetz</span><b><a href="${esc(b.law_url)}" rel="noopener">${esc(b.law)}</a></b></div>
      <div class="fact"><span>Für wen</span><b>${b.for.map((s) => esc(sitLabel[s])).join(", ")}</b></div>
    </div>
    ${RATE_TYPES.includes(b.value.type) ? `<div class="row ratebar">${rateSelect("rate-page")}<span class="small">Ohne Soli und Kirchensteuer.</span></div>` : ""}

    <h2>So geht's</h2>
    <ol class="steps">${b.steps.map((s) => `<li><b>${esc(s.t)}</b><p>${esc(s.d)}</p></li>`).join("")}</ol>

    <h2>Wo eintragen</h2>
    <p>${esc(b.where)}</p>

    <h2>Worauf achten</h2>
    <ul class="watch">${b.watch.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>

    ${b.in_2027 ? `<div class="plate next"><h2>Ab 2027</h2><p>${esc(b.in_2027)}</p></div>` : ""}

    <p class="src">Quelle: <a href="${esc(b.source)}" rel="noopener">${esc(b.source_label || b.source)}</a> · Gesetz: <a href="${esc(b.law_url)}" rel="noopener">${esc(b.law)}</a></p>
    <p class="actions"><button type="button" class="btn" data-print>Seite drucken</button></p>

    ${related.length ? `<h2>Auch zum Thema ${esc(topicLabel[b.topic])}</h2><ul class="cards">${related.map(card).join("")}</ul>` : ""}
  </article>`;
  return layout({
    title: `${b.name} (${config.year})`,
    description: `${b.summary} ${worthSentence(b.value)}`.slice(0, 300),
    path: `/${b.slug}/`,
    body,
  });
}

function checklist() {
  const withDl = breaks.filter((b) => b.deadline).sort((a, b) => a.deadline.localeCompare(b.deadline));
  const rows = withDl
    .map(
      (b) => `<li class="check${daysUntil(b.deadline) < 0 ? " past" : ""}">
      <span class="box" aria-hidden="true"></span>
      <div><b>${dateShort(b.deadline)}: ${esc(b.name)}</b><p>${esc(b.summary)}</p><p class="small">${esc(b.law)} · ${esc(worthSentence(b.value))} · <a href="/${b.slug}/">Details</a></p></div>
    </li>`
    )
    .join("");
  const body = `<article class="w page">
    <h1 class="h1-page">Checkliste zum Jahresende ${config.year}</h1>
    <p class="lede">Alles, was bis Ende ${config.year} erledigt sein muss, nach Datum sortiert. Zum Abhaken ausdrucken.</p>
    <p class="actions noprint"><button type="button" class="btn" data-print>Checkliste drucken</button></p>
    <ul class="checklist">${rows}</ul>
    <p class="small">Stand ${dateLong(config.updated)}. Information, keine Steuerberatung. ${esc(config.name)}, ${esc(base.replace(/^https?:\/\//, ""))}</p>
  </article>`;
  return layout({
    title: `Checkliste zum Jahresende ${config.year}: alle Steuerfristen`,
    description: `Alle Steuerfristen bis 31. Dezember ${config.year} für Menschen ab 40, zum Ausdrucken und Abhaken.`,
    path: "/checkliste/",
    body,
  });
}

function mythsPage() {
  const body = `<article class="w page">
    <h1 class="h1-page">Steuer-Irrtümer ab 40</h1>
    <p class="lede">Was oft erzählt wird und was das Gesetz tatsächlich sagt.</p>
    <ul class="myths">${myths
      .map((m) => `<li class="plate"><p class="claim">„${esc(m.claim)}“</p><p>${esc(m.truth)}</p><p class="small"><a href="${esc(m.law_url)}" rel="noopener">${esc(m.law)}</a></p></li>`)
      .join("")}</ul>
  </article>`;
  return layout({
    title: `${myths.length} Steuer-Irrtümer ab 40, und was wirklich gilt`,
    description: "Rente, Erbe, Pflege, Haushaltshilfe: verbreitete Steuer-Irrtümer und was das Gesetz sagt.",
    path: "/irrtuemer/",
    body,
  });
}

function impressum() {
  const o = config.operator;
  const body = `<article class="w page prose">
    <h1 class="h1-page">Impressum</h1>
    <h2>Angaben gemäß § 5 DDG</h2>
    <p>${esc(o.name)}<br>${esc(o.street)}<br>${esc(o.city)}</p>
    <h2>Kontakt</h2>
    <p>Telefon: ${esc(o.phone)}<br>E-Mail: ${esc(config.contact_email)}</p>
    ${o.vat_id ? `<h2>Umsatzsteuer-ID</h2><p>${esc(o.vat_id)}</p>` : ""}
    <h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
    <p>${esc(o.name)}, Anschrift wie oben.</p>
    <h2>Keine Steuerberatung</h2>
    <p>Diese Website bietet allgemeine Informationen zum Steuerrecht. Sie ist keine Hilfeleistung in Steuersachen im Sinne des Steuerberatungsgesetzes und ersetzt keine Beratung im Einzelfall.</p>
    <h2>Haftung für Links</h2>
    <p>Für Inhalte verlinkter Seiten sind deren Betreiber verantwortlich. Bei Bekanntwerden von Rechtsverletzungen entfernen wir solche Links umgehend.</p>
  </article>`;
  return layout({ title: `Impressum | ${config.name}`, description: "Impressum", path: "/impressum/", body, extraHead: '<meta name="robots" content="noindex">' });
}

function datenschutz() {
  const o = config.operator;
  const body = `<article class="w page prose">
    <h1 class="h1-page">Datenschutz</h1>
    <h2>Verantwortlicher</h2>
    <p>${esc(o.name)}, ${esc(o.street)}, ${esc(o.city)}, ${esc(config.contact_email)}</p>
    <h2>Keine Cookies, kein Tracking</h2>
    <p>Diese Website setzt keine Cookies, lädt keine Schriften oder Skripte von fremden Servern und nutzt keine Analysewerkzeuge. Ihr gewählter Steuersatz wird nur in Ihrem Browser gespeichert (localStorage) und nicht übertragen.</p>
    <h2>Hosting und Server-Logs</h2>
    <p>Die Website wird gehostet bei ${esc(config.hosting)}. Beim Aufruf verarbeitet der Hoster technisch notwendige Daten wie IP-Adresse, Zeitpunkt und aufgerufene Seite, um die Seite auszuliefern und vor Missbrauch zu schützen (Art. 6 Abs. 1 lit. f DSGVO).</p>
    <h2>Newsletter</h2>
    <p>Wenn Sie den Newsletter abonnieren, verarbeiten wir Ihre E-Mail-Adresse, um Ihnen den Newsletter zu senden (Art. 6 Abs. 1 lit. a DSGVO). Die Anmeldung erfolgt im Double-Opt-in-Verfahren. Sie können sich jederzeit über den Link in jeder E-Mail abmelden.</p>
    <h2>Ihre Rechte</h2>
    <p>Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch sowie das Recht, sich bei einer Datenschutzaufsichtsbehörde zu beschweren.</p>
  </article>`;
  return layout({ title: `Datenschutz | ${config.name}`, description: "Datenschutzerklärung", path: "/datenschutz/", body, extraHead: '<meta name="robots" content="noindex">' });
}

function notFound() {
  const body = `<div class="w page"><h1 class="h1-page">Seite nicht gefunden</h1><p class="lede">Diese Seite gibt es nicht (mehr). <a href="/">Zur Übersicht aller Steuervorteile</a></p></div>`;
  return layout({ title: `Nicht gefunden | ${config.name}`, description: "Seite nicht gefunden", path: "/404.html", body, extraHead: '<meta name="robots" content="noindex">' });
}

function exportJson() {
  return JSON.stringify(
    {
      name: `${config.name}: Steuervorteile ab 40, ${config.year}`,
      url: base,
      updated: config.updated,
      note: "Information, keine Steuerberatung. up_to: höchstens im Jahr; bei Abzügen beim Steuersatz rate, ohne Soli und Kirchensteuer.",
      rate,
      breaks: breaks.map((b) => {
        const v = b.value;
        const up_to =
          v.type === "none" || v.type === "allowance"
            ? null
            : Math.round(RATE_TYPES.includes(v.type) ? v.amount * rate : v.type === "capital" ? v.amount * CAPITAL_RATE : v.amount);
        return {
          slug: b.slug,
          url: `${base}/${b.slug}/`,
          name: b.name,
          summary: b.summary,
          topic: topicLabel[b.topic],
          kind: b.kind,
          value_type: v.type,
          amount: v.amount ?? null,
          up_to,
          worth: worthSentence(v),
          deadline: b.deadline,
          for: b.for.map((s) => sitLabel[s]),
          law: b.law,
          law_url: b.law_url,
          source: b.source,
          where: b.where,
          steps: b.steps,
          watch: b.watch,
          in_2027: b.in_2027 ?? null,
        };
      }),
    },
    null,
    1
  );
}

// ---------- write ----------
function write(path, content) {
  const file = join(OUT, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
cpSync(join(ROOT, "public"), OUT, { recursive: true });
write("index.html", home());
for (const b of breaks) write(`${b.slug}/index.html`, breakPage(b));
write("checkliste/index.html", checklist());
write("irrtuemer/index.html", mythsPage());
write("impressum/index.html", impressum());
write("datenschutz/index.html", datenschutz());
write("404.html", notFound());
write("steuervorteile.json", exportJson());
const paths = ["/", "/checkliste/", "/irrtuemer/", ...breaks.map((b) => `/${b.slug}/`)];
write(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((p) => `  <url><loc>${esc(base + p)}</loc><lastmod>${config.updated}</lastmod></url>`)
    .join("\n")}\n</urlset>\n`
);
write("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);

console.log(`Fertig: ${breaks.length} Steuervorteile, ${paths.length + 4} Seiten in dist/`);
