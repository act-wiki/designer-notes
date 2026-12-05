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

let cachedRows: ArbRow[] | null = null;

function loadArbRows(sourceDir = process.cwd()): ArbRow[] {
  if (cachedRows) return cachedRows;
  const csvPath = path.join(sourceDir, '_data', 'ARB.csv');
  if (!fs.existsSync(csvPath)) {
    cachedRows = [];
    return cachedRows;
  }
  const raw = fs.readFileSync(csvPath, 'utf8');
  cachedRows = parse(raw, {
    columns: true,
    bom: true,
    relax_quotes: true,
    relax_column_count: true,
    skip_empty_lines: true,
  }) as ArbRow[];
  return cachedRows;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function newlineToBr(value: string): string {
  return value.replace(/\r?\n/g, '<br />\n');
}

function isPresent(value: string | undefined): value is string {
  return value !== undefined && value !== '' && value !== ' ';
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
          `<img src="https://img.shields.io/badge/${tag}.svg?style=flat" alt="${escapeHtml(tag)}">`
        );
      }
    }
    const skillsHtml = line.skills ? newlineToBr(line.skills) : '';
    return `    <tr>
      <td>${idx + 1}</td>
      <td>${line.boss ?? ''}</td>
      <td>
        ${featureParts.join('\n        ')}
      </td>
      <td>
        ${skillsHtml}
      </td>
    </tr>`;
  });

  return `<table>
  <thead>
    <tr>
      <th></th>
      <th>BOSS</th>
      <th>特色</th>
      <th>招式</th>
    </tr>
  </thead>
  <tbody>
${bodyRows.join('\n')}
  </tbody>
</table>`;
}
