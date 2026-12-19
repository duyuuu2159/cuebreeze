#!/usr/bin/env node
/* Build a portable, dependency-free page. No minifier, fetch, or network step. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
if (!process.argv[2]) {
  console.error('Usage: node tools/inline.cjs <new-output.html>');
  process.exit(2);
}
const output = path.resolve(process.argv[2]);
if (!/\.html?$/i.test(output)) throw new Error('Choose a new .html output path.');
const html = read('index.html')
  .replace('<html lang="en">', () => '<!--\n' + read('LICENSE') + '-->\n<html lang="en">')
  .replace(/<link rel="stylesheet" href="(src\/[\w.-]+\.css)">/g,
    (_, file) => '<style>\n' + read(file).replace(/<\/style/gi, '<\\/style') + '</style>')
  .replace(/<script src="(src\/[\w.-]+\.js)"><\/script>/g,
    (_, file) => '<script>\n' + read(file).replace(/<\/script/gi, '<\\/script') + '</script>');
if (!html.includes('MIT License') || /<(script|link)\b[^>]*\b(?:src|href)=/i.test(html)) {
  throw new Error('Unbundled assets or missing license');
}
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, html, { flag: 'wx' });
console.log('CueBreeze: ' + output + ' (' + Buffer.byteLength(html) + ' bytes)');
