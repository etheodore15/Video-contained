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
in the dropdown. For heavy or reliable use, host your own proxy (e.g. a Cloudflare Worker) and it
can be used in place of the public ones.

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
assets/proxy.js                  CORS-proxy fetch with multi-proxy fallback
assets/app.js                    UI wiring, concurrency, filtering, rendering
assets/style.css                 styles
test/                            node:test suites (run against linkedom)
.github/workflows/deploy-pages.yml   builds & publishes to GitHub Pages
```

## License

MIT
