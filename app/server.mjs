#!/usr/bin/env node
// Petit serveur statique de l'application web (aucune dépendance) : node app/server.mjs [port]
// Il ne fait que servir des fichiers : tous les appels blockchain partent du navigateur vers les nœuds.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(APP, "..");
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".pdf": "application/pdf" };

function config() {
  const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null);
  const accounts = read(path.join(ROOT, "network", "accounts.json"));
  return {
    rpc: { universite: "http://127.0.0.1:8042", verificateur: "http://127.0.0.1:8044" },
    issuerAccount: accounts.universite.address,
    deployments: { 42: read(path.join(ROOT, "deployments", "pow.json")), 43: read(path.join(ROOT, "deployments", "poa.json")) },
  };
}

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/config.json") { res.writeHead(200, { "content-type": MIME[".json"], "cache-control": "no-store" }); return res.end(JSON.stringify(config())); }
  // /lib/* -> app/lib, le reste -> app/web
  const base = url.startsWith("/lib/") ? APP : path.join(APP, "web");
  const file = path.normalize(path.join(base, url === "/" ? "index.html" : url));
  if (!file.startsWith(APP) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("404"); }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`Application : http://127.0.0.1:${PORT}/`));
