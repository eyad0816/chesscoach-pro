import { formatScore, evalToBarPercent } from '../engine/coachAnalyzer.js';

export class AnalysisPanel {
  constructor({
    evalFillEl,
    evalScoreTopEl,
    evalScoreBottomEl,
    bestMoveEl,
    candidatesEl,
    coachReasonsEl,
    threatsEl,
    moveHistoryEl,
    statusBadgeEl,
    lastMoveQualityEl,
    onJumpToPly,
    onPlayUciMove,
  }) {
    this.evalFillEl = evalFillEl;
    this.evalScoreTopEl = evalScoreTopEl;
    this.evalScoreBottomEl = evalScoreBottomEl;
    this.bestMoveEl = bestMoveEl;
    this.candidatesEl = candidatesEl;
    this.coachReasonsEl = coachReasonsEl;
    this.threatsEl = threatsEl;
    this.moveHistoryEl = moveHistoryEl;
    this.statusBadgeEl = statusBadgeEl;
    this.lastMoveQualityEl = lastMoveQualityEl;
    this.onJumpToPly = onJumpToPly;
    this.onPlayUciMove = onPlayUciMove;
  }

  updateEvaluation(scoreCp, mate, orientation = 'w') {
    const whitePct = evalToBarPercent(scoreCp, mate);
    const label = formatScore(scoreCp, mate);

    if (orientation === 'w') {
      this.evalFillEl.style.height = `${whitePct}%`;
      this.evalFillEl.style.top = 'auto';
      this.evalFillEl.style.bottom = '0';
    } else {
      this.evalFillEl.style.height = `${whitePct}%`;
      this.evalFillEl.style.bottom = 'auto';
      this.evalFillEl.style.top = '0';
    }

    const whiteAhead = (mate !== null && mate !== undefined) ? mate > 0 : scoreCp >= 0;
    this.evalScoreTopEl.textContent = !whiteAhead ? label : '';
    this.evalScoreBottomEl.textContent = whiteAhead ? label : '';
  }

  updateStatus(status, lang = 'en') {
    this.statusBadgeEl.textContent = status.label;
    this.statusBadgeEl.className = `status-badge status-${status.type}`;
  }

  updateLastMoveQuality(classification, lang = 'en') {
    if (!classification) {
      this.lastMoveQualityEl.className = 'move-quality hidden';
      this.lastMoveQualityEl.textContent = '';
      return;
    }
    const label = lang === 'ar' ? classification.labelAr : classification.labelEn;
    const lossText = classification.loss > 15 ? ` (-${(classification.loss / 100).toFixed(2)})` : '';
    this.lastMoveQualityEl.className = `move-quality ${classification.colorClass}`;
    this.lastMoveQualityEl.textContent = `${classification.badge ? classification.badge + ' ' : ''}${label}${lossText}`;
  }

  updateBestMove({ bestSan, bestUci, scoreText, depth, isAnalyzing, isOver, lang = 'en' }) {
    if (isOver) {
      this.bestMoveEl.innerHTML = `<span class="muted">${lang === 'ar' ? 'انتهت المباراة' : 'Game Over'}</span>`;
      return;
    }
    if (!bestSan && isAnalyzing) {
      this.bestMoveEl.innerHTML = `<span class="analyzing-pulse">${lang === 'ar' ? 'جاري التحليل...' : 'Analyzing position...'}</span>`;
      return;
    }
    if (!bestSan) {
      this.bestMoveEl.innerHTML = `<span class="muted">—</span>`;
      return;
    }

    this.bestMoveEl.innerHTML = `
      <div class="best-move-row">
        <button class="best-move-btn" title="Click to play best move" data-uci="${bestUci}">
          <span class="best-move-san">${bestSan}</span>
          <span class="best-move-play-hint">${lang === 'ar' ? 'العبها ↗' : 'Play ↗'}</span>
        </button>
        <div class="best-move-meta">
          <span class="eval-pill">${scoreText}</span>
          <span class="depth-pill">d${depth}</span>
        </div>
      </div>
    `;

    const btn = this.bestMoveEl.querySelector('.best-move-btn');
    if (btn) {
      btn.addEventListener('click', () => this.onPlayUciMove?.(bestUci));
    }
  }

