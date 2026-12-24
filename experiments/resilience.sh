#!/bin/bash
# Tests de résilience (étape 4.C) sur le réseau qui tourne : ./experiments/resilience.sh pow|poa
# Journal complet : results/<réseau>/resilience.log
#   T1  arrêt d'un nœud puis redémarrage, vérification de sa resynchronisation
#   T2  déconnexion temporaire d'un nœud (coupure réseau), puis reconnexion
#   T3  partition réseau {Université, Ministère} | {Vérificateur}, transactions des deux côtés,
#       reconnexion, observation des réorganisations
#   T4  (PoA) arrêt d'un signataire, puis de deux signataires : production des blocs
source "$(dirname "$0")/../network/scripts/common.sh"; set_consensus "$1"
ROOT="$(cd "$NETDIR/.." && pwd)"
LOG="$ROOT/results/$CONSENSUS/resilience.log"
mkdir -p "$(dirname "$LOG")"
exec > >(tee "$LOG") 2>&1
NETNAME="diplomes-$CONSENSUS-net"
WAIT=${WAIT:-60}        # durée d'observation de chaque phase (secondes)

ip_of() { case "$1" in universite) echo 10.42.0.11 ;; ministere) echo 10.42.0.12 ;; verificateur) echo 10.42.0.13 ;; esac; }
say() { echo; echo "### $(date '+%H:%M:%S') $*"; }
run() { echo "\$ $*"; "$@"; }
# État d'un nœud : numéro et hash du bloc de tête, pairs, transactions en attente.
state() {
  for n in $NODES; do
    if docker ps --format '{{.Names}}' | grep -q "^$CONSENSUS-$n\$"; then
      echo "  [$n] $(gx "$n" 'var b=eth.getBlock("latest"); "bloc "+b.number+" hash "+b.hash.slice(0,18)+"… pairs="+net.peerCount+" pending="+txpool.status.pending+" queued="+txpool.status.queued')"
    else
      echo "  [$n] ARRÊTÉ"
    fi
  done
}
hash_at() { gx "$1" "var b=eth.getBlock($2); b ? b.hash : 'absent'"; }
height() { gx "$1" 'eth.blockNumber'; }
# Compare le hash d'un même bloc sur les trois nœuds.
same_chain() {
  local h=""; for n in $NODES; do b=$(height "$n"); if [ -z "$h" ] || [ "$b" -lt "$h" ]; then h=$b; fi; done
  local ref; ref=$(hash_at universite "$h"); local ok=1
  for n in $NODES; do x=$(hash_at "$n" "$h"); echo "  [$n] bloc $h : $x"; [ "$x" = "$ref" ] || ok=0; done
  [ $ok = 1 ] && echo "  => même chaîne sur les trois nœuds" || echo "  => CHAÎNES DIFFÉRENTES"
}
# Attend que les trois nœuds aient le même hash à la même hauteur (au plus $1 secondes).
wait_sync() {
  local t0=$SECONDS
  while [ $((SECONDS - t0)) -lt "$1" ]; do
    local h=""; for n in $NODES; do b=$(height "$n"); if [ -z "$h" ] || [ "$b" -lt "$h" ]; then h=$b; fi; done
    local a b c; a=$(hash_at universite "$h"); b=$(hash_at ministere "$h"); c=$(hash_at verificateur "$h")
    local top; top=$(height universite)
    if [ "$a" = "$b" ] && [ "$b" = "$c" ] && [ $((top - h)) -le 1 ]; then echo "  resynchronisé en $((SECONDS - t0)) s"; return 0; fi
    sleep 1
  done
  echo "  PAS resynchronisé après $1 s"; return 1
}
# Envoie une transaction (transfert de 1 wei) depuis le compte d'un nœud : signée hors ligne sur l'hôte,
# puis injectée dans le nœud par sa console IPC (fonctionne même si le nœud est coupé du réseau).
send_tx() {
  local nonce raw
  nonce=$(gx "$1" 'eth.getTransactionCount(eth.accounts[0], "pending")')
  raw=$(node "$ROOT/experiments/sign-tx.mjs" "$1" "$nonce" "$NETWORKID")
  gx "$1" "eth.sendRawTransaction('$raw')"
}
tx_status() { gx "$1" "var r=eth.getTransactionReceipt($2); r ? 'incluse au bloc '+r.blockNumber : (eth.getTransaction($2) ? 'en attente (txpool)' : 'inconnue de ce nœud')"; }
reorgs() { docker logs --since "$2" "$CONSENSUS-$1" 2>&1 | grep -i -E "reorg" | sed 's/^/    /' | tail -5; }

echo "=== Tests de résilience — réseau $CONSENSUS — $(date '+%Y-%m-%d %H:%M:%S') ==="
say "État initial"; state; same_chain

# ---------------------------------------------------------------- T1
say "T1 — arrêt du nœud Vérificateur"
run docker stop "$CONSENSUS-verificateur" >/dev/null
B0=$(height universite)
sleep "$WAIT"; state
echo "  blocs produits sans le Vérificateur pendant $WAIT s : $(( $(height universite) - B0 ))"
say "T1 — redémarrage du nœud Vérificateur"
run docker start "$CONSENSUS-verificateur" >/dev/null
sleep 3; wait_sync 180; state; same_chain

