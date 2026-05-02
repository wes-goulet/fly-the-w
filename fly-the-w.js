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
 *   speed      — pixels per frame (default: 2.4)
 *   flag-width — flag width in px (default: 220)
 *   flag-height— flag height in px (default: 145)
 *   autofly    — if present, flies on connect (default: off; boolean attribute)
 */
class FlyTheW extends HTMLElement {
  static get observedAttributes() {
    return ["speed", "flag-width", "flag-height"];
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._animId = null;
    this._fx = 0;
    this._fy = 0;
    this._t = 0;
    this._wTex = null;
  }

  connectedCallback() {
    this.shadowRoot.innerHTML = `
        <style>
          :host {
            display: block;
            width: 100%;
            position: relative;
            overflow: hidden;
          }
          canvas {
            display: block;
            width: 100%;
            height: 100%;
          }
        </style>
        <canvas></canvas>
      `;

    this._canvas = this.shadowRoot.querySelector("canvas");
    this._ctx = this._canvas.getContext("2d");
    this._resize();
    this._ro = new ResizeObserver(() => {
      this._resize();
      this._buildWTexture();
    });
    this._ro.observe(this);
    this._buildWTexture();

    if (this.hasAttribute("autofly")) {
      this.fly();
    }
  }

  disconnectedCallback() {
    this._ro?.disconnect();
    cancelAnimationFrame(this._animId);
  }

  attributeChangedCallback(name) {
    if (name === "flag-width" || name === "flag-height") {
      this._buildWTexture();
    }
  }

  // --- Public API ---

  fly() {
    cancelAnimationFrame(this._animId);
    this._reset();
    this._loop();
  }

  // --- Private ---

  get _speed() {
    return parseFloat(this.getAttribute("speed")) || 2.4;
  }
  get _flagW() {
    return parseFloat(this.getAttribute("flag-width")) || 220;
  }
  get _flagH() {
    return parseFloat(this.getAttribute("flag-height")) || 145;
  }
  get _cols() {
    return 32;
  }
  get _rows() {
    return 20;
  }

  _resize() {
    const dpr = devicePixelRatio || 1;
    const w = this.offsetWidth || 400;
    const h = this.offsetHeight || 340;
    this._canvas.width = w * dpr;
    this._canvas.height = h * dpr;
    this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._W = w;
    this._H = h;
  }

  _reset() {
    this._fx = -this._flagW - 40;
    this._fy = this._H * 0.22;
    this._t = 0;
  }

  _buildWTexture() {
    const fw = this._flagW;
    const fh = this._flagH;
    const tex = document.createElement("canvas");
    tex.width = fw * 2;
    tex.height = fh * 2;
    const tc = tex.getContext("2d");

    tc.fillStyle = "#f8f8f8";
    tc.fillRect(0, 0, tex.width, tex.height);

    const fs = Math.round(fh * 1.35);
    tc.font = `900 ${fs}px "Arial Black", Arial, sans-serif`;
    tc.textAlign = "center";
    tc.textBaseline = "middle";
    tc.fillStyle = "#003087";
    tc.fillText("W", tex.width / 2, tex.height / 2 + fs * 0.04);

    this._wTex = tex;
  }

  _meshPoint(col, row) {
    const u = col / this._cols;
    const v = row / this._rows;
    const px = this._fx + u * this._flagW;
    const waveY =
      Math.sin(u * Math.PI * 3 - this._t * 0.13) * (u * 22) +
      Math.sin(u * Math.PI * 1.6 - this._t * 0.08 + 1.1) * (u * 9);
    const waveX = Math.cos(u * Math.PI * 3 - this._t * 0.13) * (u * 4);
    return {
      x: px + waveX * (1 - v * 0.3),
      y: this._fy + v * this._flagH + waveY,
    };
  }

