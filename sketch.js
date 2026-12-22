// ---------------------------------------------------------------------
// Mic module: plain getUserMedia + native Web Audio (no p5.sound wrapper)
// Exposes: initMic(), updateMic(), isMicStarted(), getMicLevel(), getPitch()
// Supports switching between any available input device (built-in mic,
// headphone/headset mic, USB mic, Bluetooth mic, etc.) via a <select>.
// ---------------------------------------------------------------------
let micStarted = false;
let micRequesting = false;
let micError = null;

let micAudioCtx;
let micAnalyser;
let micDataArray;
let micLevel = 0;
let micPitch = 0;

let micStream = null; // currently open MediaStream (so we can stop its tracks)
let micSourceNode = null; // currently connected MediaStreamAudioSourceNode
let currentDeviceId = null; // deviceId in use, or null = browser/OS default

function initMic() {
  if (micStarted || micRequesting) return;
  micRequesting = true;
  micError = null;

  console.log("Requesting mic access...");

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    micError =
      "getUserMedia not available (needs http://localhost or https, not file://)";
    console.error(micError);
    micRequesting = false;
    return;
  }

  openMicStream(null)
    .then(() => {
      micAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      micAnalyser = micAudioCtx.createAnalyser();
      micAnalyser.fftSize = 2048;
      micDataArray = new Uint8Array(micAnalyser.fftSize);

      connectStreamToAnalyser(micStream);

      // Browsers (esp. Safari/Chrome autoplay policies) can create the
      // AudioContext in a "suspended" state even after a user gesture.
      // If that happens the analyser never receives real samples and
      // level/pitch stay frozen at 0. Force it to resume, and keep
      // retrying just in case the first resume() call is ignored.
      let tryResume = () => {
        if (micAudioCtx.state !== "running") {
          micAudioCtx.resume().catch(() => {});
        }
      };
      tryResume();
      setTimeout(tryResume, 200);
      setTimeout(tryResume, 1000);

      micStarted = true;
      micRequesting = false;
      console.log(
        "Mic started successfully (native Web Audio), ctx state:",
        micAudioCtx.state
      );
      hideStartOverlay();

      // Only now do device labels become available (browsers hide them
      // until permission is granted), so build/populate the device
      // picker after the first successful getUserMedia call.
      setupMicDeviceList();
    })
    .catch((err) => {
      micRequesting = false;
      micError = "getUserMedia error: " + err;
      console.error("Mic failed to start:", err);
      showStartOverlayError(
        "microphone access was blocked — please allow it in your browser's site settings and reload the page"
      );
    });
}

// Opens a getUserMedia stream for a given deviceId (or the default device
// if deviceId is null/undefined), stopping any previously open stream.
function openMicStream(deviceId) {
  let audioConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
  if (deviceId) {
    audioConstraints.deviceId = { exact: deviceId };
  }

  return navigator.mediaDevices
    .getUserMedia({ audio: audioConstraints, video: false })
    .then((stream) => {
      if (micStream) {
        micStream.getTracks().forEach((track) => track.stop());
      }
      micStream = stream;
      currentDeviceId = deviceId || null;
      return stream;
    });
}

// Connects a MediaStream to the (already-created) analyser, disconnecting
// whatever was connected before it.
function connectStreamToAnalyser(stream) {
  if (micSourceNode) {
    micSourceNode.disconnect();
  }
  micSourceNode = micAudioCtx.createMediaStreamSource(stream);
  micSourceNode.connect(micAnalyser);
}

// Switches the live input to a different device (called from the
// device-picker <select>) without recreating the AudioContext/analyser,
// so the visuals keep running uninterrupted.
function switchMicDevice(deviceId) {
  openMicStream(deviceId)
    .then((stream) => {
      connectStreamToAnalyser(stream);
      console.log("Switched mic input to deviceId:", deviceId || "(default)");
    })
    .catch((err) => {
      console.error("Failed to switch mic input:", err);
    });
}

