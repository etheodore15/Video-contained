# Video Contained — Cloudflare Worker (optional fast backend)

A tiny Worker that makes checks **fast and reliable**. Instead of the browser
pulling each page's full HTML through a flaky public CORS proxy, the Worker
fetches the page server-side, scans it **as it streams** with
[`HTMLRewriter`](https://developers.cloudflare.com/workers/runtime-apis/html-rewriter/),
sends a `Range` request so the origin only returns the **top of the page**, and
returns **just the video counts** as a few bytes of JSON.

You don't need this to use the app — it falls back to public proxies. Deploy it
when you want speed and reliability (e.g. checking many URLs).

## Deploy (about 2 minutes)

1. Install Wrangler and log in (one-time):
   ```bash
   npm install -g wrangler
   wrangler login
   ```
2. From this `worker/` directory, deploy:
   ```bash
   cd worker
   wrangler deploy
   ```
3. Wrangler prints a URL like:
   ```
   https://video-contained-worker.<your-subdomain>.workers.dev
   ```
4. Open the app (https://etheodore15.github.io/Video-contained/), paste that URL
   into **Cloudflare Worker URL (optional)**, and run your checks. The app stores
   it in your browser so you only paste it once.

Cloudflare's free plan (100,000 requests/day) is plenty for this.

## API

```
GET https://<your-worker>/?url=<page-url>&bytes=<cap>
```

| Param   | Required | Meaning |
| ------- | -------- | ------- |
| `url`   | yes      | The page to check |
| `bytes` | no       | Max bytes to read; `0` = whole page. Default 1,000,000 (clamped 10 KB–5 MB) |

Response:

```json
{
  "ok": true,
  "url": "https://example.com/a/AbC123",
  "finalUrl": "https://example.com/a/AbC123",
  "status": 200,
  "reachable": true,
  "hasVideo": true,
  "videoCount": 2,
  "breakdown": { "videoTag": 1, "iframe": 1, "openGraph": 0, "jsonLd": 0, "embedObject": 0, "directLink": 0 },
  "bytesScanned": 48213,
  "capped": false,
  "elapsedMs": 96
}
```

## Notes

- **Detection mirrors** the app's `assets/detect.js` (same video-host list and
  file extensions). If you change one, change the other.
- **SSRF guard**: refuses `localhost`, `*.local`, and private/reserved IP
  literals.
- **CORS**: responds with `Access-Control-Allow-Origin: *` so the static site
  can call it from the browser. Lock this down to your Pages origin if you like.
