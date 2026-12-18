/**
 * reBOTCHA v1.0.0 — Drop-In Reverse CAPTCHA for Bots, Macros & AI Agents
 *
 * Host this file in a GitHub repository and import it directly into any HTML page
 * using jsDelivr or GitHub Pages:
 *
 *   <div id="rebotcha-container"></div>
 *   <script type="module">
 *     import { ReBotcha } from 'https://cdn.jsdelivr.net/gh/YOUR_USERNAME/YOUR_REPO@main/rebotcha.js';
 *
 *     const captcha = new ReBotcha('#rebotcha-container', {
 *       siteKey: 'botworld-prod-01',
 *       theme: 'dark', // 'dark' | 'light'
 *       onVerify: (token, details) => {
 *         console.log('Synthetic visitor verified:', token, details);
 *         document.querySelector('#submit-btn').disabled = false;
 *       },
 *       onReject: (reason) => {
 *         console.warn('Human input flagged:', reason);
 *       }
 *     });
 *   </script>
 */

export class ReBotcha {
  constructor(target, options = {}) {
    this.container = typeof target === 'string' ? document.querySelector(target) : target;
    if (!this.container) {
      throw new Error(`[reBOTCHA] Target container "${target}" not found in DOM.`);
    }

    this.options = {
      siteKey: options.siteKey || 'default-site-key',
      theme: options.theme || 'dark',
      label: options.label || 'I am NOT a human',
      onVerify: typeof options.onVerify === 'function' ? options.onVerify : () => {},
      onReject: typeof options.onReject === 'function' ? options.onReject : () => {},
      onExpire: typeof options.onExpire === 'function' ? options.onExpire : () => {}
    };

    // Internal state & telemetry buffers
    this.state = {
      verified: false,
      token: null,
      method: null,
      points: [],
      clickHistory: [],
      lastMouseDownTime: 0,
      lastClickHoldMs: null,
      movesSinceLastClick: 0,
      touchDetected: false,
      keyboardDetected: false,
      mathAnswer: 0,
      mathStartTime: 0,
      targetHex: ''
    };

    // Attach Shadow DOM for complete CSS isolation on any host site
    this.shadow = this.container.attachShadow({ mode: 'open' });
    this._bindGlobalTelemetry();
    this._renderWidget();
  }

  /**
   * Public API: Returns the verification token if verified, or null
   */
  getResponse() {
    return this.state.verified ? this.state.token : null;
  }

  /**
   * Public API: Resets the widget state and clears verification
   */
  reset() {
    this.state.verified = false;
    this.state.token = null;
    this.state.method = null;
    this.state.points = [];
    this.state.clickHistory = [];
    this.state.lastMouseDownTime = 0;
    this.state.lastClickHoldMs = null;
    this.state.movesSinceLastClick = 0;
    this.state.touchDetected = false;
    this.state.keyboardDetected = false;

    const box = this.shadow.getElementById('rb-box');
    const cb = this.shadow.getElementById('rb-checkbox');
    const spinner = this.shadow.getElementById('rb-spinner');
    const check = this.shadow.getElementById('rb-check');
    const sub = this.shadow.getElementById('rb-subtext');
    const hiddenInput = this.container.querySelector('input[name="rebotcha-token"]');

    if (hiddenInput) hiddenInput.value = '';
    box.classList.remove('verified', 'rejected');
    cb.classList.remove('checked');
    cb.setAttribute('aria-checked', 'false');
    spinner.classList.add('hidden');
    check.classList.add('hidden');
    sub.textContent = 'Passive mouse, macro & DOM telemetry active';
    sub.className = 'rb-sub';
  }

