#!/usr/bin/env node
// Signe hors ligne un transfert de 1 wei (compte du nœud vers lui-même) et affiche la transaction brute.
//   node experiments/sign-tx.mjs <universite|ministere|verificateur> <nonce> <chainId>
// Sert aux tests de partition : la transaction est ensuite injectée par IPC dans un nœud isolé.
import { Wallet } from "ethers";
import { accounts } from "../app/cli/common.mjs";
const [node, nonce, chainId] = process.argv.slice(2);
const w = new Wallet(accounts[node].privateKey);
process.stdout.write(await w.signTransaction({ to: w.address, value: 1n, nonce: Number(nonce), chainId: Number(chainId), gasLimit: 21000n, gasPrice: 2_000_000_000n, type: 0 }));
