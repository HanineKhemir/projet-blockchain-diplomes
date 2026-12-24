#!/bin/bash
# Arrête le réseau : ./stop.sh pow|poa [--reset]   (--reset efface aussi les chaînes ; le DAG est conservé)
source "$(dirname "$0")/common.sh"; set_consensus "$1"
dc down
if [ "$2" = "--reset" ]; then
  for n in $NODES; do docker volume rm -f "diplomes-${CONSENSUS}_$n" >/dev/null; done
  echo "Données de chaîne effacées."
fi
