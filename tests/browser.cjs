#!/usr/bin/env node
/* Opt-in integration test. Requires playwright-core and a Chromium-family browser. */
'use strict';
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const C = require('../src/core.js');

const root = path.resolve(__dirname, '..');
const input = process.env.STUDIO_PATH || path.join(root, 'index.html');
const url = /^file:\/\//i.test(input) ? input : pathToFileURL(path.resolve(input)).href;
const out = path.resolve(process.env.QA_OUT || path.join(root, '.qa', 'browser'));
fs.mkdirSync(out, { recursive: true });
const errors = [], external = [], checks = [];
const stage = msg => { checks.push(msg); console.log('PASS ' + msg); };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const mode = page => page.locator('#status').getAttribute('data-mode');
const clock = page => page.locator('#counter').textContent();
const progress = page => page.locator('#seek').inputValue();
const rail = page => page.locator('.cb-rail').evaluate(el => el.style.transform);
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
const fixture = name => path.join(root, 'examples', name);

async function createPage(browser, width, height, mobile = false, locale = 'en-US') {
  const context = await browser.newContext({
    viewport: { width, height }, locale, offline: true, acceptDownloads: true,
    hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1, reducedMotion: 'reduce'
  });
  context.setDefaultTimeout(6500);
  context.on('request', req => { if (/^(https?|wss?):/i.test(req.url())) external.push(req.url()); });
  context.on('page', page => {
    page.on('pageerror', e => errors.push(e.stack));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('dialog', d => d.accept());
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('#reader .cb-paper p').first().waitFor();
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  return page;
}
async function download(page, selector) {
  const [item] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  const saved = path.join(out, path.basename(item.suggestedFilename()));
  await item.saveAs(saved);
  assert.equal(await item.failure(), null);
  return saved;
}
async function openFile(page, input) {
  await page.click('#files');
  await page.setInputFiles('#pickProject', input);
  await page.locator('#projects').waitFor({ state: 'hidden' });
}
async function change(page, id, value) {
  await page.locator('#' + id).evaluate((el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}
async function layout(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const stats = await page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const root = document.documentElement;
    const play = box('#play'), view = box('#reader');
    const issues = Array.from(document.querySelectorAll('button, input, textarea'))
      .filter(el => el.offsetWidth && el.offsetHeight)
      .filter(el => !el.getAttribute('aria-label') && !el.textContent.trim() && !el.labels?.length)
      .map(el => el.id || el.className);
    return [root.scrollWidth - root.clientWidth, view.height, play.width, issues];
  });
  assert.equal(stats[0], 0, 'horizontal overflow at ' + width);
  assert.ok(stats[1] > 180, 'insufficient reading height at ' + width);
  assert.ok(stats[2] >= 44);
  assert.deepEqual(stats[3], []);
}
async function desktop(browser) {
  const page = await createPage(browser, 1440, 900);
  try {
    assert.equal(await page.locator('#title').textContent(), 'The Morning Ferry');
    assert.equal(await page.locator('.chapter').count(), 4);
    await layout(page, 1440, 900);
    await shot(page, 'desktop');
    for (const [w, h] of [[1280, 720], [1024, 768], [900, 900], [768, 1024], [681, 700],
      [640, 640], [430, 750], [375, 812], [320, 658], [1440, 900]]) await layout(page, w, h);
    stage('offline render, labeled controls and 10 responsive widths');

    await page.keyboard.press('?');
    assert.equal(await page.locator('#manual').isVisible(), true);
    await page.keyboard.press('Escape');
    await page.click('#language');
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await page.locator('#title').textContent(), 'The Morning Ferry');
    await page.click('#language');
    await page.keyboard.press('m');
    assert.equal(await page.locator('#reader').evaluate(el => el.classList.contains('cb-mirror')), true);
    await page.keyboard.press('m');
    await page.keyboard.press('f');
    assert.equal(await page.locator('#stage').evaluate(el => el.clientWidth), 1440);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.inputValue('#speed'), '140');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('[aria-current="true"] .name').textContent(), 'On the crossing');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await progress(page), '0');
    stage('language, shortcut guide, mirror, focus, speed and section navigation');

    const start = await rail(page);
    await page.keyboard.press('Space');
    await delay(490);
    await page.keyboard.press('Space');
    const elapsed = await clock(page);
    assert.equal(await mode(page), 'paused');
    assert.notEqual(await rail(page), start);
    assert.notEqual(elapsed, '00:00.0');
    const position = await progress(page);
    await delay(270);
    assert.equal(await clock(page), elapsed);
    await change(page, 'size', 56);
    await layout(page, 1024, 768);
    assert.equal(await progress(page), position);
    assert.equal(await clock(page), elapsed);
    await page.click('#guide');
    assert.equal(await page.locator('.cb-line').isVisible(), false);
    await page.click('#guide');
    await layout(page, 1440, 900);
    stage('real scrolling, stable manual pause, guide and reflow-preserved position');

    await page.click('#play');
    await delay(180);
    // Headless Chromium keeps every page visible, even when opening another tab.
    // Inject the visibility signal only; observe the real clock and controls.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await delay(420);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await mode(page), 'paused');
    const hidden = await clock(page);
    await delay(220);
    assert.equal(await clock(page), hidden);
    stage('simulated visibility change pauses the real clock, with no auto-resume');

    const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('#screen')]);
    await popup.locator('.cb-paper p').first().waitFor();
    assert.equal(await popup.locator('.cb-paper').textContent(), await page.locator('.cb-paper').textContent());
    const before = await rail(popup);
    await page.click('#mirror');
    assert.equal(await popup.locator('.cb-mirror').count(), 1);
    await page.click('#play');
    await delay(330);
    assert.notEqual(await rail(popup), before);
    await popup.close();
    await page.waitForFunction(() => document.getElementById('screen').getAttribute('aria-pressed') === 'false');
    assert.equal(await mode(page), 'paused');
    await page.click('#mirror');
    stage('direct about:blank display, live movement, mirroring and disconnect pause');

    await page.click('#next');
    await page.click('#play');
    await delay(260);
    await page.click('#finish');
    await page.waitForSelector('#summary[open]');
    const first = await page.locator('#reportRows tr:nth-child(1) td:nth-child(3)').textContent();
    const second = await page.locator('#reportRows tr:nth-child(2) td:nth-child(3)').textContent();
    assert.notEqual(first, '00:00.0');
    assert.notEqual(second, '00:00.0');
    await page.keyboard.press('Escape');
    await page.click('#files');
    const projectFile = await download(page, '#saveProject');
    const saved = C.decode(fs.readFileSync(projectFile, 'utf8'));
    assert.equal(saved.finished, true);
    assert.ok(saved.take.actual[0] > 0 && saved.take.actual[1] > 0);
    assert.equal(saved.settings.size, 56);
    const plain = await download(page, '#saveScript');
    assert.equal(fs.readFileSync(plain, 'utf8'), saved.source);
    await page.keyboard.press('Escape');
    await page.click('#reset');
    assert.equal(await progress(page), '0');
    await openFile(page, projectFile);
    assert.equal(await mode(page), 'done');
    assert.equal(await clock(page), C.clock(saved.run.ms, true));
    assert.equal(await progress(page), String(Math.round(10000 * saved.run.pos / saved.model.length)));
    stage('manual finish, split timing, real script + project downloads and project re-import');

    await openFile(page, fixture('rehearsal.cuebreeze.json'));
    assert.equal(await mode(page), 'paused');
    assert.equal(await clock(page), '00:23.8');
    await page.click('#report');
    await page.click('#lastRun');
    assert.equal(await page.locator('#reportTotals td:nth-child(3)').textContent(), '01:13.2');
    await shot(page, 'report');
    await page.click('#replay');
    await delay(250);
    await page.click('#play');
    assert.equal(await mode(page), 'reviewPause');
    await change(page, 'seek', 5000);
    assert.equal(await clock(page), '00:36.6');
    await page.click('#leaveReplay');
    assert.equal(await clock(page), '00:23.8');
    stage('last take replay and time scrub leave the active run untouched');

    await page.click('#files');
    await page.setInputFiles('#pickProject', {
      name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"unknown"}')
    });
    await page.waitForFunction(() => !!document.getElementById('fileError').textContent);
    assert.equal(await clock(page), '00:23.8');
    await page.keyboard.press('Escape');
    await openFile(page, fixture('morning-ferry.zh-CN.txt'));
    await page.locator('#editor[open]').waitFor();
    assert.ok((await page.inputValue('#source')).includes('码头'));
    await page.keyboard.press('Escape');
    await page.click('#edit');
    await page.fill('#source', '# Broken | 00:65\nbad');
    await page.click('#scriptForm [type="submit"]');
    assert.equal(await page.locator('#parser.warning').count(), 1);
    await page.fill('#source', 'hello');
    await page.click('#addPause');
    assert.match(await page.inputValue('#source'), /pause 1.5/);
    await page.fill('#source', '# A | 00:02\nGo [pause 0.8] now\n# B | 00:01\nEnd');
    await page.fill('#name', 'Clock check');
    await page.click('#scriptForm [type="submit"]');
    await change(page, 'speed', 120);
    assert.equal(await progress(page), '0');
    stage('UTF-8 text import, invalid projects and invalid script diagnostics, draft edit and apply');

    await page.click('#play');
    await page.waitForFunction(() => document.getElementById('status').dataset.mode === 'hold');
    const held = await rail(page);
    await delay(200);
    assert.equal(await rail(page), held);
    await page.locator('#summary[open]').waitFor();
    assert.equal(await clock(page), '00:02.3');
    assert.equal(await mode(page), 'done');
    const csv = fs.readFileSync(await download(page, '#csv'), 'utf8');
    assert.match(csv, /1,"A",2\.000,1\.800,-0\.200,2,0\.800/);
    assert.match(csv, /2,"B",1\.000,0\.500,-0\.500,1,0\.000/);
    assert.match(csv, /"Total",3\.000,2\.300,-0\.700/);
    await page.click('#replay');
    await page.waitForFunction(() => document.getElementById('status').dataset.mode === 'reviewPause');
    assert.equal(await progress(page), '10000');
    await page.click('#leaveReplay');
    assert.equal(await mode(page), 'done');
    stage('automatic hold, exact 2.300s stop, split CSV and complete pace replay');
  } finally {
    await page.context().close();
  }
}

