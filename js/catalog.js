// Auftragsarten, Icons und Detail-Formulare
const s = (d) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const ICONS = {
  kaffee: s(`<path d="M9 20h24v9a10 10 0 0 1-10 10h-4A10 10 0 0 1 9 29z"/><path d="M33 23h3a5 5 0 0 1 0 10h-4"/><path class="steam" d="M16 14c0-3 3-3 3-6M22 14c0-3 3-3 3-6M28 14c0-3 3-3 3-6"/>`),
  tee: s(`<path d="M8 20h26v8a11 11 0 0 1-11 11h-4A11 11 0 0 1 8 28z"/><path d="M34 23h2a5 5 0 0 1 0 10h-3"/><path d="M21 20V9l8 0"/><rect x="26" y="9" width="7" height="8" rx="1.5"/><path class="steam" d="M14 14c0-2.5 2.5-2.5 2.5-5"/>`),
  wasser: s(`<path d="M12 8h24l-3 31a3 3 0 0 1-3 2.7H18a3 3 0 0 1-3-2.7z"/><path d="M13.5 20c4 2.5 7 -2.5 10.5 0s7 2.5 10.5 0"/><circle cx="21" cy="29" r="1.6"/><circle cx="27" cy="34" r="1.2"/>`),
  snack: s(`<circle cx="24" cy="24" r="16"/><circle cx="18" cy="19" r="2"/><circle cx="28" cy="17" r="1.6"/><circle cx="30" cy="27" r="2"/><circle cx="20" cy="30" r="1.6"/><path d="M36 12c2 1 3 3 3 5" opacity=".6"/>`),
  aufraeumen: s(`<path d="M30 6 21 26"/><path d="M14 26h16l4 16H10z"/><path d="M18 33v9M24 33v9M30 33v9"/><path class="spark" d="M39 10v6M36 13h6M8 12v4M6 14h4"/>`),
  muell: s(`<path d="M10 14h28"/><path d="M19 14V9h10v5"/><path d="M13 14l2 25a3 3 0 0 0 3 2.8h12a3 3 0 0 0 3-2.8l2-25"/><path d="M20 21v14M28 21v14"/>`),
  einkaufen: s(`<path d="M5 8h6l5 22h21l4-15H13"/><circle cx="19" cy="38" r="3"/><circle cx="34" cy="38" r="3"/><path d="M22 20h12" opacity=".6"/>`),
  lernen: s(`<path d="M6 12c6-3 12-3 18 1 6-4 12-4 18-1v26c-6-3-12-3-18 1-6-4-12-4-18-1z"/><path d="M24 13v26"/><path d="M11 19h7M11 25h7M30 19h7M30 25h7" opacity=".6"/>`),
  hund: s(`<path d="M12 18c0-6 4-10 12-10s12 4 12 10v8c0 8-5 14-12 14s-12-6-12-14z"/><path d="M12 18 6 14l2 12 5-2M36 18l6-4-2 12-5-2"/><circle cx="19" cy="22" r="1.6"/><circle cx="29" cy="22" r="1.6"/><path d="M21 30c2 2 4 2 6 0M24 27v3"/>`),
  sonstiges: s(`<path d="M24 6l3.5 9.5L37 19l-9.5 3.5L24 32l-3.5-9.5L11 19l9.5-3.5z"/><path d="M37 30l1.6 4.4L43 36l-4.4 1.6L37 42l-1.6-4.4L31 36l4.4-1.6z"/><path d="M10 31l1 2.8 2.8 1-2.8 1L10 39l-1-2.8L6 35l3-1z"/>`),
};

