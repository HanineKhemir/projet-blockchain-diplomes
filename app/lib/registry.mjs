// Accès au contrat CertificateRegistry, partagé par les scripts CLI et l'application web.
import { Contract, id } from "ethers";
import { verifyProof } from "./merkle.mjs";

export const STATUS = ["INCONNU", "VALIDE", "REVOQUE"];

/** Identifiant de lot on-chain = keccak256 du libellé (ex. "GL5-2027"). Aucune donnée personnelle. */
export const batchIdOf = (label) => id(label);

export function registryAt(address, abi, runner) {
  return new Contract(address, abi, runner);
}

/**
 * Vérifie un diplôme en lecture seule (eth_call uniquement, aucun compte requis).
 * @param registry  contrat connecté à un simple provider (nœud Vérificateur)
 * @param chainId   chainId du réseau interrogé
 * @param docHash   empreinte SHA-256 du PDF reçu (0x…)
 * @param proofFile contenu du fichier de preuve JSON (diplôme émis par lot) ou null
 * @returns {verdict: "VALIDE"|"REVOQUE"|"INCONNU", detail, ...}
 */
export async function verifyDocument(registry, chainId, docHash, proofFile) {
  const address = (await registry.getAddress()).toLowerCase();
  const out = { docHash, mode: proofFile ? "lot" : "individuel" };
  const fmt = (r) => ({
    issuer: r.issuer,
    issuedAt: Number(r.issuedAt),
    revokedAt: Number(r.revokedAt),
    reason: r.reason,
  });

  if (!proofFile) {
    const r = await registry.verifyCertificate(docHash);
    const verdict = STATUS[Number(r.status)];
    return {
      ...out, verdict, ...fmt(r),
      detail: verdict === "INCONNU" ? "Aucune empreinte enregistrée ne correspond à ce fichier (document modifié ou jamais émis)." : "",
    };
  }

  // Contrôles locaux avant l'appel au contrat : ils donnent un message d'erreur précis.
  const ko = (detail) => ({ ...out, verdict: "INCONNU", detail });
  if (Number(proofFile.chainId) !== Number(chainId)) return ko(`La preuve vise le réseau chainId ${proofFile.chainId}, le nœud interrogé est sur ${chainId}.`);
  if (String(proofFile.contractAddress).toLowerCase() !== address) return ko("La preuve vise un autre contrat que le registre interrogé.");
  if (String(proofFile.docHash).toLowerCase() !== docHash.toLowerCase())
    return ko("L'empreinte du PDF ne correspond pas à celle de la preuve : le document a été modifié ou la preuve appartient à un autre diplôme.");
  if (!Array.isArray(proofFile.proof)) return ko("Fichier de preuve mal formé.");

  const batch = await registry.getBatch(proofFile.batchId);
  if (Number(batch.issuedAt) === 0) return ko("Lot inconnu du registre.");
  if (batch.merkleRoot.toLowerCase() !== String(proofFile.merkleRoot).toLowerCase())
    return ko("La racine de Merkle de la preuve diffère de celle enregistrée sur la blockchain.");

  // Le verdict vient du contrat (MerkleProof) ; le recalcul local sert de contrôle de cohérence.
  let r;
  try {
    r = await registry.verifyBatchCertificate(proofFile.batchId, docHash, proofFile.proof);
  } catch (e) {
    return ko("Preuve de Merkle mal formée : " + (e.shortMessage || e.message));
  }
  const verdict = STATUS[Number(r.status)];
  let localOk = false;
  try { localOk = verifyProof(docHash, proofFile.proof, batch.merkleRoot); } catch { /* preuve mal formée */ }
  return {
    ...out, verdict, ...fmt(r), batchId: proofFile.batchId, batchLabel: proofFile.batchLabel, merkleRoot: batch.merkleRoot,
    batchSize: Number(batch.size), localProofOk: localOk,
    detail: verdict === "INCONNU" ? "Preuve de Merkle incorrecte : elle ne relie pas ce diplôme à la racine du lot." : "",
  };
}

/** Contenu du fichier de preuve JSON remis à chaque diplômé. */
export function makeProofFile({ batchLabel, docHash, proof, merkleRoot, contractAddress, chainId, fileName, txHash }) {
  return {
    version: 1,
    batchId: batchIdOf(batchLabel),
    batchLabel,
    docHash,
    proof,
    merkleRoot,
    contractAddress,
    chainId: Number(chainId),
    hashAlgorithm: "SHA-256",
    leafConvention: "keccak256(keccak256(abi.encode(bytes32 docHash)))",
    pairConvention: "keccak256(sorted(a,b)) — OpenZeppelin MerkleProof",
    fileName,
    txHash,
  };
}
