// Run with: npm run verify:hits
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { siteConfig } from '../src/config.ts';

assert.equal(siteConfig.hits.enabled, false, 'Hits must be disabled by default');

const footerSource = fs.readFileSync(
  path.join(process.cwd(), 'src', 'components', 'Footer.astro'),
  'utf8'
);

assert.match(
  footerSource,
  /\{hitsEnabled && <img id="hits-badge"/,
  'Footer hits badge must be gated by hitsEnabled'
);
assert.match(
  footerSource,
  /\{hitsEnabled && <script is:inline src="\/assets\/js\/hits\.js"/,
  'Footer hits script must be gated by hitsEnabled'
);

// 若已完成构建，同步校验构建产物中未渲染访问统计元素
const builtIndex = path.join(process.cwd(), 'dist', 'index.html');
if (fs.existsSync(builtIndex)) {
  const html = fs.readFileSync(builtIndex, 'utf8');
  assert.equal(html.includes('id="hits-badge"'), false, 'Built index must not include hits badge when disabled');
  assert.equal(html.includes('/assets/js/hits.js'), false, 'Built index must not include hits script when disabled');
}

console.log('PASS: default disabled; footer badge and script gated cleanly by hits.enabled');