export const UI = {
  box: s(`<path d="M24 5 41 14v20L24 43 7 34V14z"/><path d="M7 14l17 9 17-9M24 23v20"/><path d="M15.5 9.5 32 18.6v6"/>`),
  history: s(`<path d="M7 24a17 17 0 1 0 5-12"/><path d="M6 6v7h7"/><path d="M24 15v10l6 4"/>`),
  stats: s(`<path d="M8 40V22M18 40V12M28 40V26M38 40V8"/><path d="M5 40h38"/>`),
  settings: s(`<circle cx="24" cy="24" r="6"/><path d="M24 4v6M24 38v6M4 24h6M38 24h6M9.9 9.9l4.2 4.2M33.9 33.9l4.2 4.2M9.9 38.1l4.2-4.2M33.9 14.1l4.2-4.2"/>`),
  plus: s(`<path d="M24 8v32M8 24h32"/>`),
  bell: s(`<path d="M12 33V21a12 12 0 0 1 24 0v12l4 4H8z"/><path d="M20 41a4 4 0 0 0 8 0"/>`),
  share: s(`<path d="M24 6v24"/><path d="M16 14l8-8 8 8"/><path d="M14 22h-4v20h28V22h-4"/>`),
  addSquare: s(`<rect x="7" y="7" width="34" height="34" rx="8"/><path d="M24 16v16M16 24h16"/>`),
  check: s(`<path d="M10 25l9 9 19-20"/>`),
  scooter: s(`<circle cx="12" cy="36" r="5"/><circle cx="37" cy="36" r="5"/><path d="M17 36h14l4-14h-8"/><path d="M33 14h5l-3 8"/><path d="M5 26h16l3 10"/>`),
  clock: s(`<circle cx="24" cy="24" r="17"/><path d="M24 14v10l7 5"/>`),
  star: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z"/></svg>`,
  sound: s(`<path d="M8 19h7l10-8v26l-10-8H8z"/><path d="M32 17a10 10 0 0 1 0 14M36 12a17 17 0 0 1 0 24"/>`),
  user: s(`<circle cx="24" cy="16" r="8"/><path d="M8 42a16 16 0 0 1 32 0"/>`),
  lock: s(`<rect x="10" y="21" width="28" height="20" rx="4"/><path d="M16 21v-6a8 8 0 0 1 16 0v6"/>`),
  download: s(`<path d="M24 6v24M15 21l9 9 9-9M8 40h32"/>`),
  x: s(`<path d="M12 12l24 24M36 12 12 36"/>`),
  wifi: s(`<path d="M6 18a26 26 0 0 1 36 0M12 25a17 17 0 0 1 24 0M18 32a8 8 0 0 1 12 0"/><circle cx="24" cy="38" r="1.5"/>`),
  chat: s(`<path d="M8 10h32a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H22l-9 7v-7H8a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3z"/><path d="M14 20h20M14 26h12" opacity=".6"/>`),
  coin: s(`<ellipse cx="24" cy="14" rx="15" ry="6"/><path d="M9 14v8c0 3.3 6.7 6 15 6s15-2.7 15-6v-8"/><path d="M9 22v8c0 3.3 6.7 6 15 6s15-2.7 15-6v-8"/><path d="M9 30v6c0 3.3 6.7 6 15 6s15-2.7 15-6v-6"/>`),
  link: s(`<path d="M20 28a8 8 0 0 0 11.3 0l6-6a8 8 0 0 0-11.3-11.3l-2 2"/><path d="M28 20a8 8 0 0 0-11.3 0l-6 6a8 8 0 0 0 11.3 11.3l2-2"/>`),
  qr: s(`<rect x="7" y="7" width="13" height="13" rx="2"/><rect x="28" y="7" width="13" height="13" rx="2"/><rect x="7" y="28" width="13" height="13" rx="2"/><path d="M28 28h5v5h-5zM36 36h5v5h-5zM36 28h5M28 41h3"/>`),
  dev_iphone: s(`<rect x="14" y="5" width="20" height="38" rx="5"/><path d="M21 9h6"/><circle cx="24" cy="38" r="1.3"/>`),
  dev_ipad: s(`<rect x="9" y="6" width="30" height="36" rx="4"/><circle cx="24" cy="38" r="1.3"/>`),
  dev_android: s(`<rect x="14" y="5" width="20" height="38" rx="4"/><path d="M20 39h8"/>`),
  dev_mac: s(`<rect x="9" y="10" width="30" height="20" rx="2.5"/><path d="M4 36h40l-3 4H7z"/>`),
  dev_windows: s(`<rect x="6" y="8" width="36" height="24" rx="2.5"/><path d="M18 40h12M24 32v8"/><path d="M12 27h24" opacity=".5"/>`),
  dev_pc: s(`<rect x="6" y="8" width="36" height="24" rx="2.5"/><path d="M18 40h12M24 32v8"/>`),
  trophy: s(`<path d="M15 7h18v10a9 9 0 0 1-18 0z"/><path d="M15 10H8a6 6 0 0 0 7 8M33 10h7a6 6 0 0 1-7 8"/><path d="M24 26v8M16 41h16M19 34h10l1 7H18z"/>`),
};

