import { ChessRulesEngine } from './engine/chessRules.js';
import { StockfishAnalyzer } from './engine/stockfishWorker.js';
import {
  formatScore,
  classifyMove,
  detectOpponentThreats,
  explainBestMove,
} from './engine/coachAnalyzer.js';
import { BoardView } from './ui/boardView.js';
import { AnalysisPanel } from './ui/analysisPanel.js';
import { getPieceSvg } from './ui/pieces.js';
import { soundManager } from './ui/sound.js';
import { ChessComAdapter } from './integrations/chessComApi.js';
import { createLichessInvite } from './integrations/lichessApi.js';
import { MultiplayerClient } from './integrations/multiplayerClient.js';

const I18N = {
  ar: {
    newGame: 'جديد',
    undo: 'تراجع',
    flip: 'قلب',
    sound: 'صوت',
    arrows: 'الأسهم',
    inviteFriend: 'دعوة صديق',
    playBest: 'نفّذ النقلة المقترحة',
    candidates: 'خيارات المحرك (TOP 3 LINES)',
    clickToPlay: 'اضغط للتنفيذ',
    coachInsights: 'تحليل المدرب الذكي',
    whyStrong: 'لماذا هذه النقلة قوية؟',
    threats: 'التهديدات والتنبيهات',
    moveHistory: 'سجل النقلات (Notation)',
    importTab: 'FEN / PGN',
  },
  en: {
    newGame: 'New',
    undo: 'Undo',
    flip: 'Flip',
    sound: 'Sound',
    arrows: 'Arrows',
    inviteFriend: 'Invite Friend',
    playBest: 'Play Best Move',
    candidates: 'Top 3 Lines',
    clickToPlay: 'Click to play',
    coachInsights: 'Coach Insights',
    whyStrong: 'Why this move is strong',
    threats: 'Threats & Alerts',
    moveHistory: 'Move History',
    importTab: 'FEN / PGN',
  },
};

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const STARTING_COUNTS = { p: 8, n: 2, b: 2, r: 2, q: 1 };

const engine = new ChessRulesEngine();
const stockfish = new StockfishAnalyzer();
const chessCom = new ChessComAdapter();

const evalCache = new Map();
const moveClassifications = new Map();

let lang = 'ar';
let showArrows = true;
let searchDepth = 14;
let latestAnalysis = null;
let roomMode = 'host_only'; // 'host_only' | 'training' | 'fair'
let isRoomHost = true;
let roomWhiteConnected = false;
let roomBlackConnected = false;

// DOM Elements
const fenDisplayEl = document.getElementById('fen-display');
const engineStateEl = document.getElementById('engine-state');
const engineBadgeEl = document.getElementById('engine-badge');
const depthSelectEl = document.getElementById('depth-select');
const toggleArrowsBtn = document.getElementById('toggle-arrows-btn');
const langToggleBtn = document.getElementById('lang-toggle-btn');
const flipBoardBtn = document.getElementById('flip-board-btn');
const newGameBtn = document.getElementById('new-game-btn');
const undoTopBtn = document.getElementById('undo-top-btn');
const soundToggleBtn = document.getElementById('sound-toggle-btn');
const boardThemeSelect = document.getElementById('board-theme-select');
const playBestBtn = document.getElementById('play-best-btn');

const firstMoveBtn = document.getElementById('first-move-btn');
const undoBtn = document.getElementById('undo-btn');
const redoBtn = document.getElementById('redo-btn');
const lastMoveBtn = document.getElementById('last-move-btn');
const copyFenBtn = document.getElementById('copy-fen-btn');
const pasteFenBtn = document.getElementById('paste-fen-btn');
const copyPgnBtn = document.getElementById('copy-pgn-btn');

const topPlayerBadge = document.getElementById('top-player-badge');
const topPlayerName = document.getElementById('top-player-name');
const topCapturedEl = document.getElementById('top-captured');
const bottomPlayerBadge = document.getElementById('bottom-player-badge');
const bottomPlayerName = document.getElementById('bottom-player-name');
const bottomCapturedEl = document.getElementById('bottom-captured');

