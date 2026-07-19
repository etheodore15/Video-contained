# 🎥 Video Contained

A **static web app** that generates a user-chosen number of URLs from a base host, fetches each
page, and reports **whether the page contains a video and how many videos it contains** — plus a
**"Test a known URL"** box to check any single page directly. Results come back as a
**filterable, sortable list**, each row linking to the checked URL.

Everything runs **in the browser**, so it deploys to **GitHub Pages** with no server.

## Live site

**https://etheodore15.github.io/Video-contained/**

(Published automatically from the default branch by the GitHub Actions workflow in
`.github/workflows/deploy-pages.yml`.)

## The URL format

Every generated URL follows this exact shape:

```
https://{host}/a/{slug}
```

where `{slug}` is a **6-character randomized sequence — letters or numbers, upper and lower
case, no dashes** (alphabet `A–Z a–z 0–9`, 62⁶ ≈ 56.8 billion combinations).

Enter a base host (e.g. `example.com`) and a count (e.g. `20`); the app generates 20 distinct
URLs like `https://example.com/a/Ab3xY9` and checks each.

## Two ways to check

- **Test a known URL** — paste any full page URL and check it directly. Good for confirming the
  detector works (the example buttons check a w3schools video page, a Vimeo video, and
  `example.com`).
- **Generate & check a batch** — enter a host and a count; the app builds that many
  `/a/{slug}` URLs and checks them all.

## What counts as a "video"

For each fetched page the detector inspects the HTML and counts distinct video sources:

| Signal | Example |
| --- | --- |
| `<video>` elements | `<video src="clip.mp4">`, `<video><source ...></video>` |
| Video-host `<iframe>` embeds | YouTube, Vimeo, Dailymotion, Wistia, Loom, Twitch, Brightcove, Streamable, … |
| Open Graph / Twitter player tags | `og:video`, `og:video:url`, `twitter:player` |
| JSON-LD `VideoObject` | `{"@type":"VideoObject", ...}` |
| `<embed>` / `<object>` video | `type="video/mp4"` or a video-file `src` |
| Direct video-file links | `.mp4 .webm .m3u8 .mov .mkv .mpd …` |

The same source referenced two ways (e.g. a `<video>` and a matching `og:video`) is counted once.

## Filtering the results

- Free-text filter on slug / URL
- Chips: **All / Has video / No video / Reachable / Errors**
- Sort by original order, most/fewest videos, or slug A→Z

## How pages are fetched (and the proxy caveat)

A browser can't read cross-origin HTML on its own, and GitHub Pages can't run a backend. So pages
are fetched through a **public CORS proxy**. Because any single free proxy is often rate-limited
or briefly down, the **Auto** setting tries several in turn (AllOrigins → cors.sh → corsproxy.io)
and uses the first that responds.

These public proxies are **best-effort**: if a check fails, try again shortly or switch the proxy
in the dropdown.

### Fastest, most reliable: the Cloudflare Worker (optional)

For speed and reliability, deploy the included Worker (`worker/`) and paste its URL into the app's
**Cloudflare Worker URL** field. Instead of pulling each page's full HTML through a public proxy,
the Worker fetches the page server-side, scans it **as it streams** with `HTMLRewriter`, sends a
`Range` request so the origin only returns the **top of the page**, and returns **just the counts**
(a few bytes). No proxy hop, no full-page download to the browser.

Deploy in ~2 minutes — see **[`worker/README.md`](worker/README.md)**:

```bash
npm install -g wrangler && wrangler login
cd worker && wrangler deploy      # prints https://video-contained-worker.<you>.workers.dev
```

Paste that URL into the app (it's saved in your browser). Leave the field blank to use the public
proxies. The Worker's detection mirrors `assets/detect.js` and is verified against Cloudflare's real
`HTMLRewriter` in `worker`-parity tests.

### JavaScript-rendered pages (SPAs, file hosts)

Source scanning — including the Worker — reads the HTML the server sends. Pages
that build their content with **JavaScript** (single-page apps, file hosts like
Gofile) serve a near-empty shell in that HTML, so the video isn't there yet and
the count reads `0`. To check those, run the **headless rendering backend**
(`renderer/`): it loads each page in a real browser so the page's own JavaScript
runs, then detects on the rendered DOM. It exposes the same API, so it plugs into
the same **Cloudflare Worker URL** field. See **[`renderer/README.md`](renderer/README.md)**.

Only check URLs you own or are authorized to check.

### Scan depth

The **Scan depth** control bounds how much of each page is read (Fast 200 KB / Standard 1 MB / Full).
We only read the page *source* and stop early once the cap is reached, so large pages don't slow a
batch. Video markers almost always sit near the top of the document.

## Run it locally

It's static — any static file server works:

```bash
python3 -m http.server 3000    # then open http://localhost:3000
# or:  npx serve .
```

## Tests

```bash
npm install   # dev-only: linkedom, to parse HTML in Node
npm test
```

Covers slug generation (alphanumeric format + uniqueness), base normalization, and every
video-detection signal including de-duplication.

## Project layout

```
index.html                       landing page (Test-a-URL + batch + results)
assets/generate.js               slug + URL generation, base normalization
assets/detect.js                 HTML document → video count (DOM-based)
assets/proxy.js                  CORS-proxy fetch with multi-proxy fallback + byte cap
assets/worker.js                 client for the optional Cloudflare Worker
assets/app.js                    UI wiring, concurrency, filtering, rendering
assets/style.css                 styles
worker/video-worker.js           Cloudflare Worker: server-side streaming scan
worker/wrangler.toml             Worker deploy config
worker/README.md                 Worker deploy guide
renderer/server.js               Headless-browser renderer for JS-rendered pages
renderer/README.md               Renderer run guide
test/                            node:test suites (run against linkedom)
.github/workflows/deploy-pages.yml   builds & publishes to GitHub Pages
```

## License

MIT
