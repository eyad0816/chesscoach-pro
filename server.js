import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Chess } from 'chess.js';

const PORT = process.env.PORT || 3001;
const DIST_DIR = path.resolve(process.cwd(), 'dist');

// In-memory rooms: roomId -> { id, chess, mode, players: { w: ws|null, b: ws|null }, spectators: Set<ws> }
const rooms = new Map();

function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(id) ? generateRoomId() : id;
}

function sendJson(ws, data) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(data));
  }
}

function broadcastRoom(room, data) {
  sendJson(room.players.w, data);
  sendJson(room.players.b, data);
  for (const spec of room.spectators) {
    sendJson(spec, data);
  }
}

function serializeRoomState(room) {
  return {
    roomId: room.id,
    fen: room.chess.fen(),
    pgn: room.chess.pgn(),
    mode: room.mode,
    whiteConnected: Boolean(room.players.w),
    blackConnected: Boolean(room.players.b),
    turn: room.chess.turn(),
  };
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  // Static file serving for production dist/ if built
  let filePath = path.join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found. Run Vite dev server or npm run build.');
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.roomId = null;
  ws.role = null; // 'w' | 'b' | 'spectator'

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'create_room') {
      const roomId = generateRoomId();
      const allowedModes = new Set(['host_only', 'training', 'fair']);
      const mode = allowedModes.has(msg.mode) ? msg.mode : 'host_only';
      const room = {
        id: roomId,
        chess: new Chess(),
        mode,
        players: { w: ws, b: null },
        spectators: new Set(),
      };
      rooms.set(roomId, room);
      ws.roomId = roomId;
      ws.role = 'w';
      ws.isHost = true;

      sendJson(ws, { ...serializeRoomState(room), type: 'joined', role: 'w', isHost: true });
      return;
    }

    if (msg.type === 'join_room') {
      const roomId = (msg.roomId || '').trim().toUpperCase();
      const room = rooms.get(roomId);
      if (!room) {
        sendJson(ws, { type: 'error', message: 'الغرفة غير موجودة أو انتهت.' });
        return;
      }

      ws.roomId = roomId;
      if (!room.players.w) {
        room.players.w = ws;
        ws.role = 'w';
      } else if (!room.players.b) {
        room.players.b = ws;
        ws.role = 'b';
      } else {
        room.spectators.add(ws);
        ws.role = 'spectator';
      }

      ws.isHost = false;
      sendJson(ws, { ...serializeRoomState(room), type: 'joined', role: ws.role, isHost: false });
      broadcastRoom(room, { ...serializeRoomState(room), type: 'room_state' });
      return;
    }

    const room = ws.roomId ? rooms.get(ws.roomId) : null;
    if (!room) return;

    if (msg.type === 'move') {
      if (ws.role !== 'w' && ws.role !== 'b') return;
      if (room.chess.turn() !== ws.role) {
        sendJson(ws, { type: 'error', message: 'ليس دورك الآن.' });
        return;
      }

      try {
        const played = room.chess.move({
          from: msg.from,
          to: msg.to,
          promotion: msg.promotion || undefined,
        });
        if (!played) return;
        broadcastRoom(room, {
          type: 'move_made',
          move: { from: played.from, to: played.to, promotion: played.promotion, san: played.san },
          ...serializeRoomState(room),
        });
      } catch {
        sendJson(ws, { type: 'error', message: 'نقلة غير قانونية.' });
      }
      return;
    }

    if (msg.type === 'reset_room') {
      if (ws.role !== 'w' && ws.role !== 'b') return;
      room.chess.reset();
      broadcastRoom(room, { type: 'room_reset', ...serializeRoomState(room) });
    }
  });

  ws.on('close', () => {
    if (!ws.roomId) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;
    if (room.players.w === ws) room.players.w = null;
    if (room.players.b === ws) room.players.b = null;
    room.spectators.delete(ws);

    if (!room.players.w && !room.players.b && room.spectators.size === 0) {
      rooms.delete(room.id);
    } else {
      broadcastRoom(room, { ...serializeRoomState(room), type: 'room_state' });
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ChessCoach Multiplayer Server listening on http://0.0.0.0:${PORT}`);
});
