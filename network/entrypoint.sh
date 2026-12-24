#!/bin/sh
# Démarrage d'un nœud Geth 1.11.6 (PoW Ethash ou PoA Clique selon $CONSENSUS).
# Variables : NODE, CONSENSUS (pow|poa), NETWORKID, IP, P2P_PORT, HTTP_PORT
set -e
D=/data
PW=/config/keys/password.txt

if [ ! -d "$D/geth/chaindata" ]; then
  echo ">> [$NODE] initialisation depuis le genesis commun ($CONSENSUS)"
  geth --datadir "$D" init "/config/$CONSENSUS/genesis.json"
  geth --datadir "$D" account import --password "$PW" "/config/keys/$NODE.account.key"
fi
# Pairs statiques : les nœuds sont lancés avec --nodiscover, on les relie explicitement.
# Geth 1.11 ignore <datadir>/geth/static-nodes.json (déprécié) : la liste static-nodes.json du dépôt
# est donc injectée dans P2P.StaticNodes d'un config.toml (sans l'enode du nœud lui-même).
PEERS=$(grep enode /config/static-nodes.json | grep -v "@$IP:" | tr -d ' ,\n' | sed 's/""/", "/g')
printf '[Node.P2P]\nStaticNodes = [%s]\n' "$PEERS" > "$D/config.toml"

ADDR="0x$(ls "$D/keystore" | head -1 | sed 's/.*--//')"
ARGS="--config $D/config.toml --datadir $D --networkid $NETWORKID --port $P2P_PORT --nodiscover --maxpeers 10 \
  --nodekey /config/keys/$NODE.nodekey --nat extip:$IP --syncmode full \
  --http --http.addr 0.0.0.0 --http.port $HTTP_PORT --http.api eth,net,web3 \
  --http.corsdomain * --http.vhosts * \
  --mine --miner.etherbase $ADDR --verbosity 3"

# Compte déverrouillé : toujours sur le nœud Université (compte ISSUER utilisé par l'application
# de délivrance) et sur tous les nœuds en Clique (les signataires doivent sceller les blocs).
if [ "$NODE" = "universite" ] || [ "$CONSENSUS" = "poa" ]; then
  ARGS="$ARGS --unlock $ADDR --password $PW --allow-insecure-unlock"
fi
if [ "$CONSENSUS" = "pow" ]; then
  ARGS="$ARGS --miner.threads ${MINER_THREADS:-1} --ethash.dagdir /dag"
fi
echo ">> [$NODE] compte $ADDR"
# shellcheck disable=SC2086
set -f
exec geth $ARGS