  _drawFlagMesh() {
    const tex = this._wTex;
    if (!tex) return;
    const { _cols: COLS, _rows: ROWS } = this;

    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const tl = this._meshPoint(col, row);
        const tr = this._meshPoint(col + 1, row);
        const bl = this._meshPoint(col, row + 1);
        const br = this._meshPoint(col + 1, row + 1);

        const su = (col / COLS) * tex.width;
        const sv = (row / ROWS) * tex.height;
        const sw = tex.width / COLS;
        const sh = tex.height / ROWS;

        const u = (col + 0.5) / COLS;
        const slope = Math.cos(u * Math.PI * 3 - this._t * 0.13);
        const light = 0.82 + slope * 0.18;

        this._drawTexturedQuad(tl, tr, bl, br, su, sv, sw, sh, light);
      }
    }
  }

  _drawTexturedQuad(tl, tr, bl, br, su, sv, sw, sh, light) {
    this._drawTexturedTriangle(
      tl,
      tr,
      br,
      su,
      sv,
      su + sw,
      sv,
      su + sw,
      sv + sh,
      light,
    );
    this._drawTexturedTriangle(
      tl,
      br,
      bl,
      su,
      sv,
      su + sw,
      sv + sh,
      su,
      sv + sh,
      light,
    );
  }

  _drawTexturedTriangle(p0, p1, p2, u0, v0, u1, v1, u2, v2, light) {
    const ctx = this._ctx;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.closePath();
    ctx.clip();

    const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    if (Math.abs(det) < 0.0001) {
      ctx.restore();
      return;
    }

    const a = ((p1.x - p0.x) * (v2 - v0) - (p2.x - p0.x) * (v1 - v0)) / det;
    const b = ((p2.x - p0.x) * (u1 - u0) - (p1.x - p0.x) * (u2 - u0)) / det;
    const c = p0.x - a * u0 - b * v0;
    const d = ((p1.y - p0.y) * (v2 - v0) - (p2.y - p0.y) * (v1 - v0)) / det;
    const e = ((p2.y - p0.y) * (u1 - u0) - (p1.y - p0.y) * (u2 - u0)) / det;
    const f = p0.y - d * u0 - e * v0;

    ctx.transform(a, d, b, e, c, f);
    ctx.drawImage(this._wTex, 0, 0);
    ctx.restore();

    // Lighting overlay
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.closePath();
    const alpha = (1 - light) * 0.38;
    ctx.fillStyle =
      light > 0.92
        ? `rgba(255,255,255,${(light - 0.92) * 2.5})`
        : `rgba(0,0,0,${alpha})`;
    ctx.fill();
    ctx.restore();
  }

  _drawPole() {
    const ctx = this._ctx;
    const top = this._meshPoint(0, 0);
    ctx.save();
    const grad = ctx.createLinearGradient(this._fx - 4, 0, this._fx + 4, 0);
    grad.addColorStop(0, "#aaa");
    grad.addColorStop(0.4, "#eee");
    grad.addColorStop(1, "#999");
    ctx.strokeStyle = grad;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(this._fx, top.y - 12);
    ctx.lineTo(this._fx, this._fy + this._flagH + 28);
    ctx.stroke();
    // ball finial
    const rg = ctx.createRadialGradient(
      this._fx - 1,
      top.y - 16,
      1,
      this._fx,
      top.y - 15,
      7,
    );
    rg.addColorStop(0, "#fff");
    rg.addColorStop(1, "#aaa");
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(this._fx, top.y - 15, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawSky() {
    const ctx = this._ctx;
    const { _W: W, _H: H } = this;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
    skyGrad.addColorStop(0, "#5ba3d9");
    skyGrad.addColorStop(1, "#c8e8f8");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "rgba(255,255,255,0.82)";
    this._drawCloud(70, 55, 65);
    this._drawCloud(W * 0.45, 38, 85);
    this._drawCloud(W * 0.78, 65, 58);

    const gGrad = ctx.createLinearGradient(0, H - 38, 0, H);
    gGrad.addColorStop(0, "#5B8F2B");
    gGrad.addColorStop(1, "#4a7a22");
    ctx.fillStyle = gGrad;
    ctx.fillRect(0, H - 38, W, 38);
  }

  _drawCloud(cx, cy, sz) {
    const ctx = this._ctx;
    ctx.beginPath();
    ctx.arc(cx, cy, sz * 0.45, 0, Math.PI * 2);
    ctx.arc(cx + sz * 0.32, cy - sz * 0.12, sz * 0.38, 0, Math.PI * 2);
    ctx.arc(cx - sz * 0.32, cy + sz * 0.06, sz * 0.32, 0, Math.PI * 2);
    ctx.arc(cx + sz * 0.62, cy + sz * 0.1, sz * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  _loop() {
    const ctx = this._ctx;
    ctx.clearRect(0, 0, this._W, this._H);
    this._drawSky();
    this._drawPole();
    this._drawFlagMesh();

    this._fx += this._speed;
    this._t += 1;

    if (this._fx < this._W + 20) {
      this._animId = requestAnimationFrame(() => this._loop());
    } else {
      // Dispatch event when done
      this.dispatchEvent(new CustomEvent("flycomplete", { bubbles: true }));
    }
  }
}

customElements.define("fly-the-w", FlyTheW);
