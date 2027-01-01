import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';

export interface ArbRow {
  game?: string;
  boss?: string;
  feature?: string;
  image_tag1?: string;
  attack_tag2?: string;
  tag3?: string;
  tag4?: string;
  skills?: string;
}

const arbRowsCache = new Map<string, ArbRow[]>();

function isDevMode(): boolean {
  return Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);
}

export function resetArbCache(sourceDir?: string): void {
  if (sourceDir) {
    arbRowsCache.delete(path.resolve(sourceDir));
  } else {
    arbRowsCache.clear();
  }
}

function loadArbRows(sourceDir = process.cwd()): ArbRow[] {
  const key = path.resolve(sourceDir);
  if (!isDevMode() && arbRowsCache.has(key)) {
    return arbRowsCache.get(key)!;
  }
  const csvPath = path.join(key, '_data', 'ARB.csv');
  let rows: ArbRow[] = [];
  if (fs.existsSync(csvPath)) {
    const raw = fs.readFileSync(csvPath, 'utf8');
    rows = parse(raw, {
      columns: true,
      bom: true,
      relax_quotes: true,
      relax_column_count: true,
      skip_empty_lines: true,
    }) as ArbRow[];
  }
  if (!isDevMode()) {
    arbRowsCache.set(key, rows);
  }
  return rows;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function newlineToBr(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, '<br />');
}

function isPresent(value: string | undefined): value is string {
  return value !== undefined && value !== '' && value !== ' ';
}

function buildArbBadgeUrl(tag: string): string {
  const trimmed = tag.trim();
  const firstDash = trimmed.indexOf('-');
  const lastDash = trimmed.lastIndexOf('-');
  if (firstDash > 0 && lastDash > firstDash && lastDash < trimmed.length - 1) {
    const params = new URLSearchParams({
      label: trimmed.slice(0, firstDash),
      message: trimmed.slice(firstDash + 1, lastDash),
      color: trimmed.slice(lastDash + 1),
      style: 'flat',
    });
    return `https://img.shields.io/static/v1?${params.toString()}`;
  }
  return `https://img.shields.io/badge/${encodeURIComponent(trimmed)}.svg?style=flat`;
}

export function renderArbTable(filter: string, sourceDir = process.cwd()): string {
  const rows = loadArbRows(sourceDir).filter((row) => row.game === filter);
  const bodyRows = rows.map((line, idx) => {
    const featureParts: string[] = [];
    if (isPresent(line.feature)) {
      featureParts.push(newlineToBr(line.feature));
    }
    const tags = [line.image_tag1, line.attack_tag2, line.tag3, line.tag4];
    for (const tag of tags) {
      if (isPresent(tag)) {
        featureParts.push(
          `<img src="${escapeHtml(buildArbBadgeUrl(tag))}" alt="${escapeHtml(tag)}" height="20" loading="lazy" decoding="async">`
        );
      }
    }
    const bossHtml = line.boss ? newlineToBr(line.boss) : '';
    const skillsHtml = line.skills ? newlineToBr(line.skills) : '';
    return `<tr><td>${idx + 1}</td><td>${bossHtml}</td><td>${featureParts.join(' ')}</td><td>${skillsHtml}</td></tr>`;
  });

  return `<table>
<thead><tr><th></th><th>BOSS</th><th>特色</th><th>招式</th></tr></thead>
<tbody>
${bodyRows.join('\n')}
</tbody>
</table>`;
}
