/**
 * youtube-upload-date — get the exact upload (publish) date and time of any
 * YouTube video, to the second, in UTC.
 *
 * Uses the Embedfinder API (https://embedfinder.com/docs), which reads the
 * official YouTube Data API. Zero dependencies; needs Node 18+ (global fetch).
 */

export const DEFAULT_ENDPOINT = "https://embedfinder.com/api/v1/extraer";
/** The Embedfinder API accepts at most 8 URLs per request. */
export const MAX_URLS_PER_REQUEST = 8;
export const PRICING_URL = "https://embedfinder.com/en/precios";
export const ACCOUNT_URL = "https://embedfinder.com/en/cuenta";
export const WEB_TOOL_URL = "https://embedfinder.com/en/tools/youtube-upload-date";

const VERSION = "1.0.0";
const ID_RX = /^[A-Za-z0-9_-]{11}$/;
const DEFAULT_TIMEOUT_MS = 65_000;

/** Error with a stable `code` you can switch on. */
export class EmbedfinderError extends Error {
  constructor(code, message, { status, apiCode, retryAfter, url } = {}) {
    super(message);
    this.name = "EmbedfinderError";
    this.code = code;
    if (status !== undefined) this.status = status;
    if (apiCode !== undefined) this.apiCode = apiCode;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
    if (url !== undefined) this.url = url;
  }
}

/**
 * The 11-character video ID of a YouTube video URL, or null.
 * Accepts watch?v=, youtu.be/, /shorts/, /live/, /embed/, /v/, m. and
 * music. hosts, youtube-nocookie.com, and a bare video ID.
 */
export function parseVideoId(input) {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (ID_RX.test(s)) return s;
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  let id = null;
  if (host === "youtu.be") id = parts[0] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const v = u.searchParams.get("v");
    if (v) id = v;
    else if (["shorts", "live", "embed", "v"].includes(parts[0])) id = parts[1] ?? null;
  }
  return id && ID_RX.test(id) ? id : null;
}

/** Canonical watch URL for a video ID. */
export function canonicalUrl(id) {
  return `https://www.youtube.com/watch?v=${id}`;
}

function resolveKey(opts) {
  if (opts.apiKey) return String(opts.apiKey).trim();
  const env = typeof process !== "undefined" ? process.env?.EMBEDFINDER_API_KEY : undefined;
  return env ? env.trim() : "";
}

function noKeyError() {
  return new EmbedfinderError(
    "no_key",
    `No Embedfinder API key. Pass --key (CLI) or { apiKey } (library), or set EMBEDFINDER_API_KEY. Every Embedfinder account gets a key, free plan included: ${ACCOUNT_URL} — without a key, use the free web tool: ${WEB_TOOL_URL}`,
  );
}

/** Maps a non-2xx response from the Embedfinder API to an EmbedfinderError. */
function httpError(status, body, headers) {
  const apiCode = body && typeof body.error === "string" ? body.error : undefined;
  const apiMsg = body && typeof body.mensaje === "string" ? body.mensaje : "";
  const meta = { status, apiCode };
  if (status === 401 && apiCode === "sin_clave") return Object.assign(noKeyError(), meta);
  if (status === 401) return new EmbedfinderError("invalid_key", `Unknown Embedfinder API key. Copy it again from your Embedfinder account, or get one at ${PRICING_URL}`, meta);
  if (status === 403) return new EmbedfinderError("plan_without_api", `This key's plan does not include API access See ${PRICING_URL}`, meta);
  if (status === 402) return new EmbedfinderError("quota_exhausted", `Your Embedfinder quota is used up. Each video counts as one extraction. Add quota at ${PRICING_URL}`, meta);
  if (status === 429) {
    const retryAfter = Number(headers?.get?.("retry-after")) || 60;
    return new EmbedfinderError("rate_limited", `Too many requests (the limit is 20 requests per minute). Retry in ${retryAfter} s.`, { ...meta, retryAfter });
  }
  if (status === 400) return new EmbedfinderError("invalid_url", `The API rejected the request${apiMsg ? ` (${apiMsg})` : ""}.`, meta);
  return new EmbedfinderError("http_error", `Embedfinder API answered HTTP ${status}${apiMsg ? ` (${apiMsg})` : ""}.`, meta);
}

