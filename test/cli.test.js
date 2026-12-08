import { test } from "node:test";
import assert from "node:assert/strict";
import { daysAgo, formatZoned, run } from "../cli.js";

const KEY = "ef_" + "0".repeat(40);
const BUNNY = {
  url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
  titulo: "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film",
  portada: "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg",
  fecha: "2014-11-10T14:05:55Z",
  duracion: 635,
  avisos: [],
};
const NOW = new Date("2026-12-08T12:00:00Z");

function harness(reply = () => ({ body: { fichas: [BUNNY], restante: 9999 } })) {
  const lines = { out: [], err: [] };
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const r = reply(JSON.parse(init.body).urls);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
  };
  const io = { fetch, now: NOW, env: {}, stdout: (s) => lines.out.push(s), stderr: (s) => lines.err.push(s) };
  return { io, lines, calls };
}

test("formatZoned prints weekday, date, time and offset", () => {
  const d = new Date("2014-11-10T14:05:55Z");
  assert.equal(formatZoned(d, "America/New_York"), "Monday, 2014-11-10 09:05:55 GMT-05:00");
  assert.equal(formatZoned(d, "UTC"), "Monday, 2014-11-10 14:05:55 GMT+00:00");
  assert.equal(formatZoned(d, "Asia/Tokyo"), "Monday, 2014-11-10 23:05:55 GMT+09:00");
});

test("daysAgo counts whole days", () => {
  assert.equal(daysAgo(new Date("2014-11-10T14:05:55Z"), NOW), 4410);
});

test("human output: UTC, zoned time, days ago, unix timestamp", async () => {
  const { io, lines, calls } = harness();
  const code = await run(["https://www.youtube.com/watch?v=aqz-KE-bpKQ", "--tz", "America/New_York", "--key", KEY], io);
  assert.equal(code, 0);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${KEY}`);
  assert.deepEqual(lines.out, [
    "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film",
    "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
    "  Uploaded (UTC): 2014-11-10T14:05:55Z",
    "  Local time:     Monday, 2014-11-10 09:05:55 GMT-05:00 (America/New_York)",
    "  Age:            4,410 days ago",
    "  Unix timestamp: 1415628355",
    "  Duration:       10:35",
  ]);
});

test("--json output, key from EMBEDFINDER_API_KEY, --tz= form", async () => {
  const { io, lines, calls } = harness();
  io.env = { EMBEDFINDER_API_KEY: KEY };
  const code = await run(["--json", "--tz=UTC", "https://youtu.be/aqz-KE-bpKQ"], io);
  assert.equal(code, 0);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${KEY}`);
  assert.deepEqual(JSON.parse(lines.out.join("\n")), [
    {
      url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
      title: "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film",
      publishedAt: "2014-11-10T14:05:55Z",
      unix: 1415628355,
      timeZone: "UTC",
      local: "Monday, 2014-11-10 14:05:55 GMT+00:00",
      daysAgo: 4410,
      duration: 635,
      thumbnail: "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg",
    },
  ]);
});

test("no key: exit 1 and a message with the pricing page and the free web tool", async () => {
  const { io, lines, calls } = harness();
  const code = await run(["aqz-KE-bpKQ"], io);
  assert.equal(code, 1);
  assert.equal(calls.length, 0);
  assert.match(lines.err.join("\n"), /https:\/\/embedfinder\.com\/en\/precios/);
  assert.match(lines.err.join("\n"), /https:\/\/embedfinder\.com\/en\/tools\/youtube-upload-date/);
});

test("quota exhausted: exit 1 with a clear message", async () => {
  const { io, lines } = harness(() => ({ status: 402, body: { error: "cupo", planSugerido: "premium" } }));
  const code = await run(["aqz-KE-bpKQ", "--key", KEY], io);
  assert.equal(code, 1);
  assert.match(lines.err[0], /quota is used up.*embedfinder\.com\/en\/precios/);
});

test("one private video among several: others print, exit 1", async () => {
  const gone = { url: "https://www.youtube.com/watch?v=xxxxxxxxxxx", titulo: "", avisos: ["El video no existe o es privado"] };
  const { io, lines } = harness(() => ({ body: { fichas: [BUNNY, gone] } }));
  const code = await run(["aqz-KE-bpKQ", "https://youtu.be/xxxxxxxxxxx", "--key", KEY, "--tz", "UTC"], io);
  assert.equal(code, 1);
  const text = lines.out.join("\n");
  assert.match(text, /2014-11-10T14:05:55Z/);
  assert.match(text, /private, deleted or does not exist/);
});

test("bad time zone and missing URLs are usage errors (exit 2)", async () => {
  let h = harness();
  assert.equal(await run(["aqz-KE-bpKQ", "--tz", "Mars/Olympus", "--key", KEY], h.io), 2);
  assert.equal(h.calls.length, 0);
  h = harness();
  assert.equal(await run([], h.io), 2);
  h = harness();
  assert.equal(await run(["--bogus"], h.io), 2);
  h = harness();
  assert.equal(await run(["--help"], h.io), 0);
  assert.match(h.lines.out[0], /youtube-upload-date/);
});
