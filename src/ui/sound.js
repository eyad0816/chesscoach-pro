/**
 * Lightweight Web Audio API chess sound effects (zero external assets).
 */
class SoundManager {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _getCtx() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone(freq, duration, type = 'sine', gainVal = 0.12) {
    if (!this.enabled) return;
    const ctx = this._getCtx();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(gainVal, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  }

  playMove() {
    this._tone(320, 0.06, 'triangle', 0.14);
  }

  playCapture() {
    this._tone(210, 0.08, 'sawtooth', 0.14);
    setTimeout(() => this._tone(150, 0.07, 'triangle', 0.1), 25);
  }

  playCheck() {
    this._tone(540, 0.11, 'sine', 0.15);
    setTimeout(() => this._tone(720, 0.12, 'sine', 0.12), 55);
  }

  playGameOver() {
    this._tone(440, 0.12, 'triangle', 0.14);
    setTimeout(() => this._tone(554, 0.12, 'triangle', 0.14), 100);
    setTimeout(() => this._tone(659, 0.22, 'triangle', 0.16), 200);
  }
}

export const soundManager = new SoundManager();
