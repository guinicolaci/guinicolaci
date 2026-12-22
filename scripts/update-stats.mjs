import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "guinicolaci";
const HAS_CUSTOM_TOKEN = Boolean(process.env.GH_STATS_TOKEN);
const TOKEN = process.env.GH_STATS_TOKEN || process.env.GITHUB_TOKEN;
const LOCAL_JSON = process.env.LOCAL_GRAPHQL_JSON || "";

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

function readJsonSmart(filePath) {
  const buf = fs.readFileSync(filePath);
  const str =
    buf[0] === 0xff && buf[1] === 0xfe
      ? buf.toString("utf16le").replace(/^\uFEFF/, "")
      : buf.toString("utf8").replace(/^\uFEFF/, "");
  return JSON.parse(str);
}

async function fetchAccountData() {
  if (LOCAL_JSON) {
    const json = readJsonSmart(LOCAL_JSON);
    return { account: json.data.viewer || json.data.user, includesPrivate: true };
  }

  if (!TOKEN) {
    throw new Error("Missing GH_STATS_TOKEN or GITHUB_TOKEN");
  }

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
            weeks {
              contributionDays {
                contributionCount
                contributionLevel
                date
              }
            }
          }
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
  return { account, includesPrivate: HAS_CUSTOM_TOKEN };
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

function buildIsometric3DSvg({ weeks, mode }) {
  const isDark = mode === "dark";
  const sliceWeeks = weeks.slice(-34);
  const shapes = [];

  for (let c = 0; c < sliceWeeks.length; c++) {
    const days = sliceWeeks[c].contributionDays || [];
    for (let r = 0; r < days.length; r++) {
      const count = days[r].contributionCount || 0;
      const level = days[r].contributionLevel;

      const cx = 86 + c * 19.2 + r * 12.2;
      const cy = 146 - c * 2.15 + r * 7.8;
      const h = count === 0 ? 2.2 : Math.min(58, 7 + Math.pow(count, 0.78) * 5.2);

      let top, left, right;
      if (isDark) {
        top = "#1d232d"; left = "#141920"; right = "#10141b";
        if (level === "FIRST_QUARTILE") {
          top = "#2e3744"; left = "#222933"; right = "#1b212a";
        } else if (level === "SECOND_QUARTILE") {
          top = "#495668"; left = "#353f4d"; right = "#2a333f";
        } else if (level === "THIRD_QUARTILE") {
          top = "#72849d"; left = "#526075"; right = "#3f4b5c";
        } else if (level === "FOURTH_QUARTILE") {
          top = "#8ab4ff"; left = "#5b86d6"; right = "#4367ad";
        }
      } else {
        top = "#ebedf0"; left = "#d8dce2"; right = "#c8ced6";
        if (level === "FIRST_QUARTILE") {
          top = "#cbd5e1"; left = "#aebbc9"; right = "#94a3b8";
        } else if (level === "SECOND_QUARTILE") {
          top = "#94a3b8"; left = "#7b8ba1"; right = "#64748b";
        } else if (level === "THIRD_QUARTILE") {
          top = "#64748b"; left = "#4e5d73"; right = "#3d4b5e";
        } else if (level === "FOURTH_QUARTILE") {
          top = "#5b8def"; left = "#3b6fd8"; right = "#2955b3";
        }
      }

      const hw = 7.4;
      const hh = 3.9;
      const pTop = [
        [cx, cy - h - hh],
        [cx + hw, cy - h],
        [cx, cy - h + hh],
        [cx - hw, cy - h],
      ];
      const pLeft = [
        [cx - hw, cy - h],
        [cx, cy - h + hh],
        [cx, cy + hh],
        [cx - hw, cy],
      ];
      const pRight = [
        [cx + hw, cy - h],
        [cx + hw, cy],
        [cx, cy + hh],
        [cx, cy - h + hh],
      ];
      const fmt = (pts) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
      shapes.push(
        `  <g><polygon points="${fmt(pLeft)}" fill="${left}" /><polygon points="${fmt(pRight)}" fill="${right}" /><polygon points="${fmt(pTop)}" fill="${top}" /></g>`
      );
    }
  }

  return `<svg width="840" height="196" viewBox="0 0 840 196" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="3D isometric contribution relief">
  <style>
    .mono { font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace; }
  </style>
  <text x="0" y="14" fill="${isDark ? "#7D8590" : "#656D76"}" font-size="11.5" class="mono">Contributions · 3D relief (last 8 months)</text>
${shapes.join("\n")}
</svg>
`;
}

async function main() {
  const { account, includesPrivate } = await fetchAccountData();
  const cc = account.contributionsCollection;
  const calendar = cc.contributionCalendar;
  const totalContributions =
    calendar?.totalContributions ||
    (cc.totalCommitContributions || 0) +
      (cc.totalPullRequestContributions || 0) +
      (cc.totalIssueContributions || 0) +
      (cc.totalRepositoryContributions || 0) +
      (cc.restrictedContributionsCount || 0);

  const assetsDir = path.resolve(process.cwd(), "assets");
  const hasExisting = fs.existsSync(path.join(assetsDir, "contrib-3d-dark.svg"));

  // Prevent accidentally flattening private-work 3D towers when GH_STATS_TOKEN isn't configured yet
  if (!includesPrivate && hasExisting && totalContributions < 100) {
    console.log(
      "Skipping overwrite: GH_STATS_TOKEN secret not set (default token only sees public activity). Add GH_STATS_TOKEN in repo Secrets to auto-refresh private + public stats daily."
    );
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

  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(
    path.join(assetsDir, "languages-dark.svg"),
    buildLanguagesSvg({ languages, totalContributions, mode: "dark" })
  );
  fs.writeFileSync(
    path.join(assetsDir, "languages-light.svg"),
    buildLanguagesSvg({ languages, totalContributions, mode: "light" })
  );
  fs.writeFileSync(
    path.join(assetsDir, "contrib-3d-dark.svg"),
    buildIsometric3DSvg({ weeks: calendar.weeks, mode: "dark" })
  );
  fs.writeFileSync(
    path.join(assetsDir, "contrib-3d-light.svg"),
    buildIsometric3DSvg({ weeks: calendar.weeks, mode: "light" })
  );

  console.log(
    "Updated SVGs:",
    languages.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(", "),
    `| ${totalContributions} contributions`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
