#!/bin/bash
# Fonctions communes aux scripts réseau.
NETDIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODES="universite ministere verificateur"
set_consensus() {
  case "$1" in
    pow) export CONSENSUS=pow NETWORKID=42 ;;
    poa) export CONSENSUS=poa NETWORKID=43 ;;
    *) echo "usage: $0 pow|poa" >&2; exit 1 ;;
  esac
}
dc() { docker compose -f "$NETDIR/docker-compose.yml" "$@"; }
# Exécute une expression JavaScript dans la console Geth d'un nœud (via IPC).
gx() { docker exec "$CONSENSUS-$1" geth attach --exec "$2" /data/geth.ipc; }
