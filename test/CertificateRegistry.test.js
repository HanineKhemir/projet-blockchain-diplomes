const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");

const Status = { Unknown: 0n, Valid: 1n, Revoked: 2n };
// Empreinte SHA-256 d'un « diplôme » fictif (contenu arbitraire).
const sha = (s) => ethers.sha256(ethers.toUtf8Bytes(s));
const batchIdOf = (label) => ethers.id(label);

describe("CertificateRegistry", function () {
  let merkle; // bibliothèque de l'application (module ES)
  before(async () => {
    merkle = await import("../app/lib/merkle.mjs");
  });

  async function deploy() {
    const [admin, issuer, stranger, other] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("CertificateRegistry");
    const registry = await Registry.deploy(admin.address, issuer.address);
    return { registry, admin, issuer, stranger, other };
  }

  // Promotion fictive de 10 diplômes, arbre construit par l'application.
  async function deployWithBatch() {
    const ctx = await deploy();
    const hashes = Array.from({ length: 10 }, (_, i) => sha(`diplome-GL5-${i}`));
    const tree = merkle.buildTree(hashes);
    const batchId = batchIdOf("GL5-2027");
    await ctx.registry.connect(ctx.issuer).issueBatch(batchId, tree.root, hashes.length);
    return { ...ctx, hashes, tree, batchId };
  }

  describe("Rôles", function () {
    it("le déployeur est ADMIN, le compte Université est ISSUER", async function () {
      const { registry, admin, issuer, stranger } = await loadFixture(deploy);
      expect(await registry.hasRole(await registry.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(true);
      expect(await registry.hasRole(await registry.ISSUER_ROLE(), issuer.address)).to.equal(true);
      expect(await registry.hasRole(await registry.ISSUER_ROLE(), admin.address)).to.equal(false);
      expect(await registry.hasRole(await registry.ISSUER_ROLE(), stranger.address)).to.equal(false);
    });

    it("ADMIN peut accorder puis retirer le rôle ISSUER ; un autre compte ne le peut pas", async function () {
      const { registry, admin, stranger, other } = await loadFixture(deploy);
      const ISSUER = await registry.ISSUER_ROLE();
      await expect(registry.connect(stranger).grantRole(ISSUER, other.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
      await registry.connect(admin).grantRole(ISSUER, other.address);
      await registry.connect(other).issueCertificate(sha("a"));
      await registry.connect(admin).revokeRole(ISSUER, other.address);
      await expect(registry.connect(other).issueCertificate(sha("b")))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });

  describe("Émission individuelle", function () {
    it("[T1] émet un diplôme et déclenche CertificateIssued", async function () {
      const { registry, issuer } = await loadFixture(deploy);
      const h = sha("diplome-1");
      await expect(registry.connect(issuer).issueCertificate(h))
        .to.emit(registry, "CertificateIssued")
        .withArgs(h, issuer.address, (t) => t > 0n);
    });

    it("[T2] rejette une double émission de la même empreinte", async function () {
      const { registry, issuer } = await loadFixture(deploy);
      const h = sha("diplome-1");
      await registry.connect(issuer).issueCertificate(h);
      await expect(registry.connect(issuer).issueCertificate(h))
        .to.be.revertedWithCustomError(registry, "CertificateAlreadyIssued")
        .withArgs(h);
    });

    it("[T3] rejette l'émission par un compte non autorisé (y compris ADMIN sans rôle ISSUER)", async function () {
      const { registry, admin, stranger } = await loadFixture(deploy);
      const ISSUER = await registry.ISSUER_ROLE();
      await expect(registry.connect(stranger).issueCertificate(sha("x")))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(stranger.address, ISSUER);
      await expect(registry.connect(admin).issueCertificate(sha("x")))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
      await expect(registry.connect(stranger).issueBatch(batchIdOf("L"), sha("root"), 3))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });

    it("rejette l'empreinte nulle", async function () {
      const { registry, issuer } = await loadFixture(deploy);
      await expect(registry.connect(issuer).issueCertificate(ethers.ZeroHash))
        .to.be.revertedWithCustomError(registry, "InvalidHash");
    });
  });

  describe("Vérification individuelle", function () {
    it("[T4] un diplôme émis est Valide ; une empreinte inconnue (PDF modifié) est Inconnue", async function () {
      const { registry, issuer, stranger } = await loadFixture(deploy);
      const h = sha("diplome-1");
      await registry.connect(issuer).issueCertificate(h);
      const r = await registry.connect(stranger).verifyCertificate(h);
      expect(r.status).to.equal(Status.Valid);
      expect(r.issuer).to.equal(issuer.address);
      expect(r.issuedAt).to.be.greaterThan(0n);
      expect(r.revokedAt).to.equal(0n);
      const u = await registry.verifyCertificate(sha("diplome-1 modifié"));
      expect(u.status).to.equal(Status.Unknown);
      expect(u.issuer).to.equal(ethers.ZeroAddress);
    });

    it("les fonctions de vérification sont view (appelables sans transaction)", async function () {
      const { registry } = await loadFixture(deploy);
      for (const f of ["verifyCertificate", "verifyBatchCertificate", "getBatch"])
        expect(registry.interface.getFunction(f).stateMutability).to.equal("view");
      expect(registry.interface.getFunction("leafOf").stateMutability).to.equal("pure");
    });
  });

  describe("Révocation", function () {
    it("[T5] révoque un diplôme avec un motif tracé dans l'événement", async function () {
      const { registry, issuer } = await loadFixture(deploy);
      const h = sha("diplome-1");
      await registry.connect(issuer).issueCertificate(h);
      await expect(registry.connect(issuer).revokeCertificate(h, "fraude avérée"))
        .to.emit(registry, "CertificateRevoked")
        .withArgs(h, ethers.ZeroHash, issuer.address, "fraude avérée", (t) => t > 0n);
    });

    it("[T6] un diplôme révoqué est vérifié comme Révoqué, avec son motif", async function () {
      const { registry, issuer } = await loadFixture(deploy);
      const h = sha("diplome-1");
      await registry.connect(issuer).issueCertificate(h);
      await registry.connect(issuer).revokeCertificate(h, "erreur administrative");
      const r = await registry.verifyCertificate(h);
      expect(r.status).to.equal(Status.Revoked);
      expect(r.reason).to.equal("erreur administrative");
      expect(r.revokedAt).to.be.greaterThan(0n);
    });

    it("rejette : révocation non autorisée, diplôme inconnu, motif vide, double révocation", async function () {
      const { registry, issuer, stranger } = await loadFixture(deploy);
      const h = sha("diplome-1");
      await registry.connect(issuer).issueCertificate(h);
      await expect(registry.connect(stranger).revokeCertificate(h, "x"))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
      await expect(registry.connect(issuer).revokeCertificate(sha("inconnu"), "x"))
        .to.be.revertedWithCustomError(registry, "CertificateNotFound");
      await expect(registry.connect(issuer).revokeCertificate(h, ""))
        .to.be.revertedWithCustomError(registry, "EmptyReason");
      await registry.connect(issuer).revokeCertificate(h, "x");
      await expect(registry.connect(issuer).revokeCertificate(h, "y"))
        .to.be.revertedWithCustomError(registry, "CertificateAlreadyRevoked");
    });
  });

  describe("Émission par lot et preuves de Merkle", function () {
    it("enregistre la racine, déclenche BatchIssued, refuse un identifiant de lot déjà utilisé", async function () {
      const { registry, issuer } = await loadFixture(deploy);
      const hashes = [sha("a"), sha("b"), sha("c")];
      const tree = merkle.buildTree(hashes);
      const id = batchIdOf("GL5-2027");
      await expect(registry.connect(issuer).issueBatch(id, tree.root, 3))
        .to.emit(registry, "BatchIssued")
        .withArgs(id, tree.root, issuer.address, 3, (t) => t > 0n);
      const b = await registry.getBatch(id);
      expect(b.merkleRoot).to.equal(tree.root);
      expect(b.size).to.equal(3n);
      await expect(registry.connect(issuer).issueBatch(id, tree.root, 3))
        .to.be.revertedWithCustomError(registry, "BatchAlreadyIssued");
      await expect(registry.connect(issuer).issueBatch(batchIdOf("vide"), tree.root, 0))
        .to.be.revertedWithCustomError(registry, "EmptyBatch");
    });

    it("convention identique : application == @openzeppelin/merkle-tree == contrat", async function () {
      const { registry } = await loadFixture(deploy);
      for (const n of [1, 2, 3, 7, 10, 33]) {
        const hashes = Array.from({ length: n }, (_, i) => sha(`conv-${n}-${i}`));
        const tree = merkle.buildTree(hashes);
        const oz = StandardMerkleTree.of(hashes.map((h) => [h]), ["bytes32"]);
        expect(tree.root, `racine n=${n}`).to.equal(oz.root);
        expect(merkle.leafOf(hashes[0])).to.equal(await registry.leafOf(hashes[0]));
        for (const [i, v] of oz.entries()) expect(merkle.getProof(tree, v[0])).to.deep.equal(oz.getProof(i));
      }
    });

    it("[T7] une preuve de Merkle valide est acceptée pour chacun des 10 diplômes du lot", async function () {
      const { registry, hashes, tree, batchId, issuer, stranger } = await loadFixture(deployWithBatch);
      for (const h of hashes) {
        const proof = merkle.getProof(tree, h);
        expect(merkle.verifyProof(h, proof, tree.root)).to.equal(true);
        const r = await registry.connect(stranger).verifyBatchCertificate(batchId, h, proof);
        expect(r.status).to.equal(Status.Valid);
        expect(r.issuer).to.equal(issuer.address);
      }
    });

    it("[T8] une preuve de Merkle incorrecte est rejetée", async function () {
      const { registry, hashes, tree, batchId } = await loadFixture(deployWithBatch);
      const h = hashes[3];
      const proof = merkle.getProof(tree, h);
      // 1) un élément de la preuve est altéré
      const tampered = [...proof];
      tampered[0] = ethers.keccak256(tampered[0]);
      expect((await registry.verifyBatchCertificate(batchId, h, tampered)).status).to.equal(Status.Unknown);
      expect(merkle.verifyProof(h, tampered, tree.root)).to.equal(false);
      // 2) preuve d'un autre diplôme
      expect((await registry.verifyBatchCertificate(batchId, h, merkle.getProof(tree, hashes[4]))).status).to.equal(Status.Unknown);
      // 3) preuve tronquée, preuve vide
      expect((await registry.verifyBatchCertificate(batchId, h, proof.slice(1))).status).to.equal(Status.Unknown);
      expect((await registry.verifyBatchCertificate(batchId, h, [])).status).to.equal(Status.Unknown);
      // 4) bonne preuve mais PDF modifié (empreinte différente)
      expect((await registry.verifyBatchCertificate(batchId, sha("diplome falsifié"), proof)).status).to.equal(Status.Unknown);
      // 5) bonne preuve mais lot inconnu
      expect((await registry.verifyBatchCertificate(batchIdOf("autre-lot"), h, proof)).status).to.equal(Status.Unknown);
    });

    it("un nœud interne de l'arbre ne peut pas être présenté comme un diplôme (double hachage des feuilles)", async function () {
      const { registry, tree, batchId } = await loadFixture(deployWithBatch);
      // tree.tree[1] est un nœud interne ; son frère tree.tree[2] en serait la « preuve ».
      const r = await registry.verifyBatchCertificate(batchId, tree.tree[1], [tree.tree[2]]);
      expect(r.status).to.equal(Status.Unknown);
    });

    it("révoque un seul diplôme du lot : les autres restent valides", async function () {
      const { registry, hashes, tree, batchId, issuer, stranger } = await loadFixture(deployWithBatch);
      const h = hashes[2];
      const proof = merkle.getProof(tree, h);
      await expect(registry.connect(stranger).revokeBatchCertificate(batchId, h, proof, "plagiat"))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
      await expect(registry.connect(issuer).revokeBatchCertificate(batchId, sha("hors lot"), proof, "plagiat"))
        .to.be.revertedWithCustomError(registry, "InvalidMerkleProof");
      await expect(registry.connect(issuer).revokeBatchCertificate(batchIdOf("inconnu"), h, proof, "plagiat"))
        .to.be.revertedWithCustomError(registry, "BatchNotFound");
      await expect(registry.connect(issuer).revokeBatchCertificate(batchId, h, proof, "plagiat"))
        .to.emit(registry, "CertificateRevoked")
        .withArgs(h, batchId, issuer.address, "plagiat", (t) => t > 0n);
      const r = await registry.verifyBatchCertificate(batchId, h, proof);
      expect(r.status).to.equal(Status.Revoked);
      expect(r.reason).to.equal("plagiat");
      for (const o of hashes.filter((x) => x !== h))
        expect((await registry.verifyBatchCertificate(batchId, o, merkle.getProof(tree, o))).status).to.equal(Status.Valid);
      await expect(registry.connect(issuer).revokeBatchCertificate(batchId, h, proof, "bis"))
        .to.be.revertedWithCustomError(registry, "CertificateAlreadyRevoked");
    });
  });

  describe("Bibliothèque Merkle de l'application", function () {
    it("refuse un lot vide, une empreinte en double, une empreinte mal formée", async function () {
      expect(() => merkle.buildTree([])).to.throw("lot vide");
      expect(() => merkle.buildTree([sha("a"), sha("a")])).to.throw("double");
      expect(() => merkle.leafOf("0x1234")).to.throw("invalide");
    });

    it("sha256Hex donne l'empreinte SHA-256 standard", async function () {
      const bytes = ethers.toUtf8Bytes("abc");
      expect(await merkle.sha256Hex(bytes)).to.equal("0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    });
  });
});
