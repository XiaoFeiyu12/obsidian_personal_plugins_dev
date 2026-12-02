'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const expected = path.join(root, 'releases/installed-0.7.4');
const actual = path.join(root, 'dist/word-workbench');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
for (const name of ['main.js', 'styles.css', 'manifest.json']) {
  const a = fs.readFileSync(path.join(actual, name));
  const b = fs.readFileSync(path.join(expected, name));
  if (!a.equals(b)) throw Error(`${name}: generated code differs from tracked installed 0.7.4 baseline (${hash(a)} vs ${hash(b)})`);
  console.log(`${name}: exact, sha256=${hash(a)}`);
}