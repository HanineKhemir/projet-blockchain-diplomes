// Outils communs aux scripts CLI (Node >= 18).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JsonRpcProvider } from "ethers";
import { registryAt } from "../lib/registry.mjs";
import { sha256Hex } from "../lib/merkle.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const accounts = JSON.parse(fs.readFileSync(path.join(ROOT, "network", "accounts.json"), "utf8"));
export const RPC = {
  universite: process.env.RPC_UNIVERSITE || "http://127.0.0.1:8042",
  ministere: process.env.RPC_MINISTERE || "http://127.0.0.1:8043",
  verificateur: process.env.RPC_VERIFICATEUR || "http://127.0.0.1:8044",
};

/** Connexion à un nœud + contrat déployé sur le réseau qui tourne (PoW : chainId 42, PoA : 43). */
export async function connect(node) {
  const provider = new JsonRpcProvider(RPC[node], undefined, { polling: true, pollingInterval: 500 });
  const chainId = Number((await provider.getNetwork()).chainId);
  const name = { 42: "pow", 43: "poa" }[chainId];
  const file = path.join(ROOT, "deployments", `${name}.json`);
  if (!name || !fs.existsSync(file)) throw new Error(`Pas de déploiement connu pour chainId ${chainId} (lancez scripts/deploy.js)`);
  const deployment = JSON.parse(fs.readFileSync(file, "utf8"));
  const abi = JSON.parse(fs.readFileSync(path.join(ROOT, "app", "lib", "abi.json"), "utf8"));
  return { provider, chainId, deployment, registry: registryAt(deployment.address, abi, provider), abi };
}

/** Signataire = compte du nœud Université (ISSUER), déverrouillé sur le nœud : la clé ne quitte pas le nœud. */
export async function issuerSigner(provider, address = accounts.universite.address) {
  return provider.getSigner(address);
}

export const hashFile = async (file) => sha256Hex(new Uint8Array(fs.readFileSync(file)));
export const listPdfs = (dir) => fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort().map((f) => path.join(dir, f));
export const date = (t) => (t ? new Date(t * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "-");
