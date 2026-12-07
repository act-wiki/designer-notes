import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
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

interface LegacyGitLogFile {
  source?: string;
  branch?: string;
  headCommit?: string;
  reinitCommit?: string;
  posts?: Record<string, RevisionEntry[]>;
}

const repoCache = new Map<string, string | null>();
const gitRootCache = new Map<string, string | null>();
const legacyLogCache = new Map<string, LegacyGitLogFile | null>();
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

function loadLegacyGitLog(sourceDir: string): LegacyGitLogFile | null {
  const key = path.resolve(sourceDir);
  if (legacyLogCache.has(key)) return legacyLogCache.get(key) ?? null;

  const filePath = path.join(key, '_data', 'legacy_git_log.json');
  let parsed: LegacyGitLogFile | null = null;
  if (fs.existsSync(filePath)) {
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as LegacyGitLogFile;
    } catch {
      parsed = null;
    }
  }

  legacyLogCache.set(key, parsed);
  return parsed;
}

function resolveLegacyEntries(
  resolvedSource: string,
  gitTopLevel: string | null,
  relPath: string,
  legacy: LegacyGitLogFile | null
): RevisionEntry[] {
  const postsMap = legacy?.posts;
  if (!postsMap) return [];

  if (Array.isArray(postsMap[relPath]) && postsMap[relPath].length > 0) {
    return postsMap[relPath];
  }

  // 若旧文章在重新初始化后被移动/重命名，则按首次添加路径回查历史记录
  if (gitTopLevel && Object.keys(postsMap).length > 0) {
    try {
      const names = execFileSync(
        'git',
        [
          '-C',
          resolvedSource,
          '-c',
          'core.quotepath=false',
          'log',
          '--follow',
          '--diff-filter=A',
          '--name-only',
          '--pretty=format:',
          '--',
          relPath,
        ],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      )
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      for (let i = names.length - 1; i >= 0; i--) {
        const candidate = names[i];
        if (Array.isArray(postsMap[candidate]) && postsMap[candidate].length > 0) {
          return postsMap[candidate];
        }
      }
    } catch {
      // 忽略路径追溯失败，直接按无历史记录处理
    }
  }

  return [];
}

function getAllRevisions(sourceDir: string, filePath: string): RevisionEntry[] {
  const resolvedSource = path.resolve(sourceDir);
  const absFile = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(resolvedSource, filePath);
  const cacheKey = `${resolvedSource}::${absFile}`;
  if (revisionCache.has(cacheKey)) return revisionCache.get(cacheKey)!;

  const gitTopLevel = getGitTopLevel(resolvedSource);
  const baseRoot = gitTopLevel ?? resolvedSource;
  const relPath = path.relative(baseRoot, absFile).split(path.sep).join('/');

  let output = '';
  if (gitTopLevel) {
    try {
      output = execFileSync(
        'git',
        ['-C', resolvedSource, 'log', '--follow', '--pretty=%H%x1f%ci%x1f%an%x1f%s', '--', relPath],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      ).trim();
    } catch {
      output = '';
    }
  }

  const currentWithHash = output
    ? output.split(/\r?\n/).filter(Boolean).map((line) => {
        const parts = line.split('\x1f');
        return {
          hash: (parts[0] ?? '').trim(),
          date: (parts[1] ?? '').trim(),
          author: (parts[2] ?? '').trim(),
          message: parts.slice(3).join('\x1f').trim(),
        };
      })
    : [];

  const legacy = loadLegacyGitLog(resolvedSource);
  const legacyEntries = resolveLegacyEntries(resolvedSource, gitTopLevel, relPath, legacy);

  let entries: RevisionEntry[];
  if (legacyEntries.length > 0) {
    const reinitCommit = legacy?.reinitCommit?.trim();
    const filteredCurrent: RevisionEntry[] = currentWithHash
      .filter((item) => !(reinitCommit && item.hash && item.hash.startsWith(reinitCommit)))
      .map(({ date, author, message }) => ({ date, author, message }));

    const seen = new Set<string>();
    entries = [];
    for (const item of [...filteredCurrent, ...legacyEntries]) {
      const sig = `${item.date ?? ''}\x1f${item.author ?? ''}\x1f${item.message}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      entries.push({
        date: item.date ?? null,
        author: item.author ?? null,
        message: item.message,
      });
    }
  } else {
    entries = currentWithHash.map(({ date, author, message }) => ({
      date,
      author,
      message,
    }));
  }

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
  legacyLogCache.clear();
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
