import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "guinicolaci";
const HAS_CUSTOM_TOKEN = Boolean(process.env.GH_STATS_TOKEN);
const TOKEN = process.env.GH_STATS_TOKEN || process.env.GITHUB_TOKEN;

const DARK_COLORS = {
  TypeScript: "#3178C6",
  "HTML & CSS": "#7C5CFC",
  Rust: "#DEA584",
  Python: "#4B8BBE",
  JavaScript: "#D4B44A",
  Go: "#38BDF8",
  Java: "#E08B55",
  Shell: "#56D364",
  C: "#94A3B8",
  "C++": "#F472B6",
  "C#": "#4ADE80",
};

const LIGHT_COLORS = {
  TypeScript: "#3178C6",
  "HTML & CSS": "#6D28D9",
  Rust: "#C97A4B",
  Python: "#2E7D9B",
  JavaScript: "#B58900",
  Go: "#0284C7",
  Java: "#C26D2D",
  Shell: "#16A34A",
  C: "#64748B",
  "C++": "#DB2777",
  "C#": "#15803D",
};

const FALLBACK_DARK = ["#3178C6", "#7C5CFC", "#DEA584", "#4B8BBE", "#D4B44A"];
const FALLBACK_LIGHT = ["#3178C6", "#6D28D9", "#C97A4B", "#2E7D9B", "#B58900"];
const IGNORED = new Set(["MDX", "Markdown", "Bru", "Pascal", "Makefile", "Dockerfile"]);

function normalizeLang(name) {
  if (name === "HTML" || name === "CSS" || name === "SCSS" || name === "Sass") return "HTML & CSS";
  if (name === "Jupyter Notebook") return "Python";
  return name;
}

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function fetchAccountData() {
  if (!TOKEN) throw new Error("Missing GH_STATS_TOKEN or GITHUB_TOKEN");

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
          contributionCalendar {
            totalContributions
          }
        }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false) {
          nodes {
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

  if (!res.ok) throw new Error(`GitHub GraphQL error: ${res.status} ${await res.text()}`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);

  return HAS_CUSTOM_TOKEN ? json.data.viewer : json.data.user;
}

function buildLanguagesSvg({ languages, totalContributions, mode }) {
  const isDark = mode === "dark";
  const suffix = isDark ? "" : "L";

  const barW = 840;
  const gap = 2;
  const usableW = barW - gap * Math.max(0, languages.length - 1);
  const widths = languages.map((l) => Math.max(14, Math.round((l.pct / 100) * usableW)));
  widths[0] += usableW - widths.reduce((a, b) => a + b, 0);

  let curX = 0;
  const barRects = languages
    .map((l, i) => {
      const w = widths[i];
      const color = isDark ? l.darkColor : l.lightColor;
      const line = `    <rect x="${curX}" y="26" width="${w}" height="7" fill="${color}" />`;
      curX += w + gap;
      return line;
    })
    .join("\n");

  const colW = Math.floor(barW / languages.length);
  const legendItems = languages
    .map((l, i) => {
      const baseX = i * colW;
      const color = isDark ? l.darkColor : l.lightColor;
      const nameX = baseX + 15;
      const pctX = nameX + Math.round(l.name.length * 7.1) + 10;
      return [
        `  <circle cx="${baseX + 4}" cy="54" r="3.5" fill="${color}" />`,
        `  <text x="${nameX}" y="58" fill="${isDark ? "#E6EDF3" : "#1F2328"}" font-size="12.5" font-weight="500" class="sans">${escapeXml(l.name)}</text>`,
        `  <text x="${pctX}" y="58" fill="${isDark ? "#7D8590" : "#656D76"}" font-size="12" class="mono">${l.pct.toFixed(1)}%</text>`,
      ].join("\n");
    })
    .join("\n\n");

  const rightMeta = `${totalContributions.toLocaleString("en-US")} contributions · last 12 months`;

  return `<svg width="840" height="72" viewBox="0 0 840 72" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Most used languages">
  <defs>
    <clipPath id="langBarClip${suffix}">
      <rect x="0" y="26" width="840" height="7" rx="3.5" />
    </clipPath>
    <style>
      .sans { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif; }
      .mono { font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
    </style>
  </defs>

  <text x="0" y="13" fill="${isDark ? "#E6EDF3" : "#1F2328"}" font-size="13" font-weight="600" class="sans">Most used languages</text>
  <text x="840" y="13" fill="${isDark ? "#7D8590" : "#656D76"}" font-size="12" text-anchor="end" class="mono">${escapeXml(rightMeta)}</text>

  <rect x="0" y="26" width="840" height="7" rx="3.5" fill="${isDark ? "#21262D" : "#E8EDF3"}" />
  <g clip-path="url(#langBarClip${suffix})">
${barRects}
  </g>

${legendItems}
</svg>
`;
}

async function main() {
  const account = await fetchAccountData();
  const cc = account.contributionsCollection;
  const totalContributions =
    cc.contributionCalendar?.totalContributions ||
    (cc.totalCommitContributions || 0) +
      (cc.totalPullRequestContributions || 0) +
      (cc.totalIssueContributions || 0) +
      (cc.totalRepositoryContributions || 0) +
      (cc.restrictedContributionsCount || 0);

  const assetsDir = path.resolve(process.cwd(), "assets");
  const hasExisting = fs.existsSync(path.join(assetsDir, "languages-dark.svg"));

  // Preserve full private+public language distribution until GH_STATS_TOKEN is configured
  if (!HAS_CUSTOM_TOKEN && hasExisting) {
    console.log("Skipping language overwrite without GH_STATS_TOKEN so private repo languages stay preserved.");
    return;
  }

  const totals = new Map();
  for (const repo of account.repositories.nodes || []) {
    for (const edge of repo.languages?.edges || []) {
      const rawName = edge.node?.name;
      if (!rawName || IGNORED.has(rawName)) continue;
      const name = normalizeLang(rawName);
      totals.set(name, (totals.get(name) || 0) + edge.size);
    }
  }

  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const sumTop = sorted.reduce((acc, [, bytes]) => acc + bytes, 0);
  if (sumTop === 0) throw new Error("No language data found");

  const languages = sorted.map(([name, bytes], idx) => ({
    name,
    bytes,
    pct: (bytes / sumTop) * 100,
    darkColor: DARK_COLORS[name] || FALLBACK_DARK[idx % FALLBACK_DARK.length],
    lightColor: LIGHT_COLORS[name] || FALLBACK_LIGHT[idx % FALLBACK_LIGHT.length],
  }));

  fs.writeFileSync(
    path.join(assetsDir, "languages-dark.svg"),
    buildLanguagesSvg({ languages, totalContributions, mode: "dark" })
  );
  fs.writeFileSync(
    path.join(assetsDir, "languages-light.svg"),
    buildLanguagesSvg({ languages, totalContributions, mode: "light" })
  );

  console.log("Updated languages SVGs:", languages.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(", "));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
