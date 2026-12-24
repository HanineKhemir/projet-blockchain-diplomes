// Coût d'émission (étape 4.B) : gasUsed lu dans les reçus de transaction.
//   npx hardhat run experiments/gas-benchmark.js                  (réseau Hardhat local)
//   npx hardhat run experiments/gas-benchmark.js --network poa    (réseau privé ; SIZES=1,10 pour réduire)
// Pour chaque taille N : N émissions individuelles (somme des gasUsed) contre UNE émission par lot (racine de Merkle).
// Un contrat neuf est déployé pour la mesure. Résultat : results/gas-<réseau>.json
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const merkle = await import("../app/lib/merkle.mjs");
  const SIZES = (process.env.SIZES || "1,10,50,100").split(",").map(Number);
  const [admin] = await ethers.getSigners();
  // Signataire n°2 : compte Hardhat n°1 en local, compte ISSUER du nœud Université sur les réseaux privés.
  const issuer = (await ethers.getSigners())[1];
  const issuerAddr = await issuer.getAddress();
  const registry = await (await ethers.getContractFactory("CertificateRegistry")).deploy(admin.address, issuerAddr);
  const deployGas = (await registry.deploymentTransaction().wait()).gasUsed;
  const reg = registry.connect(issuer);
  const sha = (s) => ethers.sha256(ethers.toUtf8Bytes(s));
  const rows = [];
  for (const n of SIZES) {
    const hashes = Array.from({ length: n }, (_, i) => sha(`gas-${n}-${i}`));
    // N émissions individuelles : envoyées ensemble puis attendues (une transaction par diplôme).
    const txs = [];
    let nonce = await ethers.provider.getTransactionCount(issuerAddr, "pending");
    for (const h of hashes) txs.push(await reg.issueCertificate(h, { nonce: nonce++ }));
    const gasEach = [];
    for (const tx of txs) gasEach.push((await tx.wait()).gasUsed);
    const individual = gasEach.reduce((a, b) => a + b, 0n);
    // Une émission par lot pour la même promotion.
    const tree = merkle.buildTree(hashes);
    const rc = await (await reg.issueBatch(ethers.id(`gas-lot-${n}`), tree.root, n)).wait();
    // Révocations (pour information) : individuelle et dans un lot.
    const rv1 = await (await reg.revokeCertificate(hashes[0], "mesure de gas")).wait();
    const last = hashes[n - 1];
    const proof = merkle.getProof(tree, last);
    const rv2 = n > 1 ? await (await reg.revokeBatchCertificate(ethers.id(`gas-lot-${n}`), last, proof, "mesure de gas")).wait() : null;
    const row = {
      n,
      individualTotal: individual.toString(),
      individualFirst: gasEach[0].toString(),
      individualMin: gasEach.reduce((a, b) => (a < b ? a : b)).toString(),
      individualMax: gasEach.reduce((a, b) => (a > b ? a : b)).toString(),
      batch: rc.gasUsed.toString(),
      ratio: Math.round((Number(individual) / Number(rc.gasUsed)) * 100) / 100,
      proofLength: proof.length,
      revokeIndividual: rv1.gasUsed.toString(),
      revokeInBatch: rv2 ? rv2.gasUsed.toString() : null,
    };
    rows.push(row);
    console.log(`N=${String(n).padStart(3)} individuel=${row.individualTotal.padStart(8)} lot=${row.batch} rapport=${row.ratio} preuve=${row.proofLength} hashs`);
  }
  const out = { network: network.name, chainId: Number((await ethers.provider.getNetwork()).chainId), date: new Date().toISOString(), deployGas: deployGas.toString(), compiler: "solc 0.8.24, optimizer 200 runs, evmVersion paris", rows };
  fs.mkdirSync(path.join(__dirname, "..", "results"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "results", `gas-${network.name}.json`), JSON.stringify(out, null, 2) + "\n");
}

main().catch((e) => { console.error(e); process.exit(1); });
