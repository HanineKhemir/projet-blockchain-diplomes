#!/usr/bin/env node
// Captures de terminal du rapport : exécute réellement les commandes ci-dessous à la racine du dépôt,
// puis enregistre la session (commande + sortie) en image dans docs/captures/term-*.png.
//   node docs/make-terminal-captures.mjs local      # tests Hardhat (aucun réseau requis)
//   node docs/make-terminal-captures.mjs poa        # réseau PoA démarré et contrat déployé
//   node docs/make-terminal-captures.mjs pow        # réseau PoW démarré et contrat déployé
// La sortie brute de chaque session est aussi enregistrée en texte dans results/terminal/.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const DOCS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DOCS, "..");
const group = process.argv[2];
const only = process.argv[3]; // facultatif : ne refaire qu'une capture

const SHOTS = {
  local: {
    "tests-hardhat": ["npx hardhat test"],
  },
  poa: {
    "poa-noeuds": [
      "docker ps --filter name=poa- --format 'table {{.Names}}\\t{{.Image}}\\t{{.Status}}\\t{{.Ports}}'",
      "docker exec poa-universite geth version | head -4",
      "docker exec poa-universite geth attach --exec 'clique.getSigners()' /data/geth.ipc",
    ],
    "poa-sync": ["./network/scripts/check-sync.sh poa"],
    "poa-verification": [
      "node app/cli/verify.mjs samples/promotion-GL5-2027/diplome-GL5-2027-004.pdf proofs/GL5-2027-chain43/diplome-GL5-2027-004.proof.json",
      "node app/cli/verify.mjs samples/promotion-GL5-2027/diplome-GL5-2027-004.pdf proofs/GL5-2027-chain43/diplome-GL5-2027-005.proof.json",
    ],
    "poa-non-autorise": ["node app/cli/unauthorized.mjs"],
  },
  pow: {
    "pow-noeuds": [
      "docker ps --filter name=pow- --format 'table {{.Names}}\\t{{.Image}}\\t{{.Status}}\\t{{.Ports}}'",
      "docker exec pow-universite geth attach --exec '[eth.mining, eth.blockNumber, eth.getBlock(\"latest\").difficulty]' /data/geth.ipc",
    ],
    "pow-sync": ["./network/scripts/check-sync.sh pow"],
  },
};

if (!SHOTS[group]) { console.error("usage : make-terminal-captures.mjs local|poa|pow"); process.exit(1); }

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const strip = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").replace(/\r/g, "");

fs.mkdirSync(path.join(ROOT, "results/terminal"), { recursive: true });
fs.mkdirSync(path.join(DOCS, "captures"), { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 980, height: 400 }, deviceScaleFactor: 2 });

for (const [name, commands] of Object.entries(SHOTS[group])) {
  if (only && name !== only) continue;
  let html = "", text = "";
  for (const cmd of commands) {
    const r = spawnSync("bash", ["-c", cmd], { cwd: ROOT, encoding: "utf8", env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } });
    const out = strip((r.stdout || "") + (r.stderr || "")).trimEnd();
    html += `<span class="p">projet-blockchain-diplomes $</span> <span class="c">${esc(cmd)}</span>\n${esc(out)}\n`;
    text += `$ ${cmd}\n${out}\n`;
  }
  fs.writeFileSync(path.join(ROOT, "results/terminal", `${name}.txt`), text);
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; background: #fff; }
    pre { margin: 0; padding: 14px 16px; background: #1b1f27; color: #e4e7ec; font: 12.5px/1.45 Menlo, Monaco, monospace;
          white-space: pre-wrap; word-break: break-all; display: inline-block; width: 948px; }
    .p { color: #6fcf73; font-weight: bold; } .c { color: #fff; font-weight: bold; }
  </style><pre>${html.trimEnd()}</pre>`);
  await (await page.$("pre")).screenshot({ path: path.join(DOCS, "captures", `term-${name}.png`) });
  console.log(`term-${name}.png (${text.split("\n").length} lignes)`);
}
await browser.close();