const importInputEl = document.getElementById('import-input');
const loadFenBtn = document.getElementById('load-fen-btn');
const loadPgnBtn = document.getElementById('load-pgn-btn');
const importErrorEl = document.getElementById('import-error');
const chesscomUserEl = document.getElementById('chesscom-username');
const chesscomFetchBtn = document.getElementById('chesscom-fetch-btn');
const chesscomErrorEl = document.getElementById('chesscom-error');
const chesscomGamesListEl = document.getElementById('chesscom-games-list');

// Invite & Room DOM
const inviteModalBtn = document.getElementById('invite-modal-btn');
const inviteModal = document.getElementById('invite-modal');
const closeInviteModalBtn = document.getElementById('close-invite-modal');
const createRoomBtn = document.getElementById('create-room-btn');
const joinRoomInput = document.getElementById('join-room-input');
const joinRoomBtn = document.getElementById('join-room-btn');
const createLichessBtn = document.getElementById('create-lichess-btn');
const lichessTimeSelect = document.getElementById('lichess-time-select');
const lichessResultEl = document.getElementById('lichess-result');
const inviteErrorEl = document.getElementById('invite-error');

const roomBannerEl = document.getElementById('room-banner');
const roomStatusTextEl = document.getElementById('room-status-text');
const roomCodeDisplayEl = document.getElementById('room-code-display');
const copyRoomLinkBtn = document.getElementById('copy-room-link-btn');
const resetRoomBtn = document.getElementById('reset-room-btn');
const leaveRoomBtn = document.getElementById('leave-room-btn');

const multiplayer = new MultiplayerClient({
  onJoined: (msg) => {
    roomMode = msg.mode;
    isRoomHost = Boolean(msg.isHost);
    roomWhiteConnected = msg.whiteConnected;
    roomBlackConnected = msg.blackConnected;
    inviteModal.classList.add('hidden');
    applyGuestVisibility();

    if (msg.role === 'b') {
      boardView.setOrientation('b');
    } else {
      boardView.setOrientation('w');
    }

    if (msg.pgn) {
      engine.loadPgn(msg.pgn);
    } else {
      engine.loadFen(msg.fen);
    }
    moveClassifications.clear();
    boardView.clearSelection();
    updateRoomBanner();
    onPositionChanged();
  },
  onRoomState: (msg) => {
    roomWhiteConnected = msg.whiteConnected;
    roomBlackConnected = msg.blackConnected;
    updateRoomBanner();
    updatePlayerBars();
  },
  onMoveMade: (msg) => {
    let synced = false;
    if (msg.move) {
      const entry = engine.makeMove({
        from: msg.move.from,
        to: msg.move.to,
        promotion: msg.move.promotion,
      });
      if (entry) {
        synced = true;
        playSoundForEntry(entry);
      }
    }
    if (!synced) {
      if (msg.pgn) engine.loadPgn(msg.pgn);
      else if (msg.fen) engine.loadFen(msg.fen);
    }
    boardView.clearSelection();
    onPositionChanged();
  },
  onRoomReset: () => {
    engine.reset();
    moveClassifications.clear();
    boardView.clearSelection();
    onPositionChanged();
  },
  onError: (message) => {
    inviteErrorEl.textContent = message;
    inviteErrorEl.classList.remove('hidden');
  },
  onDisconnect: () => {
    updateRoomBanner();
  },
});

const boardView = new BoardView(document.getElementById('chessboard-container'), {
  onMoveAttempt: ({ from, to, promotion }) => {
    if (multiplayer.isConnected()) {
      if (multiplayer.role !== engine.getTurn()) return;
      multiplayer.sendMove({ from, to, promotion });
      return;
    }

    const entry = engine.makeMove({ from, to, promotion });
    if (entry) {
      playSoundForEntry(entry);
      onPositionChanged();
    }
  },
});

