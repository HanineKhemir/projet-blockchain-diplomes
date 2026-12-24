#!/usr/bin/env node
// Révocation d'un diplôme (compte ISSUER du nœud Université).
//   node app/cli/revoke.mjs <fichier.pdf> "<motif>" [preuve.json]   (preuve requise pour un diplôme émis par lot)
import fs from "node:fs";
import { connect, issuerSigner, hashFile } from "./common.mjs";

const [pdf, reason, proofPath] = process.argv.slice(2);
if (!pdf || !reason) { console.error('usage : revoke.mjs <pdf> "<motif>" [preuve.json]'); process.exit(1); }
const { provider, registry } = await connect("universite");
const reg = registry.connect(await issuerSigner(provider));
const docHash = await hashFile(pdf);
let tx;
if (proofPath) {
  const p = JSON.parse(fs.readFileSync(proofPath, "utf8"));
  tx = await reg.revokeBatchCertificate(p.batchId, docHash, p.proof, reason);
} else {
  tx = await reg.revokeCertificate(docHash, reason);
}
const rc = await tx.wait();
console.log(`Diplôme ${docHash} révoqué — tx ${rc.hash} bloc ${rc.blockNumber} gasUsed ${rc.gasUsed}`);
