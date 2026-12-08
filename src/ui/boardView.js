import { getPieceDataUrl } from './pieces.js';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

export class BoardView {
  constructor(containerEl, { onMoveAttempt } = {}) {
    this.container = containerEl;
    this.onMoveAttempt = onMoveAttempt;
    this.orientation = 'w'; // 'w' | 'b'
    this.selectedSquare = null;
    this.legalTargets = new Map(); // toSquare -> moveObj[]
    this.arrows = []; // { from, to, color, opacity, width }
    this.threatSquares = new Set();
    this.pendingPromotion = null; // { from, to, color }
    this.lastState = null;

    this._buildDom();
  }

  _buildDom() {
    this.container.innerHTML = '';
    this.wrapper = document.createElement('div');
    this.wrapper.className = 'board-wrapper';

    this.gridEl = document.createElement('div');
    this.gridEl.className = 'board-grid';

    this.svgOverlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svgOverlay.setAttribute('viewBox', '0 0 800 800');
    this.svgOverlay.classList.add('board-arrows');

    this.promoModal = document.createElement('div');
    this.promoModal.className = 'promotion-modal hidden';

    this.wrapper.appendChild(this.gridEl);
    this.wrapper.appendChild(this.svgOverlay);
    this.wrapper.appendChild(this.promoModal);
    this.container.appendChild(this.wrapper);
  }

  flip() {
    this.orientation = this.orientation === 'w' ? 'b' : 'w';
    if (this.lastState) this.render(this.lastState);
  }

  setOrientation(color) {
    this.orientation = color === 'b' ? 'b' : 'w';
    if (this.lastState) this.render(this.lastState);
  }

  clearSelection() {
    this.selectedSquare = null;
    this.legalTargets.clear();
  }

  setArrows(arrows = []) {
    this.arrows = arrows;
    this._renderArrows();
  }

  setThreatSquares(squares = []) {
    this.threatSquares = new Set(squares);
    if (this.lastState) this.render(this.lastState);
  }

  render(state) {
    this.lastState = state;
    const { engine, lastMove, status, allowedColor = null } = state;
    const board = engine.getBoard();
    const kingInCheckSq = status?.inCheck ? engine.getKingSquare(engine.getTurn()) : null;
    const canInteract = !status?.isOver && (!allowedColor || allowedColor === engine.getTurn());

    this.gridEl.innerHTML = '';

    const rankOrder = this.orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
    const fileOrder = this.orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

    for (let rIdx = 0; rIdx < 8; rIdx++) {
      const r = rankOrder[rIdx];
      for (let fIdx = 0; fIdx < 8; fIdx++) {
        const c = fileOrder[fIdx];
        const squareName = `${FILES[c]}${8 - r}`;
        const isLight = (r + c) % 2 === 0;
        const piece = board[r][c];

        const sqEl = document.createElement('div');
        sqEl.className = `square ${isLight ? 'sq-light' : 'sq-dark'}`;
        sqEl.dataset.square = squareName;

        if (lastMove && (lastMove.from === squareName || lastMove.to === squareName)) {
          sqEl.classList.add('sq-last-move');
        }
        if (this.selectedSquare === squareName) {
          sqEl.classList.add('sq-selected');
        }
        if (kingInCheckSq === squareName) {
          sqEl.classList.add('sq-check');
        }
        if (this.threatSquares.has(squareName)) {
          sqEl.classList.add('sq-threat');
        }

        // Coordinate labels on edges
        if (fIdx === 0) {
          const rankLabel = document.createElement('span');
          rankLabel.className = 'coord-rank';
          rankLabel.textContent = String(8 - r);
          sqEl.appendChild(rankLabel);
        }
        if (rIdx === 7) {
          const fileLabel = document.createElement('span');
          fileLabel.className = 'coord-file';
          fileLabel.textContent = FILES[c];
          sqEl.appendChild(fileLabel);
        }

        // Legal move indicator
        if (this.legalTargets.has(squareName)) {
          const indicator = document.createElement('div');
          indicator.className = piece ? 'legal-capture-ring' : 'legal-dot';
          sqEl.appendChild(indicator);
        }

        // Piece IMG (crisp data-URI SVG, immune to inline SVG clipping)
        if (piece) {
          const pieceEl = document.createElement('div');
          pieceEl.className = 'piece';
          const img = document.createElement('img');
          img.className = 'piece-img';
          img.src = getPieceDataUrl(piece.color, piece.type);
          img.alt = `${piece.color}${piece.type}`;
          img.draggable = false;
          pieceEl.appendChild(img);

          const isMovable = canInteract && piece.color === engine.getTurn();
          pieceEl.draggable = isMovable;

          pieceEl.addEventListener('dragstart', (e) => {
            if (!isMovable) {
              e.preventDefault();
              return;
            }
            this._selectSquare(squareName, engine);
            e.dataTransfer.setData('text/plain', squareName);
            e.dataTransfer.effectAllowed = 'move';
          });

          sqEl.appendChild(pieceEl);
        }

        sqEl.addEventListener('click', () => this._handleSquareClick(squareName, engine, status, canInteract));
        sqEl.addEventListener('dragover', (e) => e.preventDefault());
        sqEl.addEventListener('drop', (e) => {
          e.preventDefault();
          const fromSq = e.dataTransfer.getData('text/plain');
          if (fromSq && fromSq !== squareName && this.legalTargets.has(squareName)) {
            this._tryMove(fromSq, squareName, engine);
          }
        });

        this.gridEl.appendChild(sqEl);
      }
    }

    this._renderArrows();
  }

