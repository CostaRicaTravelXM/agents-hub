/**
 * Copies pdf.js's worker and the files it fetches while it draws a page (image decoders, the standard 14
 * fonts, character maps and colour profiles) from node_modules/pdfjs-dist into public/pdfjs,
 * where Admin → Tools → PDF Optimizer reads them. Run it again after upgrading pdfjs-dist:
 *   npm run tools:pdfjs
 */
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

const from = path.resolve("node_modules/pdfjs-dist");
const to = path.resolve("public/pdfjs");

rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
// The worker itself, started by lib/tools/pdf/pdfjs.ts.
cpSync(path.join(from, "build/pdf.worker.min.mjs"), path.join(to, "pdf.worker.min.mjs"));
console.log("pdf.worker.min.mjs");
for (const folder of ["wasm", "standard_fonts", "cmaps", "iccs"]) {
  mkdirSync(path.join(to, folder), { recursive: true });
  // quickjs is the sandbox for scripts inside PDFs, which nothing here runs.
  const files = readdirSync(path.join(from, folder)).filter((f) => !f.startsWith("quickjs"));
  for (const f of files) cpSync(path.join(from, folder, f), path.join(to, folder, f));
  console.log(`${folder}: ${files.length} files`);
}
