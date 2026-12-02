// Official catalogue plugin: the reserved « noyau- » prefix is allowed for repositories under github.com/getnoyau.
import fs from "node:fs";
import { validateManifest } from "@noyau/plugin-sdk/manifest";

const manifest = JSON.parse(fs.readFileSync("noyau-plugin.json", "utf8"));
const official = /^https:\/\/github\.com\/getnoyau\//.test(manifest.homepage || "");
const { ok, errors, warnings } = validateManifest(manifest, { official });
for (const warning of warnings) console.warn(`warning: ${warning}`);
for (const error of errors) console.error(`error: ${error}`);
for (const file of [manifest.server, ...(manifest.contributes?.views || []).map((view) => view.entry)].filter(Boolean)) {
  if (!fs.existsSync(file)) { console.error(`error: ${file} missing`); process.exitCode = 1; }
}
if (!ok) process.exitCode = 1;
else console.log(`${manifest.name} ${manifest.version}: manifest valid.`);