const panel = new AnalysisPanel({
  evalFillEl: document.getElementById('eval-fill'),
  evalScoreTopEl: document.getElementById('eval-score-top'),
  evalScoreBottomEl: document.getElementById('eval-score-bottom'),
  bestMoveEl: document.getElementById('best-move-box'),
  candidatesEl: document.getElementById('candidates-list'),
  coachReasonsEl: document.getElementById('coach-reasons'),
  threatsEl: document.getElementById('threats-list'),
  moveHistoryEl: document.getElementById('move-history'),
  statusBadgeEl: document.getElementById('status-badge'),
  lastMoveQualityEl: document.getElementById('last-move-quality'),
  onJumpToPly: (plyIndex) => {
    if (multiplayer.isConnected()) return;
    if (engine.goToPly(plyIndex)) {
      boardView.clearSelection();
      onPositionChanged();
    }
  },
  onPlayUciMove: (uci) => playUciMove(uci),
});

function isGuestViewActive() {
  return multiplayer.isConnected() && roomMode === 'host_only' && !isRoomHost;
}

function applyGuestVisibility() {
  document.body.classList.toggle('guest-player-mode', isGuestViewActive());
}

function isAnalysisLocked() {
  if (!multiplayer.isConnected()) return false;
  if (roomMode === 'training') return false;
  if (roomMode === 'host_only') return !isRoomHost;
  return !engine.getGameStatus().isOver;
}

function playUciMove(uci) {
  if (!uci || isAnalysisLocked()) return;
  const valid = engine.validateUciMove(uci);
  if (!valid) return;

  if (multiplayer.isConnected()) {
    if (multiplayer.role !== engine.getTurn()) return;
    multiplayer.sendMove({ from: valid.from, to: valid.to, promotion: valid.promotion });
    return;
  }

  const entry = engine.makeMove({
    from: valid.from,
    to: valid.to,
    promotion: valid.promotion,
  });
  if (entry) {
    playSoundForEntry(entry);
    boardView.clearSelection();
    onPositionChanged();
  }
}

function playSoundForEntry(entry) {
  const status = engine.getGameStatus();
  if (status.isOver) {
    soundManager.playGameOver();
  } else if (status.inCheck) {
    soundManager.playCheck();
  } else if (entry?.move?.captured) {
    soundManager.playCapture();
  } else {
    soundManager.playMove();
  }
}

function applyTranslations() {
  const dict = I18N[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key === 'arrows') {
      el.textContent =
        lang === 'ar'
          ? `الأسهم: ${showArrows ? 'مفعّلة' : 'مغلقة'}`
          : `Arrows: ${showArrows ? 'ON' : 'OFF'}`;
    } else if (dict[key]) {
      el.textContent = dict[key];
    }
  });
}

function updateRoomBanner() {
  if (!multiplayer.isConnected()) {
    roomBannerEl.classList.add('hidden');
    return;
  }
  roomBannerEl.classList.remove('hidden');
  roomCodeDisplayEl.textContent = multiplayer.roomId;
  const roleLabel =
    multiplayer.role === 'w' ? 'أنت الأبيض' : multiplayer.role === 'b' ? 'أنت الأسود' : 'مشاهد';
  const oppConnected =
    multiplayer.role === 'w' ? roomBlackConnected : roomWhiteConnected;
  const oppStatus = oppConnected ? 'الخصم متصل ✓' : 'في انتظار انضمام الصديق...';
  const modeLabel =
    roomMode === 'fair'
      ? 'تحدي عادل'
      : roomMode === 'host_only'
      ? isRoomHost
        ? 'المساعدة لك فقط'
        : 'مباراة مباشرة'
      : 'تدريب';
  roomStatusTextEl.textContent = `${roleLabel} • ${oppStatus} • (${modeLabel})`;
}

