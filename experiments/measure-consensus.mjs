#!/usr/bin/env node
// Mesures de l'étape 1 / 4.A sur le réseau qui tourne (PoW ou PoA) :
//   - temps entre deux blocs (BLOCKS intervalles, d'après l'horodatage des blocs et l'heure d'arrivée locale) ;
//   - délai de confirmation d'une transaction (TXS émissions de diplôme, envoi -> reçu, 1 confirmation) ;
//   - charge CPU de chaque nœud (docker stats, CPU_SAMPLES échantillons) pendant ces mesures.
//   node experiments/measure-consensus.mjs [blocs=30] [transactions=20]
// Résultat : results/<réseau>/consensus.json
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { sha256, toUtf8Bytes } from "ethers";
import { connect, issuerSigner, ROOT } from "../app/cli/common.mjs";
import { stats } from "./stats.mjs";

const BLOCKS = Number(process.argv[2] || 30);
const TXS = Number(process.argv[3] || 20);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { provider, chainId, registry } = await connect("universite");
const net = chainId === 42 ? "pow" : "poa";
const NODES = ["universite", "ministere", "verificateur"];
const genesis = JSON.parse(fs.readFileSync(path.join(ROOT, "network", net, "genesis.json"), "utf8"));

// --- CPU : échantillonnage en tâche de fond pendant toute la mesure
const cpu = Object.fromEntries(NODES.map((n) => [n, []]));
let sampling = true;
const sampler = (async () => {
  while (sampling) {
    try {
      const out = execFileSync("docker", ["stats", "--no-stream", "--format", "{{.Name}} {{.CPUPerc}}", ...NODES.map((n) => `${net}-${n}`)], { encoding: "utf8" });
      for (const line of out.trim().split("\n")) {
        const [name, pct] = line.split(" ");
        cpu[name.replace(`${net}-`, "")].push(parseFloat(pct));
      }
    } catch { /* conteneur momentanément indisponible */ }
    await sleep(3000);
  }
})();

// --- Temps de bloc
console.log(`[${net}] observation de ${BLOCKS} intervalles de bloc…`);
const seen = [];
let last = await provider.getBlockNumber();
while (seen.length < BLOCKS + 1) {
  const n = await provider.getBlockNumber();
  for (let b = last + 1; b <= n; b++) {
    const blk = await provider.getBlock(b);
    seen.push({ number: b, timestamp: blk.timestamp, arrival: Date.now() / 1000, miner: blk.miner, difficulty: blk.difficulty.toString() });
  }
  last = n;
  await sleep(100);
}
const byTimestamp = seen.slice(1).map((b, i) => b.timestamp - seen[i].timestamp);
const byArrival = seen.slice(1).map((b, i) => b.arrival - seen[i].arrival);

// --- Délai de confirmation
console.log(`[${net}] ${TXS} transactions issueCertificate (envoi -> reçu)…`);
const reg = registry.connect(await issuerSigner(provider));
const confirm = [];
for (let i = 0; i < TXS; i++) {
  await sleep(Math.random() * 4000); // décorrèle l'envoi du rythme des blocs
  const h = sha256(toUtf8Bytes(`mesure-${net}-${Date.now()}-${i}`));
  const t0 = Date.now();
  const tx = await reg.issueCertificate(h);
  let rc = null;
  while (!rc) { rc = await provider.getTransactionReceipt(tx.hash); if (!rc) await sleep(50); }
  confirm.push({ seconds: (Date.now() - t0) / 1000, block: rc.blockNumber, gasUsed: rc.gasUsed.toString() });
}
sampling = false;
await sampler;

const result = {
  network: net,
  chainId,
  date: new Date().toISOString(),
  conditions: {
    machine: `${os.cpus()[0].model}, ${os.cpus().length} cœurs, ${Math.round(os.totalmem() / 2 ** 30)} Go RAM, ${os.type()} ${os.release()} (${os.arch()})`,
    docker: execFileSync("docker", ["version", "--format", "Docker {{.Server.Version}}, {{.Server.Os}}/{{.Server.Arch}}"], { encoding: "utf8" }).trim(),
    dockerResources: execFileSync("docker", ["info", "--format", "{{.NCPU}} CPU, {{.MemTotal}} octets de RAM alloués à la VM Docker"], { encoding: "utf8" }).trim(),
    geth: execFileSync("docker", ["exec", `${net}-universite`, "geth", "version"], { encoding: "utf8" }).split("\n").filter((l) => /Version|Architecture|Go Version/.test(l)).join(" ; "),
    consensus: net === "pow" ? `Ethash, difficulté du genesis ${genesis.difficulty} (${parseInt(genesis.difficulty, 16)}), 1 thread de minage par nœud, 3 mineurs` : `Clique, période ${genesis.config.clique.period} s, 3 signataires`,
    difficultyDuringRun: net === "pow" ? stats(seen.map((b) => Number(b.difficulty))) : undefined,
  },
  blockTime: { byTimestamp: stats(byTimestamp), byArrival: stats(byArrival), samplesTimestamp: byTimestamp, samplesArrival: byArrival.map((x) => Math.round(x * 100) / 100) },
  blocksByMiner: seen.slice(1).reduce((m, b) => ((m[b.miner] = (m[b.miner] || 0) + 1), m), {}),
  confirmation: { ...stats(confirm.map((c) => c.seconds)), samples: confirm },
  cpuPercent: Object.fromEntries(NODES.map((n) => [n, { ...stats(cpu[n]), samples: cpu[n] }])),
  cpuNote: "docker stats : 100 % = un cœur entièrement occupé",
};
const out = path.join(ROOT, "results", net);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "consensus.json"), JSON.stringify(result, null, 2) + "\n");
console.log(`temps de bloc (horodatage) : ${result.blockTime.byTimestamp.mean} ± ${result.blockTime.byTimestamp.sd} s`);
console.log(`confirmation               : ${result.confirmation.mean} ± ${result.confirmation.sd} s (n=${TXS})`);
for (const n of NODES) console.log(`CPU ${n.padEnd(12)} : ${result.cpuPercent[n].mean} ± ${result.cpuPercent[n].sd} % (n=${result.cpuPercent[n].n})`);
