import { test } from "node:test";
import assert from "node:assert/strict";
import { EmbedfinderError, getUploadDate, getUploadDates, MAX_URLS_PER_REQUEST, parseVideoId } from "../index.js";

const KEY = "ef_" + "0".repeat(40);
const BUNNY = {
  url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
  titulo: "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film",
  descripcion: "",
  portada: "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg",
  generos: [],
  fecha: "2014-11-10T14:05:55Z",
  duracion: 635,
  servidores: [],
  fuente: "youtube",
  avisos: [],
};

/** Fake fetch: records calls and answers with `reply(urls, call)`. */
function fakeFetch(reply) {
  const calls = [];
  const f = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    const r = await reply(body.urls, calls.length);
    const status = r.status ?? 200;
    return new Response(JSON.stringify(r.body), { status, headers: { "Content-Type": "application/json", ...(r.headers ?? {}) } });
  };
  f.calls = calls;
  return f;
}

const entryFor = (u) => ({ ...BUNNY, url: u, fecha: "2020-01-01T00:00:00Z", titulo: u });

test("parseVideoId accepts watch, youtu.be, shorts, live, embed and bare IDs", () => {
  const id = "aqz-KE-bpKQ";
  for (const u of [
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=42s&list=PL123`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}?feature=share`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    `www.youtube.com/watch?v=${id}`,
    `youtu.be/${id}`,
    id,
  ]) assert.equal(parseVideoId(u), id, u);
});

test("parseVideoId rejects non-video URLs", () => {
  for (const u of ["https://vimeo.com/123", "https://www.youtube.com/@channel", "https://www.youtube.com/playlist?list=PL123", "https://youtu.be/", "not a url", "", null]) {
    assert.equal(parseVideoId(u), null, String(u));
  }
});

test("getUploadDate maps the API entry and sends the key as a Bearer token", async () => {
  const f = fakeFetch(() => ({ body: { fichas: [BUNNY], restante: 9999 } }));
  const r = await getUploadDate("https://youtu.be/aqz-KE-bpKQ", { apiKey: KEY, fetch: f });
  assert.deepEqual(r, {
    publishedAt: "2014-11-10T14:05:55Z",
    title: "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film",
    duration: 635,
    thumbnail: "https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg",
    url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
  });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, "https://embedfinder.com/api/v1/extraer");
  assert.equal(f.calls[0].init.method, "POST");
  assert.equal(f.calls[0].init.headers.Authorization, `Bearer ${KEY}`);
  assert.deepEqual(f.calls[0].body, { urls: ["https://www.youtube.com/watch?v=aqz-KE-bpKQ"] });
});

test("the key falls back to EMBEDFINDER_API_KEY", async () => {
  const prev = process.env.EMBEDFINDER_API_KEY;
  process.env.EMBEDFINDER_API_KEY = KEY;
  try {
    const f = fakeFetch(() => ({ body: { fichas: [BUNNY] } }));
    await getUploadDate("aqz-KE-bpKQ", { fetch: f });
    assert.equal(f.calls[0].init.headers.Authorization, `Bearer ${KEY}`);
  } finally {
    if (prev === undefined) delete process.env.EMBEDFINDER_API_KEY;
    else process.env.EMBEDFINDER_API_KEY = prev;
  }
});

test("no key: throws no_key without calling the API", async () => {
  const prev = process.env.EMBEDFINDER_API_KEY;
  delete process.env.EMBEDFINDER_API_KEY;
  try {
    const f = fakeFetch(() => ({ body: {} }));
    await assert.rejects(getUploadDate("aqz-KE-bpKQ", { fetch: f }), (e) => e instanceof EmbedfinderError && e.code === "no_key" && /embedfinder\.com\/en\/precios/.test(e.message));
    assert.equal(f.calls.length, 0);
  } finally {
    if (prev !== undefined) process.env.EMBEDFINDER_API_KEY = prev;
  }
});

test("invalid URL: throws invalid_url without calling the API", async () => {
  const f = fakeFetch(() => ({ body: {} }));
  await assert.rejects(getUploadDate("https://vimeo.com/76979871", { apiKey: KEY, fetch: f }), { code: "invalid_url" });
  assert.equal(f.calls.length, 0);
});

