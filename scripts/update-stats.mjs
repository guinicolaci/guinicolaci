import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "guinicolaci";
const HAS_CUSTOM_TOKEN = Boolean(process.env.GH_STATS_TOKEN);
const TOKEN = process.env.GH_STATS_TOKEN || process.env.GITHUB_TOKEN;

if (!TOKEN) {
  console.error("Missing GH_STATS_TOKEN or GITHUB_TOKEN");
  process.exit(1);
}

const DARK_COLORS = {
  TypeScript: "#5A96FF",
  "HTML & CSS": "#9A7BFF",
  Rust: "#FF7B6B",
  Python: "#4BA3C7",
  JavaScript: "#E2B94B",
  Go: "#38BDF8",
  Java: "#E08B55",
  Shell: "#56D364",
  C: "#94A3B8",
  "C++": "#F472B6",
  "C#": "#4ADE80",
  PHP: "#818CF8",
  SQL: "#A78BFA",
};

const LIGHT_COLORS = {
  TypeScript: "#3178C6",
  "HTML & CSS": "#7C3AED",
  Rust: "#E55B4F",
  Python: "#2E7D9B",
  JavaScript: "#CA9A1B",
  Go: "#0284C7",
  Java: "#C26D2D",
  Shell: "#16A34A",
  C: "#64748B",
  "C++": "#DB2777",
  "C#": "#15803D",
  PHP: "#4F46E5",
  SQL: "#6D28D9",
};

const FALLBACK_DARK = ["#5A96FF", "#9A7BFF", "#FF7B6B", "#4BA3C7", "#E2B94B"];
const FALLBACK_LIGHT = ["#3178C6", "#7C3AED", "#E55B4F", "#2E7D9B", "#CA9A1B"];

const IGNORED = new Set(["MDX", "Markdown", "Bru", "Pascal", "Makefile", "Dockerfile"]);

