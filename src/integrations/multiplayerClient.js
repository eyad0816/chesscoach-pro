/**
 * WebSocket client for real-time 2-player rooms with invite links.
 */
export class MultiplayerClient {
  constructor({ onJoined, onRoomState, onMoveMade, onRoomReset, onError, onDisconnect } = {}) {
    this.ws = null;
    this.roomId = null;
    this.role = null; // 'w' | 'b' | 'spectator'
    this.callbacks = { onJoined, onRoomState, onMoveMade, onRoomReset, onError, onDisconnect };
  }

  isConnected() {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN && this.roomId);
  }

  _connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('تعذر الاتصال بخادم اللعب الجماعي.'));
      ws.onclose = () => {
        const hadRoom = Boolean(this.roomId);
        this.roomId = null;
        this.role = null;
        if (hadRoom) this.callbacks.onDisconnect?.();
      };
      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg.type === 'joined') {
          this.roomId = msg.roomId;
          this.role = msg.role;
          this.callbacks.onJoined?.(msg);
        } else if (msg.type === 'room_state') {
          this.callbacks.onRoomState?.(msg);
        } else if (msg.type === 'move_made') {
          this.callbacks.onMoveMade?.(msg);
        } else if (msg.type === 'room_reset') {
          this.callbacks.onRoomReset?.(msg);
        } else if (msg.type === 'error') {
          this.callbacks.onError?.(msg.message);
        }
      };
    });
  }

  async createRoom(mode = 'training') {
    await this._connect();
    this.ws.send(JSON.stringify({ type: 'create_room', mode }));
  }

  async joinRoom(roomId) {
    await this._connect();
    this.ws.send(JSON.stringify({ type: 'join_room', roomId }));
  }

  sendMove({ from, to, promotion }) {
    if (!this.isConnected()) return;
    this.ws.send(JSON.stringify({ type: 'move', from, to, promotion }));
  }

  resetRoom() {
    if (!this.isConnected()) return;
    this.ws.send(JSON.stringify({ type: 'reset_room' }));
  }

  leave() {
    this.roomId = null;
    this.role = null;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
