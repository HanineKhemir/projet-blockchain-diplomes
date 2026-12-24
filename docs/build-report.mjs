#!/usr/bin/env node
// Construit docs/rapport.html puis docs/rapport.pdf (Chrome sans interface) à partir de docs/rapport.src.html.
//   node docs/build-report.mjs
// Les chiffres du rapport ne sont pas recopiés à la main : {{expression}} est évalué sur les fichiers de results/.
//   {{= expr }}                       valeur (les nombres décimaux sont écrits avec une virgule)
//   {{file chemin}}                   contenu d'un fichier, échappé
//   {{log chemin | début | fin}}      lignes d'un journal, de la 1re qui contient « début » jusqu'avant celle qui contient « fin »
//   {{img chemin | légende | classe}} figure numérotée (classe facultative : half, term)
//   {{b64 chemin}}                    image en URL data: (logos de la page de garde)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const DOCS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DOCS, "..");
const json = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const ctx = {
  pow: json("results/pow/consensus.json"),
  poa: json("results/poa/consensus.json"),
  gas: json("results/gas-hardhat.json"),
  gasPoa: json("results/gas-poa.json"),
  dep: { pow: json("deployments/pow.json"), poa: json("deployments/poa.json") },
  acc: json("network/accounts.json"),
  scen: { pow: json("results/pow/scenarios.json"), poa: json("results/poa/scenarios.json") },
  groupe: json("docs/groupe.json"),
  // formats
  f: (v, d = 1) => Number(v).toFixed(d).replace(".", ","),
  n: (v) => Number(v).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, "\u202f"),
  ms: (s, d = 1) => `${Number(s.mean).toFixed(d).replace(".", ",")} ± ${Number(s.sd).toFixed(d).replace(".", ",")}`,
};

let fig = 1; // la figure 1 (architecture) est dessinée dans le gabarit
let src = fs.readFileSync(path.join(DOCS, "rapport.src.html"), "utf8");
src = src.replace(/\{\{([\s\S]*?)\}\}/g, (_, body) => {
  body = body.trim();
  if (body.startsWith("=")) {
    const v = new Function(...Object.keys(ctx), `return (${body.slice(1)});`)(...Object.values(ctx));
    return typeof v === "number" ? String(v).replace(".", ",") : String(v);
  }
  if (body.startsWith("file ")) return esc(fs.readFileSync(path.join(ROOT, body.slice(5).trim()), "utf8").trimEnd());
  if (body.startsWith("log ")) {
    const [p, from, to] = body.slice(4).split("|").map((s) => s.trim());
    const lines = fs.readFileSync(path.join(ROOT, p), "utf8").split("\n");
    const a = lines.findIndex((l) => l.includes(from));
    if (a < 0) throw new Error(`repère introuvable dans ${p} : ${from}`);
    let b = to ? lines.findIndex((l, i) => i > a && l.includes(to)) : lines.length;
    if (b < 0) b = lines.length;
    return esc(lines.slice(a, b).join("\n").trimEnd());
  }
  if (body.startsWith("b64 ")) return "data:image/png;base64," + fs.readFileSync(path.join(DOCS, body.slice(4).trim())).toString("base64");
  if (body.startsWith("img ")) {
    const [p, caption, cls] = body.slice(4).split("|").map((s) => s.trim());
    const data = fs.readFileSync(path.join(DOCS, p)).toString("base64");
    fig++;
    return `<figure${cls ? ` class="${cls}"` : ""}><img src="data:image/png;base64,${data}" alt=""><figcaption>Figure ${fig} — ${caption}</figcaption></figure>`;
  }
  throw new Error("balise inconnue : " + body);
});

// Numérotation des tableaux et sommaire
let tab = 0;
src = src.replace(/<caption>/g, () => `<caption>Tableau ${++tab} — `);
const toc = [];
src = src.replace(/<h([12])(?: class="[^"]*")? id="([^"]+)">([\s\S]*?)<\/h\1>/g, (m, lvl, id, title) => { toc.push({ lvl, id, title }); return m; });
src = src.replace("<!--TOC-->", toc.map((t) => `<div class="toc${t.lvl}"><a href="#${t.id}">${t.title}</a></div>`).join("\n"));

const html = path.join(DOCS, "rapport.html");
fs.writeFileSync(html, src);
const chrome = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${path.join(DOCS, "rapport.pdf")}`, "file://" + html], { stdio: "ignore" });
console.log(`rapport : ${fig} figures, ${tab} tableaux -> docs/rapport.pdf`);