function normalizeLang(name) {
  if (name === "HTML" || name === "CSS" || name === "SCSS" || name === "Sass") {
    return "HTML & CSS";
  }
  if (name === "Jupyter Notebook") {
    return "Python";
  }
  return name;
}

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function fetchStats() {
  const rootField = HAS_CUSTOM_TOKEN ? "viewer" : `user(login: "${USERNAME}")`;
  const query = `
    query {
      ${rootField} {
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          totalRepositoryContributions
          restrictedContributionsCount
        }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false) {
          nodes {
            name
            isPrivate
            languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node {
                  name
                }
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "guinicolaci-profile-stats",
    },
    body: JSON.stringify({ query }),
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL error: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const account = HAS_CUSTOM_TOKEN ? json.data.viewer : json.data.user;
  const cc = account.contributionsCollection;
  const totalContributions =
    (cc.totalCommitContributions || 0) +
    (cc.totalPullRequestContributions || 0) +
    (cc.totalIssueContributions || 0) +
    (cc.totalRepositoryContributions || 0) +
    (cc.restrictedContributionsCount || 0);

  const totals = new Map();
  let activeRepoCount = 0;

  for (const repo of account.repositories.nodes || []) {
    const edges = repo.languages?.edges || [];
    if (edges.length > 0) activeRepoCount += 1;
    for (const edge of edges) {
      const rawName = edge.node?.name;
      if (!rawName || IGNORED.has(rawName)) continue;
      const name = normalizeLang(rawName);
      totals.set(name, (totals.get(name) || 0) + edge.size);
    }
  }

  const sorted = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const sumTop = sorted.reduce((acc, [, bytes]) => acc + bytes, 0);
  if (sumTop === 0) {
    throw new Error("No language data found");
  }

  const languages = sorted.map(([name, bytes], idx) => ({
    name,
    bytes,
    pct: (bytes / sumTop) * 100,
    darkColor: DARK_COLORS[name] || FALLBACK_DARK[idx % FALLBACK_DARK.length],
    lightColor: LIGHT_COLORS[name] || FALLBACK_LIGHT[idx % FALLBACK_LIGHT.length],
  }));

  const badgeText =
    HAS_CUSTOM_TOKEN || totalContributions >= 50
      ? `${totalContributions.toLocaleString("en-US")} contributions · 12m`
      : `${activeRepoCount} public repos · auto-updated`;

  return { languages, badgeText };
}

function buildSvg({ languages, badgeText, mode }) {
  const isDark = mode === "dark";
  const suffix = isDark ? "" : "L";

  const barX = 34;
  const barW = 772;
  const gap = 2;
  const usableW = barW - gap * Math.max(0, languages.length - 1);

  // Proportional segment widths summing exactly to barW
  const rawWidths = languages.map((l) => Math.max(12, Math.round((l.pct / 100) * usableW)));
  const diff = usableW - rawWidths.reduce((a, b) => a + b, 0);
  rawWidths[0] += diff;

  let curX = barX;
  const barRects = languages
    .map((l, i) => {
      const w = rawWidths[i];
      const color = isDark ? l.darkColor : l.lightColor;
      const rect = `    <rect x="${curX}" y="54" width="${w}" height="9" fill="${color}" />`;
      curX += w + gap;
      return rect;
    })
    .join("\n");

  const colW = Math.floor(barW / languages.length);
  const legendItems = languages
    .map((l, i) => {
      const baseX = barX + i * colW;
      const color = isDark ? l.darkColor : l.lightColor;
      const pctText = `${l.pct.toFixed(1)}%`;
      const nameX = baseX + 15;
      const pctX = nameX + Math.round(l.name.length * 6.9) + 10;
      return [
        `    <circle cx="${baseX + 4}" cy="83" r="3.5" fill="${color}" />`,
        `    <text x="${nameX}" y="87" fill="${isDark ? "#E6EDF3" : "#1F2328"}" font-size="12" font-weight="500" class="sans">${escapeXml(l.name)}</text>`,
        `    <text x="${pctX}" y="87" fill="${isDark ? "#7A89A0" : "#656D76"}" font-size="11.5" class="mono">${pctText}</text>`,
      ].join("\n");
    })
    .join("\n\n");

  const badgeW = Math.max(180, Math.round(badgeText.length * 6.4) + 38);
  const badgeX = 806 - badgeW;

  const palette = isDark
    ? {
        bgStart: "#0B0F17",
        bgEnd: "#0E1420",
        border: "#222B3A",
        heading: "#8B9BB4",
        badgeBg: "#121A29",
        badgeBorder: "#232E42",
        badgeText: "#A0AEC0",
        dot: "#22C55E",
        track: "#141C2B",
        divider: "#1E2736",
        pillBg: "#121A28",
        pillBorder: "#232E42",
        pillText: "#DCE5F2",
        sheenOpacity: "0.32",
        cat1: "#7BA8FF",
        cat2: "#FF5D52",
        cat3: "#34D399",
        cat4: "#E2B94B",
      }
    : {
        bgStart: "#FFFFFF",
        bgEnd: "#F6F8FC",
        border: "#D0D7DE",
        heading: "#57606A",
        badgeBg: "#F3F6FA",
        badgeBorder: "#D8DEE6",
        badgeText: "#57606A",
        dot: "#16A34A",
        track: "#E8EDF3",
        divider: "#E5E9F0",
        pillBg: "#F3F6FA",
        pillBorder: "#D8DEE6",
        pillText: "#1F2328",
        sheenOpacity: "0.45",
        cat1: "#3B73E6",
        cat2: "#E5484D",
        cat3: "#16A34A",
        cat4: "#CA9A1B",
      };

  return `<svg width="840" height="290" viewBox="0 0 840 290" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Most Used Languages and Core Stack">
  <defs>
    <linearGradient id="stackBg${suffix}" x1="0" y1="0" x2="840" y2="290" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${palette.bgStart}" />
      <stop offset="100%" stop-color="${palette.bgEnd}" />
    </linearGradient>
    <linearGradient id="barSheen${suffix}" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0" />
      <stop offset="50%" stop-color="#FFFFFF" stop-opacity="${palette.sheenOpacity}" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
    </linearGradient>
    <clipPath id="barClip${suffix}">
      <rect x="34" y="54" width="772" height="9" rx="4.5" />
    </clipPath>
    <style>
      .sans { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif; }
      .mono { font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; }
      .sheen { animation: sheenMove 6.5s ease-in-out infinite; }
      @keyframes sheenMove {
        0% { transform: translateX(-180px); opacity: 0; }
        15% { opacity: 1; }
        85% { opacity: 1; }
        100% { transform: translateX(880px); opacity: 0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .sheen { animation: none !important; opacity: 0; }
      }
    </style>
  </defs>

  <rect x="0.5" y="0.5" width="839" height="289" rx="14" fill="url(#stackBg${suffix})" stroke="${palette.border}" />

  <text x="34" y="36" fill="${palette.heading}" font-size="11" letter-spacing="1.2" class="mono">MOST USED LANGUAGES</text>
  <rect x="${badgeX}" y="20" width="${badgeW}" height="24" rx="12" fill="${palette.badgeBg}" stroke="${palette.badgeBorder}" />
  <circle cx="${badgeX + 14}" cy="32" r="3" fill="${palette.dot}" />
  <text x="${badgeX + 24}" y="36" fill="${palette.badgeText}" font-size="10.5" class="mono">${escapeXml(badgeText)}</text>

  <rect x="34" y="54" width="772" height="9" rx="4.5" fill="${palette.track}" />
  <g clip-path="url(#barClip${suffix})">
${barRects}
    <rect class="sheen" x="0" y="54" width="140" height="9" fill="url(#barSheen${suffix})" />
  </g>

  <g>
${legendItems}
  </g>

  <line x1="34" y1="110" x2="806" y2="110" stroke="${palette.divider}" />

  <text x="34" y="135" fill="${palette.heading}" font-size="11" letter-spacing="1.2" class="mono">CORE STACK</text>

  <g>
    <circle cx="38" cy="157" r="2.8" fill="${palette.cat1}" />
    <text x="48" y="161" fill="${palette.heading}" font-size="11.5" font-weight="500" class="sans">Frontend</text>
    <rect x="34"  y="171" width="84" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="76"  y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">TypeScript</text>
    <rect x="126" y="171" width="56" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="154" y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">React</text>
    <rect x="190" y="171" width="66" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="223" y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Next.js</text>
    <rect x="264" y="171" width="98" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="313" y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Tailwind CSS</text>

    <circle cx="436" cy="157" r="2.8" fill="${palette.cat2}" />
    <text x="446" y="161" fill="${palette.heading}" font-size="11.5" font-weight="500" class="sans">Backend &amp; Systems</text>
    <rect x="432" y="171" width="66" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="465" y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Node.js</text>
    <rect x="506" y="171" width="62" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="537" y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Python</text>
    <rect x="576" y="171" width="48" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="600" y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Rust</text>
    <rect x="632" y="171" width="64" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="664" y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Tauri 2</text>
    <rect x="704" y="171" width="68" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="738" y="188.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">GraphQL</text>
  </g>

  <g>
    <circle cx="38" cy="222" r="2.8" fill="${palette.cat3}" />
    <text x="48" y="226" fill="${palette.heading}" font-size="11.5" font-weight="500" class="sans">Data &amp; Infra</text>
    <rect x="34"  y="236" width="88" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="78"  y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">PostgreSQL</text>
    <rect x="130" y="236" width="54" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="157" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Redis</text>
    <rect x="192" y="236" width="62" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="223" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Docker</text>
    <rect x="262" y="236" width="54" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="289" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Linux</text>
    <rect x="324" y="236" width="60" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="354" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Vercel</text>

    <circle cx="436" cy="222" r="2.8" fill="${palette.cat4}" />
    <text x="446" y="226" fill="${palette.heading}" font-size="11.5" font-weight="500" class="sans">E-commerce &amp; AI</text>
    <rect x="432" y="236" width="48" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="456" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Miva</text>
    <rect x="488" y="236" width="66" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="521" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Shopify</text>
    <rect x="562" y="236" width="62" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="593" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">OpenAI</text>
    <rect x="632" y="236" width="62" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="663" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Claude</text>
    <rect x="702" y="236" width="62" height="27" rx="7" fill="${palette.pillBg}" stroke="${palette.pillBorder}" />
    <text x="733" y="253.5" fill="${palette.pillText}" font-size="11.5" text-anchor="middle" class="mono">Gemini</text>
  </g>
</svg>
`;
}

async function main() {
  const { languages, badgeText } = await fetchStats();
  const assetsDir = path.resolve(process.cwd(), "assets");
  fs.writeFileSync(path.join(assetsDir, "stack-dark.svg"), buildSvg({ languages, badgeText, mode: "dark" }));
  fs.writeFileSync(path.join(assetsDir, "stack-light.svg"), buildSvg({ languages, badgeText, mode: "light" }));
  console.log("Updated stack SVGs:", languages.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(", "), "|", badgeText);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
