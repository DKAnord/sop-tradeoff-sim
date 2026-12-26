#!/usr/bin/env node
/**
 * ChainCraft — Repository Verification Gate
 * 1) Strict < 600 line modularity gate on all authored .mjs, .js, .css, .html
 * 2) Zero external CDN URLs or remote assets
 * 3) Dynamic clean-room, privacy & secret scan (0 hits)
 * 4) Runs `node --test tests/*.test.mjs`
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'coverage']);
const CODE_EXTS = new Set(['.mjs', '.js', '.css', '.html']);
const TEXT_EXTS = new Set(['.mjs', '.js', '.css', '.html', '.md', '.json', '.yml', '.yaml']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT).sort();
let failed = false;

// 1. Line count gate (< 600 lines)
const overLimit = [];
let maxLines = 0;
let maxFile = '';
for (const file of files) {
  const ext = path.extname(file);
  if (!CODE_EXTS.has(ext)) continue;
  const rel = path.relative(ROOT, file);
  const text = fs.readFileSync(file, 'utf8');
  const lineCount = text.split('\n').length;
  if (lineCount > maxLines) {
    maxLines = lineCount;
    maxFile = rel;
  }
  if (lineCount >= 600) {
    overLimit.push(`${rel} (${lineCount} lines)`);
  }
}
if (overLimit.length > 0) {
  console.error('FAIL [modularity]: files >= 600 lines:', overLimit);
  failed = true;
} else {
  console.log(`PASS [modularity]: all .mjs/.js/.css/.html files strictly < 600 lines (max ${maxLines}: ${maxFile}).`);
}

// 2. Zero external CDN gate (patterns constructed dynamically)
const cdnTokens = [
  ['fonts.', 'googleapis.com'].join(''),
  ['fonts.', 'gstatic.com'].join(''),
  ['unpkg', '.com'].join(''),
  ['jsde', 'livr.net'].join(''),
  ['cdnjs.', 'cloudflare.com'].join(''),
  ['<script src="', 'http'].join(''),
  ['<link href="', 'http'].join(''),
  ['<link rel="stylesheet" href="', 'http'].join(''),
  ['@import url("', 'http'].join(''),
  ["@import url('", 'http'].join(''),
];
const cdnHits = [];
for (const file of files) {
  const rel = path.relative(ROOT, file);
  if (rel === 'scripts/check.mjs') continue;
  if (!TEXT_EXTS.has(path.extname(file))) continue;
  const text = fs.readFileSync(file, 'utf8').toLowerCase();
  for (const tok of cdnTokens) {
    if (text.includes(tok.toLowerCase())) cdnHits.push(`${rel} matched blocked external ref`);
  }
}
if (cdnHits.length > 0) {
  console.error('FAIL [zero-cdn]:', cdnHits);
  failed = true;
} else {
  console.log('PASS [zero-cdn]: 0 external CDN URLs or remote assets.');
}

// 3. Generic secret, private-network & local-path hygiene scan
const secretAndEnvRules = [
  { id: 'github_pat', re: /\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { id: 'cloud_api_key', re: /\b(?:AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})\b/ },
  { id: 'llm_or_chat_token', re: /(?<![a-z0-9])(?:sk-[A-Za-z0-9_-]{16,}|xox[abprs]-[A-Za-z0-9-]{10,})/i },
  { id: 'auth_header_or_jwt', re: /\b(?:Bearer\s+[A-Za-z0-9._~+/=-]{12,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,})\b/ },
  { id: 'pem_private_key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  {
    id: 'private_or_tailnet_ip',
    re: /\b(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b/,
  },
  { id: 'tailnet_domain', re: /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net\b/i },
  { id: 'local_abs_path', re: /(?:^|[\s"'([=:,])\/(?:Users|home|config|root|private\/var)\/[A-Za-z0-9._-]+/ },
];

const leakHits = [];
for (const file of files) {
  const rel = path.relative(ROOT, file);
  if (rel === 'scripts/check.mjs') continue;
  if (!TEXT_EXTS.has(path.extname(file))) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const rule of secretAndEnvRules) {
    if (rule.re.test(text)) {
      leakHits.push(`${rel} matched ${rule.id}`);
    }
  }
}
if (leakHits.length > 0) {
  console.error('FAIL [privacy-hygiene]:', leakHits);
  failed = true;
} else {
  console.log('PASS [privacy-hygiene]: 0 secret, private-IP, or local-path hits across source/doc files.');
}

// 4. Unit & integration tests
const testFiles = fs
  .readdirSync(path.join(ROOT, 'tests'))
  .filter((f) => f.endsWith('.test.mjs'))
  .sort()
  .map((f) => path.join('tests', f));

try {
  execFileSync(process.execPath, ['--test', '--test-concurrency=1', ...testFiles], { cwd: ROOT, stdio: 'inherit' });
  console.log(`PASS [tests]: all ${testFiles.length} test files passed.`);
} catch {
  console.error('FAIL [tests]: test suite failed.');
  failed = true;
}

if (failed) process.exit(1);
console.log('ALL CHECKS PASSED.');
