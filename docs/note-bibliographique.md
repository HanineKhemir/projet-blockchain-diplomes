# Note bibliographique — vérification des diplômes par blockchain

Projet TP Blockchain, GL5 — livrable de la semaine 1.

## 1. Le problème

Un diplôme numérique est un fichier : il se copie et se modifie sans laisser de trace. Pour s'assurer
qu'un diplôme est authentique, un recruteur doit aujourd'hui contacter l'établissement qui l'a délivré.
La démarche est lente, dépend de la disponibilité de l'établissement et ne passe pas à l'échelle.

La revue systématique d'Alammary et al. [6] a analysé 31 articles sur l'usage de la blockchain dans
l'éducation. L'émission et la vérification des certificats académiques y apparaissent comme l'usage
principal, devant le partage des compétences et des acquis d'apprentissage. Les auteurs relèvent comme
bénéfices la sécurité, la baisse des coûts, la confiance et la transparence ; comme difficultés, la
sécurité, la vie privée, le coût, le passage à l'échelle et la disponibilité des données.

Le rapport du Centre commun de recherche de la Commission européenne, *Blockchain in Education* [3],
présente les principes de la blockchain du point de vue de l'éducation et propose huit scénarios
d'application. Il souligne que la technologie peut à la fois bousculer les pratiques des institutions et
donner plus d'autonomie aux apprenants.

## 2. Blockcerts

Blockcerts [1] est un standard ouvert pour émettre et vérifier des documents officiels à l'aide d'une
blockchain. La boîte à outils libre a été développée en 2016 par Learning Machine et le MIT Media Lab [2].
Elle a d'abord visé Bitcoin, puis a été étendue à Ethereum ; le standard se veut indépendant de la chaîne.

**Ancrage par lot.** L'émetteur calcule l'empreinte de chaque certificat, construit un arbre de Merkle et
inscrit la seule racine dans une transaction (champ `OP_RETURN` sur Bitcoin). Chaque diplômé reçoit son
certificat accompagné de sa preuve de Merkle. Aucune donnée personnelle n'est écrite sur la chaîne. Une
seule transaction couvre tout le lot ; sur Bitcoin, la taille du lot est bornée par la taille maximale
d'une transaction (environ 2 000 destinataires d'après la documentation de `cert-issuer`).

**Vérification.** Le vérificateur contrôle l'intégrité (la preuve de Merkle relie l'empreinte du certificat
à la racine lue dans la transaction), l'authenticité (la transaction vient bien d'une clé de l'émetteur,
valide à la date d'émission), l'absence de révocation et l'absence d'expiration.

**Révocation.** L'émetteur publie une liste de révocation à une adresse HTTP. Un certificat peut être
révoqué seul, sans réémettre le lot. La révocation n'est donc pas inscrite sur la chaîne : elle dépend
d'un serveur tenu par l'émetteur.

**Ce que nous en retenons.** Notre émission par lot reprend le même principe : une racine de Merkle par
promotion et une preuve par diplômé. Nous nous en écartons sur la révocation : elle est enregistrée dans le
smart contract, avec son motif et un événement. Le recruteur n'a donc besoin que de son propre nœud, et
l'historique des révocations ne peut pas être réécrit.

## 3. EBSI

L'European Blockchain Services Infrastructure (EBSI) [4] est une initiative conjointe de la Commission
européenne et des États membres, portée par l'European Blockchain Partnership (déclaration signée en 2018).
Elle construit une infrastructure blockchain pour les services publics européens. Depuis 2024, elle est
opérée par le consortium Europeum-EDIC. Le réseau est pair-à-pair et chaque nœud est tenu par une
organisation indépendante.

Les diplômes font partie des premiers cas d'usage, avec la notarisation, l'identité numérique européenne et
le partage de données de confiance. L'objectif affiché est de rendre aux citoyens le contrôle de leurs
titres. L'exemple donné par EBSI est celui d'un diplôme émis en Grèce et vérifié pour une admission en
Espagne.

L'approche est différente de celle de Blockcerts. EBSI s'appuie sur les identifiants décentralisés (DID, au
sens de la spécification du W3C) et sur les *verifiable credentials* [5]. Le diplôme est une attestation
signée, conservée dans le portefeuille du diplômé. Le registre ne contient pas le diplôme : il sert à
ancrer des preuves cryptographiques et à tenir un registre des émetteurs de confiance. Les personnes morales
ont un identifiant `did:ebsi` inscrit au registre ; les personnes physiques utilisent `did:key`, qui reste
dans leur portefeuille.

**Ce que nous en retenons.** EBSI montre le modèle cible à l'échelle d'un continent : réseau à
permissions, nœuds tenus par des acteurs publics, registre des émetteurs autorisés. Notre réseau à trois
nœuds (Université, Ministère, Vérificateur) et notre rôle `ISSUER` en sont une version réduite. La gestion
complète des identités (SSI/DID) reste hors du périmètre du projet.

## 4. Travaux scientifiques

**EduCTX** — Turkanović et al. [7] proposent une plateforme mondiale et décentralisée de crédits
d'enseignement supérieur, fondée sur le système ECTS. Le prototype est construit sur la plateforme libre
Ark. Le travail montre qu'un réseau tenu par les établissements eux-mêmes peut servir de registre commun
des acquis.