export const CATEGORIES = [
  {
    id: "kaffee", title: "Kaffee", emoji: "☕", hint: "Frisch gebrüht",
    fields: [
      { key: "staerke", type: "slider", label: "Stärke", min: 1, max: 5, def: 3, labels: ["Mild", "Leicht", "Normal", "Kräftig", "Rakete 🚀"] },
      { key: "milch", type: "choice", label: "Milch", options: ["Ohne", "Etwas", "Viel", "Hafermilch"], def: "Etwas" },
      { key: "zucker", type: "stepper", label: "Zucker", min: 0, max: 4, def: 0, unit: "Stück" },
      { key: "groesse", type: "choice", label: "Tassengröße", options: ["Espresso", "Klein", "Normal", "Groß", "XXL-Pott"], def: "Normal" },
    ],
  },
  {
    id: "tee", title: "Tee", emoji: "🍵", hint: "Ziehen lassen",
    fields: [
      { key: "sorte", type: "choice", label: "Sorte", options: ["Schwarz", "Grün", "Früchte", "Pfefferminz", "Kamille", "Kräuter"], def: "Schwarz" },
      { key: "suesse", type: "choice", label: "Süßen", options: ["Nichts", "Zucker", "Honig"], def: "Nichts" },
      { key: "zitrone", type: "toggle", label: "Mit Zitrone", def: false },
      { key: "groesse", type: "choice", label: "Tassengröße", options: ["Klein", "Normal", "Groß"], def: "Normal" },
    ],
  },
  {
    id: "wasser", title: "Wasser", emoji: "💧", hint: "Hydration first",
    fields: [
      { key: "art", type: "choice", label: "Art", options: ["Still", "Medium", "Sprudel", "Leitung"], def: "Sprudel" },
      { key: "menge", type: "choice", label: "Menge", options: ["Glas", "Flasche", "Karaffe"], def: "Glas" },
      { key: "eis", type: "toggle", label: "Eiswürfel", def: false },
      { key: "zitrone", type: "toggle", label: "Scheibe Zitrone", def: false },
    ],
  },
  {
    id: "snack", title: "Snack", emoji: "🍪", hint: "Kleiner Hunger",
    fields: [
      { key: "art", type: "choice", label: "Was darf's sein?", options: ["Obst", "Süßes", "Salziges", "Brot", "Überrasch mich"], def: "Überrasch mich" },
      { key: "menge", type: "choice", label: "Portion", options: ["Klein", "Mittel", "Groß"], def: "Mittel" },
    ],
  },
  {
    id: "aufraeumen", title: "Zimmer aufräumen", emoji: "🧹", hint: "Ordnung muss sein",
    fields: [
      { key: "raum", type: "choice", label: "Raum", options: ["Mein Zimmer", "Wohnzimmer", "Küche", "Bad", "Flur"], def: "Mein Zimmer" },
      { key: "gruendlich", type: "slider", label: "Gründlichkeit", min: 1, max: 5, def: 3, labels: ["Grob", "Ordentlich", "Gründlich", "Sehr gründlich", "Blitzblank ✨"] },
      { key: "saugen", type: "toggle", label: "Staubsaugen", def: false },
    ],
  },
  {
    id: "muell", title: "Müll rausbringen", emoji: "🗑️", hint: "Ab zur Tonne",
    fields: [
      { key: "tonnen", type: "multi", label: "Welche Tonnen?", options: ["Restmüll", "Bio", "Papier", "Gelber Sack", "Glas"], def: ["Restmüll"] },
      { key: "tuete", type: "toggle", label: "Neue Tüte einlegen", def: true },
    ],
  },
  {
    id: "einkaufen", title: "Einkaufen", emoji: "🛒", hint: "Kurz los",
    fields: [
      { key: "liste", type: "textarea", label: "Einkaufsliste", placeholder: "Milch\nBrot\nEier", def: "" },
      { key: "laden", type: "choice", label: "Laden", options: ["Egal", "Supermarkt", "Bäcker", "Drogerie", "Kiosk"], def: "Egal" },
      { key: "budget", type: "number", label: "Budget (€)", placeholder: "z. B. 20", def: "" },
    ],
  },
  {
    id: "lernen", title: "Lernen", emoji: "📚", hint: "Schule & Hausaufgaben",
    fields: [
      { key: "fach", type: "choice", label: "Fach", options: ["Mathe", "Deutsch", "Englisch", "Französisch", "Bio", "Hausaufgaben", "Anderes"], def: "Mathe" },
      { key: "thema", type: "text", label: "Thema (optional)", placeholder: "z. B. Bruchrechnen S. 42", def: "" },
    ],
  },
  {
    id: "hund", title: "Hund", emoji: "🐕", hint: "Wuff!",
    fields: [
      { key: "aufgabe", type: "choice", label: "Was ist zu tun?", options: ["Gassi gehen", "Füttern", "Wasser auffüllen", "Bürsten", "Spielen"], def: "Gassi gehen" },
      { key: "runde", type: "choice", label: "Runde", options: ["Kurz", "Mittel", "Lang"], def: "Mittel" },
    ],
  },
  {
    id: "sonstiges", title: "Sonstiges", emoji: "✨", hint: "Eigener Wunsch",
    fields: [
      { key: "titel", type: "text", label: "Was soll geliefert werden?", placeholder: "z. B. Ladekabel holen", def: "", required: true },
      { key: "__primary", type: "choice", label: "Wichtigste Einstellung beim nächsten Bestellen", options: ["Zeitlimit", "Priorität", "Notiz"], def: "Zeitlimit" },
    ],
  },
];