function updatePlayerBars() {
  const isWhiteBottom = boardView.orientation === 'w';
  const topColor = isWhiteBottom ? 'b' : 'w';
  const bottomColor = isWhiteBottom ? 'w' : 'b';

  topPlayerBadge.textContent = topColor.toUpperCase();
  topPlayerBadge.className = `player-color-badge ${topColor === 'w' ? 'white' : 'black'}`;
  bottomPlayerBadge.textContent = bottomColor.toUpperCase();
  bottomPlayerBadge.className = `player-color-badge ${bottomColor === 'w' ? 'white' : 'black'}`;

  if (multiplayer.isConnected()) {
    const myColor = multiplayer.role;
    bottomPlayerName.textContent =
      myColor === bottomColor ? 'أنت (You)' : 'الصديق (Friend)';
    topPlayerName.textContent =
      myColor === topColor ? 'أنت (You)' : 'الصديق (Friend)';
  } else {
    bottomPlayerName.textContent = isWhiteBottom ? 'الأبيض (White)' : 'الأسود (Black)';
    topPlayerName.textContent = isWhiteBottom ? 'الأسود (Black)' : 'الأبيض (White)';
  }

  // Compute captured pieces & material advantage
  const board = engine.getBoard();
  const current = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type !== 'k') {
        current[p.color][p.type]++;
      }
    }
  }

  const capturedByWhite = [];
  const capturedByBlack = [];
  let whiteMat = 0;
  let blackMat = 0;

  for (const type of ['q', 'r', 'b', 'n', 'p']) {
    whiteMat += current.w[type] * PIECE_VALUES[type];
    blackMat += current.b[type] * PIECE_VALUES[type];

    const missingBlack = Math.max(0, STARTING_COUNTS[type] - current.b[type]);
    for (let i = 0; i < missingBlack; i++) capturedByWhite.push({ color: 'b', type });

    const missingWhite = Math.max(0, STARTING_COUNTS[type] - current.w[type]);
    for (let i = 0; i < missingWhite; i++) capturedByBlack.push({ color: 'w', type });
  }

  const renderCaptured = (el, pieces, adv) => {
    el.innerHTML = '';
    pieces.forEach((p) => {
      const span = document.createElement('span');
      span.className = 'captured-piece-icon';
      span.innerHTML = getPieceSvg(p.color, p.type);
      el.appendChild(span);
    });
    if (adv > 0) {
      const advEl = document.createElement('span');
      advEl.className = 'material-adv';
      advEl.textContent = `+${adv}`;
      el.appendChild(advEl);
    }
  };

  renderCaptured(
    bottomCapturedEl,
    bottomColor === 'w' ? capturedByWhite : capturedByBlack,
    bottomColor === 'w' ? whiteMat - blackMat : blackMat - whiteMat
  );
  renderCaptured(
    topCapturedEl,
    topColor === 'w' ? capturedByWhite : capturedByBlack,
    topColor === 'w' ? whiteMat - blackMat : blackMat - whiteMat
  );
}

function updateNavButtons() {
  const inRoom = multiplayer.isConnected();
  firstMoveBtn.disabled = inRoom || !engine.canUndo();
  undoBtn.disabled = inRoom || !engine.canUndo();
  undoTopBtn.disabled = inRoom || !engine.canUndo();
  redoBtn.disabled = inRoom || !engine.canRedo();
  lastMoveBtn.disabled = inRoom || !engine.canRedo();
}

function renderArrowsFromAnalysis(analysis) {
  if (!showArrows || isAnalysisLocked() || !analysis || !analysis.candidates?.length) {
    boardView.setArrows([]);
    return;
  }

  const fen = engine.getFen();
  const arrows = [];
  analysis.candidates.forEach((cand, idx) => {
    const uci = cand.pv?.[0];
    const valid = engine.validateUciMove(uci, fen);
    if (!valid) return;

    if (idx === 0) {
      arrows.push({ from: valid.from, to: valid.to, color: '#10b981', width: 15, opacity: 0.92 });
    } else if (idx <= 2) {
      arrows.push({ from: valid.from, to: valid.to, color: '#38bdf8', width: 10, opacity: 0.48 });
    }
  });
  boardView.setArrows(arrows);
}