**Blockchain for Education** — Gräther et al. [8] décrivent une plateforme d'émission, de validation et de
partage de certificats. La blockchain y conserve les empreintes des certificats ; des smart contracts et
des services distincts servent les certificateurs, les apprenants et les employeurs. C'est le travail le
plus proche du nôtre : seule l'empreinte est publiée, jamais le document.

**Diplômes et relevés sur Ethereum** — Chaniago et al. [9] enregistrent les empreintes de diplômes et de
relevés de notes dans des smart contracts Ethereum et vérifient l'authenticité des fichiers PDF par
comparaison d'empreintes.

**Arbres de Merkle** — La construction vient de Merkle [10]. Elle permet de s'engager sur un ensemble de
valeurs par un seul hash et de prouver l'appartenance d'une valeur avec un nombre de hashs logarithmique.

## 5. Choix techniques éclairés par ces lectures

| Question | Constat | Choix du projet |
|---|---|---|
| Que publier sur la chaîne ? | Blockcerts et Gräther et al. ne publient que des empreintes | empreinte SHA-256 ou racine de Merkle ; aucune donnée personnelle |
| Coût d'une promotion | une transaction par lot chez Blockcerts | `issueBatch` : une racine par promotion |
| Révocation | liste HTTP chez Blockcerts (hors chaîne) | révocation dans le contrat, motivée et tracée par événement |
| Qui peut émettre ? | registre d'émetteurs de confiance chez EBSI | rôle `ISSUER` (OpenZeppelin `AccessControl`) |
| Sécurité de l'arbre | la documentation OpenZeppelin [11] met en garde contre les feuilles de 64 octets | feuilles doublement hachées, paires triées (convention de `@openzeppelin/merkle-tree` [12]) |
| Consensus | Clique [13] : un signataire signe au plus un bloc sur ⌊N/2⌋+1 | 3 signataires : le réseau tolère l'arrêt d'un seul |
| Version de Geth | PoW retiré en 1.12 [14], signature Clique retirée en 1.14 [15] | Geth 1.11.6 pour les deux configurations |

## Références

[1] Blockcerts. *The Open Standard for Blockchain Credentials*. https://www.blockcerts.org/ — documentation
de l'émetteur : https://github.com/blockchain-certificates/cert-issuer — processus de vérification :
https://github.com/blockchain-certificates/cert-verifier-js/blob/master/docs/verification-process.md

[2] MIT News (17 octobre 2017), article sur le diplôme numérique du MIT fondé sur Blockcerts.
https://news.mit.edu/2017/mit-debuts-secure-digital-diploma-using-bitcoin-blockchain-technology-1017

[3] Grech, A., Camilleri, A. F. (2017). *Blockchain in Education*. Inamorato dos Santos, A. (éd.). JRC
Science for Policy Report, EUR 28778 EN. Office des publications de l'Union européenne.
doi:10.2760/60649

[4] European Blockchain Services Infrastructure (EBSI). https://ebsi.eu/ — page de la Commission :
https://digital-strategy.ec.europa.eu/en/policies/european-blockchain-services-infrastructure

[5] EBSI. *Verifiable Credentials framework* et *Decentralised Identifiers*. https://hub.ebsi.eu/vc-framework

[6] Alammary, A., Alhazmi, S., Almasri, M., Gillani, S. (2019). Blockchain-Based Applications in Education:
A Systematic Review. *Applied Sciences*, 9(12), 2400. doi:10.3390/app9122400

[7] Turkanović, M., Hölbl, M., Košič, K., Heričko, M., Kamišalić, A. (2018). EduCTX: A Blockchain-Based
Higher Education Credit Platform. *IEEE Access*, 6, 5112–5127. doi:10.1109/ACCESS.2018.2789929

[8] Gräther, W., Kolvenbach, S., Ruland, R., Schütte, J., Torres, C., Wendland, F. (2018). Blockchain for
Education: Lifelong Learning Passport. *Proceedings of 1st ERCIM Blockchain Workshop 2018*, Reports of the
European Society for Socially Embedded Technologies. doi:10.18420/blockchain2018_07

[9] Chaniago, N., Sukarno, P., Wardana, A. A. (2021). Electronic document authenticity verification of
diploma and transcript using smart contract on Ethereum blockchain. *Register: Jurnal Ilmiah Teknologi
Sistem Informasi*, 7(2), 149. doi:10.26594/register.v7i2.1959

[10] Merkle, R. C. (1988). A Digital Signature Based on a Conventional Encryption Function. *Advances in
Cryptology — CRYPTO '87*, Lecture Notes in Computer Science, p. 369–378. Springer.
doi:10.1007/3-540-48184-2_32

[11] OpenZeppelin. *Contracts 5.x — Cryptography (MerkleProof)*.
https://docs.openzeppelin.com/contracts/5.x/api/utils/cryptography

[12] OpenZeppelin. *merkle-tree*. https://github.com/OpenZeppelin/merkle-tree

[13] Szilágyi, P. (2017). *EIP-225: Clique proof-of-authority consensus protocol*.
https://eips.ethereum.org/EIPS/eip-225

[14] go-ethereum. *Release v1.12.0*. https://github.com/ethereum/go-ethereum/releases/tag/v1.12.0

[15] go-ethereum. *Release v1.14.0*. https://github.com/ethereum/go-ethereum/releases/tag/v1.14.0
