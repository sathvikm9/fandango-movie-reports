import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {demoReport} from '../web/demo.mjs';
import {validateReport,makeRows,summarize} from '../web/core.mjs';
import {imageModel} from '../web/report-image.mjs';
test('demo is explicitly fictional and has internally consistent counts',()=>{
  const raw=demoReport(),report=validateReport(raw),rows=makeRows(report),summary=summarize(rows);
  assert.equal(raw.demo,true);assert.equal(report.demo,true);assert.equal(summary.theaters,6);assert.equal(summary.shows,18);assert.equal(summary.unknown,0);
  assert.ok(rows.every(r=>r.show.bookingUrl===null&&r.record.booked+r.record.available===r.record.capacity));
  assert.equal(imageModel(rows,report.date,report.checkedAt,{demo:true}).demo,true);
});
test('hosted build has no preloaded data and allows only public report fetches',()=>{
  execFileSync(process.execPath,['tools/build-pages.mjs'],{stdio:'pipe'});
  const html=fs.readFileSync('_site/index.html','utf8');
  assert.ok(html.includes('<script id="initial-data" type="application/json">null</script>'));
  assert.ok(html.includes('connect-src https://raw.githubusercontent.com'));
  assert.ok(html.includes('const HOSTED_VIEWER=true;'));
  assert.ok(html.includes('id="history"'));
  assert.ok(html.includes('id="history-menu"'));
  assert.ok(html.includes('id="restore-history"'));
  const script=/<script>([\s\S]*)<\/script>/.exec(html)?.[1];assert.ok(script);
  const hash=createHash('sha256').update(script).digest('base64');assert.ok(html.includes(`script-src 'sha256-${hash}'`));
  assert.ok(!html.includes('/* APP_CODE */'));assert.ok(!html.includes('/* PREMIUM_CSS */'));
  assert.ok(html.includes('id="site-version">Build '));
});
test('standalone build remains offline-only',()=>{
  execFileSync(process.execPath,['tools/build-viewer.mjs'],{stdio:'pipe'});
  const html=fs.readFileSync('viewer.html','utf8');
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes('const HOSTED_VIEWER=false;'));
});
