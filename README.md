# Slova Se Miču — Sound-Reactive Poster

An audio-responsive p5.js poster: microphone volume/pitch drives an
animated outline effect on the typography, escalating into a chaotic
"burst" look at higher volumes.

## Live demo

Once published via GitHub Pages, this will be available at:

```
https://<your-username>.github.io/<repo-name>/
```

## Running locally

Because microphone access (`getUserMedia`) requires a secure context,
you can't just double-click `index.html` (the `file://` protocol won't
work). Serve it over local HTTP instead, for example:

```bash
python3 -m http.server 8090
```

Then open `http://localhost:8090` in your browser.

## Publishing to GitHub Pages

1. Push this folder's contents to a GitHub repository.
2. In the repo, go to **Settings → Pages**.
3. Under "Build and deployment", set **Source** to "Deploy from a branch".
4. Choose the branch (e.g. `main`) and folder `/ (root)`, then save.
5. Wait a minute for the deploy, then visit the URL GitHub gives you.

GitHub Pages serves everything over **HTTPS**, which is a secure context,
so the microphone will work there exactly as it does on `localhost` — no
extra configuration needed. On first visit, click/tap anywhere on the
page to trigger the microphone permission prompt.

## Project structure

```
index.html              Entry point: desktop website (one horizontal text block)
poster.html             Rotated, repeated poster
web.html                Same as index.html, kept so its link still works
sketch.js               p5.js sketch + mic handling
style.css               Page/overlay styling
FONT/                    Custom typefaces used for the poster text
libraries/               Local copies of p5.js and p5.sound.js
```