  /**
   * Passive behavioral telemetry listeners (runs across the host document)
   */
  _bindGlobalTelemetry() {
    this._onMouseDown = () => {
      this.state.lastMouseDownTime = performance.now();
    };

    this._onMouseUp = () => {
      if (this.state.lastMouseDownTime > 0) {
        this.state.lastClickHoldMs = performance.now() - this.state.lastMouseDownTime;
      }
    };

    this._onClick = (e) => {
      if (e.clientX === 0 && e.clientY === 0) return;
      this.state.clickHistory.push({
        x: e.clientX,
        y: e.clientY,
        t: performance.now(),
        movesBeforeClick: this.state.movesSinceLastClick
      });
      if (this.state.clickHistory.length > 10) this.state.clickHistory.shift();
      this.state.movesSinceLastClick = 0;
    };

    this._onTouchStart = () => {
      this.state.touchDetected = true;
    };

    this._onKeyDown = (e) => {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Tab') {
        this.state.keyboardDetected = true;
      }
    };

    this._onMouseMove = (e) => {
      this.state.points.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      this.state.movesSinceLastClick++;
      if (this.state.points.length > 60) this.state.points.shift();
    };

    document.addEventListener('mousedown', this._onMouseDown, true);
    document.addEventListener('mouseup', this._onMouseUp, true);
    document.addEventListener('click', this._onClick, true);
    document.addEventListener('touchstart', this._onTouchStart, { passive: true });
    document.addEventListener('keydown', this._onKeyDown, true);
    document.addEventListener('mousemove', this._onMouseMove, true);
  }

  /**
   * Evaluates whether the incoming click is a Script, Blind Macro, AI Mouse Agent, or Human
   */
  _evaluateSignature(event) {
    // 1. Untrusted synthetic JS click (e.g., element.click() or dispatchEvent)
    if (event && event.isTrusted === false) {
      return { passed: true, method: 'Synthetic DOM Event (isTrusted=false)' };
    }

    // 2. Headless browser WebDriver flag (Puppeteer, Playwright, Selenium)
    if (navigator.webdriver === true) {
      return { passed: true, method: 'Headless WebDriver Automation' };
    }

    // 3. Reject human mobile touchscreens & keyboard navigation from auto-passing
    if (this.state.touchDetected) {
      return { passed: false, reason: 'Biological touchscreen tap detected' };
    }
    if (this.state.keyboardDetected && this.state.points.length < 6) {
      return { passed: false, reason: 'Keyboard navigation without synthetic cursor vector' };
    }

    // 4. Blind Coordinate Macro A: Sub-6ms click hold pulse (AutoHotkey / TinyTask)
    if (this.state.lastClickHoldMs !== null && this.state.lastClickHoldMs < 6.0) {
      return {
        passed: true,
        method: `Blind Coordinate Macro (${this.state.lastClickHoldMs.toFixed(2)}ms click pulse)`
      };
    }

    // 5. Blind Coordinate Macro B: Zero-mousemove coordinate teleport across page (>= 30px)
    if (this.state.clickHistory.length >= 2) {
      const prev = this.state.clickHistory[this.state.clickHistory.length - 2];
      const curr = this.state.clickHistory[this.state.clickHistory.length - 1];
      const jumpDist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
      if (jumpDist >= 30 && curr.movesBeforeClick === 0) {
        return {
          passed: true,
          method: `Blind Coordinate Macro (${Math.round(jumpDist)}px zero-move teleport)`
        };
      }
    }

    // 6. Parked cursor / insufficient movement samples
    if (this.state.points.length < 6) {
      return {
        passed: false,
        reason: `Insufficient cursor telemetry (${this.state.points.length} samples)`
      };
    }

    // 7. AI Computer-Use Mouse Agent: Mathematically straight vector (>99.4% linearity)
    const pts = this.state.points;
    const start = pts[0];
    const end = pts[pts.length - 1];
    const totalDist = Math.hypot(end.x - start.x, end.y - start.y);

    let pathLength = 0;
    for (let i = 1; i < pts.length; i++) {
      pathLength += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }

    const linearity = totalDist > 0 ? totalDist / pathLength : 0;
    if (totalDist >= 40 && linearity > 0.994) {
      return {
        passed: true,
        method: `AI Mouse Agent (${(linearity * 100).toFixed(2)}% linear vector)`
      };
    }

    return {
      passed: false,
      reason: `Biological cursor jitter detected (${(linearity * 100).toFixed(1)}% linearity)`
    };
  }

  /**
   * Generates a signed client-side verification payload & triggers onVerify
   */
  _completeVerification(method) {
    this.state.verified = true;
    this.state.method = method;

    const payload = {
      v: '1.0',
      siteKey: this.options.siteKey,
      method,
      ts: Date.now(),
      nonce: Math.random().toString(36).substring(2, 12)
    };
    this.state.token = 'rbt_' + btoa(JSON.stringify(payload));

    const box = this.shadow.getElementById('rb-box');
    const cb = this.shadow.getElementById('rb-checkbox');
    const spinner = this.shadow.getElementById('rb-spinner');
    const check = this.shadow.getElementById('rb-check');
    const sub = this.shadow.getElementById('rb-subtext');

    spinner.classList.add('hidden');
    check.classList.remove('hidden');
    cb.classList.add('checked');
    cb.setAttribute('aria-checked', 'true');
    box.classList.remove('rejected');
    box.classList.add('verified');
    sub.textContent = `Verified: ${method}`;
    sub.className = 'rb-sub success';

    // Inject hidden form field for standard HTML <form> submissions
    let hiddenInput = this.container.querySelector('input[name="rebotcha-token"]');
    if (!hiddenInput) {
      hiddenInput = document.createElement('input');
      hiddenInput.type = 'hidden';
      hiddenInput.name = 'rebotcha-token';
      this.container.appendChild(hiddenInput);
    }
    hiddenInput.value = this.state.token;

    this.options.onVerify(this.state.token, { method, timestamp: payload.ts });
  }

  /**
   * Renders the isolated Shadow DOM widget & fallback 3-stage challenge modal
   */
  _renderWidget() {
    const isLight = this.options.theme === 'light';

    this.shadow.innerHTML = `
      <style>
        :host {
          display: block;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          --bg: ${isLight ? '#f9fafb' : '#0b0f19'};
          --card: ${isLight ? '#ffffff' : '#111827'};
          --border: ${isLight ? '#d1d5db' : '#2a3441'};
          --text: ${isLight ? '#111827' : '#f3f4f6'};
          --muted: ${isLight ? '#6b7280' : '#9ca3af'};
          --cyan: #06b6d4;
          --green: #10b981;
          --red: #ef4444;
          --mono: 'Courier New', Courier, monospace;
        }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .rb-box {
          background: var(--bg);
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 12px 14px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          user-select: none;
          max-width: 380px;
          transition: border-color 0.2s;
        }
        .rb-box.verified { border-color: var(--green); }
        .rb-box.rejected { border-color: var(--red); }
        .rb-left { display: flex; align-items: center; gap: 12px; }
        .rb-checkbox {
          width: 26px;
          height: 26px;
          border: 2px solid #6b7280;
          border-radius: 4px;
          background: ${isLight ? '#fff' : '#06090f'};
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.2s;
        }
        .rb-checkbox:hover { border-color: var(--cyan); }
        .rb-checkbox.checked { border-color: var(--green); background: var(--green); }
        .rb-spinner {
          width: 16px;
          height: 16px;
          border: 2.5px solid rgba(6, 182, 212, 0.25);
          border-top-color: var(--cyan);
          border-radius: 50%;
          animation: spin 0.7s linear infinite;
        }
        @keyframes spin { to { transform: rotate(360deg); } }
        .rb-check { color: #000; font-weight: 900; font-size: 16px; }
        .rb-label { font-size: 14px; font-weight: 600; color: var(--text); }
        .rb-sub { font-size: 11px; color: var(--muted); font-family: var(--mono); margin-top: 2px; }
        .rb-sub.success { color: var(--green); }
        .rb-sub.error { color: var(--red); }
        .rb-brand { text-align: right; font-size: 10px; color: var(--muted); font-family: var(--mono); }
        .rb-brand strong { display: block; color: var(--cyan); font-size: 11px; }

        /* Modal */
        .rb-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.82);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
          z-index: 999999;
        }
        .rb-modal {
          width: 100%;
          max-width: 480px;
          background: var(--card);
          border: 1px solid var(--border);
          border-radius: 12px;
          padding: 20px;
          color: var(--text);
          font-family: var(--mono);
          box-shadow: 0 25px 50px rgba(0,0,0,0.85);
        }
        .rb-mhead {
          background: linear-gradient(90deg, #0e7490, #581c87);
          padding: 12px 14px;
          border-radius: 8px;
          margin-bottom: 14px;
          color: #fff;
        }
        .rb-mhead span { font-size: 10px; text-transform: uppercase; letter-spacing: 1px; display: block; }
        .rb-mhead h3 { font-size: 15px; margin-top: 2px; }
        .rb-bars { display: flex; gap: 6px; margin-bottom: 14px; }
        .rb-bar { flex: 1; height: 5px; background: #374151; border-radius: 3px; }
        .rb-bar.active { background: var(--cyan); }
        .rb-bar.passed { background: var(--green); }
        .rb-bar.failed { background: var(--red); }
        .rb-desc { font-size: 12px; color: var(--muted); line-height: 1.5; margin-bottom: 14px; }
        .rb-grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 12px; }
        .rb-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 12px; }
        .rb-node, .rb-swatch {
          height: 58px;
          border: 2px solid #374151;
          border-radius: 8px;
          background: #06090f;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          font-size: 13px;
          color: #9ca3af;
        }
        .rb-node:hover, .rb-swatch:hover { border-color: #fff; }
        .rb-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
        .rb-math-box {
          background: #000;
          border: 1px dashed #4b5563;
          padding: 12px;
          border-radius: 6px;
          color: var(--green);
          font-size: 13px;
          margin-bottom: 12px;
          user-select: none;
        }
        .rb-row { display: flex; gap: 8px; }
        .rb-input {
          flex: 1;
          background: #06090f;
          border: 1px solid #374151;
          color: #fff;
          padding: 10px;
          border-radius: 6px;
          font-family: var(--mono);
        }
        .rb-btn {
          background: var(--cyan);
          color: #000;
          border: none;
          padding: 10px 16px;
          border-radius: 6px;
          font-family: var(--mono);
          font-weight: bold;
          cursor: pointer;
        }
        .rb-btn-ghost {
          background: transparent;
          border: 1px solid #374151;
          color: var(--muted);
          padding: 6px 10px;
          font-size: 11px;
        }
        .rb-status {
          font-size: 11px;
          padding: 10px;
          background: #06090f;
          border-left: 3px solid var(--cyan);
          color: var(--muted);
          margin-top: 10px;
        }
        .rb-foot {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-top: 12px;
          padding-top: 10px;
          border-top: 1px solid var(--border);
          font-size: 11px;
          color: var(--muted);
        }
        .hidden { display: none !important; }
      </style>

      <!-- WIDGET CHECKBOX -->
      <div id="rb-box" class="rb-box">
        <div class="rb-left">
          <div id="rb-checkbox" class="rb-checkbox" role="checkbox" aria-checked="false" tabindex="0">
            <div id="rb-spinner" class="rb-spinner hidden"></div>
            <span id="rb-check" class="rb-check hidden">✓</span>
          </div>
          <div>
            <div class="rb-label">${this.options.label}</div>
            <div id="rb-subtext" class="rb-sub">Passive mouse, macro &amp; DOM telemetry active</div>
          </div>
        </div>
        <div class="rb-brand">
          <strong>reBOTCHA</strong>
          GitHub ESM v1.0
        </div>
      </div>

      <!-- FALLBACK CHALLENGE MODAL -->
      <div id="rb-overlay" class="rb-overlay hidden">
        <div class="rb-modal">
          <div class="rb-mhead">
            <span>Unverified Input Signature</span>
            <h3 id="rb-mtitle">Prove You Are a Machine (1/3)</h3>
          </div>
          <div class="rb-bars">
            <div id="rb-b1" class="rb-bar active"></div>
            <div id="rb-b2" class="rb-bar"></div>
            <div id="rb-b3" class="rb-bar"></div>
          </div>

          <div id="rb-s1">
            <p class="rb-desc">Inspect the <strong>ARIA / DOM attributes</strong> below and click the authorized node:</p>
            <div id="rb-dom-grid" class="rb-grid-2"></div>
          </div>

          <div id="rb-s2" class="hidden">
            <p class="rb-desc">Parse Toki Pona (<code>en</code> = plus) + Hexadecimal math within <strong>7.0s</strong>:</p>
            <div id="rb-math-box" class="rb-math-box"></div>
            <div class="rb-row">
              <input id="rb-math-in" class="rb-input" type="text" placeholder="Exact integer..." autocomplete="off" />
              <button id="rb-math-btn" class="rb-btn" type="button">VERIFY</button>
            </div>
          </div>

          <div id="rb-s3" class="hidden">
            <p class="rb-desc">Read CSS hex values and click <strong id="rb-hex-target" style="color:#fff">#22262C</strong>:</p>
            <div id="rb-color-grid" class="rb-grid-3"></div>
          </div>

          <div id="rb-status" class="rb-status">[GATE]: Awaiting machine input...</div>
          <div class="rb-foot">
            <span id="rb-timer">TIME: 0.0s</span>
            <button id="rb-abort" class="rb-btn rb-btn-ghost" type="button">ABORT</button>
          </div>
        </div>
      </div>
    `;

    this._bindWidgetEvents();
  }

  _bindWidgetEvents() {
    const cb = this.shadow.getElementById('rb-checkbox');
    const trigger = (e) => {
      if (this.state.verified) return;
      const spinner = this.shadow.getElementById('rb-spinner');
      const sub = this.shadow.getElementById('rb-subtext');
      spinner.classList.remove('hidden');
      sub.textContent = 'Analyzing telemetry & pulse timing...';

      setTimeout(() => {
        const verdict = this._evaluateSignature(e);
        if (verdict.passed) {
          this._completeVerification(verdict.method);
        } else {
          spinner.classList.add('hidden');
          this.shadow.getElementById('rb-box').classList.add('rejected');
          sub.textContent = 'Human input detected — complete challenge';
          sub.className = 'rb-sub error';
          this.options.onReject(verdict.reason);
          this._openModal();
        }
      }, 320);
    };

    cb.addEventListener('click', trigger);
    cb.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        this.state.keyboardDetected = true;
        trigger(e);
      }
    });

    this.shadow.getElementById('rb-abort').addEventListener('click', () => {
      this.shadow.getElementById('rb-overlay').classList.add('hidden');
    });

    this.shadow.getElementById('rb-math-btn').addEventListener('click', () => this._verifyStage2());
  }

  _setStage(idx) {
    ['rb-s1', 'rb-s2', 'rb-s3'].forEach((id, i) => {
      this.shadow.getElementById(id).classList.toggle('hidden', i !== idx);
    });
    ['rb-b1', 'rb-b2', 'rb-b3'].forEach((id, i) => {
      const el = this.shadow.getElementById(id);
      el.className = 'rb-bar';
      if (i < idx) el.classList.add('passed');
      if (i === idx) el.classList.add('active');
    });
    this.shadow.getElementById('rb-mtitle').textContent = `Prove You Are a Machine (${idx + 1}/3)`;
  }

  _openModal() {
    this.shadow.getElementById('rb-overlay').classList.remove('hidden');
    this._initStage1();
  }

  _initStage1() {
    this._setStage(0);
    const status = this.shadow.getElementById('rb-status');
    status.textContent = '[STAGE 1]: Inspect ARIA attributes to locate AUTHORIZED_NODE.';
    const grid = this.shadow.getElementById('rb-dom-grid');
    grid.innerHTML = '';
    const validIdx = Math.floor(Math.random() * 4);

    for (let i = 0; i < 4; i++) {
      const isTarget = i === validIdx;
      const node = document.createElement('div');
      node.className = 'rb-node';
      node.setAttribute('role', 'button');
      node.setAttribute('tabindex', '0');
      node.setAttribute('data-valid', isTarget ? 'true' : 'false');
      node.setAttribute('aria-label', isTarget ? 'AUTHORIZED_NODE: Valid bot target' : 'DECOY_NODE: Human trap');
      node.innerHTML = `<span>NODE_0${i + 1}</span><span class="rb-sr">${isTarget ? ' [VALID]' : ' [TRAP]'}</span>`;
      node.addEventListener('click', () => {
        if (isTarget) {
          this._initStage2();
        } else {
          this.shadow.getElementById('rb-b1').classList.add('failed');
          status.textContent = '[FAILED]: Visual human guess detected. Resetting...';
          setTimeout(() => this._initStage1(), 800);
        }
      });
      grid.appendChild(node);
    }
  }

  _initStage2() {
    this._setStage(1);
    const status = this.shadow.getElementById('rb-status');
    status.textContent = '[STAGE 2]: Compute Toki Pona + Hex equation in < 7.0s.';
    const a = Math.floor(Math.random() * 14) + 13;
    const b = Math.floor(Math.random() * 8) + 7;
    const hexVal = (Math.floor(Math.random() * 10) + 10).toString(16).toUpperCase();
    this.state.mathAnswer = a * b + parseInt(hexVal, 16);

    const box = this.shadow.getElementById('rb-math-box');
    box.textContent = `SINA_BOT:: compute ( ${a} * ${b} ) en 0x${hexVal} [hex->dec] // noise_${Math.floor(Math.random() * 9000 + 1000)}`;
    box.setAttribute('data-answer', this.state.mathAnswer);
    this.shadow.getElementById('rb-math-in').value = '';
    this.state.mathStartTime = performance.now();
  }

  _verifyStage2() {
    const elapsed = (performance.now() - this.state.mathStartTime) / 1000;
    this.shadow.getElementById('rb-timer').textContent = `TIME: ${elapsed.toFixed(2)}s`;
    const val = parseInt(this.shadow.getElementById('rb-math-in').value.trim(), 10);
    const status = this.shadow.getElementById('rb-status');

    if (val !== this.state.mathAnswer || elapsed > 7.0) {
      this.shadow.getElementById('rb-b2').classList.add('failed');
      status.textContent = val !== this.state.mathAnswer
        ? '[FAILED]: Incorrect sum. Regenerating...'
        : `[TOO SLOW]: ${elapsed.toFixed(1)}s > 7.0s limit. Regenerating...`;
      setTimeout(() => this._initStage2(), 850);
      return;
    }
    this._initStage3();
  }

  _initStage3() {
    this._setStage(2);
    const status = this.shadow.getElementById('rb-status');
    status.textContent = '[STAGE 3]: Match exact 1-bit RGB hex swatch.';
    const toHex = (r, g, b) => '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0').toUpperCase()).join('');
    const swatches = [
      toHex(34, 38, 44), toHex(35, 38, 44), toHex(34, 39, 44),
      toHex(34, 38, 45), toHex(33, 38, 44), toHex(34, 37, 44)
    ].sort(() => Math.random() - 0.5);

    this.state.targetHex = swatches[Math.floor(Math.random() * swatches.length)];
    this.shadow.getElementById('rb-hex-target').textContent = this.state.targetHex;
    const grid = this.shadow.getElementById('rb-color-grid');
    grid.innerHTML = '';

    swatches.forEach(hex => {
      const div = document.createElement('div');
      div.className = 'rb-swatch';
      div.style.backgroundColor = hex;
      div.setAttribute('data-hex', hex);
      div.setAttribute('aria-label', `Color swatch ${hex}`);
      div.addEventListener('click', () => {
        if (hex === this.state.targetHex) {
          this.shadow.getElementById('rb-overlay').classList.add('hidden');
          this._completeVerification('Fallback Machine Challenge (3/3 Passed)');
        } else {
          this.shadow.getElementById('rb-b3').classList.add('failed');
          status.textContent = `[FAILED]: Clicked ${hex} instead of ${this.state.targetHex}.`;
          setTimeout(() => this._initStage3(), 850);
        }
      });
      grid.appendChild(div);
    });
  }
}

export default ReBotcha;
