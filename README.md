# Intégrité et authenticité des diplômes sur une blockchain privée

Projet TP — module Blockchain, GL5 (INSAT, 2026-2027).

Groupe : Hanine Khemir, Youssef Khalifa, Oussema Said, Ahmed Amine Bououd.

Un établissement enregistre l'empreinte SHA-256 de chaque diplôme PDF dans un smart contract
(`CertificateRegistry`) déployé sur une blockchain Ethereum privée à trois nœuds. Un recruteur recalcule
l'empreinte du PDF reçu et interroge son propre nœud en lecture seule. Une promotion entière est émise en
une seule transaction grâce à un arbre de Merkle.

Le réseau est étudié dans deux configurations : **Proof of Work (Ethash)** et **Proof of Authority (Clique)**.

## 1. Prérequis et versions

| Outil | Version utilisée | Rôle |
|---|---|---|
| Docker Desktop | 29.x (Compose v2) | fait tourner les trois nœuds |
| **Geth** | **1.11.6-stable** (image `ethereum/client-go:v1.11.6`) | dernière branche qui accepte à la fois Ethash et Clique |
| Node.js | 22.x (≥ 18) | Hardhat, scripts, application |
| Hardhat | 2.30 | compilation, tests, déploiement |
| Solidity | 0.8.24, `evmVersion: "paris"` | les réseaux PoW/Clique ne connaissent pas PUSH0 |
| OpenZeppelin Contracts | 5.6.1 | `AccessControl`, `MerkleProof` |
| ethers | 6.x | scripts et application web |
| Google Chrome | récent | scénarios automatisés (facultatif) |

Geth n'a pas besoin d'être installé sur la machine : il tourne dans les conteneurs.
Pourquoi 1.11.6 : le PoW (Ethash) est retiré à partir de Geth 1.12 et la signature Clique à partir de Geth 1.14.

```bash
git clone https://github.com/HanineKhemir/projet-blockchain-diplomes.git && cd projet-blockchain-diplomes
npm install
```

## 2. Organisation du dépôt

```
network/                 réseau privé
  pow/genesis.json         genesis Ethash (chainId 42, difficulté 0x200000)
  poa/genesis.json         genesis Clique (chainId 43, période 5 s, 3 signataires)
  docker-compose.yml       les trois nœuds (+ pré-génération du DAG en PoW)
  entrypoint.sh            démarrage d'un nœud (init, import du compte, pairs statiques)
  static-nodes.json        enodes des trois nœuds
  accounts.json, keys/     comptes et clés de DÉVELOPPEMENT
  scripts/                 start.sh, stop.sh, check-sync.sh
  tools/gen-network.js     générateur des clés et des deux genesis
contracts/CertificateRegistry.sol
test/CertificateRegistry.test.js       19 tests Hardhat
scripts/deploy.js                      déploiement (pow, poa)
deployments/                           adresses du contrat déployé
app/
  lib/merkle.mjs           arbre et preuves de Merkle (Node + navigateur)
  lib/registry.mjs         logique de vérification partagée
  cli/                     émission, vérification, révocation en ligne de commande
  web/                     application web (délivrance, vérification)
  e2e/scenarios.mjs        scénarios de validation 1 à 6 joués dans l'application web
experiments/               mesures : consensus, gas, résilience, graphiques
results/                   résultats bruts des mesures (JSON, journaux)
samples/                   diplômes PDF fictifs
proofs/                    fichiers de preuve JSON de la promotion fictive
docs/                      rapport, note bibliographique, captures
```

## 3. Le réseau

| Nœud | Acteur | IP (réseau Docker) | P2P | HTTP-RPC (hôte) | Rôle PoW | Rôle PoA |
|---|---|---|---|---|---|---|
| `universite` | Université (émetteur) | 10.42.0.11 | 30303 | 8042 | mineur, compte ISSUER déverrouillé | signataire, compte ISSUER |
| `ministere` | Ministère (contrôle) | 10.42.0.12 | 30304 | 8043 | mineur | signataire |
| `verificateur` | Recruteur | 10.42.0.13 | 30305 | 8044 | mineur, lecture | signataire, lecture |

