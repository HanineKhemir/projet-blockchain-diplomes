require("@nomicfoundation/hardhat-toolbox");
const accounts = require("./network/accounts.json");

// Clé du compte déployeur (ADMIN). Clé de DÉVELOPPEMENT, réseau privé local uniquement.
const ADMIN_KEY = process.env.ADMIN_PRIVATE_KEY || accounts.admin.privateKey;
// Signataire n°2 : compte ISSUER du nœud Université (utilisé seulement par experiments/gas-benchmark.js).
const KEYS = [ADMIN_KEY, accounts.universite.privateKey];

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // Les réseaux PoW et Clique (Geth 1.11.6) ne connaissent pas PUSH0 (Shanghai).
      evmVersion: "paris",
    },
  },
  networks: {
    hardhat: { hardfork: "merge" },
    // Les deux réseaux privés exposent les mêmes ports (un seul tourne à la fois).
    pow: { url: "http://127.0.0.1:8042", chainId: 42, accounts: KEYS, timeout: 600000 },
    poa: { url: "http://127.0.0.1:8042", chainId: 43, accounts: KEYS, timeout: 600000 },
  },
  gasReporter: {
    enabled: process.env.REPORT_GAS === "true",
    noColors: true,
    outputFile: process.env.GAS_REPORT_FILE || undefined,
  },
  mocha: { timeout: 600000 },
};
