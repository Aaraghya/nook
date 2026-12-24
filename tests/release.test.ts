import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { manifest } from "../scripts/updater-manifest.mjs";

function json(path: string) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
}

test("release versions and signed GitHub update configuration agree", () => {
  const { version, plugins } = json("../src-tauri/tauri.conf.json");
  assert.equal(version, json("../package.json").version);
  assert.equal(version, json("../package-lock.json").version);
  assert.equal(version, json("../package-lock.json").packages[""].version);
  for (const path of ["../src-tauri/Cargo.toml", "../src-tauri/Cargo.lock"]) {
    const cargo = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.equal(cargo.match(/name = "nook"\r?\nversion = "([^"]+)"/)?.[1], version);
  }
  assert.equal(json("../src-tauri/tauri.updater.conf.json").bundle.createUpdaterArtifacts, true);
  assert.deepEqual(plugins.updater.endpoints, [
    "https://github.com/Aaraghya/nook/releases/latest/download/latest.json",
  ]);
  assert.equal(plugins.updater.requireSignedVersion, true);
  assert.equal(plugins.updater.allowDowngrades, false);
  assert.match(Buffer.from(plugins.updater.pubkey, "base64").toString(), /^untrusted comment: minisign public key:/);
});

test("download instructions match the current Windows packages", () => {
  const { version } = json("../package.json");
  const notes = readFileSync(new URL("../RELEASE_NOTES.md", import.meta.url), "utf8");
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.ok(notes.includes(`https://github.com/Aaraghya/nook/releases/download/v${version}/nook.exe`));
  assert.ok(notes.includes(`What's new in v${version}`));
  for (const suffix of ["-setup.exe", "_en-US.msi", "-portable.zip"]) {
    const name = `Nook_${version}_x64${suffix}`;
    assert.ok(notes.includes(name));
    assert.ok(readme.includes(name));
  }
});

test("metadata embeds the correct detached signatures and versioned URLs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nook-manifest-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const version = "1.2.3";
  const exe = "Nook_1.2.3_x64-setup.exe";
  const msi = "Nook_1.2.3_x64_en-US.msi";
  const url = "https://github.com/Aaraghya/nook/releases/download/v1.2.3/";
  // Exercise the manifest writer only. The native verifier tests real signatures.
  function write(name: string, value: string) {
    const signature = Buffer.from(`fixture:${name}\tversion:${value}`).toString("base64");
    writeFileSync(join(dir, name + ".sig"), signature + "\n");
    return signature;
  }
  assert.throws(() => manifest(dir, "1.2.3-beta"));
  assert.throws(() => manifest(dir, version));
  const nsisSignature = write(exe, version);
  write(msi, "1.2.2");
  assert.throws(() => manifest(dir, version), /signature/);
  write(msi, "1.2.30");
  assert.throws(() => manifest(dir, version), /signature/);
  const msiSignature = write(msi, version);
  assert.deepEqual(manifest(dir, version).platforms, {
    "windows-x86_64": { url: url + exe, signature: nsisSignature },
    "windows-x86_64-msi": { url: url + msi, signature: msiSignature },
  });
});
