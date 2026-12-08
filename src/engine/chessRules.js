import { Chess } from 'chess.js';

/**
 * Reliable chess rules engine wrapping chess.js with full history navigation,
 * FEN/PGN support, legal move queries, and UCI/SAN validation.
 */
export class ChessRulesEngine {
  constructor() {
    this.chess = new Chess();
    // Timeline stores { fen, move: verboseMove | null, san: string | null, uci: string | null }
    this.timeline = [{ fen: this.chess.fen(), move: null, san: null, uci: null }];
    this.currentIndex = 0;
  }

  reset() {
    this.chess.reset();
    this.timeline = [{ fen: this.chess.fen(), move: null, san: null, uci: null }];
    this.currentIndex = 0;
    return this.getFen();
  }

  loadFen(fen) {
    const trimmed = (fen || '').trim();
    const temp = new Chess();
    temp.load(trimmed); // throws if invalid
    this.chess = temp;
    this.timeline = [{ fen: this.chess.fen(), move: null, san: null, uci: null }];
    this.currentIndex = 0;
    return this.getFen();
  }

  loadPgn(pgn) {
    const trimmed = (pgn || '').trim();
    const temp = new Chess();
    temp.loadPgn(trimmed); // throws if invalid
    const history = temp.history({ verbose: true });

    // Rebuild timeline from starting position (or FEN header if present)
    const startFen = temp.header()?.FEN;
    const replay = startFen ? new Chess(startFen) : new Chess();
    const newTimeline = [{ fen: replay.fen(), move: null, san: null, uci: null }];

    for (const mv of history) {
      const played = replay.move({
        from: mv.from,
        to: mv.to,
        promotion: mv.promotion,
      });
      if (!played) break;
      newTimeline.push({
        fen: replay.fen(),
        move: played,
        san: played.san,
        uci: `${played.from}${played.to}${played.promotion || ''}`,
      });
    }

    this.chess = replay;
    this.timeline = newTimeline;
    this.currentIndex = newTimeline.length - 1;
    return this.getFen();
  }

  getFen() {
    return this.chess.fen();
  }

  getPgn() {
    return this.chess.pgn();
  }

  getTurn() {
    return this.chess.turn(); // 'w' | 'b'
  }

  getBoard() {
    return this.chess.board();
  }

  getPiece(square) {
    return this.chess.get(square);
  }

  getLegalMoves(square = undefined) {
    return this.chess.moves({ square, verbose: true });
  }

  isPromotionMove(from, to) {
    const moves = this.chess.moves({ square: from, verbose: true });
    return moves.some((m) => m.to === to && Boolean(m.promotion));
  }

  makeMove({ from, to, promotion }) {
    const moveObj = { from, to };
    if (promotion) {
      moveObj.promotion = promotion;
    } else if (this.isPromotionMove(from, to)) {
      moveObj.promotion = 'q';
    }

    const played = this.chess.move(moveObj);
    if (!played) return null;

    // Truncate future branch if user moved from an earlier ply
    if (this.currentIndex < this.timeline.length - 1) {
      this.timeline = this.timeline.slice(0, this.currentIndex + 1);
    }

    const entry = {
      fen: this.chess.fen(),
      move: played,
      san: played.san,
      uci: `${played.from}${played.to}${played.promotion || ''}`,
    };
    this.timeline.push(entry);
    this.currentIndex = this.timeline.length - 1;
    return entry;
  }

  canUndo() {
    return this.currentIndex > 0;
  }

  canRedo() {
    return this.currentIndex < this.timeline.length - 1;
  }

  undo() {
    if (!this.canUndo()) return false;
    return this.goToPly(this.currentIndex - 1);
  }

  redo() {
    if (!this.canRedo()) return false;
    return this.goToPly(this.currentIndex + 1);
  }

  goToPly(index) {
    if (index < 0 || index >= this.timeline.length) return false;
    this.currentIndex = index;
    this.chess = new Chess(this.timeline[index].fen);
    return true;
  }

  getTimeline() {
    return this.timeline;
  }

  getCurrentIndex() {
    return this.currentIndex;
  }

  getCurrentEntry() {
    return this.timeline[this.currentIndex];
  }

  getPreviousEntry() {
    return this.currentIndex > 0 ? this.timeline[this.currentIndex - 1] : null;
  }

  getLastMove() {
    return this.timeline[this.currentIndex]?.move || null;
  }

  getKingSquare(color) {
    const board = this.chess.board();
    const files = 'abcdefgh';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (piece && piece.type === 'k' && piece.color === color) {
          return `${files[c]}${8 - r}`;
        }
      }
    }
    return null;
  }

  getGameStatus() {
    const turnName = this.chess.turn() === 'w' ? 'White' : 'Black';
    if (this.chess.isCheckmate()) {
      const winner = this.chess.turn() === 'w' ? 'Black' : 'White';
      return {
        isOver: true,
        type: 'checkmate',
        winner,
        inCheck: true,
        label: `Checkmate — ${winner} wins`,
      };
    }
    if (this.chess.isStalemate()) {
      return {
        isOver: true,
        type: 'stalemate',
        winner: null,
        inCheck: false,
        label: 'Draw by Stalemate',
      };
    }
    if (this.chess.isInsufficientMaterial()) {
      return {
        isOver: true,
        type: 'insufficient_material',
        winner: null,
        inCheck: false,
        label: 'Draw — Insufficient Material',
      };
    }
    if (this.chess.isThreefoldRepetition()) {
      return {
        isOver: true,
        type: 'threefold',
        winner: null,
        inCheck: this.chess.inCheck(),
        label: 'Draw — Threefold Repetition',
      };
    }
    if (this.chess.isDraw()) {
      return {
        isOver: true,
        type: 'draw',
        winner: null,
        inCheck: this.chess.inCheck(),
        label: 'Draw (50-move rule)',
      };
    }
    if (this.chess.inCheck()) {
      return {
        isOver: false,
        type: 'check',
        winner: null,
        inCheck: true,
        label: `${turnName} is in Check`,
      };
    }
    return {
      isOver: false,
      type: 'active',
      winner: null,
      inCheck: false,
      label: `${turnName} to move`,
    };
  }

  /**
   * Validates a UCI move (e.g. "e2e4", "e7e8q") against a FEN (defaults to current).
   * Returns verbose move object if legal, or null if illegal.
   */
  validateUciMove(uci, fen = this.getFen()) {
    if (!uci || typeof uci !== 'string' || uci.length < 4) return null;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const temp = new Chess(fen);
      return temp.move({ from, to, promotion }) || null;
    } catch {
      return null;
    }
  }

  /**
   * Converts an array of UCI moves into SAN notation starting from `fen`.
   */
  uciLineToSan(fen, uciMoves = []) {
    const sans = [];
    try {
      const temp = new Chess(fen);
      for (const uci of uciMoves) {
        if (!uci || uci.length < 4) break;
        const mv = temp.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length > 4 ? uci[4] : undefined,
        });
        if (!mv) break;
        sans.push(mv.san);
      }
    } catch {
      // ignore invalid line
    }
    return sans;
  }
}
