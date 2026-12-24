#!/bin/bash
# Preuve de connectivité et de synchronisation : ./check-sync.sh pow|poa
# Affiche, pour chaque nœud : ses pairs (admin.peers), puis le hash d'un même bloc sur les trois nœuds.
source "$(dirname "$0")/common.sh"; set_consensus "$1"
echo "=== $(date '+%Y-%m-%d %H:%M:%S') — réseau $CONSENSUS (networkid $NETWORKID) ==="
for n in $NODES; do
  echo "--- [$n] net.peerCount / admin.peers"
  gx "$n" 'net.peerCount'
  gx "$n" 'admin.peers.map(function(p){return p.enode.slice(0,24)+"...@"+p.network.remoteAddress+" ("+p.name.split("/").slice(0,2).join("/")+")"})'
done
# On compare le hash à la même hauteur (tête du nœud le moins avancé).
H=""
for n in $NODES; do b=$(gx "$n" 'eth.blockNumber'); echo "--- [$n] eth.blockNumber = $b"; if [ -z "$H" ] || [ "$b" -lt "$H" ]; then H=$b; fi; done
echo "--- hash du bloc $H sur chaque nœud"
for n in $NODES; do echo "[$n] bloc $H : $(gx "$n" "eth.getBlock($H).hash")"; done
