/**
 * Batcomputer telemetry generator.
 *
 * Pulls public GitHub data for the profile owner and renders a custom,
 * on-theme SVG dashboard to dist/dashboard.svg. Run by the
 * "Update profile assets" GitHub Action; can also be run locally:
 *
 *   GITHUB_TOKEN=ghp_xxx node scripts/stats.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { HERE, C, F, tp, esc, SANS, bat, n } from './lib.mjs';

const ROOT = path.resolve(HERE, '..');
const OUT_DIR = path.join(ROOT, 'dist');
const USER = process.env.PROFILE_USER || 'JeewanthaJay';

const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!TOKEN) {
  console.error('GITHUB_TOKEN (or GH_TOKEN) is required.');
  process.exit(1);
}

const API = 'https://api.github.com';
const HEADERS = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: 'application/vnd.github+json',
  'User-Agent': `${USER}-batcomputer`,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, options = {}, attempt = 1) {
  const res = await fetch(url, { ...options, headers: { ...HEADERS, ...(options.headers || {}) } });
  if (res.ok) return res.json();
  const body = await res.text().catch(() => '');
  if (attempt <= 3 && (res.status === 429 || res.status >= 500)) {
    await sleep(attempt * 1500);
    return request(url, options, attempt + 1);
  }
  throw new Error(`GitHub request failed (${res.status}) ${url}\n${body.slice(0, 400)}`);
}

/* ----------------------------- fetch data ----------------------------- */

