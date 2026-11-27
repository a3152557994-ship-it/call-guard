#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { generateCallGuardBundle } from "../src/callguard-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const srcCore = path.join(ROOT, "src", "callguard-core.mjs");
const docsDir = path.join(ROOT, "docs");
const dlDir = path.join(docsDir, "downloads");
const kitDir = path.join(ROOT, "kit");
const distDir = path.join(ROOT, "dist");

fs.mkdirSync(docsDir, { recursive: true });
fs.mkdirSync(dlDir, { recursive: true });
fs.mkdirSync(kitDir, { recursive: true });
fs.mkdirSync(distDir, { recursive: true });

fs.copyFileSync(srcCore, path.join(docsDir, "callguard-core.js"));

const defaultBundle = generateCallGuardBundle({
  brand: "honor",
  scene: "kitchen_driver",
  whitelistNumbers: ["13800138000", "13900139000"],
  wechatNames: ["爸", "妈", "老婆", "老公"],
  delaySeconds: 3,
  speakerVolumePercent: 90,
  hangupGesture: "shake",
  strangerPolicy: "normal_ring",
});

for (const f of fs.readdirSync(kitDir)) {
  fs.unlinkSync(path.join(kitDir, f));
}

fs.writeFileSync(path.join(kitDir, "CallGuard-Whitelist-AutoSpeaker.macro"), defaultBundle.macrodroidJson, "utf8");
fs.writeFileSync(path.join(kitDir, "CallGuard-Tasker-Project.prj.xml"), defaultBundle.taskerXml, "utf8");
fs.writeFileSync(path.join(kitDir, "adb-elder-keepalive.sh"), defaultBundle.adbKeepaliveSh, "utf8");
fs.writeFileSync(path.join(kitDir, "adb-elder-keepalive.bat"), defaultBundle.adbKeepaliveBat, "utf8");
fs.writeFileSync(path.join(kitDir, "README-Setup-Guide-CN.md"), defaultBundle.checklistMarkdown, "utf8");
fs.chmodSync(path.join(kitDir, "adb-elder-keepalive.sh"), 0o755);

// Remove legacy encrypted .enc gate files
for (const legacyEnc of [
  path.join(distDir, "call-guard-kit.enc"),
  path.join(dlDir, "call-guard-kit.enc"),
]) {
  if (fs.existsSync(legacyEnc)) {
    fs.unlinkSync(legacyEnc);
  }
}

// Build 100% free plaintext call-guard-kit.zip
const kitZipDist = path.join(distDir, "call-guard-kit.zip");
const kitZipDocs = path.join(dlDir, "call-guard-kit.zip");
if (fs.existsSync(kitZipDist)) fs.unlinkSync(kitZipDist);
execSync(`cd "${kitDir}" && zip -rq "${kitZipDist}" .`);
fs.copyFileSync(kitZipDist, kitZipDocs);

// Free 6-brand lookup minitool package
const miniZip = path.join(distDir, "minitool.zip");
if (fs.existsSync(miniZip)) fs.unlinkSync(miniZip);
execSync(`cd "${path.join(ROOT, "minitool")}" && zip -rq "${miniZip}" .`);
fs.copyFileSync(miniZip, path.join(dlDir, "minitool.zip"));

console.log("✅ Built 100% Free CallGuard release artifacts:");
console.log("  -", kitZipDist, `(${fs.statSync(kitZipDist).size} bytes)`);
console.log("  -", kitZipDocs);
console.log("  -", miniZip);
