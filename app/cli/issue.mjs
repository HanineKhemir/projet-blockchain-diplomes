#!/usr/bin/env node
// Émission de diplômes via le nœud Université (compte ISSUER).
//   node app/cli/issue.mjs single <fichier.pdf>
//   node app/cli/issue.mjs batch <dossier> <libellé-du-lot> [dossier-des-preuves]
import fs from "node:fs";
import path from "node:path";
import { connect, issuerSigner, hashFile, listPdfs, ROOT } from "./common.mjs";
import { buildTree, getProof } from "../lib/merkle.mjs";
import { batchIdOf, makeProofFile } from "../lib/registry.mjs";

const [mode, target, label, outArg] = process.argv.slice(2);
const { provider, chainId, deployment, registry } = await connect("universite");
const signer = await issuerSigner(provider);
const reg = registry.connect(signer);

if (mode === "single") {
  const docHash = await hashFile(target);
  console.log(`SHA-256 : ${docHash}`);
  const tx = await reg.issueCertificate(docHash);
  const rc = await tx.wait();
  console.log(`Diplôme émis — tx ${rc.hash} bloc ${rc.blockNumber} gasUsed ${rc.gasUsed}`);
} else if (mode === "batch") {
  if (!label) throw new Error("libellé du lot manquant");
  const files = listPdfs(target);
  const hashes = [];
  for (const f of files) hashes.push(await hashFile(f));
  const tree = buildTree(hashes);
  console.log(`${files.length} diplômes — racine de Merkle ${tree.root}`);
  const tx = await reg.issueBatch(batchIdOf(label), tree.root, files.length);
  const rc = await tx.wait();
  console.log(`Lot "${label}" émis — tx ${rc.hash} bloc ${rc.blockNumber} gasUsed ${rc.gasUsed}`);
  const out = path.resolve(outArg || path.join(ROOT, "proofs", `${label}-chain${chainId}`));
  fs.mkdirSync(out, { recursive: true });
  files.forEach((f, i) => {
    const proofFile = makeProofFile({
      batchLabel: label, docHash: hashes[i], proof: getProof(tree, hashes[i]), merkleRoot: tree.root,
      contractAddress: deployment.address, chainId, fileName: path.basename(f), txHash: rc.hash,
    });
    fs.writeFileSync(path.join(out, path.basename(f, ".pdf") + ".proof.json"), JSON.stringify(proofFile, null, 2) + "\n");
  });
  console.log(`${files.length} fichiers de preuve écrits dans ${out}`);
} else {
  console.error("usage : issue.mjs single <pdf> | batch <dossier> <libellé> [sortie]");
  process.exit(1);
}