async function fetchContributions() {
  const to = new Date();
  const from = new Date(to.getTime() - 364 * 24 * 60 * 60 * 1000);
  from.setUTCHours(0, 0, 0, 0);

  const query = `
    query ($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        followers { totalCount }
        repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) { totalCount }
        contributionsCollection(from: $from, to: $to) {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays { contributionCount date weekday }
            }
          }
        }
      }
    }`;

  const data = await request(`${API}/graphql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login: USER, from: from.toISOString(), to: to.toISOString() } }),
  });
  if (data.errors && data.errors.length) {
    throw new Error(`GraphQL errors: ${data.errors.map((e) => e.message).join('; ')}`);
  }
  const user = data.data.user;
  const calendar = user.contributionsCollection.contributionCalendar;
  return { user, weeks: calendar.weeks, totalContributions: calendar.totalContributions };
}

async function fetchRepos() {
  const repos = await request(`${API}/users/${USER}/repos?per_page=100&type=owner&sort=updated`);
  const own = repos.filter((r) => !r.fork);
  const stars = own.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);

  const languages = new Map();
  await Promise.all(
    own
      .filter((r) => r.size > 0)
      .map(async (r) => {
        try {
          const langs = await request(`${API}/repos/${r.full_name}/languages`);
          for (const [name, bytes] of Object.entries(langs)) {
            languages.set(name, (languages.get(name) || 0) + bytes);
          }
        } catch (err) {
          console.warn(`Skipping languages for ${r.full_name}: ${err.message}`);
        }
      })
  );

  const langList = [...languages.entries()]
    .map(([name, bytes]) => ({ name, bytes }))
    .sort((a, b) => b.bytes - a.bytes);
  return { repoCount: own.length, stars, langList };
}

/* --------------------------- derived metrics -------------------------- */

function computeStats(weeks) {
  // days grouped by week column (GraphQL weeks) with weekday 0 (Sun) .. 6 (Sat)
  const days = [];
  weeks.forEach((week, col) => {
    for (const d of week.contributionDays || []) {
      days.push({ col, row: d.weekday, date: d.date, count: d.contributionCount });
    }
  });
  days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const total = days.reduce((sum, d) => sum + d.count, 0);

  let longest = 0;
  let run = 0;
  for (const d of days) {
    if (d.count > 0) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  let current = 0;
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i -= 1; // today may not be over yet
  for (; i >= 0 && days[i].count > 0; i -= 1) current += 1;

  return { days, total, longest, current, cols: weeks.length };
}

/* ------------------------------- render ------------------------------- */

const LEVELS = ['#161C28', '#6B5710', '#A6820B', '#D9AE06', '#FFD60A'];

function levelOf(count) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

function renderDashboard({ stats, repoCount, stars, followers, langList }) {
  const W = 1280;
  const H = 424;
  const synced = new Date().toISOString().slice(0, 10);

  /* ------------------------------ left panel ------------------------------ */
  const panel = { x: 4, y: 4, w: 800, h: 412 };
  const heat = { x0: 66, y0: 114, cell: 10.4, gap: 3 };
  const cols = Math.max(stats.cols, 1);
  const stepX = Math.min(13.4, (panel.x + panel.w - 28 - heat.x0 - heat.cell) / Math.max(cols - 1, 1));
  const stepY = stepX;

  let cells = '';
  for (const d of stats.days) {
    const x = heat.x0 + d.col * stepX;
    const y = heat.y0 + d.row * stepY;
    const lvl = levelOf(d.count);
    cells += `<rect x="${n(x)}" y="${n(y)}" width="${heat.cell}" height="${heat.cell}" rx="2.4" fill="${LEVELS[lvl]}"/>`;
  }
  const gridBottom = heat.y0 + 6 * stepY + heat.cell;

  // weekday labels (Mon / Wed / Fri)
  const weekdayLabel = (row, label) =>
    `<text x="${heat.x0 - 10}" y="${n(heat.y0 + row * stepY + heat.cell / 2 + 3.4)}" text-anchor="end" font-family="'Courier New', Courier, monospace" font-size="9.5" fill="${C.dim}">${label}</text>`;
  const weekdays = weekdayLabel(1, 'MON') + weekdayLabel(3, 'WED') + weekdayLabel(5, 'FRI');

  // month labels: place a label at the column containing the first day of each month.
  // Skip a leading partial month (e.g. only a few days of December at the far left).
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const firstColByMonth = new Map();
  const daysByMonth = new Map();
  for (const d of stats.days) {
    const key = d.date.slice(0, 7);
    if (!firstColByMonth.has(key)) firstColByMonth.set(key, d.col);
    daysByMonth.set(key, (daysByMonth.get(key) || 0) + 1);
  }
  let monthLabels = '';
  let lastCol = -10;
  const monthKeys = [...firstColByMonth.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  monthKeys.forEach(([key, col], idx) => {
    if (idx === 0 && daysByMonth.get(key) < 20) return; // drop partial leading month
    if (col < lastCol + 3) return;
    const m = Number(key.slice(5, 7)) - 1;
    const x = heat.x0 + col * stepX;
    if (x + 26 > panel.x + panel.w - 24) return;
    monthLabels += `<text x="${n(x)}" y="${n(heat.y0 - 12)}" font-family="'Courier New', Courier, monospace" font-size="10.5" fill="${C.muted}">${months[m]}</text>`;
    lastCol = col;
  });

  // legend (less -> more) in the footer, right aligned
  const legendY = n(panel.y + panel.h - 36.5);
  const legendLeft = panel.x + panel.w - 28 - 5 * 14;
  let legend = `<text x="${legendLeft - 8}" y="${n(panel.y + panel.h - 27)}" text-anchor="end" font-family="'Courier New', Courier, monospace" font-size="9.5" fill="${C.dim}">LESS</text>`;
  for (let l = 0; l < 5; l++) {
    legend += `<rect x="${legendLeft + l * 14}" y="${legendY}" width="${heat.cell}" height="${heat.cell}" rx="2.4" fill="${LEVELS[l]}"/>`;
  }
  legend += `<text x="${legendLeft + 5 * 14 + 5}" y="${n(panel.y + panel.h - 27)}" font-family="'Courier New', Courier, monospace" font-size="9.5" fill="${C.dim}">MORE</text>`;

  const dividerY = Math.max(gridBottom + 26, 236);

  const statBlocks = [
    { label: 'CONTRIBUTIONS · 12 MO', value: String(stats.total) },
    { label: 'CURRENT STREAK · DAYS', value: String(stats.current) },
    { label: 'LONGEST STREAK · DAYS', value: String(stats.longest) },
  ];
  const blockX = [40, 292, 544];
  let statSvg = '';
  statBlocks.forEach((s, i) => {
    statSvg += tp(F.anton(), s.value, blockX[i], dividerY + 78, 50, { fill: C.text, tracking: 1 });
    statSvg += tp(F.monoBold(), s.label, blockX[i], dividerY + 102, 10.5, { fill: C.muted, tracking: 1.7 });
  });
  statSvg += `<line x1="264" y1="${dividerY + 36}" x2="264" y2="${dividerY + 102}" stroke="#1B2230" stroke-width="1"/>`;
  statSvg += `<line x1="516" y1="${dividerY + 36}" x2="516" y2="${dividerY + 102}" stroke="#1B2230" stroke-width="1"/>`;

  const leftPanel = `
<rect x="${panel.x}" y="${panel.y}" width="${panel.w}" height="${panel.h}" rx="20" fill="${C.bg}" stroke="${C.line}" stroke-width="1"/>
${bat(44, 38, 0.12, { fill: C.yellow })}
${tp(F.monoBold(), 'CONTRIBUTION ACTIVITY', 62, 42.5, 12.5, { fill: C.yellow, tracking: 2.2 })}
<text x="${panel.x + panel.w - 28}" y="42.5" text-anchor="end" font-family="'Courier New', Courier, monospace" font-size="10.5" fill="${C.dim}" letter-spacing="1.2">ROLLING 12 MONTHS</text>
${weekdays}
${monthLabels}
${cells}
${legend}
<line x1="32" y1="${dividerY}" x2="${panel.x + panel.w - 28}" y2="${dividerY}" stroke="#1B2230" stroke-width="1"/>
${statSvg}
<circle cx="43" cy="${panel.y + panel.h - 31}" r="3.2" fill="${C.yellow}">
  <animate attributeName="opacity" values="1;0.2;1" dur="2.6s" repeatCount="indefinite"/>
</circle>
<text x="54" y="${panel.y + panel.h - 27}" font-family="'Courier New', Courier, monospace" font-size="10.5" fill="${C.dim}" letter-spacing="1">SYNCED ${synced} · AUTO-GENERATED FROM GITHUB</text>
${legend}`;

  /* ------------------------------ right panel ----------------------------- */
  const rp = { x: 816, y: 4, w: 460, h: 412 };
  const cx = [912, 1046, 1180];
  const topStats = [
    { label: 'PUBLIC REPOS', value: repoCount },
    { label: 'STARS EARNED', value: stars },
    { label: 'FOLLOWERS', value: followers },
  ];
  let topSvg = '';
  topStats.forEach((s, i) => {
    topSvg += tp(F.anton(), String(s.value), cx[i], 120, 42, { fill: C.text, tracking: 1, anchor: 'middle' });
    topSvg += tp(F.monoBold(), s.label, cx[i], 142, 10, { fill: C.muted, tracking: 1.6, anchor: 'middle' });
  });
  topSvg += `<line x1="979" y1="88" x2="979" y2="146" stroke="#1B2230" stroke-width="1"/>`;
  topSvg += `<line x1="1113" y1="88" x2="1113" y2="146" stroke="#1B2230" stroke-width="1"/>`;

  const barColors = ['#FFD60A', '#E3BC08', '#C4A108', '#A1840B', '#7E6A12'];
  const totalBytes = langList.reduce((s, l) => s + l.bytes, 0) || 1;
  const topLangs = langList.slice(0, 5);
  const barX = 844;
  const barW = 404;
  let langsSvg = '';
  topLangs.forEach((l, i) => {
    const baseY = 226 + i * 36;
    const share = l.bytes / totalBytes;
    const pct = share * 100;
    const pctLabel = pct >= 10 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
    const fillW = Math.max(6, share * barW);
    langsSvg += `<text x="${barX}" y="${baseY - 2}" font-family="'Courier New', Courier, monospace" font-size="10" fill="${C.dim}">0${i + 1}</text>`;
    langsSvg += `<text x="${barX + 24}" y="${baseY}" font-family="${SANS}" font-size="14.5" font-weight="600" fill="#E6EAF1">${esc(l.name)}</text>`;
    langsSvg += `<text x="${barX + barW}" y="${baseY}" text-anchor="end" font-family="'Courier New', Courier, monospace" font-size="11.5" fill="${C.yellow}">${pctLabel}</text>`;
    langsSvg += `<rect x="${barX}" y="${baseY + 8}" width="${barW}" height="5" rx="2.5" fill="#1A212E"/>`;
    langsSvg += `<rect x="${barX}" y="${baseY + 8}" width="${n(fillW)}" height="5" rx="2.5" fill="${barColors[i] || barColors[4]}"/>`;
  });

  const rightPanel = `
${bat(855, 38, 0.115, { fill: C.yellow })}
${tp(F.monoBold(), 'FIELD RECORD', 874, 42.5, 12.5, { fill: C.yellow, tracking: 2.2 })}
<text x="${rp.x + rp.w - 28}" y="42.5" text-anchor="end" font-family="'Courier New', Courier, monospace" font-size="10.5" fill="${C.dim}" letter-spacing="1.2">PUBLIC DATA</text>
${topSvg}
<line x1="${rp.x + 28}" y1="164" x2="${rp.x + rp.w - 28}" y2="164" stroke="#1B2230" stroke-width="1"/>
${tp(F.monoBold(), 'TOP LANGUAGES', barX, 190, 11, { fill: C.yellow, tracking: 2 })}
<text x="${barX + barW}" y="190" text-anchor="end" font-family="'Courier New', Courier, monospace" font-size="9.5" fill="${C.dim}" letter-spacing="1.2">BY CODE BYTES</text>
${langsSvg}`;

  const body = `
<defs>
  <linearGradient id="dcPanel" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0C1017"/>
    <stop offset="1" stop-color="#090C12"/>
  </linearGradient>
</defs>
<rect x="${panel.x}" y="${panel.y}" width="${panel.w}" height="${panel.h}" rx="20" fill="url(#dcPanel)"/>
${leftPanel}
<rect x="${rp.x}" y="${rp.y}" width="${rp.w}" height="${rp.h}" rx="20" fill="${C.bg}"/>
${rightPanel}
<rect x="${rp.x + 0.5}" y="${rp.y + 0.5}" width="${rp.w - 1}" height="${rp.h - 1}" rx="19.5" fill="none" stroke="${C.line}" stroke-width="1"/>
`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Batcomputer telemetry: ${stats.total} contributions in the last 12 months, current streak ${stats.current} days, longest streak ${stats.longest} days, ${repoCount} public repositories, ${stars} stars, ${followers} followers">
<title>Batcomputer telemetry for ${USER}</title>
${body}
</svg>
`;
}

/* -------------------------------- main -------------------------------- */

async function main() {
  const [{ user, weeks }, { repoCount, stars, langList }] = await Promise.all([fetchContributions(), fetchRepos()]);
  const stats = computeStats(weeks);
  const followers = user.followers.totalCount;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const svg = renderDashboard({ stats, repoCount, stars, followers, langList });
  fs.writeFileSync(path.join(OUT_DIR, 'dashboard.svg'), svg);

  console.log(
    JSON.stringify(
      {
        total: stats.total,
        currentStreak: stats.current,
        longestStreak: stats.longest,
        weeks: stats.cols,
        days: stats.days.length,
        repoCount,
        stars,
        followers,
        languages: langList.slice(0, 5).map((l) => `${l.name} ${(l.bytes / 1024).toFixed(0)}kb`),
        bytes: svg.length,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
