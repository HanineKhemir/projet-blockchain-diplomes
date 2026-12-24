#!/usr/bin/env node
// Génère une promotion FICTIVE de diplômes PDF (noms inventés) : node app/cli/make-samples.mjs [dossier] [nombre]
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./common.mjs";

const out = path.resolve(process.argv[2] || path.join(ROOT, "samples", "promotion-GL5-2027"));
const count = Number(process.argv[3] || 12);
const FIRST = ["Amira", "Youssef", "Salma", "Karim", "Ines", "Mehdi", "Nour", "Sami", "Lina", "Omar", "Rania", "Hedi", "Maya", "Aziz", "Sarra", "Nabil"];
const LAST = ["Exemple", "Fictif", "Modele", "Demo", "Test", "Specimen", "Echantillon", "Prototype"];

// PDF minimal valide (une page, police Helvetica), écrit sans dépendance.
function pdf(lines) {
  const esc = (s) => s.replace(/[\\()]/g, "\\$&");
  let y = 760;
  const content = lines.map(([size, text]) => { const s = `BT /F1 ${size} Tf 72 ${y} Td (${esc(text)}) Tj ET`; y -= size + 14; return s; }).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(body, "latin1")); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

fs.mkdirSync(out, { recursive: true });
for (let i = 1; i <= count; i++) {
  const name = `${FIRST[(i - 1) % FIRST.length]} ${LAST[(i - 1) % LAST.length]}`;
  const num = `GL5-2027-${String(i).padStart(3, "0")}`;
  fs.writeFileSync(path.join(out, `diplome-${num}.pdf`), pdf([
    [20, "DIPLOME NATIONAL D'INGENIEUR (SPECIMEN FICTIF)"],
    [13, "Etablissement : Institut fictif de demonstration"],
    [13, "Specialite : Genie Logiciel - Promotion 2027"],
    [16, `Decerne a : ${name}`],
    [12, `Numero de diplome : ${num}`],
    [12, "Mention : Bien"],
    [10, "Document genere pour le projet TP Blockchain - sans valeur officielle."],
  ]));
}
console.log(`${count} diplômes fictifs écrits dans ${out}`);
