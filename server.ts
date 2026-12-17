import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { Server as SocketIOServer } from 'socket.io';
import { fileURLToPath } from 'url';
import { RoomManager } from './server/roomManager.ts';
import type { RuleConfig } from './src/shared/gameTypes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      methods: ['GET', 'POST'],
    },
    pingInterval: 15000,
    pingTimeout: 20000,
  });

  const roomManager = new RoomManager(io);

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  io.on('connection', (socket) => {
    socket.on(
      'room:create',
      (
        payload: {
          playerName: string;
          sessionId: string;
          quickPlayBots?: boolean;
          botCount?: number;
          handSize?: number;
        },
        ack?: (res: unknown) => void
      ) => {
        if (!payload?.sessionId) {
          ack?.({ ok: false, error: 'Missing session identity.' });
          return;
        }
        const res = roomManager.createRoom({
          playerName: payload.playerName ?? 'Player',
          sessionId: payload.sessionId,
          socketId: socket.id,
          quickPlayBots: Boolean(payload.quickPlayBots),
          botCount: payload.botCount,
          handSize: payload.handSize,
        });
        ack?.(res);
      }
    );

    socket.on(
      'room:join',
      (
        payload: { roomCode: string; playerName: string; sessionId: string },
        ack?: (res: unknown) => void
      ) => {
        if (!payload?.roomCode || !payload?.sessionId) {
          ack?.({ ok: false, error: 'Enter a valid 4-letter room code.' });
          return;
        }
        const res = roomManager.joinRoom({
          roomCode: payload.roomCode,
          playerName: payload.playerName ?? 'Player',
          sessionId: payload.sessionId,
          socketId: socket.id,
        });
        ack?.(res);
      }
    );

    socket.on(
      'room:reconnect',
      (
        payload: { roomCode: string; sessionId: string },
        ack?: (res: unknown) => void
      ) => {
        if (!payload?.roomCode || !payload?.sessionId) {
          ack?.({ ok: false, error: 'Missing room or session.' });
          return;
        }
        const res = roomManager.reconnectRoom({
          roomCode: payload.roomCode,
          sessionId: payload.sessionId,
          socketId: socket.id,
        });
        ack?.(res);
      }
    );

    socket.on(
      'room:updateRules',
      (
        payload: { roomCode: string; sessionId: string; rules: Partial<RuleConfig> },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.updateRules(
          payload.roomCode,
          payload.sessionId,
          payload.rules ?? {}
        );
        ack?.(res);
      }
    );

    socket.on(
      'room:toggleBot',
      (
        payload: { roomCode: string; sessionId: string; seatIndex: number },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.toggleBot(
          payload.roomCode,
          payload.sessionId,
          payload.seatIndex
        );
        ack?.(res);
      }
    );

    socket.on(
      'room:fillBots',
      (
        payload: { roomCode: string; sessionId: string },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.fillBotsAction(payload.roomCode, payload.sessionId);
        ack?.(res);
      }
    );

    socket.on(
      'game:start',
      (
        payload: { roomCode: string; sessionId: string },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.startGame(payload.roomCode, payload.sessionId);
        ack?.(res);
      }
    );

    socket.on(
      'game:placeBid',
      (
        payload: { roomCode: string; sessionId: string; bid: number },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.placeBid(
          payload.roomCode,
          payload.sessionId,
          Number(payload.bid)
        );
        ack?.(res);
      }
    );

    socket.on(
      'game:playCard',
      (
        payload: { roomCode: string; sessionId: string; cardId: string },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.playCard(
          payload.roomCode,
          payload.sessionId,
          payload.cardId
        );
        ack?.(res);
      }
    );

    socket.on(
      'game:nextRound',
      (
        payload: { roomCode: string; sessionId: string },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.nextRound(payload.roomCode, payload.sessionId);
        ack?.(res);
      }
    );

    socket.on(
      'game:restart',
      (
        payload: { roomCode: string; sessionId: string },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.restartMatch(payload.roomCode, payload.sessionId);
        ack?.(res);
      }
    );

    socket.on(
      'game:returnToLobby',
      (
        payload: { roomCode: string; sessionId: string },
        ack?: (res: unknown) => void
      ) => {
        const res = roomManager.returnToLobby(payload.roomCode, payload.sessionId);
        ack?.(res);
      }
    );

    socket.on(
      'room:leave',
      (payload: { roomCode: string; sessionId: string }) => {
        if (payload?.roomCode && payload?.sessionId) {
          roomManager.leaveRoom(payload.roomCode, payload.sessionId, socket.id);
        }
      }
    );

    socket.on('disconnect', () => {
      roomManager.handleDisconnect(socket.id);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Emerald Trick server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