export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export function defaults(cat) {
  const d = {};
  for (const f of cat.fields) d[f.key] = Array.isArray(f.def) ? [...f.def] : f.def;
  return d;
}

export function titleFor(catId, details) {
  if (details?.__title) return String(details.__title).slice(0, 60); // Eintrag der Café-Karte behaelt seinen Namen
  if (catId === "sonstiges" && details.titel?.trim()) return details.titel.trim().slice(0, 60);
  if (catId === "lernen") return `${details.fach === "Hausaufgaben" ? "Hausaufgaben" : `${details.fach || ""} lernen`}`.trim();
  if (catId === "hund") return details.aufgabe || "Hund";
  return CAT[catId]?.title || "Auftrag";
}

/** Kurzbeschreibung fuer Karten & Push, z. B. "Stärke 4, mit Milch, 1 Zucker" */
export function summarize(catId, d) {
  const p = [];
  switch (catId) {
    case "kaffee":
      p.push(`Stärke ${d.staerke}`);
      p.push({ Ohne: "schwarz", Etwas: "mit Milch", Viel: "mit viel Milch", Hafermilch: "mit Hafermilch" }[d.milch] || "");
      p.push(d.zucker ? `${d.zucker} Zucker` : "ohne Zucker");
      if (d.groesse !== "Normal") p.push(d.groesse);
      break;
    case "tee":
      p.push(d.sorte);
      if (d.suesse !== "Nichts") p.push(`mit ${d.suesse}`);
      if (d.zitrone) p.push("Zitrone");
      if (d.groesse !== "Normal") p.push(d.groesse);
      break;
    case "wasser":
      p.push(`${d.menge} ${d.art}`);
      if (d.eis) p.push("mit Eis");
      if (d.zitrone) p.push("Zitrone");
      break;
    case "snack":
      p.push(d.art, `${d.menge}e Portion`.replace("Mittele", "Mittlere").replace("Kleine Portion", "Kleine Portion"));
      break;
    case "aufraeumen":
      p.push(d.raum, CAT.aufraeumen.fields[1].labels[d.gruendlich - 1].replace(" ✨", ""));
      if (d.saugen) p.push("mit Staubsaugen");
      break;
    case "muell":
      p.push((d.tonnen || []).join(" + ") || "Restmüll");
      if (d.tuete) p.push("neue Tüte");
      break;
    case "lernen":
      if (d.thema) p.push(d.thema);
      break;
    case "hund":
      if (d.aufgabe === "Gassi gehen") p.push(`${d.runde}e Runde`.replace("Mittele", "Mittlere"));
      break;
    case "einkaufen": {
      const items = (d.liste || "").split(/\n|,/).map((x) => x.trim()).filter(Boolean);
      if (items.length) p.push(items.length <= 3 ? items.join(", ") : `${items.slice(0, 3).join(", ")} +${items.length - 3}`);
      if (d.laden !== "Egal") p.push(d.laden);
      if (d.budget) p.push(`max. ${d.budget} €`);
      break;
    }
  }
  return p.filter(Boolean).join(", ");
}

