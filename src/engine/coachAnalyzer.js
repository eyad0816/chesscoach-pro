import { Chess } from 'chess.js';

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const PIECE_NAMES_EN = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
const PIECE_NAMES_AR = { p: 'بيدق', n: 'حصان', b: 'فيل', r: 'رخ', q: 'وزير', k: 'ملك' };
const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c4', 'c5', 'f4', 'f5']);

export function formatScore(scoreCp, mate) {
  if (mate !== null && mate !== undefined) {
    return mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
  }
  const pawns = (scoreCp / 100).toFixed(2);
  return scoreCp > 0 ? `+${pawns}` : pawns;
}

/**
 * Converts White-normalized centipawn/mate score to a 0..100% bar height for White.
 */
export function evalToBarPercent(scoreCp, mate) {
  if (mate !== null && mate !== undefined) {
    return mate > 0 ? 98 : 2;
  }
  // Smooth sigmoid-like mapping: +-600cp saturates near 94% / 6%
  const clamped = Math.max(-1000, Math.min(1000, scoreCp));
  const pct = 50 + 50 * (2 / (1 + Math.exp(-0.004 * clamped)) - 1);
  return Math.max(4, Math.min(96, pct));
}

/**
 * Classifies a played move by comparing evaluation before and after the move.
 * Scores are White-normalized.
 */
export function classifyMove({ moverColor, prevEval, currEval, prevBestMoveUci, playedUci }) {
  if (!prevEval || !currEval) return null;

  const sign = moverColor === 'w' ? 1 : -1;
  const before = (prevEval.scoreCp ?? 0) * sign;
  const after = (currEval.scoreCp ?? 0) * sign;
  const loss = Math.max(0, before - after);

  if (prevBestMoveUci && playedUci === prevBestMoveUci) {
    return {
      key: 'best',
      badge: '!',
      labelEn: 'Best Move',
      labelAr: 'أفضل نقلة',
      loss,
      colorClass: 'badge-best',
    };
  }
  if (loss <= 20) {
    return {
      key: 'excellent',
      badge: '!',
      labelEn: 'Excellent',
      labelAr: 'ممتازة',
      loss,
      colorClass: 'badge-best',
    };
  }
  if (loss <= 55) {
    return {
      key: 'good',
      badge: '',
      labelEn: 'Good',
      labelAr: 'جيدة',
      loss,
      colorClass: 'badge-good',
    };
  }
  if (loss <= 115) {
    return {
      key: 'inaccuracy',
      badge: '?!',
      labelEn: 'Inaccuracy',
      labelAr: 'عدم دقة',
      loss,
      colorClass: 'badge-inaccuracy',
    };
  }
  if (loss <= 250) {
    return {
      key: 'mistake',
      badge: '?',
      labelEn: 'Mistake',
      labelAr: 'خطأ',
      loss,
      colorClass: 'badge-mistake',
    };
  }
  return {
    key: 'blunder',
    badge: '??',
    labelEn: 'Blunder',
    labelAr: 'خطأ فادح',
    loss,
    colorClass: 'badge-blunder',
  };
}

/**
 * Finds squares attacked by `attackerColor` in a Chess instance.
 */
function getAttackedSquares(chess, attackerColor) {
  const attacked = new Set();
  const files = 'abcdefgh';
  for (let r = 1; r <= 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = `${files[f]}${r}`;
      if (chess.isAttacked(sq, attackerColor)) {
        attacked.add(sq);
      }
    }
  }
  return attacked;
}

/**
 * Scans the current position for immediate threats against the side to move:
 * undefended or higher-value pieces under attack, or check threats.
 */
export function detectOpponentThreats(fen, lang = 'en') {
  const threats = [];
  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return threats;
  }

  const sideToMove = chess.turn();
  const opponent = sideToMove === 'w' ? 'b' : 'w';
  const board = chess.board();
  const files = 'abcdefgh';

  if (chess.inCheck()) {
    threats.push({
      severity: 'high',
      square: null,
      text:
        lang === 'ar'
          ? 'ملكك في حالة كش! يجب حمايته أو تحريكه فوراً.'
          : 'Your King is in check! You must resolve the check immediately.',
    });
  }

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece || piece.color !== sideToMove || piece.type === 'k') continue;
      const sq = `${files[c]}${8 - r}`;
      const isAttacked = chess.isAttacked(sq, opponent);
      if (!isAttacked) continue;

      const isDefended = chess.isAttacked(sq, sideToMove);
      const pName = lang === 'ar' ? PIECE_NAMES_AR[piece.type] : PIECE_NAMES_EN[piece.type];

      if (!isDefended) {
        threats.push({
          severity: PIECE_VALUES[piece.type] >= 3 ? 'high' : 'medium',
          square: sq,
          text:
            lang === 'ar'
              ? `قطعتك (${pName} في ${sq}) مهددة وغير محمية!`
              : `Your ${pName} on ${sq} is hanging (attacked and undefended).`,
        });
      } else if (PIECE_VALUES[piece.type] >= 5) {
        threats.push({
          severity: 'medium',
          square: sq,
          text:
            lang === 'ar'
              ? `الخصم يضغط على ${pName} في ${sq} — انتبه للتبادلات.`
              : `Opponent is attacking your ${pName} on ${sq} — watch for tactics.`,
        });
      }
    }
  }

  return threats.slice(0, 3);
}

/**
 * Explains why a recommended UCI move is strong in the given FEN.
 */
