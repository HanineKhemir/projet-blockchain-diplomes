#!/usr/bin/env node
// Vérification d'un diplôme par eth_call sur le nœud Vérificateur (aucun compte, aucune transaction).
//   node app/cli/verify.mjs <fichier.pdf> [preuve.json]
// Code de sortie : 0 = VALIDE, 2 = REVOQUE, 3 = INCONNU/INVALIDE
import fs from "node:fs";
import { connect, hashFile, date } from "./common.mjs";
import { verifyDocument } from "../lib/registry.mjs";

const [pdf, proofPath] = process.argv.slice(2);
if (!pdf) { console.error("usage : verify.mjs <pdf> [preuve.json]"); process.exit(1); }
const { chainId, registry } = await connect(process.env.NODE_ROLE || "verificateur");
const docHash = await hashFile(pdf);
let proofFile = null;
if (proofPath) {
  try { proofFile = JSON.parse(fs.readFileSync(proofPath, "utf8")); } catch { console.log("RESULTAT : INCONNU — fichier de preuve illisible"); process.exit(3); }
}
const r = await verifyDocument(registry, chainId, docHash, proofFile);
console.log(`Fichier  : ${pdf}`);
console.log(`SHA-256  : ${docHash}`);
console.log(`Mode     : ${r.mode}${r.batchLabel ? ` (lot ${r.batchLabel}, ${r.batchSize} diplômes)` : ""}`);
console.log(`RESULTAT : ${r.verdict}${r.detail ? " — " + r.detail : ""}`);
if (r.verdict !== "INCONNU") console.log(`Émetteur : ${r.issuer} — émis le ${date(r.issuedAt)}`);
if (r.verdict === "REVOQUE") console.log(`Révoqué  : le ${date(r.revokedAt)} — motif : ${r.reason}`);
process.exit({ VALIDE: 0, REVOQUE: 2, INCONNU: 3 }[r.verdict]);
