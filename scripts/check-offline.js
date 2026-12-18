// npm run check:offline
// Static scan proving the project needs no network at runtime. Exits non-zero (printing file:line) when it finds:
//   1. http(s)/ws(s) URLs whose host is not local (allow-list: localhost, 127.0.0.1, ::1, XML namespace hosts such as w3.org)
//   2. protocol-relative remote references (src="//...", url(//...)), CDN / remote font / analytics / external-API hostnames
//   3. a server or dev server that is not pinned to 127.0.0.1 (0.0.0.0, host:true, --host, listen() without host, missing bind)
// Scans every text source file except node_modules, .git, lockfiles, dist/build output, db/uploads data and .env.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SELF = path.relative(ROOT, fileURLToPath(import.meta.url));

// .agents/ and .claude/ hold agent tooling/skill docs (not app source, never shipped or fetched at runtime); skills-lock.json is their lockfile.
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'uploads', '.vite', '.claude', '.agents']);
const SKIP_FILES = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'skills-lock.json', '.env', '.DS_Store']);
const TEXT_EXT = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.css', '.scss', '.html', '.htm', '.json', '.md', '.sql', '.svg', '.yml', '.yaml', '.txt', '.example', '.env']);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
// Well-known XML/SVG/XHTML namespace identifiers (never fetched; just identifiers).
const XML_NS_HOSTS = new Set(['www.w3.org', 'w3.org']);

// Hostnames that must never be referenced, even without a scheme.
const REMOTE_HOST_PATTERNS = [
  /(?:^|[^\w.-])(?:[\w-]+\.)*(?:googleapis|gstatic|googletagmanager|google-analytics|doubleclick|googlesyndication)\.com\b/i,
  /(?:^|[^\w.-])(?:cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|stackpath\.bootstrapcdn\.com|maxcdn\.bootstrapcdn\.com|use\.fontawesome\.com|kit\.fontawesome\.com|use\.typekit\.net|fonts\.bunny\.net|esm\.sh|cdn\.skypack\.dev|ajax\.aspnetcdn\.com|code\.jquery\.com)\b/i,
  /(?:^|[^\w.-])(?:sentry\.io|segment\.(?:com|io)|mixpanel\.com|hotjar\.com|amplitude\.com|plausible\.io|gravatar\.com|api\.openai\.com|api\.anthropic\.com)\b/i,
];

const findings = [];
const add = (file, line, msg, text) => findings.push({ file, line, msg, text: String(text).trim().slice(0, 160) });

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(path.join(dir, ent.name), out);
    } else if (ent.isFile()) {
      if (SKIP_FILES.has(ent.name)) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (TEXT_EXT.has(ext) || ent.name.startsWith('.env')) out.push(path.join(dir, ent.name));
    }
  }
  return out;
}

