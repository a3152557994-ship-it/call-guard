import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRAND_GUIDES,
  normalizePhoneList,
  normalizeNameList,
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

test("verifyLicenseOffline validates genuine OPC1 Ed25519 tokens and rejects tampered or wrong-product tokens", async () => {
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

  const wrongProd = issueLicense({
    product: "other-tool",
    email: "vip-test@call-guard.local",
  });
  const badProdRes = await verifyLicenseOffline(wrongProd.token, "call-guard");
  assert.equal(badProdRes.valid, false);
  assert.equal(badProdRes.reason, "PRODUCT_MISMATCH");

  const tampered = issued.token.slice(0, -4) + "AAAA";
  const badSigRes = await verifyLicenseOffline(tampered, "call-guard");
  assert.equal(badSigRes.valid, false);
  assert.equal(badSigRes.reason, "BAD_SIGNATURE");
});

test("Paywall security: no plaintext call-guard-kit.zip link or file in docs/, unified checkout modal present", () => {
  const html = fs.readFileSync(path.join(ROOT, "docs", "index.html"), "utf8");

  // Must NOT expose direct naked href/download to call-guard-kit.zip
  assert.equal(/href=["'][^"']*call-guard-kit\.zip["']/i.test(html), false, "No naked call-guard-kit.zip link allowed");
  assert.equal(fs.existsSync(path.join(ROOT, "docs", "downloads", "call-guard-kit.zip")), false, "Plaintext zip must be removed from docs/downloads/");
  assert.equal(fs.existsSync(path.join(ROOT, "docs", "downloads", "call-guard-kit.enc")), true, "Encrypted call-guard-kit.enc must exist");

  // Verify encrypted file starts with CGENC1 magic, NOT PK\x03\x04 ZIP header
  const encBytes = fs.readFileSync(path.join(ROOT, "docs", "downloads", "call-guard-kit.enc"));
  assert.equal(encBytes.subarray(0, 6).toString("ascii"), "CGENC1");
  assert.notEqual(encBytes.subarray(0, 2).toString("ascii"), "PK");

  // Unified checkout modal & pricing checks
  assert.match(html, /id="buyModal"/);
  assert.match(html, /¥15\s*\/\s*\$4\.99/);
  assert.match(html, /¥39\s*\/\s*\$14\.99/);
  assert.match(html, /3152557994@qq\.com/);
  assert.match(html, /a3152557994@gmail\.com/);
  assert.match(html, /copyOrderCmdBtn/);
  assert.match(html, /decryptKitArchiveWithLicense/);
  assert.equal(/¥168|\$49\b/.test(html), false, "No legacy ¥168/$49 bundle price in call-guard");
});

test("AES-256-GCM call-guard-kit.enc blocks unauthorized callers and decrypts cleanly with valid OPC1 or wildcard p='*' token", async () => {
  const encBytes = fs.readFileSync(path.join(ROOT, "docs", "downloads", "call-guard-kit.enc"));

  // 1. Missing/invalid token rejected before decryption
  const denied = await decryptKitArchiveWithLicense(encBytes, "OPC1.invalid.token", "call-guard");
  assert.equal(denied.ok, false);
  assert.equal(denied.bytes, null);

  // 2. Wrong product token rejected
  const wrongProd = issueLicense({ product: "edge-table-cleaner", email: "user@test.local" });
  const wrongRes = await decryptKitArchiveWithLicense(encBytes, wrongProd.token, "call-guard");
  assert.equal(wrongRes.ok, false);
  assert.equal(wrongRes.reason, "PRODUCT_MISMATCH");

  // 3. Valid single-product token decrypts into genuine ZIP archive containing MacroDroid & Tasker rules
  const singleIssued = issueLicense({ product: "call-guard", email: "pro@call-guard.local", plan: "pro" });
  const decSingle = await decryptKitArchiveWithLicense(encBytes, singleIssued.token, "call-guard");
  assert.equal(decSingle.ok, true);
  assert.ok(decSingle.bytes instanceof Uint8Array);
  assert.equal(decSingle.bytes[0], 0x50); // 'P'
  assert.equal(decSingle.bytes[1], 0x4b); // 'K'
  const zipAscii = Buffer.from(decSingle.bytes).toString("utf8");
  assert.match(zipAscii, /CallGuard-Whitelist-AutoSpeaker\.macro/);
  assert.match(zipAscii, /CallGuard-Tasker-Project\.prj\.xml/);

  // 4. Wildcard All-Access Pass (p="*") also decrypts cleanly
  const bundleIssued = issueLicense({ product: "*", email: "bundle@opc.local", plan: "all-access" });
  const decBundle = await decryptKitArchiveWithLicense(encBytes, bundleIssued.token, "call-guard");
  assert.equal(decBundle.ok, true);
  assert.equal(decBundle.payload.p, "*");
  assert.equal(decBundle.bytes.length, decSingle.bytes.length);

  // 5. Tampered ciphertext rejected by AES-GCM authentication tag
  const corrupted = new Uint8Array(encBytes);
  corrupted[corrupted.length - 1] ^= 0xff;
  const tamperedRes = await decryptKitArchiveWithLicense(corrupted, singleIssued.token, "call-guard");
  assert.equal(tamperedRes.ok, false);
  assert.equal(tamperedRes.reason, "DECRYPT_FAILED");
});
