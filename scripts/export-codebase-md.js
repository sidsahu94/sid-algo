#!/usr/bin/env node
/**
 * Codebase Markdown Bundler
 * Exports the entire trading-platform codebase (excluding node_modules, .git, dist, lockfiles)
 * into clean Markdown files so it can be shared directly with any AI for architectural or trading analysis.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', '.agents', 'reports']);
const IGNORE_FILES = new Set(['package-lock.json', 'CODEBASE_FULL.md', 'runtime-snapshot.json']);
const INCLUDE_EXTS = new Set(['.js', '.jsx', '.json', '.sql', '.md', '.css', '.html', '.example']);

const LANG_MAP = {
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.json': 'json',
  '.sql': 'sql',
  '.md': 'markdown',
  '.css': 'css',
  '.html': 'html',
  '.example': 'env'
};

function collectFiles(dir) {
  let list = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (IGNORE_DIRS.has(entry.name) || IGNORE_FILES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      list = list.concat(collectFiles(full));
    } else {
      const ext = path.extname(entry.name);
      if (INCLUDE_EXTS.has(ext) || entry.name === '.gitignore') {
        list.push(full);
      }
    }
  }
  return list;
}

const files = collectFiles(rootDir);
const treeLines = files.map(f => `- ${path.relative(rootDir, f).replace(/\\/g, '/')}`);

const chunks = [];
chunks.push(`# Complete Codebase Snapshot — Trading Platform v2.0`);
chunks.push(``);
chunks.push(`Generated at: \`${new Date().toISOString()}\``);
chunks.push(`Total source/doc files included: **${files.length}**`);
chunks.push(``);
chunks.push(`## Repository File Tree`);
chunks.push(...treeLines);
chunks.push(``);
chunks.push(`---`);
chunks.push(``);

for (const file of files) {
  const rel = path.relative(rootDir, file).replace(/\\/g, '/');
  const ext = path.extname(file);
  const lang = LANG_MAP[ext] || '';
  const content = fs.readFileSync(file, 'utf8');
  const fence = ext === '.md' ? '````' : '```';

  chunks.push(`## File: \`${rel}\``);
  chunks.push(`${fence}${lang}`);
  chunks.push(content.trimEnd());
  chunks.push(`${fence}`);
  chunks.push(``);
}

const outputContent = chunks.join('\n');
const outPath = path.join(rootDir, 'CODEBASE_FULL.md');
fs.writeFileSync(outPath, outputContent, 'utf8');

console.log(`Exported ${files.length} files into ${outPath} (${(Buffer.byteLength(outputContent, 'utf8') / 1024).toFixed(1)} KB)`);
