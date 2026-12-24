// Déploie CertificateRegistry : npx hardhat run scripts/deploy.js --network pow|poa
// Le déployeur (compte admin) reçoit ADMIN ; le compte du nœud Université reçoit ISSUER.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const accounts = require("../network/accounts.json");

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  const issuer = network.name === "hardhat" ? (await ethers.getSigners())[1].address : accounts.universite.address;
  const { chainId } = await ethers.provider.getNetwork();
  console.log(`Réseau ${network.name} (chainId ${chainId}) — déployeur/ADMIN ${deployer.address} — ISSUER ${issuer}`);

  const t0 = Date.now();
  const registry = await (await ethers.getContractFactory("CertificateRegistry")).deploy(deployer.address, issuer);
  const receipt = await registry.deploymentTransaction().wait();
  const address = await registry.getAddress();
  console.log(`CertificateRegistry déployé : ${address} (bloc ${receipt.blockNumber}, gas ${receipt.gasUsed}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);

  const out = {
    network: network.name,
    chainId: Number(chainId),
    address,
    deployer: deployer.address,
    issuer,
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    deployedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.join(__dirname, "..", "deployments"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "deployments", `${network.name}.json`), JSON.stringify(out, null, 2) + "\n");
  // ABI pour l'application web
  const artifact = await hre.artifacts.readArtifact("CertificateRegistry");
  fs.writeFileSync(path.join(__dirname, "..", "app", "lib", "abi.json"), JSON.stringify(artifact.abi, null, 2) + "\n");
}

main().catch((e) => { console.error(e); process.exit(1); });
