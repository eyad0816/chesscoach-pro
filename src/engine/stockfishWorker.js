function supportsWasmSimd() {
  try {
    return WebAssembly.validate(
      new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0,
        253, 15, 253, 98, 11,
      ])
    );
  } catch {
    return false;
  }
}

/**
 * Stockfish Web Worker wrapper using UCI protocol.
 * Automatically selects WASM SIMD when supported, falling back to asm.js.
 */
export class StockfishAnalyzer {
  constructor(workerUrl = null) {
    this.workerUrl =
      workerUrl ||
      (supportsWasmSimd()
        ? '/stockfish/stockfish-19-lite-single.js'
        : '/stockfish/stockfish-19-asm.js');
    this.worker = null;
    this.isReady = false;
    this.readyPromise = null;
    this.currentSearch = null;
    this.searchCounter = 0;
    this.readyWaiters = [];
    this.bestMoveWaiter = null;
  }

  init() {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker(this.workerUrl);
      } catch (err) {
        reject(new Error(`Failed to start Stockfish worker: ${err.message}`));
        return;
      }

      const timeout = setTimeout(() => {
        if (!this.isReady) {
          reject(new Error('Stockfish initialization timed out'));
        }
      }, 15000);

      this.worker.onmessage = (event) => {
        const line = typeof event.data === 'string' ? event.data.trim() : '';
        if (!line) return;

        if (line === 'uciok') {
          this.send('setoption name MultiPV value 3');
          this.send('isready');
        } else if (line === 'readyok') {
          if (!this.isReady) {
            this.isReady = true;
            clearTimeout(timeout);
            resolve();
          }
          while (this.readyWaiters.length > 0) {
            const waiter = this.readyWaiters.shift();
            waiter();
          }
        } else {
          this._handleEngineLine(line);
        }
      };

      this.worker.onerror = (err) => {
        clearTimeout(timeout);
        reject(err);
      };

      this.send('uci');
    });

    return this.readyPromise;
  }

  send(cmd) {
    if (this.worker) {
      this.worker.postMessage(cmd);
    }
  }

  stop() {
    if (this.currentSearch) {
      this.currentSearch.cancelled = true;
    }
    this.send('stop');
  }

  _syncReady() {
    return new Promise((resolve) => {
      this.readyWaiters.push(resolve);
      this.send('isready');
    });
  }

  /**
   * Analyzes a FEN position and streams MultiPV updates.
   * Returns a Promise resolving to the final analysis result.
   */
  async analyzePosition(fen, { depth = 14, multiPv = 3, onUpdate } = {}) {
    await this.init();

    const searchId = ++this.searchCounter;

    // Cancel any active search and wait for Stockfish to emit its final bestmove + readyok
    if (this.currentSearch && !this.currentSearch.done) {
      const prev = this.currentSearch;
      this.currentSearch = null;
      prev.cancelled = true;
      prev.done = true;
      prev.resolve({
        fen: prev.fen,
        turn: prev.turn,
        depth: prev.maxDepthSeen,
        bestMove: null,
        scoreCp: 0,
        mate: null,
        candidates: [],
        cancelled: true,
      });

      const waitBestMove = new Promise((res) => {
        const timer = setTimeout(res, 1500);
        this.bestMoveWaiter = () => {
          clearTimeout(timer);
          res();
        };
      });
      this.send('stop');
      await waitBestMove;
      await this._syncReady();
    }

    // If another analyzePosition call arrived while we were waiting, abort this one
    if (searchId !== this.searchCounter) {
      return {
        fen,
        turn: fen.split(' ')[1] || 'w',
        depth: 0,
        bestMove: null,
        scoreCp: 0,
        mate: null,
        candidates: [],
        cancelled: true,
      };
    }

    const turn = fen.split(' ')[1] || 'w';

    return new Promise((resolve) => {
      const search = {
        id: searchId,
        fen,
        turn,
        depth,
        multiPv,
        lines: new Map(), // multipv index -> parsed line
        bestMove: null,
        ponder: null,
        maxDepthSeen: 0,
        cancelled: false,
        done: false,
        onUpdate,
        resolve,
      };

      this.currentSearch = search;
      this.send(`setoption name MultiPV value ${multiPv}`);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
    });
  }

  _handleEngineLine(line) {
    if (line.startsWith('bestmove ') && this.bestMoveWaiter) {
      const resolveWaiter = this.bestMoveWaiter;
      this.bestMoveWaiter = null;
      resolveWaiter();
      return;
    }

    const search = this.currentSearch;
    if (!search || search.done) return;

    if (line.startsWith('info ')) {
      const parsed = this._parseInfoLine(line, search.turn);
      if (!parsed || !parsed.pv || parsed.pv.length === 0) return;

      const pvIndex = parsed.multipv || 1;
      search.lines.set(pvIndex, parsed);
      if (parsed.depth > search.maxDepthSeen) {
        search.maxDepthSeen = parsed.depth;
      }

      if (!search.cancelled && search.onUpdate) {
        search.onUpdate(this._buildResult(search));
      }
    } else if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      search.bestMove = parts[1] && parts[1] !== '(none)' ? parts[1] : null;
      search.ponder = parts[3] || null;
      search.done = true;

      const result = this._buildResult(search);
      search.resolve(result);
    }
  }

  _buildResult(search) {
    const candidates = Array.from(search.lines.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, data]) => data);

    const primary = candidates[0] || null;
    return {
      fen: search.fen,
      turn: search.turn,
      depth: search.maxDepthSeen,
      bestMove: search.bestMove || primary?.pv?.[0] || null,
      scoreCp: primary?.scoreCp ?? 0,
      mate: primary?.mate ?? null,
      candidates,
      cancelled: search.cancelled,
    };
  }

  _parseInfoLine(line, turn) {
    // Ignore upperbound/lowerbound aspiration noise if we already have exact
    const tokens = line.split(/\s+/);
    let depth = 0;
    let multipv = 1;
    let scoreCp = null;
    let mate = null;
    let pv = [];
    let isBound = false;

    for (let i = 1; i < tokens.length; i++) {
      const t = tokens[i];
      if (t === 'depth' && tokens[i + 1]) {
        depth = parseInt(tokens[++i], 10);
      } else if (t === 'multipv' && tokens[i + 1]) {
        multipv = parseInt(tokens[++i], 10);
      } else if (t === 'score') {
        const type = tokens[i + 1];
        const val = parseInt(tokens[i + 2], 10);
        if (type === 'cp' && !Number.isNaN(val)) {
          scoreCp = turn === 'b' ? -val : val;
        } else if (type === 'mate' && !Number.isNaN(val)) {
          mate = turn === 'b' ? -val : val;
          scoreCp = mate > 0 ? 10000 - mate * 10 : -10000 - mate * 10;
        }
        i += 2;
      } else if (t === 'upperbound' || t === 'lowerbound') {
        isBound = true;
      } else if (t === 'pv') {
        pv = tokens.slice(i + 1);
        break;
      }
    }

    if (isBound && depth < 4) return null;
    if (scoreCp === null && mate === null) return null;

    return {
      depth,
      multipv,
      scoreCp,
      mate,
      pv,
    };
  }

  terminate() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.isReady = false;
      this.readyPromise = null;
    }
  }
}
