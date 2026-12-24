#!/usr/bin/env node
// Scénarios de validation 1 à 6 joués DANS L'APPLICATION WEB (Chrome piloté par Playwright).
//   node app/e2e/scenarios.mjs            (le réseau pow ou poa doit tourner, contrat déployé)
// Des PDF neufs sont générés à chaque exécution : le script est rejouable.
// Captures d'écran : docs/captures/<réseau>-scenario-N.png — résumé : results/<réseau>/scenarios.json
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";
import { ROOT, connect, accounts } from "../cli/common.mjs";

const PORT = 8090;
const { chainId } = await connect("verificateur");
const net = chainId === 42 ? "pow" : "poa";
const shots = path.join(ROOT, "docs", "captures");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "diplomes-e2e-"));
const stamp = Date.now();
fs.mkdirSync(shots, { recursive: true });

// PDF neufs (contenu unique) à partir d'un spécimen du dépôt.
const base = fs.readFileSync(path.join(ROOT, "samples", "individuel", "diplome-individuel-A.pdf"));
const fresh = (name) => { const f = path.join(tmp, name); fs.writeFileSync(f, Buffer.concat([base, Buffer.from(`\n% ${stamp} ${name}\n`)])); return f; };
const single = fresh("diplome-individuel.pdf");
const revoked = fresh("diplome-a-revoquer.pdf");
const batch = Array.from({ length: 10 }, (_, i) => fresh(`diplome-lot-${String(i + 1).padStart(2, "0")}.pdf`));
const tampered = path.join(tmp, "diplome-modifie.pdf");
fs.writeFileSync(tampered, Buffer.concat([fs.readFileSync(single), Buffer.from(" ")])); // un seul octet ajouté

const server = spawn(process.execPath, [path.join(ROOT, "app", "server.mjs"), String(PORT)], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true });
const results = [];
const URL = `http://127.0.0.1:${PORT}`;
const TX_TIMEOUT = 300000;

async function verify(n, title, pdf, proof, expected) {
  const page = await context.newPage();
  await page.goto(`${URL}/verifier.html`);
  await page.waitForFunction(() => document.getElementById("net").textContent.includes("chainId"));
  await page.setInputFiles("#pdf", pdf);
  if (proof) await page.setInputFiles("#proof", proof);
  await page.click("#go");
  await page.waitForSelector(".verdict");
  const verdict = await page.getAttribute(".verdict", "data-verdict");
  const detail = await page.textContent(".verdict > div");
  await page.screenshot({ path: path.join(shots, `${net}-scenario-${n}.png`), fullPage: true });
  await page.close();
  const ok = verdict === expected;
  results.push({ scenario: n, title, expected, verdict, detail, ok });
  console.log(`${ok ? "OK  " : "ECHEC"} scénario ${n} — ${title} : ${verdict} (attendu ${expected})`);
}

async function issuerPage() {
  const page = await context.newPage();
  await page.goto(`${URL}/issuer.html`);
  await page.waitForFunction(() => document.getElementById("role").textContent.length > 0);
  return page;
}
const waitLog = (page, id) => page.waitForFunction((i) => /(OK|ERREUR) : /.test(document.getElementById(i).textContent), id, { timeout: TX_TIMEOUT });

try {
  // --- Scénario 1 : émission par le nœud Université, vérification depuis le nœud Vérificateur
  let page = await issuerPage();
  await page.setInputFiles("#pdfs", single);
  await page.click("#single");
  await waitLog(page, "issueLog");
  await page.screenshot({ path: path.join(shots, `${net}-emission-individuelle.png`), fullPage: true });
  await page.close();
  await verify(1, "diplôme émis par l'Université, vérifié sur le nœud Vérificateur", single, null, "VALIDE");

  // --- Scénario 2 : PDF modifié
  await verify(2, "PDF modifié (un octet ajouté)", tampered, null, "INCONNU");

  // --- Scénario 3 : diplôme révoqué
  page = await issuerPage();
  await page.setInputFiles("#pdfs", revoked);
  await page.click("#single");
  await waitLog(page, "issueLog");
  await page.setInputFiles("#rpdf", revoked);
  await page.fill("#reason", "erreur administrative");
  await page.click("#revoke");
  await waitLog(page, "revokeLog");
  await page.screenshot({ path: path.join(shots, `${net}-revocation.png`), fullPage: true });
  await page.close();
  await verify(3, "diplôme révoqué", revoked, null, "REVOQUE");

  // --- Scénario 4 : compte non autorisé (compte du nœud Ministère, sans rôle ISSUER)
  page = await issuerPage();
  await page.fill("#from", accounts.ministere.address);
  await page.dispatchEvent("#from", "change");
  await page.waitForFunction(() => document.getElementById("role").textContent.includes("ne possède pas"));
  await page.setInputFiles("#pdfs", fresh("diplome-frauduleux.pdf"));
  await page.click("#single");
  await waitLog(page, "issueLog");
  const log4 = await page.textContent("#issueLog");
  await page.screenshot({ path: path.join(shots, `${net}-scenario-4.png`), fullPage: true });
  await page.close();
  const ok4 = log4.includes("ERREUR") && log4.includes("AccessControlUnauthorizedAccount");
  results.push({ scenario: 4, title: "émission par un compte non autorisé", expected: "rejet AccessControlUnauthorizedAccount", verdict: log4.split("\n").pop(), ok: ok4 });
  console.log(`${ok4 ? "OK  " : "ECHEC"} scénario 4 — compte non autorisé : ${log4.split("\n").pop()}`);

  // --- Scénario 5 : émission par lot (10 diplômes), vérification par preuve de Merkle
  page = await issuerPage();
  await page.setInputFiles("#pdfs", batch);
  await page.fill("#label", `GL5-2027-demo-${stamp}`);
  await page.waitForFunction(() => !document.getElementById("batch").disabled);
  await page.click("#batch");
  await waitLog(page, "issueLog");
  await page.waitForSelector("#proofs a");
  const links = await page.$$("#proofs a");
  const proofs = [];
  for (const a of links) {
    const [dl] = await Promise.all([page.waitForEvent("download"), a.click()]);
    const f = path.join(tmp, dl.suggestedFilename());
    await dl.saveAs(f);
    proofs.push(f);
  }
  await page.screenshot({ path: path.join(shots, `${net}-emission-lot.png`), fullPage: true });
  await page.close();
  const proof4 = proofs.find((p) => p.includes("diplome-lot-04"));
  await verify(5, `diplôme émis par lot (${proofs.length} preuves JSON générées)`, batch[3], proof4, "VALIDE");

  // --- Scénario 6 : preuve de Merkle modifiée
  const bad = JSON.parse(fs.readFileSync(proof4, "utf8"));
  const last = bad.proof[0].slice(-1);
  bad.proof[0] = bad.proof[0].slice(0, -1) + (last === "0" ? "1" : "0");
  const badFile = path.join(tmp, "preuve-modifiee.proof.json");
  fs.writeFileSync(badFile, JSON.stringify(bad, null, 2));
  await verify(6, "preuve de Merkle modifiée (un caractère)", batch[3], badFile, "INCONNU");
} finally {
  await browser.close();
  server.kill();
}

const out = path.join(ROOT, "results", net);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "scenarios.json"), JSON.stringify({ network: net, chainId, date: new Date().toISOString(), results }, null, 2) + "\n");
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} scénarios conformes — captures dans docs/captures/`);
process.exit(failed ? 1 : 0);
