# Video Contained — headless rendering backend

Detects videos on pages whose content is built by **JavaScript** (SPAs, file
hosts like Gofile, etc.), which a static source scan can't see. It loads each
URL in a real headless browser so the page's **own** JavaScript runs — nothing
reverse-engineered or bypassed — then runs the app's detector on the **rendered**
DOM.

It speaks the same JSON API as the Cloudflare Worker, so it plugs straight into
the app's **"Cloudflare Worker URL"** field.

> Run it only against URLs you own or are authorized to check.

## Run it

From inside this repo (the renderer reuses `../assets/detect.js`):

```bash
cd renderer
npm install
npx playwright install chromium      # downloads the browser Playwright needs
node server.js
```

You'll see:

```
Video Contained renderer listening on http://localhost:8787
```

Then open the app (locally or https://etheodore15.github.io/Video-contained/),
paste **`http://localhost:8787`** into the **Cloudflare Worker URL** field, and
check your URLs (single, pasted list, or generated). Modern browsers allow the
HTTPS site to call `http://localhost`, so the hosted app works with your local
renderer.

Already have a Chrome/Chromium and don't want `playwright install`? Point at it:

```bash
CHROMIUM_PATH=/path/to/chrome node server.js
```

## Deploy to Render (no computer needed — works from a phone)

The repo includes a `Dockerfile` and `render.yaml` blueprint, so Render can build
and host the renderer for you:

1. Go to **render.com** and sign up (free; you can log in with GitHub).
2. **New → Blueprint**, choose the `etheodore15/Video-contained` repo, and **Apply**.
   Render reads `render.yaml` and builds the `video-contained-renderer` service.
3. When it's live, open the service and copy its URL
   (e.g. `https://video-contained-renderer.onrender.com`).
4. In the app, paste that URL into **Cloudflare Worker URL**. Done.

Free-tier notes: the service **sleeps after ~15 min idle**, so the first request
after a pause takes ~30–60 s to wake it; and it renders up to `MAX_CONCURRENCY`
(default 2) pages at once to stay within 512 MB.

## API

```
GET http://localhost:8787/?url=<page-url>
GET http://localhost:8787/health
```

Response (same shape the app consumes):

```json
{
  "ok": true,
  "url": "https://example.com/watch/xyz",
  "finalUrl": "https://example.com/watch/xyz",
  "status": 200,
  "reachable": true,
  "hasVideo": true,
  "videoCount": 1,
  "breakdown": { "videoTag": 1, "iframe": 0, "openGraph": 0, "jsonLd": 0,
                 "embedObject": 0, "directLink": 0, "fileListing": 0 },
  "rendered": true,
  "elapsedMs": 1840
}
```

`fileListing` counts video **filenames shown on the rendered page** (e.g. a file
row reading `holiday.mp4`) that weren't already found as a `<video>`/link — this
is what catches file-host folder listings.

## Config (environment variables)

| Var | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Port to listen on |
| `NAV_TIMEOUT_MS` | `30000` | Per-page navigation timeout |
| `SETTLE_MS` | `1500` | Extra wait after load for late JS to render |
| `CHROMIUM_PATH` | — | Use an existing Chrome/Chromium instead of Playwright's |

## Notes

- **Detection mirrors the app** (`../assets/detect.js`) and adds the
  `fileListing` signal for rendered filenames.
- **SSRF guard**: refuses `localhost`, `*.local`, and private/reserved IPs.
- **CORS**: `Access-Control-Allow-Origin: *` so the browser app can call it.
- Deploy it to any Node host (Render, Fly, Railway, a VPS) for an always-on
  endpoint, then paste that URL into the app instead of `http://localhost:8787`.
- If pages need more time to render their content, raise `SETTLE_MS`.