function renderAnalysisUI(analysis, isAnalyzing) {
  const fen = engine.getFen();
  const status = engine.getGameStatus();

  if (isAnalysisLocked()) {
    boardView.setArrows([]);
    boardView.setThreatSquares([]);
    playBestBtn.disabled = true;
    panel.updateBestMove({ bestSan: null, bestUci: null, scoreText: '—', depth: 0, isAnalyzing: false, isOver: false, lang });
    document.getElementById('best-move-box').innerHTML =
      `<span class="muted">🔒 التحليل مقفول في وضع التحدي العادل حتى نهاية المباراة</span>`;
    panel.updateCandidates([], engine, fen, lang);
    panel.updateCoachInsights({ reasons: [], threats: [], lang });
    return;
  }

  const threats = detectOpponentThreats(fen, lang);
  boardView.setThreatSquares(threats.map((t) => t.square).filter(Boolean));
  renderArrowsFromAnalysis(status.isOver ? null : analysis);

  if (analysis) {
    panel.updateEvaluation(analysis.scoreCp, analysis.mate, boardView.orientation);
    const validBest = analysis.bestMove ? engine.validateUciMove(analysis.bestMove, fen) : null;
    const isMyTurnInRoom = !multiplayer.isConnected() || multiplayer.role === engine.getTurn();
    playBestBtn.disabled = status.isOver || !validBest || !isMyTurnInRoom;

    panel.updateBestMove({
      bestSan: validBest?.san || null,
      bestUci: validBest ? analysis.bestMove : null,
      scoreText: formatScore(analysis.scoreCp, analysis.mate),
      depth: analysis.depth || 0,
      isAnalyzing,
      isOver: status.isOver,
      lang,
    });
    panel.updateCandidates(analysis.candidates, engine, fen, lang);

    const reasons = validBest ? explainBestMove(fen, analysis.bestMove, analysis, lang) : [];
    panel.updateCoachInsights({ reasons, threats, lang });
  } else {
    playBestBtn.disabled = true;
    panel.updateBestMove({
      bestSan: null,
      bestUci: null,
      scoreText: '0.00',
      depth: 0,
      isAnalyzing,
      isOver: status.isOver,
      lang,
    });
    panel.updateCandidates([], engine, fen, lang);
    panel.updateCoachInsights({ reasons: [], threats, lang });
  }
}

function evaluateCurrentMoveQuality(currAnalysis) {
  const idx = engine.getCurrentIndex();
  if (idx <= 0) {
    panel.updateLastMoveQuality(null, lang);
    return;
  }
  const prevEntry = engine.getPreviousEntry();
  const currEntry = engine.getCurrentEntry();
  if (!prevEntry || !currEntry?.move) return;

  const prevEval = evalCache.get(prevEntry.fen);
  if (!prevEval) {
    panel.updateLastMoveQuality(null, lang);
    return;
  }

  const classification = classifyMove({
    moverColor: currEntry.move.color,
    prevEval,
    currEval: currAnalysis,
    prevBestMoveUci: prevEval.bestMove,
    playedUci: currEntry.uci,
  });

  if (classification) {
    moveClassifications.set(idx, classification);
    panel.updateLastMoveQuality(classification, lang);
    panel.updateMoveHistory(engine.getTimeline(), idx, moveClassifications);
  }
}