/** Detail-Chips fuer die Auftragskarte */
export function detailChips(catId, d) {
  const cat = CAT[catId];
  if (!cat) return [];
  const out = [];
  for (const f of cat.fields) {
    const v = d?.[f.key];
    if (v === undefined || v === "" || v === null || f.key.startsWith("__")) continue;
    if (f.type === "slider") out.push(`${f.label}: ${"●".repeat(v)}${"○".repeat(f.max - v)} ${f.labels[v - 1]}`);
    else if (f.type === "toggle") { if (v) out.push(f.label); }
    else if (f.type === "multi") { if (v.length) out.push(v.join(" + ")); }
    else if (f.type === "stepper") out.push(`${f.label}: ${v} ${f.unit}`);
    else if (f.type === "textarea") continue;
    else if (f.type === "text") continue;
    else if (f.type === "number") out.push(`${f.label.replace(" (€)", "")}: ${v} €`);
    else out.push(`${f.label}: ${v}`);
  }
  return out;
}

export const PRIORITIES = [
  { id: "normal", label: "Normal", emoji: "🟢" },
  { id: "dringend", label: "Dringend", emoji: "⚡" },
  { id: "sofort", label: "SOFORT!", emoji: "🚨" },
];

export const STATUS = {
  geplant: { label: "Geplant", step: 0 },
  angefordert: { label: "Angefordert", step: 0 },
  angenommen: { label: "Angenommen", step: 1 },
  unterwegs: { label: "Unterwegs", step: 2 },
  abgeliefert: { label: "Abgeliefert", step: 3 },
  storniert: { label: "Storniert", step: -1 },
};

// Ober-Kategorien mit Farbe & Icon
export const GROUPS = [
  { id: "haushalt", label: "Haushalt", emoji: "🏠", color: "#34f5a1" },
  { id: "schule", label: "Schule/Lernen", emoji: "📚", color: "#6be4ff" },
  { id: "essen", label: "Getränke & Essen", emoji: "☕", color: "#f5c451" },
  { id: "hund", label: "Hund", emoji: "🐕", color: "#ffa36b" },
  { id: "einkaufen", label: "Einkaufen", emoji: "🛒", color: "#c9a0ff" },
  { id: "sonstiges", label: "Sonstiges", emoji: "⭐", color: "#9b97a9" },
];
export const GROUP = Object.fromEntries(GROUPS.map((g) => [g.id, g]));
export const GROUP_OF = { kaffee: "essen", tee: "essen", wasser: "essen", snack: "essen", aufraeumen: "haushalt", muell: "haushalt", einkaufen: "einkaufen", lernen: "schule", hund: "hund", sonstiges: "sonstiges" };

// Vorschlaege fuer Checklisten
export const CHECKLIST_PRESETS = {
  aufraeumen: ["Bett machen", "Boden frei", "Schreibtisch aufräumen", "Wäsche in den Korb"],
  muell: ["Mülleimer leeren", "Neue Tüte einlegen"],
  hund: ["Leine & Kotbeutel", "Wasser auffüllen"],
  lernen: ["Aufgaben lesen", "Üben", "Kontrollieren"],
  einkaufen: [],
};
