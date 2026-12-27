'use strict';
// Run with node tests/browser/contrast.cjs against the fictional build in README.md.
// Complements screen-access.cjs for the elements axe could not resolve. Samples
// cover these viewports and states only. No screenshots are saved.
const assert = require('node:assert/strict');
const { run } = require('./smoke.cjs');
const { makeScenario } = require('../scenarios/seeds.cjs');
const { sharedFiles } = require('./identity-fixture.cjs');
const context = { deviceScaleFactor: 1, reducedMotion: 'reduce' };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

// WCAG relative luminance in sRGB. Compare unrounded values, never the
// anti-aliased edges of a glyph against the background.
function luminance([r, g, b]) {
  const linear = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  return .2126 * linear(r / 255) + .7152 * linear(g / 255) + .0722 * linear(b / 255);
}

function check(label, { color, size, weight }, backgrounds) {
  const foreground = luminance(color);
  const required = size >= 24 || (size >= 14 * 96 / 72 && weight >= 700) ? 3 : 4.5;
  let min = Infinity;
  for (const rgb of backgrounds) {
    const bg = luminance(rgb);
    min = Math.min(min, (Math.max(foreground, bg) + .05) / (Math.min(foreground, bg) + .05));
  }
  assert(Number.isFinite(min), label + ' has no samples');
  assert(min >= required, label + ' contrast ' + min + ' below ' + required);
  return min;
}

// Only accept the opaque, unfiltered sRGB text and solid dialog backgrounds
// used here. Revisit the measurement if the design changes.
async function textStyle(locator, solid = true) {
  return locator.evaluate((el, solid) => {
    const rgb = css => {
      if (!/^rgb\(\d+, \d+, \d+\)$/.test(css)) throw Error('Expected opaque sRGB, got ' + css);
      return css.match(/\d+/g).map(Number);
    };
    const style = getComputedStyle(el);
    const color = rgb(style.webkitTextFillColor);
    let background;
    for (let node = el; node; node = node.parentElement) {
      const s = getComputedStyle(node);
      if (s.opacity !== '1' || s.filter !== 'none' || s.mixBlendMode !== 'normal') throw Error('Unexpected compositing');
      if (solid && !background) {
        if (s.backgroundImage !== 'none') throw Error('Expected solid background');
        if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') background = rgb(s.backgroundColor);
      }
    }
    if (solid && !background) throw Error('No solid background');
    return { color, background, size: parseFloat(style.fontSize), weight: parseFloat(style.fontWeight) };
  }, solid);
}

async function banner({ page, calls }) {
  const cover = page.locator('.entry-cover');
  await cover.waitFor();
  const labels = ['.entry-brand', '.entry-motto', '.entry-motto em'];
  const cases = [
    [320, 568], [320, 720], [320, 748], [390, 844], [768, 1024], [844, 390], [1440, 900],
    // The fallback italic faces extend farther into the illustration.
    [320, 748, 'Georgia, serif'], [360, 740, 'Georgia, serif'], [480, 680, 'Georgia, serif'], [320, 768, 'serif'],
  ];
  for (const [width, height, fallback] of cases) {
    const name = width + 'x' + height + (fallback ? ' (' + fallback + ')' : '');
    await page.setViewportSize({ width, height });
    if (fallback) await cover.evaluate((el, font) => el.style.setProperty('--entry-serif', font), fallback);
    await page.evaluate(() => document.fonts.ready);
    // Hide only text fill, keeping the illustrated background and gradient.
    // One color channel per label yields three independent glyph masks even
    // where the italic lettering overhangs the bounds of its text node.
    const shot = async colors => (await cover.screenshot({
      style: labels.map((label, i) => label + '{-webkit-text-fill-color:' + colors[i] + '!important}').join('\n'),
    })).toString('base64');
    const background = await shot(labels.map(() => 'transparent'));
    const black = await shot(labels.map(() => 'black'));
    const masks = await shot(['#f00', '#0f0', '#00f']);
    const samples = await page.evaluate(async images => {
      const [bg, black, masks] = await Promise.all(images.map(async data => {
        const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height).data;
      }));
      if (bg.length !== black.length || bg.length !== masks.length) throw Error('Banner moved');
      return [0, 1, 2].map(channel => {
        const colors = new Map();
        for (let i = 0; i < bg.length; i += 4) {
          if (masks[i + channel] - black[i + channel] < 2) continue;
          const rgb = [bg[i], bg[i + 1], bg[i + 2]];
          colors.set(rgb.join(), rgb);
        }
        return [...colors.values()];
      });
    }, [background, black, masks]);
    const results = [];
    for (const [i, label] of labels.entries()) {
      const style = await textStyle(page.locator(label), false);
      results.push(label + ' ' + check(name + ' ' + label, style, samples[i]).toFixed(2));
    }
    if (fallback) await cover.evaluate(el => el.style.removeProperty('--entry-serif'));
    console.log('PASS banner ' + name + ' · ' + results.join(' · '));
  }
  assert(calls.every(c => c.method === 'GET'));
}

