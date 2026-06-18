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
 *   speed      — pixels per 60fps frame (default: 4)
 *   flag-width — flag width in px (default: 140)
 *   flag-height— flag height in px (default: 100)
 *   autofly    — if present, flies on connect (default: off; boolean attribute)
 */
const COLS = 24;
const FRAME_MS = 1000 / 60;
const MAX_DPR = 2;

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
    this._lastFrameAt = null;

    this._speedVal = 4;
    this._flagWVal = 140;
    this._flagHVal = 100;

    this._wTex = null;
    this._wTexW = 0;
    this._wTexH = 0;

    this._W = 0;
    this._H = 0;
    this._dpr = 1;
    this._lastResizeW = 0;
    this._lastResizeH = 0;

    // Per-column scratch buffers (depend only on `u` / time).
    this._colPx = new Float32Array(COLS + 1);
    this._colWaveX = new Float32Array(COLS + 1);
    this._colWaveY = new Float32Array(COLS + 1);
    this._colLight = new Float32Array(COLS);

    this._loopBound = (now) => this._loop(now);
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
    this._loop(performance.now());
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
    const dpr = Math.min(Math.max(devicePixelRatio || 1, 1), MAX_DPR);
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
    this._ctx.imageSmoothingEnabled = true;
    this._W = w;
    this._H = h;
    return true;
  }

  _reset() {
    this._fx = -this._flagWVal - 40;
    this._fy = this._H * 0.22;
    this._t = 0;
    this._lastFrameAt = null;
  }

  _buildWTexture() {
    const fw = this._flagWVal;
    const fh = this._flagHVal;
    const texW = Math.round(fw * 2);
    const texH = Math.round(fh * 2);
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
  }

  _computeColumns() {
    const flagW = this._flagWVal;
    const fx = this._fx;
    const t = this._t;
    const tA = t * 0.095;
    const tB = t * 0.058;

    const colPx = this._colPx;
    const colWaveX = this._colWaveX;
    const colWaveY = this._colWaveY;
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
        colLight[col] = 0.84 + slope * 0.14;
      }
    }
  }

  _drawFlagStrips() {
    const tex = this._wTex;
    if (!tex) return;

    const ctx = this._ctx;
    const flagH = this._flagHVal;
    const fy = this._fy;
    const colPx = this._colPx;
    const colWaveX = this._colWaveX;
    const colWaveY = this._colWaveY;
    const colLight = this._colLight;

    const sw = this._wTexW / COLS;
    const invSw = 1 / sw;
    const invTexH = 1 / this._wTexH;
    const overlap = 0.75;

    for (let col = 0; col < COLS; col++) {
      const sx = col * sw;
      const tlx = colPx[col] + colWaveX[col];
      const tly = fy + colWaveY[col];
      const trx = colPx[col + 1] + colWaveX[col + 1];
      const tryy = fy + colWaveY[col + 1];
      const blx = colPx[col] + colWaveX[col] * 0.7;
      const bly = fy + flagH + colWaveY[col];

      // One affine transform per strip keeps the waving look without the
      // hundreds of CanvasPattern transforms that Safari struggles with.
      const a = (trx - tlx) * invSw;
      const b = (blx - tlx) * invTexH;
      const d = (tryy - tly) * invSw;
      const e = (bly - tly) * invTexH;
      const c = tlx - a * sx;
      const f = tly - d * sx;
      const sourceX = Math.max(0, sx - overlap);
      const sourceW = Math.min(this._wTexW - sourceX, sw + overlap * 2);
      const light = colLight[col];

      ctx.save();
      ctx.transform(a, d, b, e, c, f);
      ctx.drawImage(
        tex,
        sourceX,
        0,
        sourceW,
        this._wTexH,
        sourceX,
        0,
        sourceW,
        this._wTexH,
      );

      if (light > 0.93) {
        ctx.globalAlpha = (light - 0.93) * 2.35;
        ctx.fillStyle = "#fff";
      } else {
        ctx.globalAlpha = (1 - light) * 0.33;
        ctx.fillStyle = "#000";
      }
      ctx.fillRect(sourceX, 0, sourceW, this._wTexH);
      ctx.restore();
    }
  }

  _loop(now) {
    const frameScale =
      this._lastFrameAt === null
        ? 1
        : Math.min((now - this._lastFrameAt) / FRAME_MS, 2.5);
    this._lastFrameAt = now;

    const ctx = this._ctx;
    ctx.clearRect(0, 0, this._W, this._H);

    this._computeColumns();
    this._drawFlagStrips();

    this._fx += this._speedVal * frameScale;
    this._t += frameScale;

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
