import { execFileSync } from 'node:child_process';
import path from 'node:path';

export interface RevisionEntry {
  date: string | null;
  author: string | null;
  message: string;
  omitted?: boolean;
}

export interface RevisionSummary {
  createdAt: string;
  updatedAt: string;
  count: number;
}

export interface PostRevisionData {
  revisions: RevisionEntry[] | null;
  summary: RevisionSummary | null;
}

const repoCache = new Map<string, string | null>();
const gitRootCache = new Map<string, string | null>();
const revisionCache = new Map<string, RevisionEntry[]>();

export function parseGitHubNwo(url: string | null | undefined): string | null {
  if (!url) return null;
  const cleaned = url.trim().replace(/\.git\/?$/i, '');
  const m = cleaned.match(/github\.com[:/]([^/]+)\/([^/]+)\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

export function detectGitHubRepo(sourceDir = process.cwd()): string | null {
  const key = path.resolve(sourceDir);
  if (repoCache.has(key)) return repoCache.get(key) ?? null;

  let result: string | null = null;
  try {
    const out = execFileSync('git', ['config', '--get', 'remote.origin.url'], {
      cwd: key,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    result = parseGitHubNwo(out);
  } catch {
    result = null;
  }

  if (!result && key === path.resolve(process.cwd()) && process.env.GITHUB_REPOSITORY) {
    const envRepo = process.env.GITHUB_REPOSITORY.trim();
    if (/^[^/\s]+\/[^/\s]+$/.test(envRepo)) {
      result = envRepo;
    }
  }

  repoCache.set(key, result);
  return result;
}

function getGitTopLevel(sourceDir: string): string | null {
  const key = path.resolve(sourceDir);
  if (gitRootCache.has(key)) return gitRootCache.get(key) ?? null;

  let root: string | null = null;
  try {
    const inside = execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: key,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (inside === 'true') {
      root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: key,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    }
  } catch {
    root = null;
  }

  gitRootCache.set(key, root);
  return root;
}

function getAllRevisions(sourceDir: string, filePath: string): RevisionEntry[] {
  const resolvedSource = path.resolve(sourceDir);
  const absFile = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(resolvedSource, filePath);
  const cacheKey = `${resolvedSource}::${absFile}`;
  if (revisionCache.has(cacheKey)) return revisionCache.get(cacheKey)!;

  const gitTopLevel = getGitTopLevel(resolvedSource);
  if (!gitTopLevel) {
    revisionCache.set(cacheKey, []);
    return [];
  }

  const relPath = path.relative(gitTopLevel, absFile).split(path.sep).join('/');
  let output = '';
  try {
    output = execFileSync(
      'git',
      ['-C', resolvedSource, 'log', '--follow', '--pretty=%ci|%an|%s', '--', relPath],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    ).trim();
  } catch {
    output = '';
  }

  const entries: RevisionEntry[] = output
    ? output.split(/\r?\n/).filter(Boolean).map((line) => {
        const parts = line.split('|');
        return {
          date: (parts[0] ?? '').trim(),
          author: (parts[1] ?? '').trim(),
          message: parts.slice(2).join('|').trim(),
        };
      })
    : [];

  revisionCache.set(cacheKey, entries);
  return entries;
}

export function getPostRevisions(
  sourceDir: string,
  filePath: string,
  options: { maxCount?: number; enabled?: boolean } = {}
): PostRevisionData {
  if (options.enabled === false || process.env.NO_REVISION === '1') {
    return { revisions: null, summary: null };
  }

  const all = getAllRevisions(sourceDir, filePath);
  if (all.length === 0) {
    return { revisions: null, summary: null };
  }

  const maxCount = Math.max(options.maxCount ?? 20, 4);
  let revisions: RevisionEntry[];
  if (all.length <= maxCount) {
    revisions = all;
  } else {
    const oldestCount = 3;
    const recentCount = Math.max(maxCount - oldestCount, 1);
    revisions = [
      ...all.slice(0, recentCount),
      { date: null, author: null, message: '...', omitted: true },
      ...all.slice(-oldestCount),
    ];
  }

  const summary: RevisionSummary = {
    createdAt: all[all.length - 1].date ?? '',
    updatedAt: all[0].date ?? '',
    count: all.length,
  };

  return { revisions, summary };
}

export function clearGitCaches(): void {
  repoCache.clear();
  gitRootCache.clear();
  revisionCache.clear();
}

export function formatGitDateYmd(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const m = dateStr.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : dateStr;
}

export function formatGitDateYearMonth(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const m = dateStr.match(/^(\d{4})-(\d{2})/);
  if (!m) return dateStr;
  return `${m[1]}年${Number(m[2])}月`;
}