# ---------------------------------------------------------------- T2
say "T2 — déconnexion temporaire du nœud Ministère (docker network disconnect)"
run docker network disconnect "$NETNAME" "$CONSENSUS-ministere"
sleep "$WAIT"; state
say "T2 — reconnexion du nœud Ministère"
run docker network connect --ip "$(ip_of ministere)" "$NETNAME" "$CONSENSUS-ministere"
SINCE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
wait_sync 240; state; same_chain
echo "  réorganisations journalisées par le Ministère :"; reorgs ministere "$SINCE"

# ---------------------------------------------------------------- T3
say "T3 — partition : {Université, Ministère} | {Vérificateur}"
T3START=$(date -u +%Y-%m-%dT%H:%M:%SZ)
FORK=$(height verificateur)
run docker network disconnect "$NETNAME" "$CONSENSUS-verificateur"
sleep 5
TXA=$(send_tx universite); echo "  tx A envoyée côté majoritaire (Université)  : $TXA"
TXB=$(send_tx verificateur); echo "  tx B envoyée côté isolé (Vérificateur)      : $TXB"
sleep "$WAIT"; state
HA=$(height universite); HB=$(height verificateur)
echo "  point de séparation : bloc $FORK — côté majoritaire : $((HA - FORK)) blocs produits — côté isolé : $((HB - FORK)) blocs produits"
C=$((FORK + 1))
echo "  hash du bloc $C : Université $(hash_at universite $C) / Vérificateur $(hash_at verificateur $C)"
echo "  tx A vue par Université : $(tx_status universite "$TXA") ; vue par Vérificateur : $(tx_status verificateur "$TXA")"
echo "  tx B vue par Université : $(tx_status universite "$TXB") ; vue par Vérificateur : $(tx_status verificateur "$TXB")"
MINORITY_TIP=$(hash_at verificateur "$HB")
say "T3 — reconnexion du Vérificateur"
run docker network connect --ip "$(ip_of verificateur)" "$NETNAME" "$CONSENSUS-verificateur"
wait_sync 300; state; same_chain
echo "  bloc $HB du côté isolé avant reconnexion : $MINORITY_TIP"
echo "  bloc $HB sur le Vérificateur après       : $(hash_at verificateur "$HB")"
echo "  bloc $C après reconnexion : Université $(hash_at universite $C) / Vérificateur $(hash_at verificateur $C)"
sleep 30
echo "  tx A : $(tx_status universite "$TXA") (Université) ; $(tx_status verificateur "$TXA") (Vérificateur)"
echo "  tx B : $(tx_status universite "$TXB") (Université) ; $(tx_status verificateur "$TXB") (Vérificateur)"
echo "  réorganisations journalisées par le Vérificateur :"; reorgs verificateur "$T3START"
echo "  réorganisations journalisées par l'Université :"; reorgs universite "$T3START"

# ---------------------------------------------------------------- T4 (PoA)
if [ "$CONSENSUS" = poa ]; then
  say "T4 — Clique : arrêt d'UN signataire (Ministère) — 2 signataires sur 3 restent"
  gx universite 'clique.getSigners()'
  B0=$(height universite); run docker stop poa-ministere >/dev/null
  sleep "$WAIT"; B1=$(height universite); state
  echo "  blocs produits en $WAIT s avec 2 signataires : $((B1 - B0)) (période nominale : 5 s => $((WAIT / 5)) attendus à 3 signataires)"
  gx universite "var a=[];for(var i=$B0+2;i<=$B1;i++){a.push(eth.getBlock(i).timestamp-eth.getBlock(i-1).timestamp)};'  intervalles (s) : '+a.join(' ')"
  gx universite "var a=[];for(var i=$B0+2;i<=$B1;i++){a.push(eth.getBlock(i).difficulty)};'  difficultés (2 = à son tour, 1 = hors tour) : '+a.join(' ')"
  say "T4 — Clique : arrêt d'un DEUXIÈME signataire (Vérificateur) — 1 signataire sur 3 reste"
  B0=$(height universite); run docker stop poa-verificateur >/dev/null
  TXC=$(send_tx universite); echo "  tx C envoyée à l'Université : $TXC"
  sleep "$WAIT"; B1=$(height universite); state
  echo "  blocs produits en $WAIT s avec 1 signataire : $((B1 - B0))"
  echo "  tx C : $(tx_status universite "$TXC")"
  docker logs --since 40s poa-universite 2>&1 | grep -i -E "signed recently|sealing" | tail -2 | sed 's/^/    /'
  say "T4 — redémarrage des deux signataires"
  run docker start poa-ministere poa-verificateur >/dev/null
  sleep 3; wait_sync 180; state; same_chain
  sleep 10; echo "  tx C : $(tx_status universite "$TXC")"
fi

say "État final"; state; same_chain
echo "=== fin ==="