// Builds/refreshes the <select id="micSelect"> with every available audio
// input device (built-in mic, headphone/headset mic, USB mic, etc.), and
// wires it up to switchMicDevice() on change. Also listens for devices
// being plugged/unplugged (e.g. connecting headphones) to refresh live.
function setupMicDeviceList() {
  let select = document.getElementById("micSelect");
  if (!select) return;

  let refresh = () => {
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        let inputs = devices.filter((d) => d.kind === "audioinput");
        select.innerHTML = "";

        let defaultOpt = document.createElement("option");
        defaultOpt.value = "";
        defaultOpt.textContent = "Default microphone";
        select.appendChild(defaultOpt);

        inputs.forEach((d, i) => {
          let opt = document.createElement("option");
          opt.value = d.deviceId;
          opt.textContent = d.label || "Microphone " + (i + 1);
          if (d.deviceId === currentDeviceId) opt.selected = true;
          select.appendChild(opt);
        });

        select.classList.remove("hidden");
      })
      .catch((err) => console.error("enumerateDevices failed:", err));
  };

  refresh();

  if (!select.dataset.wired) {
    select.dataset.wired = "1";
    select.addEventListener("change", () => {
      switchMicDevice(select.value || null);
    });
    navigator.mediaDevices.addEventListener &&
      navigator.mediaDevices.addEventListener("devicechange", refresh);
  }
}

// Hides the "click to enable mic" overlay once the mic has started.
function hideStartOverlay() {
  let el = document.getElementById("startOverlay");
  if (el) el.classList.add("hidden");
}

// Replaces the overlay text with an error message and keeps it visible
// (e.g. when the user denies mic permission) so it's clear what to do.
function showStartOverlayError(message) {
  let el = document.getElementById("startOverlay");
  let textEl = document.getElementById("startOverlayText");
  if (textEl) textEl.textContent = message;
  if (el) el.classList.remove("hidden");
}

function updateMic() {
  if (!micStarted) return;

  if (micAudioCtx.state !== "running") {
    micAudioCtx.resume().catch(() => {});

  }

  micAnalyser.getByteTimeDomainData(micDataArray);

  // RMS volume level
  let sum = 0;
  for (let i = 0; i < micDataArray.length; i++) {
    let v = (micDataArray[i] - 128) / 128;
    sum += v * v;
  }
  micLevel = Math.sqrt(sum / micDataArray.length);

  // Simple autocorrelation pitch detection
  micPitch = autoCorrelate(micDataArray, micAudioCtx.sampleRate);
}

function isMicStarted() {
  return micStarted;
}

function getMicLevel() {
  return micLevel;
}

function getPitch() {
  return micPitch;
}

// Basic autocorrelation-based pitch detector (returns Hz, or -1 if unclear)
function autoCorrelate(buffer, sampleRate) {
  let SIZE = buffer.length;
  let floatBuf = new Float32Array(SIZE);
  for (let i = 0; i < SIZE; i++) floatBuf[i] = (buffer[i] - 128) / 128;

  let rms = 0;
  for (let i = 0; i < SIZE; i++) rms += floatBuf[i] * floatBuf[i];
  rms = Math.sqrt(rms / SIZE);
  if (rms < 0.01) return -1;

  let r1 = 0,
    r2 = SIZE - 1;
  const thres = 0.2;
  for (let i = 0; i < SIZE / 2; i++) {
    if (Math.abs(floatBuf[i]) < thres) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < SIZE / 2; i++) {
    if (Math.abs(floatBuf[SIZE - i]) < thres) {
      r2 = SIZE - i;
      break;
    }
  }

  let trimmed = floatBuf.slice(r1, r2);
  let newSize = trimmed.length;

  let c = new Array(newSize).fill(0);
  for (let i = 0; i < newSize; i++) {
    for (let j = 0; j < newSize - i; j++) {
      c[i] += trimmed[j] * trimmed[j + i];
    }
  }

  let d = 0;
  while (d < newSize - 1 && c[d] > c[d + 1]) d++;

  let maxVal = -1,
    maxPos = -1;
  for (let i = d; i < newSize; i++) {
    if (c[i] > maxVal) {
      maxVal = c[i];
      maxPos = i;
    }
  }

  let T0 = maxPos;
  if (T0 <= 0) return -1;
  return sampleRate / T0;
}


let fontBold;
let fontMedium;

let glyphOutlines = []; // precomputed contours: [{pts:[{x,y}], nx:[], ny:[], t:[]}]