  _selectSquare(squareName, engine) {
    this.selectedSquare = squareName;
    this.legalTargets.clear();
    const moves = engine.getLegalMoves(squareName);
    for (const m of moves) {
      if (!this.legalTargets.has(m.to)) {
        this.legalTargets.set(m.to, []);
      }
      this.legalTargets.get(m.to).push(m);
    }
    // Highlight legal indicators without full DOM rebuild if fast, or re-render
    if (this.lastState) this.render(this.lastState);
  }

  _handleSquareClick(squareName, engine, status, canInteract = true) {
    if (status?.isOver || !canInteract) return;

    // If clicking a legal target of the currently selected square -> move!
    if (this.selectedSquare && this.legalTargets.has(squareName)) {
      const from = this.selectedSquare;
      this.clearSelection();
      this._tryMove(from, squareName, engine);
      return;
    }

    // Clicking the same square deselects
    if (this.selectedSquare === squareName) {
      this.clearSelection();
      if (this.lastState) this.render(this.lastState);
      return;
    }

    const piece = engine.getPiece(squareName);
    if (piece && piece.color === engine.getTurn()) {
      this._selectSquare(squareName, engine);
    } else {
      this.clearSelection();
      if (this.lastState) this.render(this.lastState);
    }
  }

  _tryMove(from, to, engine) {
    if (engine.isPromotionMove(from, to)) {
      this._showPromotionModal(from, to, engine.getTurn());
      return;
    }
    this.onMoveAttempt?.({ from, to });
  }

  _showPromotionModal(from, to, color) {
    this.promoModal.innerHTML = '';
    this.promoModal.classList.remove('hidden');

    const card = document.createElement('div');
    card.className = 'promotion-card';

    const title = document.createElement('div');
    title.className = 'promotion-title';
    title.textContent = 'Promote Pawn';
    card.appendChild(title);

    const choices = document.createElement('div');
    choices.className = 'promotion-choices';

    for (const type of ['q', 'r', 'b', 'n']) {
      const btn = document.createElement('button');
      btn.className = 'promotion-btn';
      const img = document.createElement('img');
      img.className = 'piece-img';
      img.src = getPieceDataUrl(color, type);
      img.alt = type;
      btn.appendChild(img);
      btn.addEventListener('click', () => {
        this.promoModal.classList.add('hidden');
        this.onMoveAttempt?.({ from, to, promotion: type });
      });
      choices.appendChild(btn);
    }

    card.appendChild(choices);
    this.promoModal.appendChild(card);
  }

  _squareToCenter(square) {
    const fileIdx = FILES.indexOf(square[0]);
    const rankNum = parseInt(square[1], 10);
    const col = this.orientation === 'w' ? fileIdx : 7 - fileIdx;
    const row = this.orientation === 'w' ? 8 - rankNum : rankNum - 1;
    return {
      x: col * 100 + 50,
      y: row * 100 + 50,
    };
  }

  _renderArrows() {
    this.svgOverlay.innerHTML = '';
    if (!this.arrows || this.arrows.length === 0) return;

    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    this.arrows.forEach((arrow, idx) => {
      const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
      marker.setAttribute('id', `arrowhead-${idx}`);
      marker.setAttribute('markerWidth', '4');
      marker.setAttribute('markerHeight', '4');
      marker.setAttribute('refX', '2.5');
      marker.setAttribute('refY', '2');
      marker.setAttribute('orient', 'auto');

      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      poly.setAttribute('points', '0 0, 4 2, 0 4');
      poly.setAttribute('fill', arrow.color || '#10b981');
      marker.appendChild(poly);
      defs.appendChild(marker);
    });
    this.svgOverlay.appendChild(defs);

    // Draw secondary arrows first so primary best move arrow sits on top
    const ordered = [...this.arrows].reverse();
    ordered.forEach((arrow, revIdx) => {
      const idx = this.arrows.length - 1 - revIdx;
      const start = this._squareToCenter(arrow.from);
      const end = this._squareToCenter(arrow.to);

      // Shorten line slightly so arrowhead lands cleanly inside target square
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const len = Math.hypot(dx, dy) || 1;
      const shorten = 22;
      const x2 = end.x - (dx / len) * shorten;
      const y2 = end.y - (dy / len) * shorten;

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(start.x));
      line.setAttribute('y1', String(start.y));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      line.setAttribute('stroke', arrow.color || '#10b981');
      line.setAttribute('stroke-width', String(arrow.width || 14));
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('opacity', String(arrow.opacity ?? 0.88));
      line.setAttribute('marker-end', `url(#arrowhead-${idx})`);
      this.svgOverlay.appendChild(line);
    });
  }
}
