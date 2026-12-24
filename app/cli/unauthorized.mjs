#!/usr/bin/env node
// Scénario 4 : un compte SANS rôle ISSUER (ici le compte du nœud Ministère) tente d'émettre un diplôme.
//   node app/cli/unauthorized.mjs
// 1) simulation (eth_call) : le contrat renvoie l'erreur AccessControlUnauthorizedAccount ;
// 2) transaction réellement envoyée (gasLimit forcé) : elle est minée avec status = 0 et rien n'est enregistré.
import { Wallet, sha256, toUtf8Bytes } from "ethers";
import { connect, accounts } from "./common.mjs";

const { provider, registry } = await connect("universite");
const intruder = new Wallet(accounts.ministere.privateKey, provider);
const docHash = sha256(toUtf8Bytes("faux diplome " + Date.now()));
console.log(`Compte non autorisé : ${intruder.address}`);
console.log(`Possède ISSUER ? ${await registry.hasRole(await registry.ISSUER_ROLE(), intruder.address)}`);
const reg = registry.connect(intruder);
try {
  await reg.issueCertificate.staticCall(docHash);
  console.log("ANOMALIE : la simulation a réussi");
  process.exit(1);
} catch (e) {
  console.log(`Simulation rejetée : ${e.revert?.name}(${(e.revert?.args || []).join(", ")})`);
}
const tx = await reg.issueCertificate(docHash, { gasLimit: 100000 });
const rc = await provider.waitForTransaction(tx.hash);
console.log(`Transaction ${tx.hash} minée au bloc ${rc.blockNumber} — status ${rc.status} (0 = échec) — gasUsed ${rc.gasUsed}`);
const v = await registry.verifyCertificate(docHash);
console.log(`Statut de l'empreinte après la tentative : ${["INCONNU", "VALIDE", "REVOQUE"][Number(v.status)]}`);
process.exit(rc.status === 0 && Number(v.status) === 0 ? 0 : 1);