const URL_RE = /\b(?:https?|wss?):\/\/([^\s'"`<>()\\,;]*)/gi;

function hostOf(rest) {
  // rest = everything after "scheme://"
  const noUser = rest.replace(/^[^/@]*@/, '');
  const m = /^(\[[^\]]+\]|[^/:?#]*)/.exec(noUser);
  return (m ? m[1] : '').toLowerCase();
}

function scanUrls(rel, lines) {
  lines.forEach((text, i) => {
    for (const m of text.matchAll(URL_RE)) {
      const host = hostOf(m[1]);
      if (host === '' || host.startsWith('${') || host.startsWith('$') || host.startsWith('{')) continue; // dynamic, e.g. http://${host}:3001 (bind is checked separately)
      if (LOCAL_HOSTS.has(host)) continue;
      if (XML_NS_HOSTS.has(host)) continue;
      add(rel, i + 1, `non-local URL (host "${host}")`, text);
    }
  });
}

function scanRemoteRefs(rel, lines) {
  lines.forEach((text, i) => {
    if (/\b(?:src|href|action|poster)\s*=\s*["']\s*\/\/[\w[]/i.test(text)) add(rel, i + 1, 'protocol-relative remote reference', text);
    if (/url\(\s*["']?\s*\/\/[\w[]/i.test(text)) add(rel, i + 1, 'protocol-relative url() in CSS', text);
    if (/@import\s+(?:url\()?\s*["']?(?:https?:)?\/\//i.test(text)) add(rel, i + 1, 'remote CSS @import', text);
    if (/<link[^>]+rel\s*=\s*["'](?:preconnect|dns-prefetch)["'][^>]*href\s*=\s*["']https?:/i.test(text)) add(rel, i + 1, 'remote preconnect/dns-prefetch', text);
    for (const re of REMOTE_HOST_PATTERNS) {
      const m = re.exec(text);
      if (m && !/\b(?:https?|wss?):\/\//i.test(text.slice(Math.max(0, m.index - 12), m.index + 1))) {
        add(rel, i + 1, `remote service / CDN / font host reference "${m[0].replace(/^[^\w]/, '')}"`, text);
      } else if (m) {
        // already reported as non-local URL by scanUrls unless allow-listed (never is); avoid duplicate noise
      }
    }
  });
}

function scanBinding(rel, lines) {
  const isTest = /(^|\/)(tests?|__tests__)\//.test(rel) || /\.test\.[cm]?[jt]sx?$/.test(rel);
  lines.forEach((text, i) => {
    if (/(^|[^\d.])0\.0\.0\.0(?![\d.])/.test(text) && !/^\s*(\/\/|\*|#)/.test(text)) add(rel, i + 1, 'binds/refs 0.0.0.0 (all interfaces)', text);
    if (/\bhost\s*:\s*(?:true|['"](?:::|0\.0\.0\.0|)['"])/.test(text)) add(rel, i + 1, 'host not pinned to 127.0.0.1', text);
    if (/(?:--host(?:\s|=|$)|HOST=0\.0\.0\.0)/.test(text) && /\.json$|\.sh$|\.md$/.test(rel) === false) add(rel, i + 1, 'exposes dev server with --host', text);
    if (/"[^"]*--host(?:[\s=][^"]*)?"/.test(text) && rel.endsWith('package.json')) add(rel, i + 1, 'npm script exposes server with --host', text);
    if (!isTest && /\b(?:app|server|httpServer)\.listen\s*\(/.test(text)) {
      // Take this line and the next 2 to see the full call.
      const call = lines.slice(i, i + 3).join(' ');
      if (!/listen\s*\([^)]*['"](?:127\.0\.0\.1|localhost)['"]/.test(call) && !/listen\s*\([^)]*\bconfig\.host\b/.test(call)) {
        add(rel, i + 1, 'listen() call is not bound to 127.0.0.1', text);
      }
    }
  });
}

function checkRequiredBinding() {
  const need = [
    ['server/index.js', /\.listen\s*\([^)]*['"]127\.0\.0\.1['"]/s, 'API server must call listen(port, "127.0.0.1", ...)'],
    ['vite.config.js', /host\s*:\s*['"]127\.0\.0\.1['"]/, 'Vite dev server must set server.host to "127.0.0.1"'],
    ['vite.config.js', /strictPort\s*:\s*true/, 'Vite dev server must set strictPort: true'],
    ['.env.example', /^HOST=127\.0\.0\.1\s*$/m, '.env.example must keep HOST=127.0.0.1'],
  ];
  for (const [file, re, msg] of need) {
    const p = path.join(ROOT, file);
    if (!fs.existsSync(p)) { add(file, 0, `missing file; ${msg}`, ''); continue; }
    const src = fs.readFileSync(p, 'utf8');
    if (!re.test(src)) add(file, 0, `NOT configured for local-only: ${msg}`, '');
  }
}

const files = walk(ROOT);
for (const abs of files) {
  const rel = path.relative(ROOT, abs).split(path.sep).join('/');
  if (rel === SELF.split(path.sep).join('/')) continue; // this file legitimately lists the patterns it searches for
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  scanUrls(rel, lines);
  scanRemoteRefs(rel, lines);
  if (!rel.endsWith('.md')) scanBinding(rel, lines);
}
checkRequiredBinding();

if (findings.length) {
  findings.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));
  console.error(`check:offline FAILED - ${findings.length} violation(s):\n`);
  for (const f of findings) console.error(`${f.file}${f.line ? ':' + f.line : ''}  ${f.msg}${f.text ? '\n    > ' + f.text : ''}`);
  process.exit(1);
}
console.log(`check:offline OK - scanned ${files.length} files; no non-local URLs, remote fonts/CDNs, or non-loopback binding found.`);
