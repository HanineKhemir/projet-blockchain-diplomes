// Code commun aux deux pages : configuration, connexion au nœud, lecture de fichiers.
import { JsonRpcProvider } from "ethers";
import { registryAt } from "/lib/registry.mjs";
import { sha256Hex } from "/lib/merkle.mjs";

export const $ = (id) => document.getElementById(id);
export const short = (h) => h.slice(0, 10) + "…" + h.slice(-8);
export const date = (t) => (t ? new Date(t * 1000).toLocaleString("fr-FR") : "—");

/** Connexion à un nœud ("universite" ou "verificateur") et au contrat déployé sur le réseau actif. */
export async function connect(node) {
  const cfg = await (await fetch("/config.json")).json();
  const abi = await (await fetch("/lib/abi.json")).json();
  const provider = new JsonRpcProvider(cfg.rpc[node], undefined, { polling: true, pollingInterval: 500 });
  const chainId = Number((await provider.getNetwork()).chainId);
  const deployment = cfg.deployments[chainId];
  if (!deployment) throw new Error(`Aucun contrat déployé connu pour le réseau chainId ${chainId}`);
  const block = await provider.getBlockNumber();
  const el = $("net");
  if (el) el.textContent = `nœud ${node} · ${cfg.rpc[node]} · chainId ${chainId} (${chainId === 42 ? "PoW Ethash" : "PoA Clique"}) · bloc ${block} · contrat ${short(deployment.address)}`;
  return { cfg, provider, chainId, deployment, registry: registryAt(deployment.address, abi, provider) };
}

export async function hashFileInput(file) {
  return sha256Hex(new Uint8Array(await file.arrayBuffer()));
}

export function downloadLink(name, obj) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2) + "\n"], { type: "application/json" }));
  a.download = name;
  a.textContent = name;
  return a;
}

/** Message lisible pour une erreur de transaction (erreurs personnalisées du contrat incluses). */
export function explain(e, registry) {
  const data = e?.data ?? e?.info?.error?.data ?? e?.error?.data;
  if (data && registry) {
    try {
      const d = registry.interface.parseError(data);
      if (d) return `Transaction rejetée par le contrat : ${d.name}(${d.args.map(String).join(", ")})`;
    } catch { /* erreur non décodable */ }
  }
  return e?.shortMessage || e?.info?.error?.message || e?.message || String(e);
}