async function onPositionChanged() {
  const fen = engine.getFen();
  const status = engine.getGameStatus();

  fenDisplayEl.value = fen;
  updateNavButtons();
  updatePlayerBars();
  panel.updateStatus(status, lang);
  panel.updateMoveHistory(engine.getTimeline(), engine.getCurrentIndex(), moveClassifications);
  const allowedColor = multiplayer.isConnected() ? multiplayer.role : null;
  boardView.render({ engine, lastMove: engine.getLastMove(), status, allowedColor });

  if (status.isOver) {
    stockfish.stop();
    engineStateEl.textContent = status.type === 'checkmate' ? 'كش مات' : 'تعادل';
    const mateScore =
      status.type === 'checkmate'
        ? { scoreCp: status.winner === 'White' ? 10000 : -10000 }
        : { scoreCp: 0 };
    panel.updateEvaluation(mateScore.scoreCp, null, boardView.orientation);
    renderAnalysisUI(null, false);
    return;
  }

  if (isAnalysisLocked()) {
    engineStateEl.textContent = 'مقفول';
    renderAnalysisUI(null, false);
    return;
  }

  const cached = evalCache.get(fen);
  if (cached && cached.depth >= searchDepth) {
    latestAnalysis = cached;
    engineStateEl.textContent = `d${cached.depth}`;
    engineBadgeEl.textContent = `Stockfish 19 • d${cached.depth}`;
    renderAnalysisUI(cached, false);
    evaluateCurrentMoveQuality(cached);
    return;
  }

  engineStateEl.textContent = 'جاري التحليل...';
  renderAnalysisUI(cached || null, true);

  try {
    const result = await stockfish.analyzePosition(fen, {
      depth: searchDepth,
      multiPv: 3,
      onUpdate: (partial) => {
        if (partial.fen !== engine.getFen()) return;
        latestAnalysis = partial;
        engineStateEl.textContent = `d${partial.depth}/${searchDepth}`;
        renderAnalysisUI(partial, true);
      },
    });

    if (result.cancelled || result.fen !== engine.getFen()) return;
    const validResultMove = result.bestMove ? engine.validateUciMove(result.bestMove, fen) : null;
    if (!validResultMove) return;

    evalCache.set(fen, result);
    latestAnalysis = result;
    engineStateEl.textContent = `جاهز (d${result.depth})`;
    engineBadgeEl.textContent = `Stockfish 19 • جاهز (d${result.depth})`;
    renderAnalysisUI(result, false);
    evaluateCurrentMoveQuality(result);
  } catch (err) {
    engineStateEl.textContent = 'خطأ في المحرك';
    console.error(err);
  }
}

// Event Listeners
depthSelectEl.addEventListener('change', () => {
  searchDepth = parseInt(depthSelectEl.value, 10) || 14;
  onPositionChanged();
});

boardThemeSelect.addEventListener('change', () => {
  document.body.className = `theme-${boardThemeSelect.value}`;
});

soundToggleBtn.addEventListener('click', () => {
  soundManager.enabled = !soundManager.enabled;
  soundToggleBtn.classList.toggle('active', soundManager.enabled);
  soundToggleBtn.innerHTML = `${soundManager.enabled ? '🔊' : '🔇'} <span data-i18n="sound">${I18N[lang].sound}</span>`;
});

toggleArrowsBtn.addEventListener('click', () => {
  showArrows = !showArrows;
  toggleArrowsBtn.classList.toggle('active', showArrows);
  applyTranslations();
  renderArrowsFromAnalysis(latestAnalysis);
});

langToggleBtn.addEventListener('click', () => {
  lang = lang === 'ar' ? 'en' : 'ar';
  applyTranslations();
  renderAnalysisUI(latestAnalysis, false);
  const idx = engine.getCurrentIndex();
  panel.updateLastMoveQuality(moveClassifications.get(idx) || null, lang);
});

flipBoardBtn.addEventListener('click', () => {
  boardView.flip();
  updatePlayerBars();
  if (latestAnalysis) {
    panel.updateEvaluation(latestAnalysis.scoreCp, latestAnalysis.mate, boardView.orientation);
  }
});

newGameBtn.addEventListener('click', () => {
  if (multiplayer.isConnected()) {
    multiplayer.resetRoom();
    return;
  }
  moveClassifications.clear();
  boardView.clearSelection();
  engine.reset();
  onPositionChanged();
});

playBestBtn.addEventListener('click', () => {
  if (latestAnalysis?.bestMove) {
    playUciMove(latestAnalysis.bestMove);
  }
});

const handleUndo = () => {
  if (multiplayer.isConnected()) return;
  if (engine.undo()) {
    boardView.clearSelection();
    onPositionChanged();
  }
};

