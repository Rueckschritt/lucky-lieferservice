// Kleiner PDF-Erzeuger ohne Fremdbibliothek (A4, Helvetica, WinAnsi, JPEG-Bild) + Monatsabrechnung
const W = 595.28, H = 841.89;
const widths = (s) => s.split(" ").map(Number);
// Zeichenbreiten fuer ASCII 32-126 (Adobe Helvetica / Helvetica-Bold)
const AFM = {
  F1: widths("278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584"),
  F2: widths("278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584"),
};
const WIN = { "€": 128, "‚": 130, "„": 132, "…": 133, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151 };
/** Text -> WinAnsi; Emojis und andere Zeichen, die das PDF nicht kennt, fallen weg */
function encode(text) {
  let out = "";
  for (const ch of String(text ?? "").replace(/[   ]/g, " ")) {
    const c = ch.codePointAt(0);
    if (WIN[ch]) out += String.fromCharCode(WIN[ch]);
    else if ((c >= 32 && c < 127) || (c >= 161 && c <= 255)) out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}
const BASE = { ß: "B", Ä: "A", Ö: "O", Ü: "U", ä: "a", ö: "o", ü: "u" };
function widthOf(enc, font, size) {
  let w = 0;
  for (const ch of enc) {
    const c = (BASE[ch] || ch).charCodeAt(0);
    w += c >= 32 && c < 127 ? AFM[font][c - 32] : c === 151 || c === 133 ? 1000 : 556;
  }
  return (w * size) / 1000;
}
const n = (x) => (Math.round(x * 100) / 100).toString();
const rgb = (hex) => [1, 3, 5].map((i) => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");

export class Pdf {
  constructor() { this.pages = []; this.image = null; this.addPage(); }
  addPage() { this.pages.push([]); }
  get ops() { return this.pages.at(-1); }
  rect(x, y, w, h, fill) { this.ops.push(`${rgb(fill)} rg ${n(x)} ${n(H - y - h)} ${n(w)} ${n(h)} re f`); }
  line(x1, y1, x2, y2, color = "#d9d2c0", lw = 0.6) { this.ops.push(`${rgb(color)} RG ${lw} w ${n(x1)} ${n(H - y1)} m ${n(x2)} ${n(H - y2)} l S`); }
  /** align: left | right | center (x ist jeweils der Bezugspunkt), max = Breite, danach "…" */
  text(str, x, y, { size = 9, bold = false, color = "#1c1a22", align = "left", max = 0 } = {}) {
    const font = bold ? "F2" : "F1";
    let t = encode(str);
    if (max && widthOf(t, font, size) > max) {
      while (t && widthOf(t + "\x85", font, size) > max) t = t.slice(0, -1);
      t = t.trimEnd() + "\x85";
    }
    const w = widthOf(t, font, size);
    const px = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    this.ops.push(`BT ${rgb(color)} rg /${font} ${size} Tf ${n(px)} ${n(H - y)} Td (${t.replace(/[\\()]/g, "\\$&")}) Tj ET`);
    return w;
  }
  star(cx, cy, r, fill) {
    const p = [...Array(10)].map((_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.42 : r; return `${n(cx + q * Math.cos(a))} ${n(H - (cy + q * Math.sin(a)))}`; });
    this.ops.push(`${rgb(fill)} rg ${p[0]} m ${p.slice(1).map((x) => x + " l").join(" ")} h f`);
  }
  img(x, y, w, h) { if (this.image) this.ops.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(H - y - h)} cm /Im1 Do Q`); }
  setImage(binary, w, h) { this.image = { binary, w, h }; }
  blob() {
    const objs = [];
    const add = (s) => objs.push(s);
    const first = 5 + (this.image ? 1 : 0); // Objektnummer der ersten Seite
    add("<< /Type /Catalog /Pages 2 0 R >>");
    add(`<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${first + i * 2} 0 R`).join(" ")}] >>`);
    for (const f of ["Helvetica", "Helvetica-Bold"]) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
    if (this.image) add(`<< /Type /XObject /Subtype /Image /Width ${this.image.w} /Height ${this.image.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${this.image.binary.length} >>\nstream\n${this.image.binary}\nendstream`);
    this.pages.forEach((ops, i) => {
      const body = ops.join("\n");
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${this.image ? " /XObject << /Im1 5 0 R >>" : ""} >> /Contents ${first + i * 2 + 1} 0 R >>`);
      add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
    });
    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const pos = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${pos.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([Uint8Array.from(out, (c) => c.charCodeAt(0))], { type: "application/pdf" });
  }
}

async function logoJpeg(bg) {
  const img = new Image();
  img.src = "icons/icon-192.png";
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = 192;
  const x = c.getContext("2d");
  x.fillStyle = bg; x.fillRect(0, 0, 192, 192); x.drawImage(img, 0, 0, 192, 192);
  return atob(c.toDataURL("image/jpeg", 0.92).split(",")[1]);
}

/**
 * Monatsabrechnung.
 * d = { family, month, who, rows: [{date, no, item, orderer, time, late, rating}], tips: [{date, from, no, amount, paid}], points: [{label, n, sum}], avg, onTime, euro }
 */
export async function buildInvoice(d) {
  const p = new Pdf(), L = 40, R = W - 40, INK = "#0d0d14", GOLD = "#f5c451", MUTE = "#7b7568";
  try { p.setImage(await logoJpeg(INK), 192, 192); } catch {}
  let y = 0;
  const letterhead = () => {
    p.rect(0, 0, W, 92, INK); p.rect(0, 92, W, 3, GOLD);
    p.img(L, 20, 52, 52);
    p.text("LUCKY INDUSTRIES", L + 64, 44, { size: 17, bold: true, color: GOLD });
    p.text(/lucky industries/i.test(d.family) ? "Lieferservice" : `Lieferservice · Familie ${d.family.replace(/^Familie\s+/i, "")}`, L + 64, 61, { size: 9, color: "#cfc9ba" });
    p.text("Monatsabrechnung", R, 44, { size: 15, bold: true, color: "#ffffff", align: "right" });
    p.text(d.month, R, 61, { size: 10, color: GOLD, align: "right" });
    y = 122;
  };
  const room = (h, again) => { if (y + h > H - 60) { p.addPage(); letterhead(); again?.(); } };
  const heading = (t) => { room(60); p.text(t, L, y, { size: 12, bold: true }); y += 12; };
  letterhead();
  p.text(`Erstellt für ${d.who} am ${new Date().toLocaleDateString("de-DE")}`, L, y, { color: MUTE }); y += 16;

  // Summen
  const promised = d.tips.reduce((s, t) => s + t.amount, 0), paid = d.tips.reduce((s, t) => s + t.paid, 0), pts = d.points.reduce((s, x) => s + x.sum, 0);
  const boxes = [["Lieferungen", d.rows.length], ["Pünktlich", d.rows.length ? Math.round((d.onTime / d.rows.length) * 100) + " %" : "–"], ["Ø Bewertung", d.avg ? d.avg.toLocaleString("de-DE", { maximumFractionDigits: 1 }) : "–"], ["Trinkgeld", d.euro(promised)], ["Punkte", pts]];
  const bw = (R - L - 4 * 8) / 5;
  boxes.forEach(([l, v], i) => { const x = L + i * (bw + 8); p.rect(x, y, bw, 46, "#f7f2e4"); p.rect(x, y, bw, 2, GOLD); p.text(v, x + bw / 2, y + 24, { size: 14, bold: true, align: "center", max: bw - 8 }); p.text(l, x + bw / 2, y + 38, { size: 8, color: MUTE, align: "center" }); });
  y += 76;

  // Lieferungen
  const COL = { date: L + 6, no: L + 78, item: L + 138, who: L + 310, time: L + 440, stars: L + 452 };
  const head = () => { p.rect(L, y, R - L, 18, INK); for (const [k, t] of [["date", "Datum"], ["no", "Nummer"], ["item", "Leistung"], ["who", "Besteller"], ["stars", "Bewertung"]]) p.text(t, COL[k], y + 12, { size: 8, bold: true, color: GOLD }); p.text("Zeit", COL.time, y + 12, { size: 8, bold: true, color: GOLD, align: "right" }); y += 18; };
  heading("Lieferungen");
  head();
  d.rows.forEach((r, i) => {
    room(17, head);
    if (i % 2) p.rect(L, y, R - L, 17, "#faf7ef");
    p.text(r.date, COL.date, y + 11.5, { size: 8.5 }); p.text(r.no, COL.no, y + 11.5, { size: 8.5, color: MUTE });
    p.text(r.item, COL.item, y + 11.5, { size: 8.5, bold: true, max: 164 }); p.text(r.orderer, COL.who, y + 11.5, { size: 8.5, max: 72 });
    p.text(r.time, COL.time, y + 11.5, { size: 8.5, align: "right", color: r.late ? "#b3261e" : "#1c1a22" });
    if (r.rating) for (let s = 0; s < 5; s++) p.star(COL.stars + 5 + s * 10, y + 8.5, 4.2, s < r.rating ? "#d99a1c" : "#e4dfd0"); else p.text("–", COL.stars, y + 11.5, { size: 8.5, color: MUTE });
    y += 17;
  });
  if (!d.rows.length) { p.text("Keine Lieferungen in diesem Monat.", COL.date, y + 13, { color: MUTE }); y += 18; }
  p.line(L, y, R, y); y += 30;

  // Trinkgeld
  heading("Trinkgeld");
  const tHead = () => { p.line(L, y, R, y, INK, 1); p.text("Datum", L + 6, y + 12, { size: 8, color: MUTE }); p.text("Von", L + 78, y + 12, { size: 8, color: MUTE }); for (const [t, x] of [["Versprochen", 350], ["Bar erhalten", 435], ["Offen", R - 6]]) p.text(t, x, y + 12, { size: 8, color: MUTE, align: "right" }); y += 18; };
  tHead();
  const money = (a, b, bold) => { p.text(d.euro(a), 350, y + 11, { size: 8.5, bold, align: "right" }); p.text(d.euro(b), 435, y + 11, { size: 8.5, bold, align: "right" }); p.text(d.euro(a - b), R - 6, y + 11, { size: 8.5, bold, align: "right" }); };
  for (const t of d.tips) { room(16, tHead); p.text(t.date, L + 6, y + 11, { size: 8.5 }); p.text(`${t.from}${t.no ? ` (${t.no})` : ""}`, L + 78, y + 11, { size: 8.5, max: 170 }); money(t.amount, t.paid); y += 16; }
  room(20); p.rect(L, y, R - L, 17, "#f7f2e4"); p.text("Summe", L + 6, y + 11, { size: 8.5, bold: true }); money(promised, paid, true); y += 44;

  // Punkte
  heading("Punkte");
  p.line(L, y, R, y, INK, 1); y += 4;
  for (const x of d.points) { room(16); p.text(`${x.label}${x.n > 1 ? ` (${x.n}×)` : ""}`, L + 6, y + 11, { size: 8.5, max: 380 }); p.text((x.sum > 0 ? "+" : "") + x.sum, R - 6, y + 11, { size: 8.5, align: "right" }); y += 16; }
  room(20); p.rect(L, y, R - L, 17, "#f7f2e4"); p.text("Summe", L + 6, y + 11, { size: 8.5, bold: true }); p.text(String(pts), R - 6, y + 11, { size: 8.5, bold: true, align: "right" });

  const all = p.pages;
  all.forEach((ops, i) => {
    p.pages = [ops];
    p.line(L, H - 44, R, H - 44);
    p.text("Nur zum Mitschreiben – kein echtes Geld überwiesen.", L, H - 30, { size: 8.5, bold: true, color: MUTE });
    p.text(`Seite ${i + 1} von ${all.length}`, R, H - 30, { size: 8, color: MUTE, align: "right" });
  });
  p.pages = all;
  return p.blob();
}
