export interface UploadDate {
  /** Exact publish time in UTC, ISO 8601, e.g. "2014-11-10T14:05:55Z". */
  publishedAt: string;
  title: string;
  /** Length in seconds. */
  duration?: number;
  /** Largest thumbnail YouTube has for the video. */
  thumbnail?: string;
  /** Canonical watch URL: https://www.youtube.com/watch?v=ID */
  url: string;
}

export type ErrorCode =
  | "no_key"
  | "invalid_key"
  | "plan_without_api"
  | "quota_exhausted"
  | "rate_limited"
  | "invalid_url"
  | "video_unavailable"
  | "no_date"
  | "network_error"
  | "http_error";

export declare class EmbedfinderError extends Error {
  name: "EmbedfinderError";
  code: ErrorCode;
  /** HTTP status from the API, when there was one. */
  status?: number;
  /** The API's own error code (e.g. "cupo", "sin_clave"). */
  apiCode?: string;
  /** Seconds to wait, for "rate_limited". */
  retryAfter?: number;
  url?: string;
}

export interface Options {
  /** Embedfinder API key (ef_...). Defaults to process.env.EMBEDFINDER_API_KEY. */
  apiKey?: string;
  /** Custom fetch implementation (defaults to the global fetch). */
  fetch?: typeof globalThis.fetch;
  /** Override the API endpoint. */
  endpoint?: string;
  /** Request timeout in ms (default 65000). Ignored if `signal` is given. */
  timeout?: number;
  signal?: AbortSignal;
}

export type UploadDateResult = UploadDate | { url: string; error: EmbedfinderError };

export declare const DEFAULT_ENDPOINT: string;
export declare const MAX_URLS_PER_REQUEST: 8;
export declare const PRICING_URL: string;
export declare const WEB_TOOL_URL: string;

/** Upload date of one video. Throws EmbedfinderError if it cannot be found. */
export declare function getUploadDate(url: string, options?: Options): Promise<UploadDate>;

/**
 * Upload dates of several videos, in input order. Batches of 8 per API call;
 * each distinct video is requested once. Per-video failures come back as
 * `{ url, error }`; whole-request failures (key, quota, rate limit) throw.
 * The returned array has a non-enumerable `remaining` (extractions left).
 */
export declare function getUploadDates(urls: string[], options?: Options): Promise<UploadDateResult[] & { remaining?: number }>;

/** The 11-character video ID of a YouTube video URL (or bare ID), or null. */
export declare function parseVideoId(url: string): string | null;

/** https://www.youtube.com/watch?v=ID */
export declare function canonicalUrl(id: string): string;
