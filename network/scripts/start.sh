#!/bin/bash
# Démarre le réseau à trois nœuds : ./start.sh pow|poa
source "$(dirname "$0")/common.sh"; set_consensus "$1"
other=$([ "$CONSENSUS" = pow ] && echo poa || echo pow)
if docker ps --format '{{.Names}}' | grep -q "^$other-"; then
  echo "Le réseau $other tourne déjà (mêmes ports) : lancez d'abord ./stop.sh $other" >&2; exit 1
fi
dc up -d
echo "Réseau $CONSENSUS démarré (networkid $NETWORKID). RPC : 8042 (Université) 8043 (Ministère) 8044 (Vérificateur)"
