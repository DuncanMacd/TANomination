import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { BotSimulationLab } from './components/BotSimulationLab.tsx';
import { GameTable } from './components/GameTable.tsx';
import { RoomLobby } from './components/RoomLobby.tsx';
import { TitleMenu } from './components/TitleMenu.tsx';
import type { RoomSnapshot, RuleConfig } from './shared/gameTypes.ts';
import {
  getSavedPlayerName,
  getSavedRoomCode,
  getSoundMuted,
  getTabSessionId,
  savePlayerName,
  saveRoomCode,
  saveSoundMuted,
} from './utils/session.ts';
import {
  playCardDrop,
  playRoundComplete,
  playTrickWin,
} from './utils/soundFx.ts';

interface AckResponse {
  ok: boolean;
  snapshot?: RoomSnapshot;
  error?: string;
}

function getRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

function isSimModeInUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const flag = (params.get('sim') || '').toLowerCase();
  return flag === '1' || flag === 'true';
}

export default function App() {
  const sessionIdRef = useRef<string>(getTabSessionId());
  const socketRef = useRef<Socket | null>(null);
  const prevSnapshotRef = useRef<RoomSnapshot | null>(null);

  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [muted, setMuted] = useState<boolean>(() => getSoundMuted());
  const [initialName] = useState<string>(() => getSavedPlayerName());
  const [initialUrlCode] = useState<string>(() => getRoomCodeFromUrl());
  const [simMode, setSimMode] = useState<boolean>(() => isSimModeInUrl());

  const applySnapshot = useCallback((next: RoomSnapshot) => {
    const prev = prevSnapshotRef.current;
    if (prev) {
      if (next.currentTrick.length > prev.currentTrick.length) {
        playCardDrop();
      }
      if (prev.phase !== 'TRICK_RESOLVE' && next.phase === 'TRICK_RESOLVE') {
        playTrickWin();
      }
      if (
        prev.phase !== 'ROUND_SUMMARY' &&
        prev.phase !== 'GAME_OVER' &&
        (next.phase === 'ROUND_SUMMARY' || next.phase === 'GAME_OVER')
      ) {
        playRoundComplete();
      }
    }
    prevSnapshotRef.current = next;
    setSnapshot(next);
    saveRoomCode(next.roomCode);
    setError(null);
  }, []);

  useEffect(() => {
    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      const savedCode = getSavedRoomCode();
      if (savedCode) {
        socket.emit(
          'room:reconnect',
          { roomCode: savedCode, sessionId: sessionIdRef.current },
          (res: AckResponse) => {
            if (res?.ok && res.snapshot) {
              applySnapshot(res.snapshot);
            } else {
              saveRoomCode(null);
            }
          }
        );
      }
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('room:state', (nextSnapshot: RoomSnapshot) => {
      applySnapshot(nextSnapshot);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [applySnapshot]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      saveSoundMuted(next);
      return next;
    });
  }, []);

  const handleCreateRoom = useCallback(
    (playerName: string, quickPlayBots = false, botCount?: number, handSize?: number) => {
      const socket = socketRef.current;
      if (!socket) return;
      savePlayerName(playerName);
      setBusy(true);
      setError(null);
      socket.emit(
        'room:create',
        {
          playerName,
          sessionId: sessionIdRef.current,
          quickPlayBots,
          botCount,
          handSize,
        },
        (res: AckResponse) => {
          setBusy(false);
          if (res?.ok && res.snapshot) {
            applySnapshot(res.snapshot);
          } else {
            setError(res?.error || 'Could not create room.');
          }
        }
      );
    },
    [applySnapshot]
  );

  const handleJoinRoom = useCallback(
    (playerName: string, roomCode: string) => {
      const socket = socketRef.current;
      if (!socket) return;
      savePlayerName(playerName);
      setBusy(true);
      setError(null);
      socket.emit(
        'room:join',
        {
          roomCode,
          playerName,
          sessionId: sessionIdRef.current,
        },
        (res: AckResponse) => {
          setBusy(false);
          if (res?.ok && res.snapshot) {
            applySnapshot(res.snapshot);
          } else {
            setError(res?.error || 'Could not join that room.');
          }
        }
      );
    },
    [applySnapshot]
  );

  const handleUpdateRules = useCallback(
    (partial: Partial<RuleConfig>) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit(
        'room:updateRules',
        {
          roomCode: snapshot.roomCode,
          sessionId: sessionIdRef.current,
          rules: partial,
        },
        (res: AckResponse) => {
          if (res && !res.ok && res.error) {
            setError(res.error);
          }
        }
      );
    },
    [snapshot]
  );

  const handleToggleBot = useCallback(
    (seatIndex: number) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit(
        'room:toggleBot',
        {
          roomCode: snapshot.roomCode,
          sessionId: sessionIdRef.current,
          seatIndex,
        },
        (res: AckResponse) => {
          if (res && !res.ok && res.error) {
            setError(res.error);
          }
        }
      );
    },
    [snapshot]
  );

  const handleFillBots = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('room:fillBots', {
      roomCode: snapshot.roomCode,
      sessionId: sessionIdRef.current,
    });
  }, [snapshot]);

  const handleStartGame = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit(
      'game:start',
      {
        roomCode: snapshot.roomCode,
        sessionId: sessionIdRef.current,
      },
      (res: AckResponse) => {
        if (res && !res.ok && res.error) {
          setError(res.error);
        }
      }
    );
  }, [snapshot]);

  const handlePlaceBid = useCallback(
    (bid: number) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit(
        'game:placeBid',
        {
          roomCode: snapshot.roomCode,
          sessionId: sessionIdRef.current,
          bid,
        },
        (res: AckResponse) => {
          if (res && !res.ok && res.error) {
            setError(res.error);
          }
        }
      );
    },
    [snapshot]
  );

  const handlePlayCard = useCallback(
    (cardId: string) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit(
        'game:playCard',
        {
          roomCode: snapshot.roomCode,
          sessionId: sessionIdRef.current,
          cardId,
        },
        (res: AckResponse) => {
          if (res && !res.ok && res.error) {
            setError(res.error);
          }
        }
      );
    },
    [snapshot]
  );

  const handleNextRound = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('game:nextRound', {
      roomCode: snapshot.roomCode,
      sessionId: sessionIdRef.current,
    });
  }, [snapshot]);

  const handleRestartMatch = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('game:restart', {
      roomCode: snapshot.roomCode,
      sessionId: sessionIdRef.current,
    });
  }, [snapshot]);

  const handleReturnToLobby = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('game:returnToLobby', {
      roomCode: snapshot.roomCode,
      sessionId: sessionIdRef.current,
    });
  }, [snapshot]);

  const handleLeaveRoom = useCallback(() => {
    if (socketRef.current && snapshot) {
      socketRef.current.emit('room:leave', {
        roomCode: snapshot.roomCode,
        sessionId: sessionIdRef.current,
      });
    }
    prevSnapshotRef.current = null;
    saveRoomCode(null);
    setSnapshot(null);
    setError(null);
    if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [snapshot]);

  const handleOpenSimulation = useCallback(() => {
    setSimMode(true);
  }, []);

  const handleExitSimulation = useCallback(() => {
    setSimMode(false);
    if (typeof window !== 'undefined' && window.location.search.includes('sim=')) {
      const params = new URLSearchParams(window.location.search);
      params.delete('sim');
      const nextQuery = params.toString();
      const nextUrl = nextQuery
        ? `${window.location.pathname}?${nextQuery}`
        : window.location.pathname;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  if (simMode) {
    return <BotSimulationLab onExit={handleExitSimulation} />;
  }

  if (!snapshot) {
    return (
      <TitleMenu
        initialName={initialName}
        initialRoomCode={initialUrlCode}
        connected={connected}
        busy={busy}
        error={error}
        onCreateRoom={(name) => handleCreateRoom(name, false)}
        onQuickPlayBots={(name, botCount, handSize) =>
          handleCreateRoom(name, true, botCount, handSize)
        }
        onJoinRoom={handleJoinRoom}
        onOpenSimulation={handleOpenSimulation}
      />
    );
  }

  if (snapshot.phase === 'LOBBY') {
    return (
      <RoomLobby
        snapshot={snapshot}
        error={error}
        onUpdateRules={handleUpdateRules}
        onToggleBot={handleToggleBot}
        onFillBots={handleFillBots}
        onStartGame={handleStartGame}
        onLeaveRoom={handleLeaveRoom}
      />
    );
  }

  return (
    <GameTable
      snapshot={snapshot}
      muted={muted}
      connected={connected}
      onToggleMute={handleToggleMute}
      onPlaceBid={handlePlaceBid}
      onPlayCard={handlePlayCard}
      onNextRound={handleNextRound}
      onRestartMatch={handleRestartMatch}
      onReturnToLobby={handleReturnToLobby}
      onLeaveRoom={handleLeaveRoom}
    />
  );
}
