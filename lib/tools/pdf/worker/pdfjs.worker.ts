/**
 * pdf.js's own worker, wrapped in a file of ours.
 *
 * Turbopack bundles a worker from a path next to the code that starts it. Importing the
 * package's worker here gives it one, and the module sets up its message handler as it loads.
 */
import "pdfjs-dist/build/pdf.worker.mjs";
