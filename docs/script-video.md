# Script de la vidéo de démonstration (5 minutes maximum)

Préparation, avant d'enregistrer :

```bash
./network/scripts/start.sh poa      # le réseau Clique démarre en quelques secondes
npm run deploy:poa                  # seulement si la chaîne a été effacée
npm run app                         # http://127.0.0.1:8080/
node app/cli/make-samples.mjs /tmp/demo 12   # PDF neufs pour la démo
```

Garder deux fenêtres visibles : le navigateur et un terminal.

| Temps | Scénario | Ce qu'on montre | Ce qu'on dit |
|---|---|---|---|
| 0:00 – 0:25 | Introduction | `./network/scripts/check-sync.sh poa` : 2 pairs par nœud, même numéro et même hash de bloc | Trois nœuds : Université, Ministère, Vérificateur. Ils partagent le même registre. |
| 0:25 – 1:00 | 1 | Page Délivrance : choisir un PDF, « Émettre individuellement ». Page Vérification : même PDF → **Valide** | L'Université écrit l'empreinte. Le recruteur lit sur son propre nœud, sans compte ni transaction. |
| 1:00 – 1:25 | 2 | Ouvrir le PDF dans un éditeur de texte, changer un caractère, enregistrer une copie. Vérification → **Inconnu ou invalide** | Un seul octet modifié change l'empreinte SHA-256. |
| 1:25 – 1:55 | 3 | Page Délivrance, bloc Révocation : PDF + motif. Vérification → **Révoqué**, motif affiché | La révocation et son motif sont inscrits dans le contrat. |
| 1:55 – 2:20 | 4 | Page Délivrance : remplacer l'adresse du compte par celle du Ministère (`network/accounts.json`), tenter une émission → rejet `AccessControlUnauthorizedAccount`. Ou `node app/cli/unauthorized.mjs` | Seul un compte qui a le rôle ISSUER peut émettre. |
| 2:20 – 3:05 | 5 | Page Délivrance : choisir 10 PDF, libellé de lot, « Émettre la promotion ». Télécharger une preuve JSON. Vérification avec PDF + preuve → **Valide** | Une seule transaction pour toute la promotion : seule la racine de Merkle est écrite. |
| 3:05 – 3:25 | 6 | Modifier un caractère dans le tableau `proof` du JSON. Vérification → **Inconnu ou invalide** | La preuve ne mène plus à la racine enregistrée. |
| 3:25 – 4:05 | 7 | `docker stop poa-verificateur`, attendre 20 s, `docker start poa-verificateur`, puis `check-sync.sh poa` | Le nœud rattrape les blocs manqués : même hash sur les trois nœuds. |
| 4:05 – 4:50 | 8 | `docker network disconnect diplomes-poa-net poa-verificateur`, montrer que les hauteurs divergent, `docker network connect --ip 10.42.0.13 diplomes-poa-net poa-verificateur`, puis `check-sync.sh poa` | Le côté isolé s'arrête ou diverge ; à la reconnexion il adopte la chaîne majoritaire. Renvoyer au rapport pour l'analyse des réorganisations. |
| 4:50 – 5:00 | Conclusion | Graphique du gas (`docs/figures/gas.png`) | Émission par lot : coût constant, quelle que soit la taille de la promotion. |

Pour les scénarios 7 et 8 en version complète et commentée : `./experiments/resilience.sh poa`.