firstMoveBtn.addEventListener('click', () => {
  if (!multiplayer.isConnected() && engine.goToPly(0)) {
    boardView.clearSelection();
    onPositionChanged();
  }
});
undoBtn.addEventListener('click', handleUndo);
undoTopBtn.addEventListener('click', handleUndo);
redoBtn.addEventListener('click', () => {
  if (!multiplayer.isConnected() && engine.redo()) {
    boardView.clearSelection();
    onPositionChanged();
  }
});
lastMoveBtn.addEventListener('click', () => {
  const lastIdx = engine.getTimeline().length - 1;
  if (!multiplayer.isConnected() && engine.goToPly(lastIdx)) {
    boardView.clearSelection();
    onPositionChanged();
  }
});

copyFenBtn.addEventListener('click', async () => {
  await navigator.clipboard?.writeText(engine.getFen());
  copyFenBtn.textContent = '✓ تم النسخ';
  setTimeout(() => (copyFenBtn.textContent = '📋 نسخ FEN'), 1200);
});

pasteFenBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard?.readText();
    if (text) {
      engine.loadFen(text);
      moveClassifications.clear();
      boardView.clearSelection();
      onPositionChanged();
    }
  } catch {
    document.querySelector('.tab-btn[data-tab="import"]').click();
  }
});

copyPgnBtn.addEventListener('click', async () => {
  await navigator.clipboard?.writeText(engine.getPgn() || '');
  copyPgnBtn.textContent = '✓ تم النسخ';
  setTimeout(() => (copyPgnBtn.textContent = '📄 نسخ PGN'), 1200);
});

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.id === `tab-${target}`);
    });
  });
});

// Load FEN / PGN
loadFenBtn.addEventListener('click', () => {
  importErrorEl.classList.add('hidden');
  try {
    engine.loadFen(importInputEl.value);
    moveClassifications.clear();
    boardView.clearSelection();
    onPositionChanged();
  } catch (err) {
    importErrorEl.textContent = `FEN غير صالح: ${err.message}`;
    importErrorEl.classList.remove('hidden');
  }
});

loadPgnBtn.addEventListener('click', () => {
  importErrorEl.classList.add('hidden');
  try {
    engine.loadPgn(importInputEl.value);
    moveClassifications.clear();
    boardView.clearSelection();
    onPositionChanged();
  } catch (err) {
    importErrorEl.textContent = `PGN غير صالح: ${err.message}`;
    importErrorEl.classList.remove('hidden');
  }
});

// Chess.com Public API Fetch
chesscomFetchBtn.addEventListener('click', async () => {
  chesscomErrorEl.classList.add('hidden');
  chesscomGamesListEl.innerHTML = '<div class="muted small">جاري جلب المباريات...</div>';
  try {
    const games = await chessCom.fetchRecentGames(chesscomUserEl.value, 8);
    if (games.length === 0) {
      chesscomGamesListEl.innerHTML = '<div class="muted small">لا توجد مباريات حديثة.</div>';
      return;
    }

    chesscomGamesListEl.innerHTML = '';
    games.forEach((g) => {
      const item = document.createElement('div');
      item.className = 'chesscom-game-item';
      item.innerHTML = `
        <div class="chesscom-game-meta">
          <strong>${g.white} vs ${g.black}</strong>
          <span class="muted">${g.result} • ${g.timeClass}</span>
        </div>
        <button class="btn btn-emerald btn-sm">تحليل</button>
      `;
      item.querySelector('button').addEventListener('click', () => {
        engine.loadPgn(g.pgn);
        moveClassifications.clear();
        boardView.clearSelection();
        document.querySelector('.tab-btn[data-tab="history"]').click();
        onPositionChanged();
      });
      chesscomGamesListEl.appendChild(item);
    });
  } catch (err) {
    chesscomGamesListEl.innerHTML = '';
    chesscomErrorEl.textContent = err.message;
    chesscomErrorEl.classList.remove('hidden');
  }
});