- PoW : `networkid`/`chainId` **42**. PoA : **43** (un identifiant par réseau, pour qu'une preuve ne soit pas rejouable d'un réseau à l'autre).
- Les deux réseaux utilisent les mêmes ports : **un seul tourne à la fois**.
- Les nœuds sont lancés avec `--nodiscover`. Ils sont reliés par la liste `network/static-nodes.json`.
  Geth 1.11 ignore le fichier `<datadir>/geth/static-nodes.json` (message « deprecated and ignored ») :
  `entrypoint.sh` injecte donc cette liste dans `P2P.StaticNodes` d'un `config.toml`.
- L'HTTP-RPC n'expose que `eth,net,web3`. Les API d'administration (`admin`, `txpool`, `clique`, `personal`)
  ne sont accessibles que par IPC, depuis le conteneur.

### Lancer, vérifier, arrêter

```bash
./network/scripts/start.sh pow        # ou : poa
./network/scripts/check-sync.sh pow   # admin.peers, eth.blockNumber et hash d'un même bloc sur les 3 nœuds
./network/scripts/stop.sh pow         # ajouter --reset pour effacer la chaîne
```

Premier lancement en PoW : le DAG Ethash (époques 0 et 1, environ 2 Go) est généré une fois dans un volume
partagé par les trois nœuds. Cela prend plusieurs minutes ; le minage commence ensuite.

Console d'un nœud :

```bash
docker exec -it pow-universite geth attach /data/geth.ipc
> admin.peers
> eth.blockNumber
> admin.addPeer("enode://…@10.42.0.12:30304")   # alternative manuelle aux pairs statiques
```

### Régénérer les clés et les genesis (facultatif)

```bash
rm network/keys/*.key network/keys/*.nodekey
node network/tools/gen-network.js [difficulté_PoW_hex]
```

> **Attention.** `network/keys/` et `network/accounts.json` contiennent des clés privées **de démonstration**,
> versionnées pour que le réseau soit reproductible. Elles ne protègent rien et ne doivent jamais être
> utilisées ailleurs que sur ce réseau local.

## 4. Smart contract

```bash
npm test             # 19 tests sur le réseau local Hardhat
npm run test:gas     # mêmes tests + rapport hardhat-gas-reporter (results/gas-report.txt)
```

Déploiement (le réseau visé doit tourner) :

```bash
npm run deploy:pow   # écrit deployments/pow.json
npm run deploy:poa   # écrit deployments/poa.json
```

Le déployeur (compte `admin`) reçoit `DEFAULT_ADMIN_ROLE` (ADMIN) ; le compte du nœud Université reçoit
`ISSUER_ROLE`. Si la chaîne est effacée (`stop.sh --reset`), il faut redéployer.

### Convention de l'arbre de Merkle

Identique dans le contrat (`MerkleProof` d'OpenZeppelin) et dans l'application (`app/lib/merkle.mjs`) :

- feuille = `keccak256(bytes.concat(keccak256(abi.encode(empreinteSHA256))))` (double hachage) ;
- nœud interne = `keccak256(min(a,b) ++ max(a,b))` (paires triées) ;
- feuilles triées, arbre binaire complet : même racine que `@openzeppelin/merkle-tree` (vérifié par un test).

## 5. Application

### Application web

```bash
npm run app          # http://127.0.0.1:8080/
```

- **Délivrance** (`/issuer.html`, nœud Université, port 8042) : sélection des PDF, empreintes SHA-256,
  émission individuelle ou par lot, téléchargement d'un fichier de preuve JSON par diplômé, révocation.
- **Vérification** (`/verifier.html`, nœud Vérificateur, port 8044) : PDF (+ preuve JSON pour un lot),
  résultat **Valide**, **Révoqué** ou **Inconnu / invalide**. Uniquement des `eth_call` : ni compte, ni gas.

Les PDF ne quittent pas le navigateur.

### Ligne de commande

```bash
node app/cli/make-samples.mjs                                   # promotion fictive de 12 PDF
node app/cli/issue.mjs single samples/individuel/diplome-individuel-A.pdf
node app/cli/issue.mjs batch samples/promotion-GL5-2027 GL5-2027   # racine + preuves JSON dans proofs/
node app/cli/verify.mjs <diplome.pdf> [preuve.json]             # code retour 0 valide, 2 révoqué, 3 inconnu
node app/cli/revoke.mjs <diplome.pdf> "motif" [preuve.json]
node app/cli/unauthorized.mjs                                   # un compte sans rôle ISSUER tente d'émettre
```

Un fichier de preuve contient : `batchId`, `batchLabel`, `docHash` (SHA-256), `proof` (liste ordonnée),
`merkleRoot`, `contractAddress`, `chainId`.

### Scénarios de validation

```bash
npm run scenarios    # scénarios 1 à 6 dans l'application web (Chrome), captures dans docs/captures/
```

| # | Scénario | Comment le rejouer |
|---|---|---|
| 1 | diplôme émis par l'Université, vérifié sur le nœud Vérificateur | `npm run scenarios` ou les deux pages web |
| 2 | PDF modifié rejeté | idem |
| 3 | diplôme révoqué identifié | idem |
| 4 | compte non autorisé | idem, et `node app/cli/unauthorized.mjs` |
| 5 | diplôme émis par lot vérifié par preuve de Merkle | idem |
| 6 | preuve de Merkle modifiée rejetée | idem |
| 7 | nœud arrêté puis redémarré | `./experiments/resilience.sh pow` (T1) |
| 8 | partition réseau puis reconnexion | `./experiments/resilience.sh pow` (T3) |

## 6. Mesures

Le réseau visé doit tourner et le contrat doit y être déployé.

```bash
node experiments/measure-consensus.mjs 30 20   # temps de bloc, délai de confirmation, CPU -> results/<réseau>/consensus.json
npm run gas                                    # gas pour N = 1, 10, 50, 100 -> results/gas-hardhat.json
npx hardhat run experiments/gas-benchmark.js --network poa
./experiments/resilience.sh poa                # arrêt/redémarrage, déconnexion, partition, signataires -> results/poa/resilience.log
python3 -m venv .venv && .venv/bin/pip install -r experiments/requirements.txt
.venv/bin/python experiments/plots.py          # graphiques -> docs/figures/
node docs/make-terminal-captures.mjs poa        # captures de terminal -> docs/captures/term-*.png (aussi : local, pow)
node docs/build-report.mjs                     # rapport -> docs/rapport.pdf (Chrome requis)
```

## 7. Livrables

- Rapport de faisabilité : `docs/rapport.pdf`
- Note bibliographique : `docs/note-bibliographique.md`
- Résultats bruts : `results/`
- Script de la vidéo de démonstration : `docs/script-video.md`