  updateCandidates(candidates, engine, fen, lang = 'en') {
    if (!candidates || candidates.length === 0) {
      this.candidatesEl.innerHTML = `<div class="muted small">${lang === 'ar' ? 'لا توجد نقلات مرشحة بعد' : 'No candidate lines yet'}</div>`;
      return;
    }

    this.candidatesEl.innerHTML = '';
    candidates.forEach((cand, idx) => {
      const firstUci = cand.pv?.[0];
      const validMove = engine.validateUciMove(firstUci, fen);
      if (!validMove) return;

      const sanLine = engine.uciLineToSan(fen, cand.pv.slice(0, 5));
      const scoreStr = formatScore(cand.scoreCp, cand.mate);

      const row = document.createElement('div');
      row.className = `candidate-row ${idx === 0 ? 'candidate-primary' : ''}`;
      row.innerHTML = `
        <span class="candidate-rank">#${idx + 1}</span>
        <span class="candidate-score">${scoreStr}</span>
        <span class="candidate-line">${sanLine.join(' ')}</span>
      `;
      row.title = lang === 'ar' ? 'اضغط لتنفيذ هذه النقلة' : 'Click to play this candidate move';
      row.addEventListener('click', () => this.onPlayUciMove?.(firstUci));
      this.candidatesEl.appendChild(row);
    });
  }

  updateCoachInsights({ reasons, threats, lang = 'en' }) {
    this.coachReasonsEl.innerHTML = '';
    if (!reasons || reasons.length === 0) {
      this.coachReasonsEl.innerHTML = `<li class="muted">${lang === 'ar' ? 'حرّك قطعة أو حمّل موقفاً لبدء التدريب.' : 'Make a move or load a position to see coaching insights.'}</li>`;
    } else {
      reasons.forEach((r) => {
        const li = document.createElement('li');
        li.textContent = r;
        this.coachReasonsEl.appendChild(li);
      });
    }

    this.threatsEl.innerHTML = '';
    if (!threats || threats.length === 0) {
      const li = document.createElement('li');
      li.className = 'threat-none';
      li.textContent = lang === 'ar' ? 'لا توجد تهديدات فورية غير محمية حالياً.' : 'No immediate undefended threats detected.';
      this.threatsEl.appendChild(li);
    } else {
      threats.forEach((t) => {
        const li = document.createElement('li');
        li.className = `threat-item threat-${t.severity}`;
        li.textContent = t.text;
        this.threatsEl.appendChild(li);
      });
    }
  }

  updateMoveHistory(timeline, currentIndex, moveClassifications) {
    this.moveHistoryEl.innerHTML = '';
    if (timeline.length <= 1) {
      this.moveHistoryEl.innerHTML = `<div class="muted small">No moves played yet.</div>`;
      return;
    }

    for (let i = 1; i < timeline.length; i += 2) {
      const moveNum = Math.ceil(i / 2);
      const whiteEntry = timeline[i];
      const blackEntry = timeline[i + 1];

      const row = document.createElement('div');
      row.className = 'history-row';

      const numSpan = document.createElement('span');
      numSpan.className = 'history-num';
      numSpan.textContent = `${moveNum}.`;
      row.appendChild(numSpan);

      row.appendChild(this._createPlyButton(whiteEntry, i, currentIndex === i, moveClassifications.get(i)));

      if (blackEntry) {
        row.appendChild(this._createPlyButton(blackEntry, i + 1, currentIndex === i + 1, moveClassifications.get(i + 1)));
      } else {
        const empty = document.createElement('span');
        empty.className = 'history-empty';
        row.appendChild(empty);
      }

      this.moveHistoryEl.appendChild(row);
    }

    const activeEl = this.moveHistoryEl.querySelector('.history-ply.active');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }

  _createPlyButton(entry, plyIndex, isActive, classification) {
    const btn = document.createElement('button');
    btn.className = `history-ply ${isActive ? 'active' : ''}`;
    const badgeHtml = classification?.badge
      ? `<span class="ply-badge ${classification.colorClass}">${classification.badge}</span>`
      : '';
    btn.innerHTML = `${entry.san}${badgeHtml}`;
    btn.addEventListener('click', () => this.onJumpToPly?.(plyIndex));
    return btn;
  }
}