// The poster text is laid out once on a virtual, landscape canvas of size
// layoutW x layoutH, then that whole composition gets rotated 90° and
// repeated `tileCount` times side-by-side across the real canvas (matching
// the tall, rotated, repeated look of the reference composition).
//
// index.html sets window.POSTER_LAYOUT = "web" for the desktop website
// version instead: one horizontal text block, no rotation, no repeats.
const isWeb = window.POSTER_LAYOUT === "web";
let layoutW = 0;
let layoutH = 0;
let tileCount = isWeb ? 1 : 3;

function updateLayoutSize() {
  if (isWeb) {
    layoutW = width;
    layoutH = height;
    return;
  }
  layoutW = height; // becomes the vertical extent after rotation
  layoutH = width / tileCount; // becomes each tile's width after rotation
}

const lines = [
  { text: "ZVUK", font: "bold", specialChar: "K" },
  { text: "PLAKATA", font: "bold", specialChar: "P" },
  { text: "SOUND", font: "medium", specialChar: "D" },
  { text: "OF POSTER", font: "medium", specialChar: "O" },
  { text: "16/9—3/10/26", font: "bold", spacing: 0, specialChar: "6" },
];

function preload() {
  fontBold = loadFont("FONT/Panchang-Extrabold.ttf");
  fontMedium = loadFont("FONT/Panchang-Medium.ttf");
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  updateLayoutSize();
  buildGlyphOutlines();

  noFill();

  // The start overlay sits on top of the canvas, so wire its click/tap
  // directly to initMic() as well (mousePressed/touchStarted on the
  // canvas won't fire until the overlay is hidden/removed).
  let overlay = document.getElementById("startOverlay");
  if (overlay) {
    overlay.addEventListener("click", initMic);
    overlay.addEventListener(
      "touchstart",
      (e) => {
        e.preventDefault();
        initMic();
      },
      { passive: false }
    );
  }
}

function mousePressed() {
  initMic();
}

function touchStarted() {
  initMic();
  // returning false lets p5 prevent default touch behaviour
  return false;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  updateLayoutSize();
  buildGlyphOutlines();
}

// Extracts the individual closed contours (outer + inner holes) of a glyph
// as arrays of sampled {x, y} points, using the raw opentype path data so
// that holes (like in O, A, P, D) are kept separate from the outer outline.
function getGlyphContours(fontObj, ch, x, y, size) {
  let path = fontObj.font.getPath(ch, x, y, size);
  let contours = [];
  let current = [];
  let steps = 6;

  path.commands.forEach((cmd) => {
    if (cmd.type === "M") {
      if (current.length) contours.push(current);
      current = [{ x: cmd.x, y: cmd.y }];
    } else if (cmd.type === "L") {
      current.push({ x: cmd.x, y: cmd.y });
    } else if (cmd.type === "C") {
      let last = current[current.length - 1];
      for (let t = 1; t <= steps; t++) {
        let tt = t / steps;
        let xx = bezierPoint(last.x, cmd.x1, cmd.x2, cmd.x, tt);
        let yy = bezierPoint(last.y, cmd.y1, cmd.y2, cmd.y, tt);
        current.push({ x: xx, y: yy });
      }
    } else if (cmd.type === "Q") {
      let last = current[current.length - 1];
      for (let t = 1; t <= steps; t++) {
        let tt = t / steps;
        let mt = 1 - tt;
        let xx = mt * mt * last.x + 2 * mt * tt * cmd.x1 + tt * tt * cmd.x;
        let yy = mt * mt * last.y + 2 * mt * tt * cmd.y1 + tt * tt * cmd.y;
        current.push({ x: xx, y: yy });
      }
    } else if (cmd.type === "Z") {
      if (current.length) contours.push(current);
      current = [];
    }
  });

  if (current.length) contours.push(current);
  return contours;
}

// For a closed contour, precompute per-point outward normals and a
// cumulative-arc-length parameter t (0..1), used to animate a "vibrating
// string" wave that travels around the outline.
function processContour(pts, special) {
  let n = pts.length;
  let nx = new Array(n);
  let ny = new Array(n);

  for (let i = 0; i < n; i++) {
    let prev = pts[(i - 1 + n) % n];
    let next = pts[(i + 1) % n];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    let len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    // perpendicular (outward-ish) normal
    nx[i] = -ty;
    ny[i] = tx;
  }

  let t = new Array(n);
  let dist = 0;
  t[0] = 0;
  for (let i = 1; i < n; i++) {
    dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    t[i] = dist;
  }
  dist += Math.hypot(pts[0].x - pts[n - 1].x, pts[0].y - pts[n - 1].y);
  let total = dist || 1;
  for (let i = 0; i < n; i++) t[i] /= total;

  return { pts, nx, ny, t, special: !!special };
}

