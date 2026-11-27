import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRAND_GUIDES,
  auditPhoneSetup,
  generateCallGuardBundle,
  verifyLicenseOffline,
  encryptKitArchive,
  decryptKitArchiveWithLicense,
} from "../src/callguard-core.mjs";
import { issueLicense } from "../../ai-20-matrix/bin/issue-license.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("BRAND_GUIDES includes Honor Magic6 Ultimate and all 6 major mobile OS guides", () => {
  assert.ok(BRAND_GUIDES.honor);
  assert.match(BRAND_GUIDES.honor.name, /荣耀 Magic6 至尊版/);
  assert.match(BRAND_GUIDES.honor.voiceAnswerPath, /来电\/去电语音控制/);
  assert.ok(BRAND_GUIDES.huawei);
  assert.ok(BRAND_GUIDES.xiaomi);
  assert.ok(BRAND_GUIDES.oppo);
  assert.ok(BRAND_GUIDES.vivo);
  assert.ok(BRAND_GUIDES.iphone);
});

test("auditPhoneSetup flags unfiltered auto-answer, in-call hangup limitation, and WeChat voice blind spot", () => {
  const highRisk = auditPhoneSetup({
    brand: "honor",
    scene: "elder_care",
    systemAutoAnswerAll: true,
    hasWhitelistFilter: false,
    hasInCallHangupFallback: false,
    hasWechatVoiceAutoSpeaker: false,
    hasBackgroundKeepalive: false,
  });

  assert.equal(highRisk.score, 5);
  assert.equal(highRisk.grade, "D");
  assert.equal(highRisk.findings.length, 4);

  const safeSetup = auditPhoneSetup({
    brand: "honor",
    scene: "kitchen_driver",
    systemAutoAnswerAll: false,
    hasWhitelistFilter: true,
    hasInCallHangupFallback: true,
    hasWechatVoiceAutoSpeaker: true,
    hasBackgroundKeepalive: true,
  });

  assert.equal(safeSetup.score, 100);
  assert.equal(safeSetup.grade, "A");
  assert.equal(safeSetup.findings.length, 0);
});

test("generateCallGuardBundle produces valid MacroDroid JSON, Tasker XML, and ADB scripts", () => {
  const bundle = generateCallGuardBundle({
    brand: "honor",
    scene: "elder_care",
    whitelistNumbers: "13812345678, 13987654321",
    wechatNames: "儿子, 女儿",
    delaySeconds: 4,
    speakerVolumePercent: 95,
    hangupGesture: "flip",
    strangerPolicy: "mute_ring",
  });

  assert.deepEqual(bundle.safeNumbers, ["13812345678", "13987654321"]);
  assert.deepEqual(bundle.safeNames, ["儿子", "女儿"]);

  const parsedMacro = JSON.parse(bundle.macrodroidJson);
  assert.equal(parsedMacro.macros.length, 4);
  assert.equal(parsedMacro.macros[0].triggers[0].phoneNumbers[0], "13812345678");
  assert.match(bundle.taskerXml, /<TaskerData/);
  assert.match(bundle.taskerXml, /\*13812345678\*/);
  assert.match(bundle.adbKeepaliveSh, /ANSWER_PHONE_CALLS/);
  assert.match(bundle.adbKeepaliveBat, /ANSWER_PHONE_CALLS/);
  assert.match(bundle.checklistMarkdown, /荣耀 Magic6 至尊版/);
});

test("verifyLicenseOffline & encryptKitArchive pure crypto helpers remain intact", async () => {
  const issued = issueLicense({
    product: "call-guard",
    email: "vip-test@call-guard.local",
    plan: "pro",
    days: 0,
    note: "unit-test",
  });

  const okRes = await verifyLicenseOffline(issued.token, "call-guard");
  assert.equal(okRes.valid, true);
  assert.equal(okRes.payload.p, "call-guard");

  const plainZip = fs.readFileSync(path.join(ROOT, "dist", "call-guard-kit.zip"));
  const encBytes = await encryptKitArchive(plainZip);
  const decRes = await decryptKitArchiveWithLicense(encBytes, issued.token, "call-guard");
  assert.equal(decRes.ok, true);
  assert.equal(decRes.bytes[0], 0x50);
  assert.equal(decRes.bytes[1], 0x4b);
});

test("100% Free Open Access: plaintext call-guard-kit.zip exists (<20MB), zero OPC1 paywall, and release SOP includes Quark netdisk + elder remote setup", () => {
  const html = fs.readFileSync(path.join(ROOT, "docs", "index.html"), "utf8");
  const playbook = fs.readFileSync(path.join(ROOT, "release", "VIRAL_LAUNCH_PLAYBOOK.md"), "utf8");
  const zipPath = path.join(ROOT, "docs", "downloads", "call-guard-kit.zip");
  const encPath = path.join(ROOT, "docs", "downloads", "call-guard-kit.enc");

  assert.equal(fs.existsSync(zipPath), true, "Plaintext call-guard-kit.zip must exist in docs/downloads/");
  assert.equal(fs.existsSync(encPath), false, "Legacy encrypted call-guard-kit.enc must be removed");
  const zipBytes = fs.readFileSync(zipPath);
  assert.equal(zipBytes.subarray(0, 2).toString("ascii"), "PK");
  assert.ok(zipBytes.length < 20 * 1024 * 1024, "ZIP must be < 20MB");

  assert.match(html, /let isProUnlocked = true;/);
  assert.match(html, /call-guard-kit\.zip/);
  assert.ok(!html.includes("OPC1."), "docs/index.html must not contain OPC1. paywall");
  assert.ok(!html.includes("¥39"), "docs/index.html must not contain ¥39 bundle paywall");
  assert.match(html, /数创引擎工作室/);
  assert.match(html, /3152557994@qq\.com/);

  assert.match(playbook, /夸克网盘拉新/);
  assert.match(playbook, /老年机.*远程代设/);
});
