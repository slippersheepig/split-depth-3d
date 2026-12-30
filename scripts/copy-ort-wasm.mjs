#!/usr/bin/env node
/**
 * Copies ONNX Runtime Web (.wasm and .mjs) runtime files into public/ort/
 * so @huggingface/transformers runs 100% offline with zero external CDN requests.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function resolveOrtDistDir() {
  const rootRequire = createRequire(path.join(rootDir, 'package.json'));

  // Prefer resolving onnxruntime-web from @huggingface/transformers first
  // so nested versions always match the exact runtime expected by Transformers.js.
  try {
    const transformersEntry = rootRequire.resolve('@huggingface/transformers');
    const transformersRequire = createRequire(transformersEntry);
    const ortPkgJson = transformersRequire.resolve('onnxruntime-web/package.json');
    const candidate = path.join(path.dirname(ortPkgJson), 'dist');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  } catch {
    // Fall back to top-level node_modules check below.
  }

  try {
    const ortPkgJson = rootRequire.resolve('onnxruntime-web/package.json');
    const candidate = path.join(path.dirname(ortPkgJson), 'dist');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  } catch {
    // Ignore and check explicit path.
  }

  const directCandidate = path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist');
  if (fs.existsSync(directCandidate)) {
    return directCandidate;
  }

  throw new Error(
    'Unable to locate onnxruntime-web/dist. Please run `npm install` or `npm ci` first.',
  );
}

function main() {
  const srcDir = resolveOrtDistDir();
  const destDir = path.join(rootDir, 'public', 'ort');

  fs.mkdirSync(destDir, { recursive: true });

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  const targetFiles = entries.filter(
    (entry) =>
      entry.isFile() &&
      (entry.name.endsWith('.wasm') || entry.name.endsWith('.mjs')),
  );

  if (targetFiles.length === 0) {
    throw new Error(`No .wasm or .mjs files found in ${srcDir}`);
  }

  let copiedCount = 0;
  for (const file of targetFiles) {
    const srcFile = path.join(srcDir, file.name);
    const destFile = path.join(destDir, file.name);
    fs.copyFileSync(srcFile, destFile);
    copiedCount += 1;
  }

  console.log(
    `[copy-ort-wasm] Copied ${copiedCount} ONNX Runtime Web files (.wasm/.mjs) from ${path.relative(rootDir, srcDir)} -> public/ort/`,
  );
}

main();
