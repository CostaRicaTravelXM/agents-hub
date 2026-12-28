import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Questions and messages use the Hub's own pop-ups (DESIGN.md, "Dialogs and Sheets").
  { rules: { "no-alert": "error" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Copies of pdf.js files, made by `npm run tools:pdfjs`.
    "public/pdfjs/**",
  ]),
]);

export default eslintConfig;