async function mobile(browser) {
  const page = await createPage(browser, 390, 844, true, 'zh-CN');
  try {
    await layout(page, 390, 844);
    assert.equal(await page.locator('#title').textContent(), '清晨的渡轮');
    await shot(page, 'mobile');
    await page.tap('#reader');
    await delay(235);
    await page.tap('#reader');
    assert.equal(await mode(page), 'paused');
    const before = Number(await progress(page));
    assert.ok(before > 0);
    const session = await page.context().newCDPSession(page);
    for (const [type, y] of [['touchStart', 420], ['touchMove', 340], ['touchMove', 290], ['touchEnd', 0]]) {
      await session.send('Input.dispatchTouchEvent', {
        type, touchPoints: y ? [{ x: 180, y }] : []
      });
    }
    await session.detach();
    assert.ok(Number(await progress(page)) > before);
    await page.tap('#focus');
    await layout(page, 320, 658);
    await page.tap('#focus');
    await page.tap('#edit');
    assert.equal(await page.locator('#editor[open]').count(), 1);
    await page.tap('#editor [data-close]');
    await page.tap('#files');
    await page.tap('#sampleEn');
    await page.tap('#scriptForm [type="submit"]');
    assert.equal(await page.locator('#title').textContent(), 'The Morning Ferry');
    assert.equal(await page.inputValue('#speed'), '135');
    await page.tap('#language');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    stage('Chinese mobile UI, tap, drag, 320px focus, sample drafts and switching languages');
  } finally {
    await page.context().close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXE || undefined, headless: true });
  try {
    await desktop(browser);
    await mobile(browser);
    assert.deepEqual(errors, [], 'browser errors: ' + errors.join('\n'));
    assert.deepEqual(external, [], 'unexpected remote requests');
    stage('zero remote requests, uncaught errors or console errors');
    fs.writeFileSync(path.join(out, 'qa.json'), JSON.stringify({
      input: url, browser: browser.version(), offline: true, checks, errors, external
    }, null, 2));
    console.log('Browser QA: ' + checks.length + ' checks passed → ' + out);
  } finally {
    if (errors.length) console.error(errors.join('\n'));
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
