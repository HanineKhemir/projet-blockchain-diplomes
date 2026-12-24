// Génère les clés de DÉVELOPPEMENT, les deux genesis (PoW Ethash, PoA Clique)
// et les static-nodes.json. À n'exécuter qu'une fois : les fichiers produits sont versionnés.
// Usage : node network/tools/gen-network.js [difficultePoW_hex]
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const ROOT = path.join(__dirname, "..");
const KEYS = path.join(ROOT, "keys");
const NODES = [
  { name: "universite", ip: "10.42.0.11", p2p: 30303, http: 8042 },
  { name: "ministere", ip: "10.42.0.12", p2p: 30304, http: 8043 },
  { name: "verificateur", ip: "10.42.0.13", p2p: 30305, http: 8044 },
];
const POW_DIFFICULTY = process.argv[2] || "0x200000";
const CLIQUE_PERIOD = 5;

function loadOrCreate(file) {
  const f = path.join(KEYS, file);
  if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim();
  const k = ethers.hexlify(ethers.randomBytes(32)).slice(2);
  fs.writeFileSync(f, k + "\n");
  return k;
}

fs.mkdirSync(KEYS, { recursive: true });
const accounts = {};
const admin = new ethers.Wallet("0x" + loadOrCreate("admin.key"));
accounts.admin = { address: admin.address, privateKey: admin.privateKey };
const enodes = [];
for (const n of NODES) {
  const acc = new ethers.Wallet("0x" + loadOrCreate(`${n.name}.account.key`));
  const nodeKey = loadOrCreate(`${n.name}.nodekey`);
  const pub = new ethers.SigningKey("0x" + nodeKey).publicKey.slice(4); // sans 0x04
  const enode = `enode://${pub}@${n.ip}:${n.p2p}`;
  enodes.push(enode);
  accounts[n.name] = { address: acc.address, privateKey: acc.privateKey, enode, ip: n.ip, p2p: n.p2p, http: n.http };
}
fs.writeFileSync(path.join(KEYS, "password.txt"), "insat-gl5\n");
fs.writeFileSync(path.join(ROOT, "accounts.json"), JSON.stringify(accounts, null, 2) + "\n");
fs.writeFileSync(path.join(ROOT, "static-nodes.json"), JSON.stringify(enodes, null, 2) + "\n");

const alloc = {};
for (const k of Object.keys(accounts)) alloc[accounts[k].address.slice(2).toLowerCase()] = { balance: "0x" + (10n ** 21n).toString(16) }; // 1000 ETH

const forks = {
  homesteadBlock: 0, eip150Block: 0, eip155Block: 0, eip158Block: 0,
  byzantiumBlock: 0, constantinopleBlock: 0, petersburgBlock: 0,
  istanbulBlock: 0, berlinBlock: 0, londonBlock: 0,
};

const pow = {
  config: { chainId: 42, ...forks, ethash: {} },
  nonce: "0x0000000000000042", timestamp: "0x0",
  extraData: "0x", gasLimit: "0x1c9c380", difficulty: POW_DIFFICULTY,
  mixHash: "0x" + "00".repeat(32), coinbase: "0x" + "00".repeat(20), alloc,
};
fs.writeFileSync(path.join(ROOT, "pow", "genesis.json"), JSON.stringify(pow, null, 2) + "\n");

const signers = NODES.map((n) => accounts[n.name].address.slice(2).toLowerCase()).sort();
const poa = {
  config: { chainId: 43, ...forks, clique: { period: CLIQUE_PERIOD, epoch: 30000 } },
  nonce: "0x0", timestamp: "0x0",
  extraData: "0x" + "00".repeat(32) + signers.join("") + "00".repeat(65),
  gasLimit: "0x1c9c380", difficulty: "0x1",
  mixHash: "0x" + "00".repeat(32), coinbase: "0x" + "00".repeat(20), alloc,
};
fs.writeFileSync(path.join(ROOT, "poa", "genesis.json"), JSON.stringify(poa, null, 2) + "\n");
console.log("OK", Object.fromEntries(Object.entries(accounts).map(([k, v]) => [k, v.address])));
