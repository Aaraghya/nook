import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url)));

export function manifest(dir, version = config.version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Expected a stable release");
  function artifact(suffix) {
    const name = `Nook_${version}_x64${suffix}`;
    const signature = readFileSync(join(dir, name + ".sig"), "utf8").trim();
    const fields = Buffer.from(signature, "base64").toString().split(/[\t\r\n]/);
    if (!fields.includes(`version:${version}`)) {
      throw new Error(`Missing or unversioned signature for ${name}`);
    }
    return {
      url: `https://github.com/Aaraghya/nook/releases/download/v${version}/${name}`,
      signature,
    };
  }
  // Tauri prefers an installer-specific target and otherwise uses OS + arch.
  return {
    version,
    notes: readFileSync(new URL("../RELEASE_NOTES.md", import.meta.url), "utf8").trim(),
    platforms: {
      "windows-x86_64": artifact("-setup.exe"),
      "windows-x86_64-msi": artifact("_en-US.msi"),
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const directory = process.argv[2];
  const json = JSON.stringify(manifest(directory), null, 2);
  writeFileSync(join(directory, "latest.json"), json + "\n");
}
