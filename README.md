# 🎥 Video Contained

A small web app with a **public landing page** that generates a user-chosen number of URLs
from a base host, fetches each page's source, and reports **whether the page contains a video
and how many videos it contains**. Results come back as a **filterable, sortable list**, each
row linking to the checked URL.

## The URL format

Every generated URL follows this exact shape:

```
https://{host}/a/{slug}
```

where `{slug}` is a **6-letter randomized sequence** — upper and lower case letters only,
**no digits, no dashes** (alphabet `A–Z a–z`, ~19.7 billion combinations).

You enter a base host (e.g. `example.com`) and a count (e.g. `20`); the app generates 20
distinct URLs like `https://example.com/a/AbCdEf` and processes each.

## What counts as a "video"

For each fetched page the detector inspects the HTML source and counts distinct video sources:

| Signal | Example |
| --- | --- |
| `<video>` elements | `<video src="clip.mp4">`, `<video><source ...></video>` |
| Video-host `<iframe>` embeds | YouTube, Vimeo, Dailymotion, Wistia, Loom, Twitch, Brightcove, Streamable, … |
| Open Graph / Twitter player tags | `og:video`, `og:video:url`, `twitter:player` |
| JSON-LD `VideoObject` | `{"@type":"VideoObject", ...}` |
| `<embed>` / `<object>` video | `type="video/mp4"` or a video-file `src` |
| Direct video-file links | `.mp4 .webm .m3u8 .mov .mkv .mpd …` |

The same source referenced two ways (e.g. a `<video>` and a matching `og:video`) is counted once.

## Running locally

```bash
npm install
npm start
# open http://localhost:3000
```

Then enter a host and a count on the landing page, and click **Generate & check**.

### Configuration (environment variables)

| Var | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `MAX_URLS` | `100` | Max URLs per request |
| `CONCURRENCY` | `8` | Parallel fetches |
| `FETCH_TIMEOUT_MS` | `12000` | Per-URL fetch timeout |

## API

`POST /api/check`

```json
{ "base": "example.com", "count": 10 }
```

Response:

```json
{
  "summary": { "origin": "https://example.com", "requested": 10, "processed": 10,
               "withVideo": 3, "reachable": 8, "totalVideos": 5, "elapsedMs": 2100 },
  "results": [
    { "slug": "AbCdEf", "url": "https://example.com/a/AbCdEf", "finalUrl": "...",
      "status": 200, "reachable": true, "error": null, "hasVideo": true,
      "videoCount": 2, "breakdown": { "videoTag": 1, "iframe": 1, "openGraph": 0,
      "jsonLd": 0, "embedObject": 0, "directLink": 0 }, "elapsedMs": 340 }
  ]
}
```

`GET /api/health` → `{ "status": "ok", "maxUrls": 100 }`

## Safety notes

Pages are fetched **server-side** (a browser can't read cross-origin HTML). To avoid being used
as an SSRF proxy, the fetcher refuses `localhost`, `*.local`, and any host that resolves to a
private, loopback, link-local, or reserved IP range. Responses are size-capped (3 MB) and
time-limited, and each request is bounded by `MAX_URLS` and `CONCURRENCY`.

## Tests

```bash
npm test
```

Covers slug generation (format + uniqueness), base normalization, and every video-detection
signal including de-duplication.

## Project layout

```
server.js              Express app + /api/check orchestration
lib/urlGenerator.js    slug + URL generation, base normalization
lib/videoDetector.js   HTML → video count
lib/fetchPage.js       size/time-capped fetch with SSRF guard
public/                landing page (index.html, style.css, app.js)
test/                  node:test suites
```

## License

MIT
