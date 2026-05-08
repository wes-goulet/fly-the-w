/**
 * <fly-the-w> — Chicago Cubs "Fly the W" flag custom element
 *
 * Usage:
 *   <fly-the-w></fly-the-w>
 *
 *   // Fly the flag programmatically:
 *   document.querySelector('fly-the-w').fly();
 *
 * Attributes:
 *   speed      — pixels per frame (default: 4)
 *   flag-width — flag width in px (default: 140)
 *   flag-height— flag height in px (default: 100)
 *   autofly    — if present, flies on connect (default: off; boolean attribute)
 */
const COLS = 16;
const ROWS = 10;
const POINTS_PER_ROW = COLS + 1;
const POINT_COUNT = POINTS_PER_ROW * (ROWS + 1);

class FlyTheW extends HTMLElement {
  static get observedAttributes() {
    return ["speed", "flag-width", "flag-height"];
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });

    this._animId = null;
    this._isFlying = false;

    this._fx = 0;
    this._fy = 0;
    this._t = 0;

    this._speedVal = 4;
    this._flagWVal = 140;
    this._flagHVal = 100;

    this._wTex = null;
    this._wTexW = 0;
    this._wTexH = 0;
    // Pattern + reusable matrix used to map the W texture onto each mesh
    // triangle without ctx.clip() / save / restore. This is dramatically
    // faster than clip+drawImage+full-viewport fillRect on Safari and
    // Firefox, whose 2D canvases don't tighten clip bounds the way Skia does.
    this._pattern = null;
    this._patternMatrix = null;
    // Per-column lighting-overlay rgba() strings, recomputed once per frame
    // and shared across the two triangles in each cell.
    this._lightStyles = new Array(COLS);

    this._W = 0;
    this._H = 0;
    this._dpr = 1;
    this._lastResizeW = 0;
    this._lastResizeH = 0;

    // Per-column scratch buffers (depend only on `u` / time).
    this._colPx = new Float32Array(POINTS_PER_ROW);
    this._colWaveX = new Float32Array(POINTS_PER_ROW);
    this._colWaveY = new Float32Array(POINTS_PER_ROW);
    this._colSlope = new Float32Array(COLS); // one per cell, sampled at center
    this._colLight = new Float32Array(COLS);

    // Flat mesh point grid: (COLS+1) x (ROWS+1) x/y values.
    this._meshX = new Float32Array(POINT_COUNT);
    this._meshY = new Float32Array(POINT_COUNT);

    this._loopBound = () => this._loop();
  }

  connectedCallback() {
    this.shadowRoot.innerHTML = `
        <style>
          :host {
            display: block;
            position: fixed;
            inset: 0;
            width: 100vw;
            height: 100vh;
            z-index: 99999;
            pointer-events: none;
            background: transparent;
          }
          canvas {
            display: block;
            width: 100%;
            height: 100%;
          }
        </style>
        <canvas></canvas>
      `;

    this._readAttributes();

    this._canvas = this.shadowRoot.querySelector("canvas");
    this._ctx = this._canvas.getContext("2d");
    this._resize();
    this._buildWTexture();

    this._ro = new ResizeObserver(() => {
      if (this._resize()) {
        this._buildWTexture();
      }
    });
    this._ro.observe(this);

    if (this.hasAttribute("autofly")) {
      this.fly();
    }
  }

  disconnectedCallback() {
    this._ro?.disconnect();
    this._ro = null;
    cancelAnimationFrame(this._animId);
    this._animId = null;
    this._isFlying = false;
  }

  attributeChangedCallback(name, _oldVal, newVal) {
    switch (name) {
      case "speed":
        this._speedVal = parseFloat(newVal) || 4;
        break;
      case "flag-width":
        this._flagWVal = parseFloat(newVal) || 140;
        if (this._ctx) this._buildWTexture();
        break;
      case "flag-height":
        this._flagHVal = parseFloat(newVal) || 100;
        if (this._ctx) this._buildWTexture();
        break;
    }
  }

  // --- Public API ---

  fly() {
    // Only one fly at a time: subsequent calls while flying are no-ops.
    if (this._isFlying) return;
    this._isFlying = true;
    cancelAnimationFrame(this._animId);
    this._reset();
    this._loop();
  }

  // --- Private ---

  _readAttributes() {
    const s = parseFloat(this.getAttribute("speed"));
    if (!Number.isNaN(s) && s) this._speedVal = s;
    const fw = parseFloat(this.getAttribute("flag-width"));
    if (!Number.isNaN(fw) && fw) this._flagWVal = fw;
    const fh = parseFloat(this.getAttribute("flag-height"));
    if (!Number.isNaN(fh) && fh) this._flagHVal = fh;
  }

  _resize() {
    const dpr = devicePixelRatio || 1;
    const w = this.offsetWidth || 400;
    const h = this.offsetHeight || 340;
    if (
      w === this._lastResizeW &&
      h === this._lastResizeH &&
      dpr === this._dpr
    ) {
      return false;
    }
    this._lastResizeW = w;
    this._lastResizeH = h;
    this._dpr = dpr;
    this._canvas.width = Math.round(w * dpr);
    this._canvas.height = Math.round(h * dpr);
    this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._W = w;
    this._H = h;
    return true;
  }

  _reset() {
    this._fx = -this._flagWVal - 40;
    this._fy = this._H * 0.22;
    this._t = 0;
  }

  _buildWTexture() {
    const fw = this._flagWVal;
    const fh = this._flagHVal;
    const texW = fw * 2;
    const texH = fh * 2;
    if (this._wTex && this._wTexW === texW && this._wTexH === texH) {
      return;
    }

    const tex = this._wTex || document.createElement("canvas");
    tex.width = texW;
    tex.height = texH;
    const tc = tex.getContext("2d");

    tc.fillStyle = "#f8f8f8";
    tc.fillRect(0, 0, texW, texH);

    const fs = Math.round(fh * 1.35);
    tc.font = `900 ${fs}px "Arial Black", Arial, sans-serif`;
    tc.textAlign = "center";
    tc.textBaseline = "middle";
    tc.fillStyle = "#003087";
    tc.fillText("W", texW / 2, texH / 2 + fs * 0.04);

    this._wTex = tex;
    this._wTexW = texW;
    this._wTexH = texH;

    // (Re)build the CanvasPattern whenever the texture dimensions change.
    // The pattern's transform is updated per-triangle in _drawFlagMesh.
    this._pattern = this._ctx.createPattern(tex, "no-repeat");
    if (!this._patternMatrix) {
      this._patternMatrix = new DOMMatrix();
    }
  }

  _computeMesh() {
    const flagW = this._flagWVal;
    const flagH = this._flagHVal;
    const fx = this._fx;
    const fy = this._fy;
    const t = this._t;
    const tA = t * 0.095;
    const tB = t * 0.058;

    const colPx = this._colPx;
    const colWaveX = this._colWaveX;
    const colWaveY = this._colWaveY;
    const colSlope = this._colSlope;
    const colLight = this._colLight;

    // Per-column values (waves depend only on u and time, not row).
    for (let col = 0; col <= COLS; col++) {
      const u = col / COLS;
      const uPi = u * Math.PI * 2.5;
      const angA = uPi - tA;
      colPx[col] = fx + u * flagW;
      colWaveY[col] =
        Math.sin(angA) * (u * 15.5) +
        Math.sin(u * Math.PI * 1.4 - tB + 1.1) * (u * 6);
      colWaveX[col] = Math.cos(angA) * (u * 2.9);

      // Cell-center slope/lighting (one per cell column, not per quad point).
      if (col < COLS) {
        const uc = (col + 0.5) / COLS;
        const slope = Math.cos(uc * Math.PI * 2.5 - tA);
        colSlope[col] = slope;
        colLight[col] = 0.84 + slope * 0.14;
      }
    }

    // Build full mesh grid into flat typed arrays.
    const mx = this._meshX;
    const my = this._meshY;
    const invRows = 1 / ROWS;
    for (let row = 0; row <= ROWS; row++) {
      const v = row * invRows;
      const xLean = 1 - v * 0.3;
      const yOffset = fy + v * flagH;
      const rowBase = row * POINTS_PER_ROW;
      for (let col = 0; col <= COLS; col++) {
        const idx = rowBase + col;
        mx[idx] = colPx[col] + colWaveX[col] * xLean;
        my[idx] = yOffset + colWaveY[col];
      }
    }
  }

  _drawFlagMesh() {
    const pattern = this._pattern;
    if (!pattern) return;

    const ctx = this._ctx;
    const mx = this._meshX;
    const my = this._meshY;
    const colLight = this._colLight;
    const m = this._patternMatrix;
    const lightStyles = this._lightStyles;

    const sw = this._wTexW / COLS;
    const sh = this._wTexH / ROWS;
    const invSw = 1 / sw;
    const invSh = 1 / sh;

    // Pre-compute one rgba() string per column (32 strings, not 640).
    for (let col = 0; col < COLS; col++) {
      const light = colLight[col];
      lightStyles[col] =
        light > 0.93
          ? `rgba(255,255,255,${(light - 0.93) * 2.35})`
          : `rgba(0,0,0,${(1 - light) * 0.33})`;
    }

    for (let row = 0; row < ROWS; row++) {
      const rowBase = row * POINTS_PER_ROW;
      const nextRowBase = rowBase + POINTS_PER_ROW;
      const sv = row * sh;
      for (let col = 0; col < COLS; col++) {
        const tlIdx = rowBase + col;
        const trIdx = tlIdx + 1;
        const blIdx = nextRowBase + col;
        const brIdx = blIdx + 1;

        const tlx = mx[tlIdx],
          tly = my[tlIdx];
        const trx = mx[trIdx],
          tryy = my[trIdx];
        const blx = mx[blIdx],
          bly = my[blIdx];
        const brx = mx[brIdx],
          bry = my[brIdx];

        const su = col * sw;
        const lightStyle = lightStyles[col];

        // --- Triangle 1: (tl, tr, br) maps to (su,sv), (su+sw,sv), (su+sw,sv+sh)
        // Affine that maps texel (u,v) -> canvas (a*u + b*v + c, d*u + e*v + f).
        {
          const a = (trx - tlx) * invSw;
          const b = (brx - trx) * invSh;
          const d = (tryy - tly) * invSw;
          const e = (bry - tryy) * invSh;
          const c = tlx - a * su - b * sv;
          const f = tly - d * su - e * sv;

          // DOMMatrix property layout: a=m11, b=m12, c=m21, d=m22, e=m41, f=m42.
          // Same parameter remapping as ctx.transform(a, d, b, e, c, f).
          m.a = a;
          m.b = d;
          m.c = b;
          m.d = e;
          m.e = c;
          m.f = f;
          pattern.setTransform(m);

          ctx.beginPath();
          ctx.moveTo(tlx, tly);
          ctx.lineTo(trx, tryy);
          ctx.lineTo(brx, bry);
          ctx.closePath();
          ctx.fillStyle = pattern;
          ctx.fill();
          ctx.fillStyle = lightStyle;
          ctx.fill();
        }

        // --- Triangle 2: (tl, br, bl) maps to (su,sv), (su+sw,sv+sh), (su,sv+sh)
        {
          const a = (brx - blx) * invSw;
          const b = (blx - tlx) * invSh;
          const d = (bry - bly) * invSw;
          const e = (bly - tly) * invSh;
          const c = tlx - a * su - b * sv;
          const f = tly - d * su - e * sv;

          m.a = a;
          m.b = d;
          m.c = b;
          m.d = e;
          m.e = c;
          m.f = f;
          pattern.setTransform(m);

          ctx.beginPath();
          ctx.moveTo(tlx, tly);
          ctx.lineTo(brx, bry);
          ctx.lineTo(blx, bly);
          ctx.closePath();
          ctx.fillStyle = pattern;
          ctx.fill();
          ctx.fillStyle = lightStyle;
          ctx.fill();
        }
      }
    }
  }

  _drawPole() {
    const ctx = this._ctx;
    const fx = this._fx;
    const fy = this._fy;
    const flagH = this._flagHVal;
    // Top of pole tracks the top-left mesh point (col=0, row=0).
    const topY = this._meshY[0];

    ctx.save();
    const grad = ctx.createLinearGradient(fx - 4, 0, fx + 4, 0);
    grad.addColorStop(0, "#aaa");
    grad.addColorStop(0.4, "#eee");
    grad.addColorStop(1, "#999");
    ctx.strokeStyle = grad;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(fx, topY - 12);
    ctx.lineTo(fx, fy + flagH + 28);
    ctx.stroke();

    const rg = ctx.createRadialGradient(fx - 1, topY - 16, 1, fx, topY - 15, 7);
    rg.addColorStop(0, "#fff");
    rg.addColorStop(1, "#aaa");
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(fx, topY - 15, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _loop() {
    const ctx = this._ctx;
    ctx.clearRect(0, 0, this._W, this._H);

    // Compute the mesh once per frame; both the pole (which reads meshY[0])
    // and the flag draw use the same data.
    this._computeMesh();
    this._drawPole();
    this._drawFlagMesh();

    this._fx += this._speedVal;
    this._t += 1;

    if (this._fx < this._W + 20) {
      this._animId = requestAnimationFrame(this._loopBound);
    } else {
      this._animId = null;
      this._isFlying = false;
      this.dispatchEvent(new CustomEvent("flycomplete", { bubbles: true }));
    }
  }
}

customElements.define("fly-the-w", FlyTheW);