/** Why a returned entry has no date, from its `avisos` (notices). */
function entryError(entry, url) {
  const notices = Array.isArray(entry?.avisos) ? entry.avisos.join(" ") : "";
  if (/no existe|privado/i.test(notices)) {
    return new EmbedfinderError("video_unavailable", "The video is private, deleted or does not exist, so YouTube does not publish its date.", { url });
  }
  return new EmbedfinderError("no_date", `No upload date came back for this video${notices ? ` (${notices})` : ""}. Try again later.`, { url });
}

function toResult(entry, url) {
  const r = { publishedAt: entry.fecha, title: entry.titulo ?? "", url };
  if (typeof entry.duracion === "number") r.duration = entry.duracion;
  if (entry.portada) r.thumbnail = entry.portada;
  return r;
}

async function callApi(urls, key, opts) {
  const doFetch = opts.fetch ?? globalThis.fetch;
  if (typeof doFetch !== "function") throw new EmbedfinderError("http_error", "No fetch available: use Node 18 or newer, or pass { fetch }.");
  let res;
  try {
    res = await doFetch(opts.endpoint ?? DEFAULT_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "User-Agent": `youtube-upload-date/${VERSION} (+https://embedfinder.com)`,
      },
      body: JSON.stringify({ urls }),
      signal: opts.signal ?? AbortSignal.timeout(opts.timeout ?? DEFAULT_TIMEOUT_MS),
    });
  } catch (e) {
    throw new EmbedfinderError("network_error", `Could not reach the Embedfinder API: ${e?.message ?? e}`);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) throw httpError(res.status, body, res.headers);
  if (!body || !Array.isArray(body.fichas)) throw new EmbedfinderError("http_error", "Unexpected response from the Embedfinder API.", { status: res.status });
  return body;
}

/**
 * Upload dates of several videos, in the same order as `urls`. Calls the API
 * in batches of 8 and asks for each distinct video once. Whole-request
 * problems (no key, quota, rate limit) throw; per-video problems come back as
 * `{ url, error }` items.
 */
export async function getUploadDates(urls, opts = {}) {
  if (!Array.isArray(urls)) throw new TypeError("getUploadDates expects an array of URLs");
  const ids = urls.map(parseVideoId);
  const unique = [...new Set(ids.filter(Boolean))];
  const byId = new Map();
  let remaining;
  if (unique.length) {
    const key = resolveKey(opts);
    if (!key) throw noKeyError();
    for (let i = 0; i < unique.length; i += MAX_URLS_PER_REQUEST) {
      const batch = unique.slice(i, i + MAX_URLS_PER_REQUEST);
      const body = await callApi(batch.map(canonicalUrl), key, opts);
      if (typeof body.restante === "number") remaining = body.restante;
      for (const entry of body.fichas) {
        const id = parseVideoId(entry?.url);
        if (id) byId.set(id, entry);
      }
    }
  }
  const out = urls.map((input, i) => {
    const id = ids[i];
    if (!id) return { url: String(input), error: new EmbedfinderError("invalid_url", "Not a YouTube video URL.", { url: String(input) }) };
    const url = canonicalUrl(id);
    const entry = byId.get(id);
    if (!entry || !entry.fecha) return { url, error: entryError(entry, url) };
    return toResult(entry, url);
  });
  if (remaining !== undefined) Object.defineProperty(out, "remaining", { value: remaining, enumerable: false });
  return out;
}

/** Upload date of one video. Throws EmbedfinderError if it cannot be found. */
export async function getUploadDate(url, opts = {}) {
  if (!parseVideoId(url)) throw new EmbedfinderError("invalid_url", "Not a YouTube video URL.", { url: String(url) });
  const [r] = await getUploadDates([url], opts);
  if (r.error) throw r.error;
  return r;
}