// Per-character widths and total width of one line at the given size.
// textFont() and textSize() must already be set to match.
function measureLine(line, size) {
  let spacing = line.spacing !== undefined ? line.spacing : size * 0.01;
  let widths = [];
  let totalWidth = 0;
  for (let ch of line.text) {
    let w = textWidth(ch);
    widths.push(w);
    totalWidth += w + spacing;
  }
  totalWidth -= spacing;
  return { widths, spacing, totalWidth };
}

// Web layout: the largest type size at which the whole block still fits
// on screen, leaving a margin for the wave motion.
function fitPointSize() {
  const ref = 100;
  let widest = 0;
  for (let line of lines) {
    textFont(line.font === "bold" ? fontBold : fontMedium);
    textSize(ref);
    widest = max(widest, measureLine(line, ref).totalWidth);
  }
  let byWidth = (layoutW * 0.86 * ref) / widest;
  let byHeight = (layoutH * 0.8) / (lines.length * 0.95);
  return min(byWidth, byHeight);
}

// Builds `glyphOutlines`: every contour of every glyph in the layout,
// positioned exactly like the poster text, ready to be drawn as
// wave-animated duplicated outlines.
// Uses `layoutW`/`layoutH` (a virtual, landscape-oriented canvas size)
// instead of the real `width`/`height`, so the composition can then be
// rotated 90° and tiled 3-across on the actual (portrait-tile) canvas.
function buildGlyphOutlines() {
  glyphOutlines = [];

  let pointSize = isWeb ? fitPointSize() : layoutW * 0.072;
  let leading = pointSize * 0.95;

  let totalHeight = leading * lines.length;
  let startY = layoutH / 2 - totalHeight / 2 + leading / 2;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    let fontObj = line.font === "bold" ? fontBold : fontMedium;

    textFont(fontObj);
    textSize(pointSize);
    let asc = textAscent();
    let desc = textDescent();
    let baseline = startY + i * leading + (asc - desc) / 2;

    let { widths, spacing, totalWidth } = measureLine(line, pointSize);

    let x = layoutW / 2 - totalWidth / 2;


    let specialMatched = false;

    for (let c = 0; c < line.text.length; c++) {
      let ch = line.text[c];

      let isSpecial = false;
      if (!specialMatched && line.specialChar && ch === line.specialChar) {
        isSpecial = true;
        specialMatched = true;
      }

      if (ch !== " ") {
        let contours = getGlyphContours(fontObj, ch, x, baseline, pointSize);
        for (let k = 0; k < contours.length; k++) {
          if (contours[k].length > 2) {
            glyphOutlines.push(processContour(contours[k], isSpecial));
          }
        }
      }
      x += widths[c] + spacing;
    }
  }
}

let smoothedVol = 0;
let smoothedPitch = 0;

// Triangle wave (zig-zag), period 2*PI, range -1..1
function zigzag(x) {
  let p = x % TWO_PI;
  if (p < 0) p += TWO_PI;
  let t = p / TWO_PI;
  return 4 * Math.abs(t - Math.floor(t + 0.5)) - 1;
}