// Invite Friend Modal & Multiplayer Controls
inviteModalBtn.addEventListener('click', () => {
  inviteErrorEl.classList.add('hidden');
  inviteModal.classList.remove('hidden');
});
closeInviteModalBtn.addEventListener('click', () => inviteModal.classList.add('hidden'));
inviteModal.addEventListener('click', (e) => {
  if (e.target === inviteModal) inviteModal.classList.add('hidden');
});

createRoomBtn.addEventListener('click', async () => {
  inviteErrorEl.classList.add('hidden');
  const selectedMode = document.querySelector('input[name="room-mode"]:checked')?.value || 'training';
  try {
    await multiplayer.createRoom(selectedMode);
  } catch (err) {
    inviteErrorEl.textContent = err.message;
    inviteErrorEl.classList.remove('hidden');
  }
});

joinRoomBtn.addEventListener('click', async () => {
  inviteErrorEl.classList.add('hidden');
  const code = joinRoomInput.value.trim();
  if (!code) return;
  try {
    await multiplayer.joinRoom(code);
  } catch (err) {
    inviteErrorEl.textContent = err.message;
    inviteErrorEl.classList.remove('hidden');
  }
});

copyRoomLinkBtn.addEventListener('click', async () => {
  const url = `${window.location.origin}/?room=${multiplayer.roomId}`;
  await navigator.clipboard?.writeText(url);
  copyRoomLinkBtn.textContent = '✓ تم نسخ الرابط';
  setTimeout(() => (copyRoomLinkBtn.textContent = 'نسخ رابط الدعوة'), 1500);
});

resetRoomBtn.addEventListener('click', () => multiplayer.resetRoom());
leaveRoomBtn.addEventListener('click', () => {
  multiplayer.leave();
  isRoomHost = true;
  applyGuestVisibility();
  updateRoomBanner();
  updatePlayerBars();
  onPositionChanged();
});

createLichessBtn.addEventListener('click', async () => {
  inviteErrorEl.classList.add('hidden');
  lichessResultEl.classList.add('hidden');
  createLichessBtn.disabled = true;
  try {
    const limit = parseInt(lichessTimeSelect.value, 10) || 600;
    const invite = await createLichessInvite({ clockLimit: limit, clockIncrement: 5, rated: false });
    lichessResultEl.innerHTML = `
      <div><strong>رابط الدعوة على Lichess:</strong></div>
      <a href="${invite.url}" target="_blank" rel="noopener">${invite.url}</a>
      <button id="copy-lichess-url" class="btn btn-surface btn-sm">نسخ رابط Lichess</button>
    `;
    lichessResultEl.classList.remove('hidden');
    document.getElementById('copy-lichess-url')?.addEventListener('click', async () => {
      await navigator.clipboard?.writeText(invite.url);
    });
  } catch (err) {
    inviteErrorEl.textContent = err.message;
    inviteErrorEl.classList.remove('hidden');
  } finally {
    createLichessBtn.disabled = false;
  }
});

// Keyboard shortcuts: Space (play best), Z (undo), F (flip), R (new game), Arrows
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (!playBestBtn.disabled) playBestBtn.click();
  } else if (e.key === 'z' || e.key === 'Z') {
    handleUndo();
  } else if (e.key === 'f' || e.key === 'F') {
    flipBoardBtn.click();
  } else if (e.key === 'r' || e.key === 'R') {
    newGameBtn.click();
  } else if (e.key === 'ArrowLeft') {
    undoBtn.click();
  } else if (e.key === 'ArrowRight') {
    redoBtn.click();
  }
});

// Auto-join room if ?room=XXXX is in URL before starting Stockfish
const urlParams = new URLSearchParams(window.location.search);
const initialRoom = urlParams.get('room');
applyTranslations();

if (initialRoom) {
  multiplayer.joinRoom(initialRoom).catch(() => {
    onPositionChanged();
  });
} else {
  onPositionChanged();
}