// Do not accept a passing color pair if the text is clipped or behind the
// footer. Check the ends and middle of every wrapped line in the open dialog.
async function visibleText(locator) {
  const visible = await locator.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = [...range.getClientRects()].filter(r => r.width && r.height);
    return el.innerText.trim() && lines.length && lines.every(r =>
      [r.left + 1, r.left + r.width / 2, r.right - 1].every(x =>
        [r.top + 1, r.top + r.height / 2, r.bottom - 1].every(y => el.contains(document.elementFromPoint(x, y)))));
  });
  assert(visible, locator + ' clipped or obscured');
  const style = await textStyle(locator);
  return check(String(locator), style, [style.background]);
}

// These arrows repeat visible action labels. Require an accessible
// name without the arrow and a visible label alongside the hidden symbol.
async function decorative(control, label, symbol) {
  const arrow = control.locator('span[aria-hidden="true"]');
  assert.equal(await arrow.innerText(), symbol);
  assert((await control.innerText()).replace(/\s+/g, ' ').includes(label), label);
}

async function workspace({ page, db, calls }) {
  const nav = page.locator('.workspace-navigation');
  const width = page.viewportSize().width;
  await decorative(button(page, 'Full agenda'), 'Full agenda', '→');
  await page.getByRole('button',{name:/^File check/}).click();
  const files=page.locator('.file-check');
  await decorative(button(page, 'Full agenda'), 'Full agenda', '→');
  await files.locator('.task-plan-open').first().click();
  const help=page.locator('.task-plan-dialog p').filter({hasText:'Defaults to 9 AM'});
  await help.scrollIntoViewIfNeeded();
  console.log('PASS '+width+' · task planning '+(await visibleText(help)).toFixed(2));
  await page.keyboard.press('Escape');
  await button(files,'Log conversation').first().click();
  await decorative(button(page, 'Full agenda'), 'Full agenda', '→');
  await button(files,'Cancel').click();
  await files.getByRole('button',{name:/^Start review/}).click();
  const review=page.locator('#review-work');
  await review.locator('article').waitFor();
  const text=review.locator('.review-decision p').first();
  const reminder=review.locator('.review-decision .review-tip');
  const aside=button(review,'Set aside');
  const next=review.getByRole('button',{name:/^Check saved data/});
  const checks=await Promise.all([text,reminder,aside,next].map(l=>visibleText(l)));
  await button(review,'Summary').click();
  await decorative(button(page, 'Full agenda'), 'Full agenda', '→');
  await button(review,'End review').click();
  await button(review,'Clear progress').click();
  console.log('PASS '+width+' · visible file actions and instructions '+Math.min(...checks).toFixed(2));
  await button(nav, 'Matters').click();
  await button(page, 'New matter').click();
  const intake = page.locator('.matter-intake');
  await intake.getByLabel('Client name', { exact: true }).fill(db.matters[0].client_name);
  await intake.locator('summary').click();
  await decorative(intake.getByRole('button', { name: /possible match(es)? Compare$/ }), 'Compare', '↓');
  await decorative(button(intake, 'Review matches to continue'), 'Review matches to continue', '↑');
  const dateLinks = await intake.locator('.intake-date-link').count();
  for (let i = 0; i < dateLinks; i++) {
    await decorative(button(intake, 'Enter date for the draft incident').nth(i), 'Enter date', '↓');
  }
  await button(nav, 'Case file').click();
  await page.locator('.workspace-matter-nav').getByRole('button', { name: /^Money\b/ }).click();
  const copy = 'Copy current to hypothetical';
  await decorative(button(page, copy), copy, '→');
  await button(nav, 'Agenda').click();
  await decorative(page.getByRole('link', { name: 'Back to agenda', exact: true }), 'Back to agenda', '↑');
  console.log('PASS ' + width + ' · ' + (5 + dateLinks) + ' decorative arrows with named controls');

  await button(nav, 'Firm review').click();
  await button(page, 'Search workspace').click();
  const dialog = page.getByRole('dialog', { name: 'Search workspace' });
  const rows = dialog.getByRole('option');
  await rows.first().waitFor();
  const count = await rows.count();
  assert(count >= 13, 'Expected the flagged results through #result-12');
  const footer = dialog.locator('footer');
  await footer.scrollIntoViewIfNeeded();
  const minimum = { footer: await visibleText(footer), title: Infinity, description: Infinity };
  async function inspectRow(i, selected) {
    const row = dialog.locator('#result-' + i + '[aria-selected="' + selected + '"]');
    await row.waitFor();
    minimum.title = Math.min(minimum.title, await visibleText(row.locator('b')));
    minimum.description = Math.min(minimum.description, await visibleText(row.locator('small')));
    minimum.footer = Math.min(minimum.footer, await visibleText(footer));
  }
  // Let the real keyboard handler reveal each row. Check it again in
  // its default state as soon as the selection moves to its neighbor.
  await inspectRow(0, true);
  for (let i = 1; i < count; i++) {
    await page.keyboard.press('ArrowDown');
    await inspectRow(i, true);
    await inspectRow(i - 1, false);
  }
  await page.keyboard.press('ArrowUp');
  await inspectRow(count - 1, false);
  console.log('PASS ' + width + ' · ' + count + ' search rows, default and selected · ' +
    Object.entries(minimum).map(([key, ratio]) => key + ' ' + ratio.toFixed(2)).join(' · '));
  await dialog.getByRole('combobox').fill('Reed');
  const prompt=dialog.locator('#desk-choose');
  await prompt.waitFor();
  const sameName=[await visibleText(prompt)];
  for(let i=0;i<2;i++) {
    for (const selector of ['small','.desk-reason']) {
      const detail=rows.nth(i).locator(selector);
      await detail.scrollIntoViewIfNeeded();
      sameName.push(await visibleText(detail));
    }
  }
  console.log('PASS '+width+' · caller disambiguation '+Math.min(...sameName).toFixed(2));
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await button(page, 'New task').click();
  const note = page.locator('.desk-capture > p');
  await note.scrollIntoViewIfNeeded();
  console.log('PASS ' + width + ' · new task instructions ' + (await visibleText(note)).toFixed(2));
  assert(calls.every(c => c.method === 'GET'), 'Contrast checks must be read-only');
}