const apiErrors = [
  [401, { error: "sin_clave", mensaje: "Falta Authorization" }, "no_key"],
  [401, { error: "clave_invalida", mensaje: "API key desconocida" }, "invalid_key"],
  [403, { error: "requiere_premium", mensaje: "La API es del plan Premium" }, "plan_without_api"],
  [402, { error: "cupo", planSugerido: "premium", mensaje: "Te quedaste sin extracciones" }, "quota_exhausted"],
  [400, { error: "urls", mensaje: "Ninguna URL válida" }, "invalid_url"],
  [500, { error: "x" }, "http_error"],
];
for (const [status, body, code] of apiErrors) {
  test(`HTTP ${status} ${body.error} → ${code}`, async () => {
    const f = fakeFetch(() => ({ status, body }));
    await assert.rejects(getUploadDate("aqz-KE-bpKQ", { apiKey: KEY, fetch: f }), (e) => {
      assert.equal(e.code, code);
      assert.equal(e.status, status);
      assert.equal(e.apiCode, body.error);
      return true;
    });
  });
}

test("quota and plan errors point to the pricing page", async () => {
  for (const [status, error] of [[402, "cupo"], [403, "requiere_premium"]]) {
    const f = fakeFetch(() => ({ status, body: { error } }));
    await assert.rejects(getUploadDate("aqz-KE-bpKQ", { apiKey: KEY, fetch: f }), /https:\/\/embedfinder\.com\/en\/precios/);
  }
});

test("HTTP 429 → rate_limited with Retry-After", async () => {
  const f = fakeFetch(() => ({ status: 429, body: { error: "minuto" }, headers: { "Retry-After": "60" } }));
  await assert.rejects(getUploadDate("aqz-KE-bpKQ", { apiKey: KEY, fetch: f }), { code: "rate_limited", retryAfter: 60 });
});

test("network failure → network_error", async () => {
  const f = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(getUploadDate("aqz-KE-bpKQ", { apiKey: KEY, fetch: f }), { code: "network_error" });
});

test("private or deleted video → video_unavailable", async () => {
  const gone = { ...BUNNY, url: "https://www.youtube.com/watch?v=xxxxxxxxxxx", titulo: "", fecha: undefined, avisos: ["El video no existe o es privado"] };
  const f = fakeFetch(() => ({ body: { fichas: [gone] } }));
  await assert.rejects(getUploadDate("xxxxxxxxxxx", { apiKey: KEY, fetch: f }), { code: "video_unavailable" });
});

test("entry without a date for another reason → no_date", async () => {
  const e = { ...BUNNY, fecha: undefined, avisos: ["YouTube no respondió (YouTube API HTTP 503)"] };
  const f = fakeFetch(() => ({ body: { fichas: [e] } }));
  await assert.rejects(getUploadDate(BUNNY.url, { apiKey: KEY, fetch: f }), { code: "no_date" });
});

test(`getUploadDates batches by ${MAX_URLS_PER_REQUEST}, dedupes and keeps input order`, async () => {
  const ids = Array.from({ length: 19 }, (_, i) => `video${String(i).padStart(6, "0")}`);
  const f = fakeFetch((urls) => ({ body: { fichas: [...urls].reverse().map(entryFor), restante: 100 } }));
  const input = [...ids.map((id) => `https://youtu.be/${id}`), `https://www.youtube.com/shorts/${ids[0]}`, "https://example.com/x"];
  const out = await getUploadDates(input, { apiKey: KEY, fetch: f });

  assert.deepEqual(f.calls.map((c) => c.body.urls.length), [8, 8, 3]);
  assert.ok(f.calls.every((c) => c.body.urls.length <= MAX_URLS_PER_REQUEST));
  assert.equal(new Set(f.calls.flatMap((c) => c.body.urls)).size, 19);
  assert.equal(out.length, input.length);
  ids.forEach((id, i) => assert.equal(out[i].url, `https://www.youtube.com/watch?v=${id}`));
  assert.equal(out[19].url, out[0].url);
  assert.equal(out[19].publishedAt, "2020-01-01T00:00:00Z");
  assert.equal(out[20].error.code, "invalid_url");
  assert.equal(out.remaining, 100);
});

test("getUploadDates with only invalid URLs makes no request and needs no key", async () => {
  const f = fakeFetch(() => ({ body: {} }));
  const out = await getUploadDates(["nope"], { fetch: f });
  assert.equal(f.calls.length, 0);
  assert.equal(out[0].error.code, "invalid_url");
});
