import { getUploadDates, PRICING_URL, WEB_TOOL_URL } from "./index.js";

const HELP = `youtube-upload-date — exact upload date and time of YouTube videos

Usage:
  youtube-upload-date <url...> [--json] [--tz <IANA zone>] [--key <api key>]

Options:
  --json          Print JSON (an array, one item per URL)
  --tz <zone>     Time zone for the local time, e.g. America/New_York
                  (default: this computer's zone)
  --key <key>     Embedfinder API key (or set EMBEDFINDER_API_KEY)
  -h, --help      Show this help
  -v, --version   Show the version

Accepts watch?v=, youtu.be, /shorts/ and /live/ URLs, or bare video IDs.
API keys and quota: ${PRICING_URL}
No key? Free web tool: ${WEB_TOOL_URL}`;

function parseArgs(argv) {
  const o = { urls: [], json: false, tz: undefined, key: undefined, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [flag, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
    const value = () => {
      if (inline !== undefined) return inline;
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${flag} needs a value`);
      return v;
    };
    if (flag === "--json") o.json = true;
    else if (flag === "--tz") o.tz = value();
    else if (flag === "--key") o.key = value();
    else if (flag === "-h" || flag === "--help") o.help = true;
    else if (flag === "-v" || flag === "--version") o.version = true;
    else if (flag.startsWith("-")) throw new Error(`Unknown option ${flag}`);
    else o.urls.push(a);
  }
  return o;
}

/** "Monday, 2014-11-10 09:05:55 GMT-05:00" in the given zone. */
export function formatZoned(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const offset = p.timeZoneName === "GMT" ? "GMT+00:00" : p.timeZoneName;
  return `${p.weekday}, ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} ${offset}`;
}

export function daysAgo(date, now) {
  return Math.floor((now.getTime() - date.getTime()) / 86_400_000);
}

function agoText(n) {
  if (n === 0) return "today";
  if (n < 0) return `in ${(-n).toLocaleString("en-US")} day${n === -1 ? "" : "s"}`;
  return `${n.toLocaleString("en-US")} day${n === 1 ? "" : "s"} ago`;
}

function formatDuration(s) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/**
 * Runs the CLI. Returns the exit code: 0 ok, 1 some video failed or the API
 * refused, 2 usage error.
 */
export async function run(argv, io = {}) {
  const out = io.stdout ?? ((s) => process.stdout.write(s + "\n"));
  const err = io.stderr ?? ((s) => process.stderr.write(s + "\n"));
  const env = io.env ?? process.env;
  const now = io.now ?? new Date();

  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    err(`Error: ${e.message}\n\n${HELP}`);
    return 2;
  }
  if (o.help) return out(HELP), 0;
  if (o.version) return out(io.version ?? "1.0.0"), 0;
  if (!o.urls.length) {
    err(HELP);
    return 2;
  }
  const timeZone = o.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  try {
    formatZoned(now, timeZone);
  } catch {
    err(`Error: unknown time zone "${timeZone}". Use an IANA name such as America/New_York or Europe/Madrid.`);
    return 2;
  }

  let results;
  try {
    results = await getUploadDates(o.urls, { apiKey: o.key ?? env.EMBEDFINDER_API_KEY, fetch: io.fetch });
  } catch (e) {
    if (o.json) out(JSON.stringify({ error: { code: e.code ?? "error", message: e.message } }, null, 2));
    else err(`Error: ${e.message}`);
    return 1;
  }

  let failed = 0;
  const rows = results.map((r) => {
    if (r.error) {
      failed++;
      return { url: r.url, error: { code: r.error.code, message: r.error.message } };
    }
    const d = new Date(r.publishedAt);
    return {
      url: r.url,
      title: r.title,
      publishedAt: r.publishedAt,
      unix: Math.floor(d.getTime() / 1000),
      timeZone,
      local: formatZoned(d, timeZone),
      daysAgo: daysAgo(d, now),
      ...(r.duration !== undefined ? { duration: r.duration } : {}),
      ...(r.thumbnail ? { thumbnail: r.thumbnail } : {}),
    };
  });

  if (o.json) {
    out(JSON.stringify(rows, null, 2));
  } else {
    rows.forEach((r, i) => {
      if (i) out("");
      if (r.error) {
        out(r.url);
        out(`  Error:          ${r.error.message}`);
        return;
      }
      out(r.title || r.url);
      if (r.title) out(r.url);
      out(`  Uploaded (UTC): ${r.publishedAt}`);
      out(`  Local time:     ${r.local} (${timeZone})`);
      out(`  Age:            ${agoText(r.daysAgo)}`);
      out(`  Unix timestamp: ${r.unix}`);
      if (r.duration !== undefined) out(`  Duration:       ${formatDuration(r.duration)}`);
    });
  }
  return failed ? 1 : 0;
}
