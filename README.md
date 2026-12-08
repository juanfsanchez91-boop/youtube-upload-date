# youtube-upload-date — get the exact upload date and time of any YouTube video

Find out **exactly when a YouTube video was uploaded** — date and time to the second, in UTC — from Node.js or the command line. Works with regular videos, **Shorts**, live streams and premieres.

```bash
npx youtube-upload-date https://www.youtube.com/watch?v=aqz-KE-bpKQ
```

> **Not a developer?** Use the free web tool, no install and no key: **[embedfinder.com/en/tools/youtube-upload-date](https://embedfinder.com/en/tools/youtube-upload-date)**

## What YouTube hides

On the video page YouTube only shows a rounded date — "Nov 10, 2014" or just "3 years ago" — and it shows it in *your* time zone, so a video published near midnight can appear under the wrong day. It never shows the time.

The exact value exists: YouTube stores a `publishedAt` timestamp for every public video (e.g. `2014-11-10T14:05:55Z`). This package gives you that value, plus:

- the same moment in any time zone, with the weekday,
- how many days ago it was,
- the Unix timestamp,
- title, duration and the largest thumbnail, to confirm it is the right video.

Useful for verifying whether a "new" viral video is actually old, finding the first upload among several copies, citing a video with its exact date, or sorting a list of videos chronologically.

## Install

```bash
npm install youtube-upload-date
```

Node.js 18 or newer. Zero dependencies. ESM, with TypeScript types included.

## API key

This package calls the [Embedfinder API](https://embedfinder.com/docs), which needs an API key. **Every Embedfinder account gets one, including the free plan** (no card): 2 lookups per day, up to 10 a week. Paid plans raise the quota (up to 10,000 a month, see [embedfinder.com/en/precios](https://embedfinder.com/en/precios)). Sign up and copy your key from **[embedfinder.com/en/cuenta](https://embedfinder.com/en/cuenta)**, then either:

```bash
export EMBEDFINDER_API_KEY=ef_xxxxxxxx      # read by both the CLI and the library
```

or pass it explicitly (`--key` on the CLI, `{ apiKey }` in code).

Without a key you can still look up dates by hand on the [free web tool](https://embedfinder.com/en/tools/youtube-upload-date): 1 video per day without an account, or 2 per day (up to 10 per week) with a free account.

## CLI

```
npx youtube-upload-date <url...> [--json] [--tz America/New_York] [--key KEY]
```

```console
$ npx youtube-upload-date https://www.youtube.com/watch?v=aqz-KE-bpKQ --tz America/New_York
Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film
https://www.youtube.com/watch?v=aqz-KE-bpKQ
  Uploaded (UTC): 2014-11-10T14:05:55Z
  Local time:     Monday, 2014-11-10 09:05:55 GMT-05:00 (America/New_York)
  Age:            4,410 days ago
  Unix timestamp: 1415628355
  Duration:       10:35
```

- `--tz` takes any IANA time zone (`Europe/Madrid`, `Asia/Tokyo`, `UTC`…). Default: your computer's zone.
- Pass several URLs to compare them; each distinct video is looked up once.
- `--json` prints an array, one item per URL:

```console
$ npx youtube-upload-date https://youtu.be/aqz-KE-bpKQ --tz UTC --json
[
  {
    "url": "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
    "title": "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film",
    "publishedAt": "2014-11-10T14:05:55Z",
    "unix": 1415628355,
    "timeZone": "UTC",
    "local": "Monday, 2014-11-10 14:05:55 GMT+00:00",
    "daysAgo": 4410,
    "duration": 635,
    "thumbnail": "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg"
  }
]
```

Exit code: `0` all found, `1` a video failed or the API refused the request, `2` usage error.

Accepted links: `youtube.com/watch?v=ID`, `youtu.be/ID`, `youtube.com/shorts/ID`, `youtube.com/live/ID`, `youtube.com/embed/ID`, `m.youtube.com`, or a bare 11-character video ID.

## Library

```js
import { getUploadDate, getUploadDates } from "youtube-upload-date";

const video = await getUploadDate("https://www.youtube.com/watch?v=aqz-KE-bpKQ", {
  apiKey: process.env.EMBEDFINDER_API_KEY, // optional: this is the default
});
console.log(video);
// {
//   publishedAt: "2014-11-10T14:05:55Z",
//   title: "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film",
//   duration: 635,
//   thumbnail: "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg",
//   url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
// }

new Date(video.publishedAt).toLocaleString("en-US", { timeZone: "Asia/Tokyo" });
// "11/10/2014, 11:05:55 PM"
```

### Several videos

```js
const results = await getUploadDates([
  "https://youtu.be/aqz-KE-bpKQ",
  "https://www.youtube.com/shorts/xxxxxxxxxxx",
]);

for (const r of results) {
  if (r.error) console.log(r.url, "→", r.error.code); // e.g. "video_unavailable"
  else console.log(r.url, "→", r.publishedAt);
}
console.log(results.remaining); // lookups left on your plan
```

`getUploadDates` returns results in input order. It sends at most **8 URLs per API request** (the API's limit), splits longer lists into several requests, and asks for each distinct video only once.

### Errors

Every error is an `EmbedfinderError` with a stable `code`:

| `code` | When | What to do |
| --- | --- | --- |
| `no_key` | No key passed and `EMBEDFINDER_API_KEY` not set | Get a key at [embedfinder.com/en/precios](https://embedfinder.com/en/precios) |
| `invalid_key` | The key is unknown | Copy it again from your Embedfinder account |
| `plan_without_api` | The key's plan has no API access | Should not happen: every plan includes the API |
| `quota_exhausted` | No lookups left in your plan | [Add quota](https://embedfinder.com/en/precios) or wait for the next period |
| `rate_limited` | More than 20 requests per minute | Wait `error.retryAfter` seconds (60) |
| `video_unavailable` | Private, deleted or non-existent video | YouTube publishes no date for it |
| `invalid_url` | Not a YouTube video URL | Check the link (playlists and channels are not videos) |
| `no_date`, `network_error`, `http_error` | Temporary problems | Retry later |

Whole-request problems (`no_key`, `invalid_key`, `plan_without_api`, `quota_exhausted`, `rate_limited`, network) are thrown. With `getUploadDates`, per-video problems come back as `{ url, error }` items instead.

## Quota

- Each video looked up counts as one extraction, including videos that turn out to be private or deleted.
- The API answers all-or-nothing: if you ask for 8 videos and have 3 lookups left, the request is refused with `quota_exhausted`.
- 20 requests per minute, up to 8 videos per request.

Current plans and limits: [embedfinder.com/en/precios](https://embedfinder.com/en/precios).

## How it works

`youtube-upload-date` sends the video URLs to the [Embedfinder API](https://embedfinder.com/docs) (`POST /api/v1/extraer`), which reads the **official YouTube Data API** and returns the video's `publishedAt` timestamp along with its title, duration and thumbnail. It reads public metadata only.

**Upload date or publish date?** The timestamp is the moment the video became public. It is almost always the upload time; if a channel uploaded a video as private or scheduled and made it public later, you get the day it went public. For live streams and premieres it is when the video page was published, which can be earlier than the moment the broadcast started.

## License

MIT
