import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const mobileDir = path.resolve(here, "..");
const srcDir = path.resolve(mobileDir, "..", "static");
const destDir = path.join(mobileDir, "www");

fs.rmSync(destDir, { recursive: true, force: true });
fs.mkdirSync(destDir, { recursive: true });

fs.cpSync(srcDir, destDir, {
  recursive: true,
  filter: (source) => !source.toLowerCase().endsWith(".ico"),
});

console.log(`Copied web assets from ${srcDir} to ${destDir}`);
