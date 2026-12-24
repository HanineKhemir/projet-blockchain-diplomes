// Arbre de Merkle du projet — MÊME convention que CertificateRegistry.sol / MerkleProof (OpenZeppelin) :
//   feuille      = keccak256(keccak256(abi.encode(bytes32 empreinteSha256)))   (double hachage)
//   nœud interne = keccak256(min(a,b) ++ max(a,b))                              (paires triées)
// Les feuilles sont triées puis rangées dans un arbre binaire complet stocké en tableau
// (même disposition que @openzeppelin/merkle-tree : la racine obtenue est identique, cf. tests).
// Module ES utilisable tel quel dans Node et dans le navigateur (import map « ethers »).
import { keccak256, concat, getBytes, hexlify } from "ethers";

const cmp = (a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);

/** Feuille associée à une empreinte SHA-256 (0x + 64 hex). abi.encode(bytes32) == les 32 octets. */
export function leafOf(docHash) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(docHash)) throw new Error("empreinte invalide : " + docHash);
  return keccak256(keccak256(docHash));
}

/** Hachage d'une paire, triée (commutatif). */
export function hashPair(a, b) {
  return cmp(a, b) <= 0 ? keccak256(concat([a, b])) : keccak256(concat([b, a]));
}

/** Construit l'arbre. Retourne { root, tree, indexOf(docHash) } ; refuse les doublons. */
export function buildTree(docHashes) {
  if (docHashes.length === 0) throw new Error("lot vide");
  const leaves = docHashes.map((h) => ({ docHash: h.toLowerCase(), leaf: leafOf(h) }));
  leaves.sort((x, y) => cmp(x.leaf, y.leaf));
  for (let i = 1; i < leaves.length; i++)
    if (leaves[i].leaf === leaves[i - 1].leaf) throw new Error("empreinte en double dans le lot : " + leaves[i].docHash);
  const n = leaves.length;
  const tree = new Array(2 * n - 1);
  const pos = new Map();
  leaves.forEach((l, i) => {
    tree[tree.length - 1 - i] = l.leaf;
    pos.set(l.docHash, tree.length - 1 - i);
  });
  for (let i = tree.length - 1 - n; i >= 0; i--) tree[i] = hashPair(tree[2 * i + 1], tree[2 * i + 2]);
  return { root: tree[0], tree, indexOf: (h) => pos.get(h.toLowerCase()) };
}

/** Preuve (liste ordonnée des hashs frères, de la feuille vers la racine). */
export function getProof(t, docHash) {
  let i = t.indexOf(docHash);
  if (i === undefined) throw new Error("empreinte absente du lot");
  const proof = [];
  while (i > 0) {
    proof.push(t.tree[i % 2 === 1 ? i + 1 : i - 1]);
    i = Math.floor((i - 1) / 2);
  }
  return proof;
}

/** Vérification locale d'une preuve (même calcul que MerkleProof.verify). */
export function verifyProof(docHash, proof, root) {
  let h = leafOf(docHash);
  for (const p of proof) h = hashPair(h, p);
  return h.toLowerCase() === root.toLowerCase();
}

/** Empreinte SHA-256 d'un fichier (Uint8Array) -> 0x + 64 hex. Web Crypto : Node >= 18 et navigateurs. */
export async function sha256Hex(bytes) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", getBytes(bytes));
  return hexlify(new Uint8Array(d));
}