export function explainBestMove(fen, bestMoveUci, analysis, lang = 'en') {
  const reasons = [];
  if (!bestMoveUci || bestMoveUci.length < 4) return reasons;

  let beforeChess;
  let afterChess;
  try {
    beforeChess = new Chess(fen);
    afterChess = new Chess(fen);
  } catch {
    return reasons;
  }

  const from = bestMoveUci.slice(0, 2);
  const to = bestMoveUci.slice(2, 4);
  const promotion = bestMoveUci.length > 4 ? bestMoveUci[4] : undefined;
  const moverColor = beforeChess.turn();
  const opponent = moverColor === 'w' ? 'b' : 'w';

  const wasAttackedBefore = beforeChess.isAttacked(from, opponent);
  const targetBefore = beforeChess.get(to);
  const targetDefendedBefore = targetBefore ? beforeChess.isAttacked(to, opponent) : false;

  const move = afterChess.move({ from, to, promotion });
  if (!move) return reasons;

  const pieceName = lang === 'ar' ? PIECE_NAMES_AR[move.piece] : PIECE_NAMES_EN[move.piece];

  // 1. Mate or Check
  if (afterChess.isCheckmate()) {
    reasons.push(
      lang === 'ar'
        ? `تُنهي المباراة بكش مات فوري!`
        : `Delivers immediate checkmate!`
    );
    return reasons;
  }

  if (analysis?.mate && Math.abs(analysis.mate) <= 5) {
    const m = Math.abs(analysis.mate);
    reasons.push(
      lang === 'ar'
        ? `تفتح الطريق نحو كش مات إجباري في ${m} نقلات.`
        : `Forces checkmate in ${m} moves.`
    );
  }

  if (afterChess.inCheck()) {
    reasons.push(
      lang === 'ar'
        ? `توجه كشاً للملك وتُجبر الخصم على الرد الدفاعي.`
        : `Gives check, forcing the opponent to respond defensively.`
    );
  }

  // 2. Promotion
  if (move.promotion) {
    const promoName = lang === 'ar' ? PIECE_NAMES_AR[move.promotion] : PIECE_NAMES_EN[move.promotion];
    reasons.push(
      lang === 'ar'
        ? `ترقية البيدق إلى ${promoName} لزيادة التفوق المادي.`
        : `Promotes the pawn to a ${promoName} for a decisive material gain.`
    );
  }

  // 3. Castling
  if (move.flags.includes('k') || move.flags.includes('q')) {
    reasons.push(
      lang === 'ar'
        ? `تبييت لحماية الملك وتنشيط الرخ في اللعب.`
        : `Castles to safeguard your King and activate the Rook.`
    );
  }

  // 4. Captures
  if (move.captured) {
    const capName = lang === 'ar' ? PIECE_NAMES_AR[move.captured] : PIECE_NAMES_EN[move.captured];
    if (!targetDefendedBefore) {
      reasons.push(
        lang === 'ar'
          ? `تأخذ ${capName} مجانياً (غير محمي) في ${to}.`
          : `Wins an undefended ${capName} on ${to}.`
      );
    } else if (PIECE_VALUES[move.captured] > PIECE_VALUES[move.piece]) {
      reasons.push(
        lang === 'ar'
          ? `تُحقق ربحاً مادياً بأخذ ${capName} مقابل ${pieceName}.`
          : `Wins material by capturing a higher-value ${capName} with your ${pieceName}.`
      );
    } else {
      reasons.push(
        lang === 'ar'
          ? `تبادل تكتيكي يزيل ${capName} الخصم من مربع ${to}.`
          : `Captures the opponent's ${capName} on ${to} to simplify or open lines.`
      );
    }
  }

  // 5. Escaping threat
  if (wasAttackedBefore && !afterChess.isAttacked(to, opponent) && !move.captured) {
    reasons.push(
      lang === 'ar'
        ? `تُبعد ${pieceName} عن الخطر إلى مربع آمن (${to}).`
        : `Moves your ${pieceName} out of danger to a safe square (${to}).`
    );
  }

  // 6. Fork / multi-attack detection
  const boardAfter = afterChess.board();
  const files = 'abcdefgh';
  let attackedTargets = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = boardAfter[r][c];
      if (!p || p.color !== opponent || p.type === 'p') continue;
      const sq = `${files[c]}${8 - r}`;
      if (afterChess.isAttacked(sq, moverColor)) {
        attackedTargets++;
      }
    }
  }
  if (attackedTargets >= 2 && !move.captured) {
    reasons.push(
      lang === 'ar'
        ? `تضغط على عدة قطع مهمة للخصم في وقت واحد.`
        : `Creates pressure on multiple high-value enemy pieces simultaneously.`
    );
  }

  // 7. Center control or development
  if (CENTER_SQUARES.has(to) || EXTENDED_CENTER.has(to)) {
    reasons.push(
      lang === 'ar'
        ? `تُسيطر على وسط الرقعة (${to}) وتزيد من نشاط القطع.`
        : `Controls the center (${to}) and increases piece activity.`
    );
  } else if ((move.piece === 'n' || move.piece === 'b') && (from[1] === '1' || from[1] === '8')) {
    reasons.push(
      lang === 'ar'
        ? `تنشر ${pieceName} من الصف الخلفي لتحسين الانتشار.`
        : `Develops your ${pieceName} toward active squares.`
    );
  }

  if (reasons.length === 0) {
    reasons.push(
      lang === 'ar'
        ? `تحسّن تموضع ${pieceName} في ${to} وتحافظ على أفضلية الموقف حسب حسابات المحرك.`
        : `Improves your ${pieceName}'s placement on ${to} and maintains the strongest positional continuation.`
    );
  }

  return reasons.slice(0, 3);
}