async function sharedContrast({page,calls}){
  const width=page.viewportSize().width;
  await page.getByRole('button',{name:/^File check/}).click();
  const panel=page.locator('.file-check');
  await panel.getByRole('button',{name:/^Shared details/}).click();
  await decorative(button(page,'Full agenda'),'Full agenda','→');
  await panel.getByRole('button',{name:/^Compare files/}).first().click();
  const modal=page.getByRole('dialog',{name:'Compare files'});
  await modal.waitFor();
  const first=modal.locator('.compare-list > p').first();
  const last=modal.locator('.compare-list > p').last();
  const readings=[await visibleText(first)];
  await modal.evaluate(el=>el.scrollTo(0,el.scrollHeight));
  readings.push(await visibleText(last));
  const current=modal.locator('.compare-pin .compare-line');
  const archive=modal.locator('.compare-list .compare-line').last();
  for(const group of [current,archive]){
    for(const element of await group.locator('small,strong').all()) readings.push(await visibleText(element));
  }
  await page.keyboard.press('Escape');
  await modal.waitFor({state:'hidden'});
  await button(page,'New task').click();
  const task=page.getByRole('dialog',{name:'New task'});
  await task.getByLabel('Task matter').selectOption(sharedFiles().ids.first);
  await task.locator('.task-file-identity').waitFor();
  await task.evaluate(el=>el.scrollTop=0);
  for(const label of [task.locator('p').first(),task.locator('.task-file-identity > bdi'),task.locator('.identity-reference')]){
    readings.push(await visibleText(label));
  }
  assert(calls.every(c=>c.method==='GET'));
  console.log('PASS '+width+' · current file, archive, comparison guidance and task identity '+Math.min(...readings).toFixed(2));
}

(async () => {
  await run(banner, { role: 'anonymous', context });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { db, now } = makeScenario('A');
    await run(workspace, { db, now, context: { ...context, viewport } });
    await run(sharedContrast,{db:sharedFiles().db,now,context:{...context,viewport}});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