function draw() {
  updateMic(); // refresh mic readings once per frame

  background("#5b5652");
  noFill();
  stroke("#afff00");

  let rawVol = isMicStarted() ? getMicLevel() : 0;
  // smooth out sudden jumps so the wave motion feels fluid
  smoothedVol = lerp(smoothedVol, rawVol, 0.25);

  let rawPitch = isMicStarted() ? getPitch() : -1;
  if (rawPitch > 0) {
    smoothedPitch = lerp(smoothedPitch, rawPitch, 0.3);
  }

  // Real mic levels for normal talking/background noise are usually in the
  // 0.01 - 0.2 range (not anywhere near 0.5), so map from a much smaller,
  // more sensitive range. Scaled against the screen height (which is
  // layoutW in the rotated poster layout).
  let amp = map(smoothedVol, 0, 0.2, 2, height * 0.05, true);
  let speed = map(smoothedVol, 0, 0.2, 0.03, 0.3, true);

  let copies = 6; // how many duplicated outlines are stacked in place
  let harmonic = 4; // how many wave humps travel around each outline

  // Above this volume the whole poster erupts into the chaotic,
  // self-intersecting "urchin" burst look (every letter, not just one
  // special letter per line). Below it, it's the calm thin multi-outline
  // look. chaosAmount ramps 0..1 as volume climbs, driving how extreme
  // the burst gets.
  const chaosThreshold = 0.045;
  let isChaos = smoothedVol > chaosThreshold;
  let chaosAmount = isChaos
    ? map(smoothedVol, chaosThreshold, 0.28, 0, 1, true)
    : 0;

  // Pitch adds extra jitter/speed on top, but is no longer required to
  // trigger the effect.
  let pitchKick =
    smoothedPitch > 0
      ? map(smoothedPitch, 150, 2500, 0, 1, true)
      : 0;

  strokeWeight(1);

  // Draw the composition once per tile, rotated 90° and centered inside
  // each vertical tile strip, so the poster is repeated tileCount times
  // across the canvas (matching the reference layout). The outer tiles
  // are pulled inward toward the center tile so they sit closer together.
  let tileW = width / tileCount;
  let pullToCenter = 0.35; // 0 = evenly spaced thirds, 1 = all stacked on center

  for (let i = 0; i < tileCount; i++) {
    push();
    let tileCenterX = tileW * i + tileW / 2;
    let x = lerp(tileCenterX, width / 2, pullToCenter);
    translate(x, height / 2);
    if (!isWeb) rotate(-HALF_PI);
    translate(-layoutW / 2, -layoutH / 2);

    for (let g = 0; g < glyphOutlines.length; g++) {
      let contour = glyphOutlines[g];

      let pts = contour.pts;
      let n = pts.length;

      if (!isChaos) {
        // Calm state: gentle stacked wave outlines around the letterforms.
        for (let k = 0; k < copies; k++) {
          let phase = (k / copies) * TWO_PI;

          beginShape();
          for (let j = 0; j < n; j++) {
            let t = contour.t[j];
            let wave =
              sin(t * TWO_PI * harmonic + frameCount * speed + phase) * amp;
            let px = pts[j].x + contour.nx[j] * wave;
            let py = pts[j].y + contour.ny[j] * wave;
            vertex(px, py);
          }
          endShape(CLOSE);
        }
      } else {
        // Chaos state: every letter's outline gets duplicated many times
        // with huge, jittery, jagged (triangle-wave) offsets so the copies
        // self-intersect and spike outward into star-burst clusters, like
        // the eccentric reference frame.
        let burstCopies = Math.round(4 + chaosAmount * 6); // 4..10 copies
        let zigHarmonic =
          8 + Math.round(chaosAmount * 20) + Math.round(pitchKick * 10);
        let burstSpeed = 0.05 + chaosAmount * 0.5 + pitchKick * 0.4;
        let ampFarBase =
          amp * (1 + chaosAmount * 2) + chaosAmount * height * 0.35;

        strokeWeight(1);
        for (let zk = 0; zk < burstCopies; zk++) {
          let zigPhase = (zk / burstCopies) * TWO_PI;
          // Per-copy noise offset so bursts don't look perfectly uniform.
          let noiseSeed = g * 13.7 + zk * 3.1;
          let jitter = (noise(noiseSeed, frameCount * 0.02) - 0.5) * 2;
          let ampFar =
            ampFarBase * (0.5 + zk / burstCopies) + jitter * height * 0.03;

          beginShape();
          for (let j = 0; j < n; j++) {
            let t = contour.t[j];
            let tri = zigzag(
              t * TWO_PI * zigHarmonic + frameCount * burstSpeed + zigPhase
            );
            let wave = tri * ampFar;
            let px = pts[j].x + contour.nx[j] * wave;
            let py = pts[j].y + contour.ny[j] * wave;
            vertex(px, py);
          }
          endShape(CLOSE);
        }
      }
    }

    pop();
  }
}
