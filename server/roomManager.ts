import type { Server } from 'socket.io';
import {
  BOT_PROFILES,
  DEFAULT_RULES,
  getDefaultHandSize,
  getMaxHandSize,
  type BotId,
  type BotProfile,
  type Card,
  type CompletedTrick,
  type GamePhase,
  type PlayerCount,
  type PublicSeat,
  type RoomSnapshot,
  type RoundScoreRow,
  type RoundSummary,
  type RuleConfig,
  type Suit,
  type TrickPlay,
} from '../src/shared/gameTypes.ts';
import {
  choosePersonalityBotBid,
  choosePersonalityBotCard,
  updateBotAdaptiveBias,
  type VoidObservation,
} from '../src/shared/botAI.ts';
import { getBotConfig, getEnabledBots } from '../src/shared/botTable.ts';
import {
  calculateRoundPoints,
  clampHandSize,
  dealRound,
  getForbiddenDealerBid,
  getLegalCardIds,
  isValidBid,
  resolveTrickWinner,
  sanitizeRuleConfig,
} from '../src/shared/ruleEngine.ts';

interface InternalSeat {
  seatIndex: number;
  sessionId: string | null;
  socketId: string | null;
  name: string;
  isBot: boolean;
  botId: BotId | null;
  connected: boolean;
  hand: Card[];
  bid: number | null;
  tricksWon: number;
  totalScore: number;
  lastRoundPoints: number | null;
}

interface InternalRoom {
  roomCode: string;
  hostSessionId: string;
  phase: GamePhase;
  rules: RuleConfig;
  roundNumber: number;
  currentHandSize: number;
  dealerIndex: number;
  activeTurnIndex: number;
  trumpSuit: Suit | null;
  turnedTrumpCard: Card | null;
  undealtCount: number;
  currentTrick: TrickPlay[];
  playedCardsThisRound: Card[];
  voidEvents: VoidObservation[];
  voidSeq: number;
  adaptiveBiases: Record<string, number>;
  trickNumber: number;
  trickWinnerSeatIndex: number | null;
  trickWinnerName: string | null;
  winningCardId: string | null;
  lastCompletedTrick: CompletedTrick | null;
  seats: InternalSeat[];
  roundHistory: RoundSummary[];
  pendingTimer: ReturnType<typeof setTimeout> | null;
  lastActivityAt: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const ROOM_IDLE_TTL_MS = 1000 * 60 * 45;

function createInitialAdaptiveBiases(): Record<string, number> {
  const biases: Record<string, number> = {};
  for (const bot of getEnabledBots()) {
    biases[bot.id] = bot.bidding.adaptive.enabled ? bot.bidding.adaptive.initialBias : 0;
  }
  return biases;
}

function createEmptySeat(seatIndex: number): InternalSeat {
  return {
    seatIndex,
    sessionId: null,
    socketId: null,
    name: '',
    isBot: false,
    botId: null,
    connected: false,
    hand: [],
    bid: null,
    tricksWon: 0,
    totalScore: 0,
    lastRoundPoints: null,
  };
}

function sanitizeDisplayName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 18);
  return cleaned || 'Player';
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private socketToRoom = new Map<string, { roomCode: string; sessionId: string }>();
  private io: Server;

  constructor(io: Server) {
    this.io = io;
    const cleanup = setInterval(() => this.pruneIdleRooms(), 1000 * 60 * 5);
    cleanup.unref();
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `R${Math.floor(100 + Math.random() * 899)}`;
  }

  private clearTimer(room: InternalRoom): void {
    if (room.pendingTimer) {
      clearTimeout(room.pendingTimer);
      room.pendingTimer = null;
    }
  }

  private pruneIdleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const hasConnectedHuman = room.seats.some((s) => !s.isBot && s.sessionId && s.connected);
      if (!hasConnectedHuman && now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        this.clearTimer(room);
        this.rooms.delete(code);
      }
    }
  }

  /**
   * Picks a random bot profile from the enabled bots in BOT_TABLE while excluding:
   * 1) Bots already seated at this table
   * 2) Any bot whose name matches any seated human player's name (case-insensitive)
   */
  private pickRandomBotProfile(room: InternalRoom, excludeSeatIndex?: number): BotProfile {
    const usedBotIds = new Set<BotId>();
    const humanNames = new Set<string>();

    for (const s of room.seats) {
      if (s.seatIndex === excludeSeatIndex) continue;
      if (s.isBot && s.botId) {
        usedBotIds.add(s.botId);
      } else if (!s.isBot && s.sessionId && s.name) {
        humanNames.add(s.name.trim().toLowerCase());
      }
    }

    const eligible = BOT_PROFILES.filter(
      (p) => !usedBotIds.has(p.id) && !humanNames.has(p.name.toLowerCase())
    );

    if (eligible.length > 0) {
      return eligible[Math.floor(Math.random() * eligible.length)];
    }

    // Fallback if somehow all names were exhausted
    const notSeated = BOT_PROFILES.filter((p) => !usedBotIds.has(p.id));
    if (notSeated.length > 0) {
      return notSeated[Math.floor(Math.random() * notSeated.length)];
    }
    return BOT_PROFILES[Math.floor(Math.random() * BOT_PROFILES.length)];
  }

  /**
   * Ensures no seated bot shares a name with a newly joined human player.
   */
  private resolveBotNameCollisions(room: InternalRoom): void {
    const humanNames = new Set(
      room.seats
        .filter((s) => !s.isBot && s.sessionId && s.name)
        .map((s) => s.name.trim().toLowerCase())
    );

    for (const seat of room.seats) {
      if (seat.isBot && humanNames.has(seat.name.trim().toLowerCase())) {
        const replacement = this.pickRandomBotProfile(room, seat.seatIndex);
        seat.botId = replacement.id;
        seat.name = replacement.name;
      }
    }
  }

  private buildSnapshot(room: InternalRoom, viewerSeatIndex: number): RoomSnapshot {
    const viewerSeat = room.seats[viewerSeatIndex];
    const ledSuit = room.currentTrick.length > 0 ? room.currentTrick[0].card.suit : null;
    const isMyTurn = room.activeTurnIndex === viewerSeatIndex;

    const legalCardIds =
      room.phase === 'PLAYING' && isMyTurn && viewerSeat
        ? getLegalCardIds(viewerSeat.hand, ledSuit)
        : [];

    const bids = room.seats.map((s) => s.bid);
    const forbiddenDealerBid =
      room.phase === 'BIDDING'
        ? getForbiddenDealerBid(
            room.currentHandSize,
            bids,
            room.activeTurnIndex,
            room.dealerIndex
          )
        : null;

    const totalBidsSoFar = room.seats.reduce((sum, s) => sum + (s.bid ?? 0), 0);
    const bidsSubmittedCount = room.seats.filter((s) => s.bid !== null).length;

    const publicSeats: PublicSeat[] = room.seats.map((s) => ({
      seatIndex: s.seatIndex,
      name: s.name,
      isBot: s.isBot,
      botId: s.botId,
      connected: s.isBot ? true : s.connected,
      isHost: s.sessionId !== null && s.sessionId === room.hostSessionId,
      cardCount: s.hand.length,
      bid: s.bid,
      tricksWon: s.tricksWon,
      totalScore: s.totalScore,
      lastRoundPoints: s.lastRoundPoints,
    }));

    let winnerNames: string[] = [];
    if (room.phase === 'GAME_OVER') {
      const topScore = Math.max(...room.seats.map((s) => s.totalScore));
      winnerNames = room.seats
        .filter((s) => s.totalScore === topScore)
        .map((s) => s.name);
    }

    return {
      roomCode: room.roomCode,
      phase: room.phase,
      rules: room.rules,
      roundNumber: room.roundNumber,
      totalRounds: room.rules.handSize,
      currentHandSize: room.currentHandSize,
      dealerIndex: room.dealerIndex,
      activeTurnIndex: room.activeTurnIndex,
      mySeatIndex: viewerSeatIndex,
      isHost: viewerSeat?.sessionId === room.hostSessionId,
      trumpSuit: room.trumpSuit,
      turnedTrumpCard: room.turnedTrumpCard,
      undealtCount: room.undealtCount,
      currentTrick: room.currentTrick,
      ledSuit,
      trickNumber: room.trickNumber,
      trickWinnerSeatIndex: room.trickWinnerSeatIndex,
      trickWinnerName: room.trickWinnerName,
      winningCardId: room.winningCardId,
      lastCompletedTrick: room.lastCompletedTrick,
      seats: publicSeats,
      myHand: viewerSeat ? viewerSeat.hand : [],
      legalCardIds,
      forbiddenDealerBid,
      totalBidsSoFar,
      bidsSubmittedCount,
      roundHistory: room.roundHistory,
      latestRoundSummary:
        room.roundHistory.length > 0
          ? room.roundHistory[room.roundHistory.length - 1]
          : null,
      winnerNames,
    };
  }

  private broadcastRoom(room: InternalRoom): void {
    room.lastActivityAt = Date.now();
    for (const seat of room.seats) {
      if (!seat.isBot && seat.socketId && seat.connected) {
        const snapshot = this.buildSnapshot(room, seat.seatIndex);
        this.io.to(seat.socketId).emit('room:state', snapshot);
      }
    }
  }

  private getRoomForSession(
    roomCode: string,
    sessionId: string
  ): { room: InternalRoom; seat: InternalSeat } | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) return null;
    const seat = room.seats.find((s) => s.sessionId === sessionId);
    if (!seat) return null;
    return { room, seat };
  }

  public createRoom(params: {
    playerName: string;
    sessionId: string;
    socketId: string;
    quickPlayBots?: boolean;
    botCount?: number;
    handSize?: number;
  }): { ok: true; snapshot: RoomSnapshot } | { ok: false; error: string } {
    const code = this.generateRoomCode();
    const name = sanitizeDisplayName(params.playerName);

    let rules: RuleConfig = { ...DEFAULT_RULES };
    if (params.quickPlayBots) {
      const clampedBots = Math.max(2, Math.min(5, Math.round(params.botCount ?? 3)));
      const maxPlayers = (clampedBots + 1) as PlayerCount;
      const handSize =
        typeof params.handSize === 'number'
          ? clampHandSize(maxPlayers, params.handSize)
          : getDefaultHandSize(maxPlayers);
      rules = {
        ...DEFAULT_RULES,
        maxPlayers,
        handSize,
      };
    }

    const seats: InternalSeat[] = Array.from({ length: rules.maxPlayers }, (_, idx) =>
      createEmptySeat(idx)
    );

    seats[0] = {
      ...seats[0],
      sessionId: params.sessionId,
      socketId: params.socketId,
      name,
      isBot: false,
      botId: null,
      connected: true,
    };

    const room: InternalRoom = {
      roomCode: code,
      hostSessionId: params.sessionId,
      phase: 'LOBBY',
      rules,
      roundNumber: 0,
      currentHandSize: rules.handSize,
      dealerIndex: 0,
      activeTurnIndex: 0,
      trumpSuit: null,
      turnedTrumpCard: null,
      undealtCount: 52,
      currentTrick: [],
      playedCardsThisRound: [],
      voidEvents: [],
      voidSeq: 0,
      adaptiveBiases: createInitialAdaptiveBiases(),
      trickNumber: 1,
      trickWinnerSeatIndex: null,
      trickWinnerName: null,
      winningCardId: null,
      lastCompletedTrick: null,
      seats,
      roundHistory: [],
      pendingTimer: null,
      lastActivityAt: Date.now(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(params.socketId, {
      roomCode: code,
      sessionId: params.sessionId,
    });

    if (params.quickPlayBots) {
      this.fillEmptySeatsWithBots(room);
      this.beginMatch(room);
    }

    const snapshot = this.buildSnapshot(room, 0);
    this.broadcastRoom(room);
    return { ok: true, snapshot };
  }

  public joinRoom(params: {
    roomCode: string;
    playerName: string;
    sessionId: string;
    socketId: string;
  }): { ok: true; snapshot: RoomSnapshot } | { ok: false; error: string } {
    const code = params.roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Room "${code}" was not found.` };
    }

    const name = sanitizeDisplayName(params.playerName);

    const existingSeat = room.seats.find((s) => s.sessionId === params.sessionId);
    if (existingSeat) {
      existingSeat.socketId = params.socketId;
      existingSeat.connected = true;
      if (room.phase === 'LOBBY' && name) {
        existingSeat.name = name;
        this.resolveBotNameCollisions(room);
      }
      this.socketToRoom.set(params.socketId, {
        roomCode: code,
        sessionId: params.sessionId,
      });
      const snapshot = this.buildSnapshot(room, existingSeat.seatIndex);
      this.broadcastRoom(room);
      return { ok: true, snapshot };
    }

    if (room.phase !== 'LOBBY') {
      return {
        ok: false,
        error: 'This table is already mid-hand. Ask the host to return to the lobby.',
      };
    }

    // Prefer first empty seat; if all seats are filled with bots, prefer replacing a bot matching this human's name
    let targetSeat = room.seats.find((s) => !s.sessionId && !s.isBot);
    if (!targetSeat) {
      const matchingBot = room.seats.find(
        (s) => s.isBot && s.name.trim().toLowerCase() === name.toLowerCase()
      );
      if (matchingBot) {
        targetSeat = matchingBot;
      } else {
        const botSeats = room.seats.filter((s) => s.isBot);
        targetSeat = botSeats[botSeats.length - 1];
      }
    }

    if (!targetSeat) {
      return {
        ok: false,
        error: `Room ${code} is full (${room.rules.maxPlayers}/${room.rules.maxPlayers} players).`,
      };
    }

    targetSeat.sessionId = params.sessionId;
    targetSeat.socketId = params.socketId;
    targetSeat.name = name;
    targetSeat.isBot = false;
    targetSeat.botId = null;
    targetSeat.connected = true;

    this.resolveBotNameCollisions(room);

    this.socketToRoom.set(params.socketId, {
      roomCode: code,
      sessionId: params.sessionId,
    });

    const snapshot = this.buildSnapshot(room, targetSeat.seatIndex);
    this.broadcastRoom(room);
    return { ok: true, snapshot };
  }

  public reconnectRoom(params: {
    roomCode: string;
    sessionId: string;
    socketId: string;
  }): { ok: true; snapshot: RoomSnapshot } | { ok: false; error: string } {
    const code = params.roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room expired or closed.' };
    }
    const seat = room.seats.find((s) => s.sessionId === params.sessionId);
    if (!seat) {
      return { ok: false, error: 'Seat not found in this room.' };
    }

    seat.socketId = params.socketId;
    seat.connected = true;
    this.socketToRoom.set(params.socketId, {
      roomCode: code,
      sessionId: params.sessionId,
    });

    const snapshot = this.buildSnapshot(room, seat.seatIndex);
    this.broadcastRoom(room);
    return { ok: true, snapshot };
  }

  public updateRules(
    roomCode: string,
    sessionId: string,
    partial: Partial<RuleConfig>
  ): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room } = found;

    if (room.hostSessionId !== sessionId) {
      return { ok: false, error: 'Only the host can change table rules.' };
    }
    if (room.phase !== 'LOBBY') {
      return { ok: false, error: 'Return to the lobby before changing rules.' };
    }

    const prevMaxPlayers = room.rules.maxPlayers;
    const prevHandSize = room.rules.handSize;

    if (partial.maxPlayers && partial.maxPlayers < prevMaxPlayers) {
      const humanCount = room.seats.filter((s) => !s.isBot && s.sessionId !== null).length;
      if (humanCount > partial.maxPlayers) {
        return {
          ok: false,
          error: `Cannot shrink to ${partial.maxPlayers} seats while ${humanCount} players are seated.`,
        };
      }
    }

    const nextPartial = { ...partial };
    if (
      partial.maxPlayers &&
      partial.maxPlayers !== prevMaxPlayers &&
      partial.handSize === undefined
    ) {
      const newMax = getMaxHandSize(partial.maxPlayers);
      const oldDefault = getDefaultHandSize(prevMaxPlayers);
      if (prevHandSize === oldDefault || prevHandSize > newMax) {
        nextPartial.handSize = getDefaultHandSize(partial.maxPlayers);
      }
    }

    const nextRules = sanitizeRuleConfig(nextPartial, room.rules);

    if (nextRules.maxPlayers !== prevMaxPlayers) {
      const humans = room.seats.filter((s) => !s.isBot && s.sessionId !== null);
      const bots = room.seats.filter((s) => s.isBot);
      const resized: InternalSeat[] = [];

      for (const h of humans) {
        resized.push({ ...h, seatIndex: resized.length });
      }
      for (const b of bots) {
        if (resized.length < nextRules.maxPlayers) {
          resized.push({ ...b, seatIndex: resized.length });
        }
      }
      while (resized.length < nextRules.maxPlayers) {
        resized.push(createEmptySeat(resized.length));
      }
      room.seats = resized;
    }

    room.rules = nextRules;
    room.currentHandSize = nextRules.handSize;
    this.broadcastRoom(room);
    return { ok: true };
  }

  public toggleBot(
    roomCode: string,
    sessionId: string,
    seatIndex: number
  ): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room } = found;

    if (room.hostSessionId !== sessionId) {
      return { ok: false, error: 'Only the host can manage bots.' };
    }
    if (room.phase !== 'LOBBY') {
      return { ok: false, error: 'Bots can only be changed in the lobby.' };
    }

    const seat = room.seats[seatIndex];
    if (!seat) return { ok: false, error: 'Invalid seat.' };

    if (!seat.isBot && seat.sessionId !== null) {
      return { ok: false, error: 'That seat is occupied by a human player.' };
    }

    if (seat.isBot) {
      room.seats[seatIndex] = createEmptySeat(seatIndex);
    } else {
      const profile = this.pickRandomBotProfile(room);
      room.seats[seatIndex] = {
        ...createEmptySeat(seatIndex),
        isBot: true,
        botId: profile.id,
        connected: true,
        name: profile.name,
      };
    }

    this.broadcastRoom(room);
    return { ok: true };
  }

  public fillEmptySeatsWithBots(room: InternalRoom): void {
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (!s.isBot && s.sessionId === null) {
        const profile = this.pickRandomBotProfile(room);
        room.seats[i] = {
          ...createEmptySeat(i),
          isBot: true,
          botId: profile.id,
          connected: true,
          name: profile.name,
        };
      }
    }
  }

  public fillBotsAction(roomCode: string, sessionId: string): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room } = found;
    if (room.hostSessionId !== sessionId || room.phase !== 'LOBBY') {
      return { ok: false, error: 'Only the host can add bots in the lobby.' };
    }
    this.fillEmptySeatsWithBots(room);
    this.broadcastRoom(room);
    return { ok: true };
  }

  private beginMatch(room: InternalRoom): void {
    this.clearTimer(room);
    room.roundNumber = 1;
    room.dealerIndex = 0;
    room.roundHistory = [];
    room.adaptiveBiases = createInitialAdaptiveBiases();
    for (const s of room.seats) {
      s.totalScore = 0;
      s.lastRoundPoints = null;
    }
    this.startRound(room);
  }

  private startRound(room: InternalRoom): void {
    this.clearTimer(room);
    const deal = dealRound(room.rules, room.roundNumber);
    room.currentHandSize = deal.handSize;
    room.trumpSuit = deal.trumpSuit;
    room.turnedTrumpCard = deal.turnedTrumpCard;
    room.undealtCount = deal.undealtCount;
    room.currentTrick = [];
    room.playedCardsThisRound = [];
    room.voidEvents = [];
    room.voidSeq = 0;
    room.trickNumber = 1;
    room.trickWinnerSeatIndex = null;
    room.trickWinnerName = null;
    room.winningCardId = null;
    room.lastCompletedTrick = null;

    for (let i = 0; i < room.seats.length; i++) {
      room.seats[i].hand = deal.hands[i] ?? [];
      room.seats[i].bid = null;
      room.seats[i].tricksWon = 0;
      room.seats[i].lastRoundPoints = null;
    }

    room.phase = 'BIDDING';
    room.activeTurnIndex = (room.dealerIndex + 1) % room.rules.maxPlayers;

    this.broadcastRoom(room);
    this.scheduleBotIfNeeded(room);
  }

  public startGame(roomCode: string, sessionId: string): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room } = found;

    if (room.hostSessionId !== sessionId) {
      return { ok: false, error: 'Only the host can start the hand.' };
    }
    if (room.phase !== 'LOBBY') {
      return { ok: false, error: 'Game is already running.' };
    }

    this.fillEmptySeatsWithBots(room);
    this.beginMatch(room);
    return { ok: true };
  }

  public placeBid(
    roomCode: string,
    sessionId: string,
    bid: number
  ): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room, seat } = found;

    if (room.phase !== 'BIDDING') {
      return { ok: false, error: 'Bidding is not active.' };
    }
    if (seat.seatIndex !== room.activeTurnIndex) {
      return { ok: false, error: 'It is not your turn to bid.' };
    }

    return this.applyBid(room, seat.seatIndex, bid);
  }

  private applyBid(
    room: InternalRoom,
    seatIndex: number,
    bid: number
  ): { ok: boolean; error?: string } {
    const bids = room.seats.map((s) => s.bid);
    const forbidden = getForbiddenDealerBid(
      room.currentHandSize,
      bids,
      seatIndex,
      room.dealerIndex
    );

    if (!isValidBid(bid, room.currentHandSize, forbidden)) {
      if (forbidden !== null && bid === forbidden) {
        return {
          ok: false,
          error: `Dealer cannot bid ${forbidden} (total bids cannot equal ${room.currentHandSize}).`,
        };
      }
      return { ok: false, error: `Bid must be between 0 and ${room.currentHandSize}.` };
    }

    room.seats[seatIndex].bid = bid;

    const allBid = room.seats.every((s) => s.bid !== null);
    if (allBid) {
      room.phase = 'PLAYING';
      room.activeTurnIndex = (room.dealerIndex + 1) % room.rules.maxPlayers;
    } else {
      room.activeTurnIndex = (seatIndex + 1) % room.rules.maxPlayers;
    }

    this.broadcastRoom(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public playCard(
    roomCode: string,
    sessionId: string,
    cardId: string
  ): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room, seat } = found;

    if (room.phase !== 'PLAYING') {
      return { ok: false, error: 'Cards cannot be played right now.' };
    }
    if (seat.seatIndex !== room.activeTurnIndex) {
      return { ok: false, error: 'Wait for your turn to play.' };
    }

    return this.applyCardPlay(room, seat.seatIndex, cardId);
  }

  private recordVoidIfObserved(
    room: InternalRoom,
    seatIndex: number,
    ledSuit: Suit | null,
    playedSuit: Suit
  ): void {
    if (!ledSuit || playedSuit === ledSuit) return;
    room.voidSeq += 1;
    // Remove prior entry for same (seatIndex, suit) so recency stays accurate
    room.voidEvents = room.voidEvents.filter(
      (ev) => !(ev.seatIndex === seatIndex && ev.suit === ledSuit)
    );
    room.voidEvents.push({
      seatIndex,
      suit: ledSuit,
      seq: room.voidSeq,
    });
  }

  private applyCardPlay(
    room: InternalRoom,
    seatIndex: number,
    cardId: string
  ): { ok: boolean; error?: string } {
    const seat = room.seats[seatIndex];
    const cardIdx = seat.hand.findIndex((c) => c.id === cardId);
    if (cardIdx === -1) {
      return { ok: false, error: 'Card not found in your hand.' };
    }

    const ledSuit = room.currentTrick.length > 0 ? room.currentTrick[0].card.suit : null;
    const legalIds = getLegalCardIds(seat.hand, ledSuit);
    if (!legalIds.includes(cardId)) {
      return {
        ok: false,
        error: ledSuit ? `You must follow ${ledSuit}.` : 'That card cannot be played.',
      };
    }

    const [playedCard] = seat.hand.splice(cardIdx, 1);
    room.playedCardsThisRound.push(playedCard);
    this.recordVoidIfObserved(room, seat.seatIndex, ledSuit, playedCard.suit);

    room.currentTrick.push({
      seatIndex: seat.seatIndex,
      playerName: seat.name,
      card: playedCard,
    });

    if (room.currentTrick.length < room.rules.maxPlayers) {
      room.activeTurnIndex = (seatIndex + 1) % room.rules.maxPlayers;
      this.broadcastRoom(room);
      this.scheduleBotIfNeeded(room);
      return { ok: true };
    }

    const winningPlay = resolveTrickWinner(room.currentTrick, room.trumpSuit);
    room.phase = 'TRICK_RESOLVE';
    room.trickWinnerSeatIndex = winningPlay.seatIndex;
    room.trickWinnerName = winningPlay.playerName;
    room.winningCardId = winningPlay.card.id;
    this.broadcastRoom(room);

    this.clearTimer(room);
    room.pendingTimer = setTimeout(() => {
      room.pendingTimer = null;
      this.completeTrick(room, winningPlay);
    }, 1150);

    return { ok: true };
  }

  private completeTrick(room: InternalRoom, winningPlay: TrickPlay): void {
    const winnerSeat = room.seats[winningPlay.seatIndex];
    if (!winnerSeat) return;

    winnerSeat.tricksWon += 1;
    room.lastCompletedTrick = {
      trickNumber: room.trickNumber,
      plays: [...room.currentTrick],
      winnerSeatIndex: winningPlay.seatIndex,
      winnerName: winningPlay.playerName,
      winningCardId: winningPlay.card.id,
    };

    room.currentTrick = [];
    room.trickWinnerSeatIndex = null;
    room.trickWinnerName = null;
    room.winningCardId = null;

    const handComplete = room.seats.every((s) => s.hand.length === 0);
    if (handComplete) {
      const rows: RoundScoreRow[] = room.seats.map((s) => {
        const bid = s.bid ?? 0;
        const pts = calculateRoundPoints(bid, s.tricksWon);
        s.lastRoundPoints = pts;
        s.totalScore += pts;

        // Update adaptive bidding bias for any bot with adaptive bidding enabled
        if (s.isBot && s.botId) {
          const cfg = getBotConfig(s.botId);
          if (cfg.bidding.adaptive.enabled) {
            const prevBias = room.adaptiveBiases[s.botId] ?? cfg.bidding.adaptive.initialBias;
            room.adaptiveBiases[s.botId] = updateBotAdaptiveBias(
              s.botId,
              prevBias,
              bid,
              s.tricksWon
            );
          }
        }

        return {
          seatIndex: s.seatIndex,
          name: s.name,
          isBot: s.isBot,
          bid,
          tricksWon: s.tricksWon,
          madeBid: s.tricksWon === bid,
          roundPoints: pts,
          totalScore: s.totalScore,
        };
      });

      room.roundHistory.push({
        roundNumber: room.roundNumber,
        handSize: room.currentHandSize,
        trumpSuit: room.trumpSuit,
        dealerName: room.seats[room.dealerIndex]?.name ?? 'Dealer',
        rows,
      });

      room.phase =
        room.currentHandSize <= 1 || room.roundNumber >= room.rules.handSize
          ? 'GAME_OVER'
          : 'ROUND_SUMMARY';
      this.broadcastRoom(room);
      return;
    }

    room.trickNumber += 1;
    room.phase = 'PLAYING';
    room.activeTurnIndex = winningPlay.seatIndex;
    this.broadcastRoom(room);
    this.scheduleBotIfNeeded(room);
  }

  private scheduleBotIfNeeded(room: InternalRoom): void {
    if (room.phase !== 'BIDDING' && room.phase !== 'PLAYING') return;
    const activeSeat = room.seats[room.activeTurnIndex];
    if (!activeSeat || !activeSeat.isBot) return;

    const botId: BotId = activeSeat.botId ?? getEnabledBots()[0].id;

    this.clearTimer(room);
    const delay = 620 + Math.floor(Math.random() * 260);
    room.pendingTimer = setTimeout(() => {
      room.pendingTimer = null;
      if (room.phase === 'BIDDING' && room.activeTurnIndex === activeSeat.seatIndex) {
        const bids = room.seats.map((s) => s.bid);
        const forbidden = getForbiddenDealerBid(
          room.currentHandSize,
          bids,
          activeSeat.seatIndex,
          room.dealerIndex
        );
        const cfg = getBotConfig(botId);
        const chosenBid = choosePersonalityBotBid({
          botId,
          seatIndex: activeSeat.seatIndex,
          hand: activeSeat.hand,
          trumpSuit: room.trumpSuit,
          turnedTrumpCard: room.turnedTrumpCard,
          handSize: room.currentHandSize,
          playerCount: room.rules.maxPlayers,
          forbiddenBid: forbidden,
          previousBids: bids,
          adaptiveBias: room.adaptiveBiases[botId] ?? cfg.bidding.adaptive.initialBias,
        });
        this.applyBid(room, activeSeat.seatIndex, chosenBid);
      } else if (room.phase === 'PLAYING' && room.activeTurnIndex === activeSeat.seatIndex) {
        const ledSuit = room.currentTrick.length > 0 ? room.currentTrick[0].card.suit : null;
        const legalIds = getLegalCardIds(activeSeat.hand, ledSuit);
        const chosenCard = choosePersonalityBotCard({
          botId,
          seatIndex: activeSeat.seatIndex,
          hand: activeSeat.hand,
          legalCardIds: legalIds,
          currentTrick: room.currentTrick,
          playedCardsThisRound: room.playedCardsThisRound,
          turnedTrumpCard: room.turnedTrumpCard,
          trumpSuit: room.trumpSuit,
          seats: room.seats.map((s) => ({
            seatIndex: s.seatIndex,
            cardCount: s.hand.length,
            bid: s.bid,
            tricksWon: s.tricksWon,
          })),
          voidEvents: room.voidEvents,
          handSize: room.currentHandSize,
        });
        if (chosenCard) {
          this.applyCardPlay(room, activeSeat.seatIndex, chosenCard.id);
        }
      }
    }, delay);
  }

  public nextRound(roomCode: string, sessionId: string): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room } = found;

    if (room.hostSessionId !== sessionId) {
      return { ok: false, error: 'Only the host can deal the next round.' };
    }
    if (room.phase !== 'ROUND_SUMMARY') {
      return { ok: false, error: 'Round is not complete yet.' };
    }

    room.roundNumber += 1;
    room.dealerIndex = (room.dealerIndex + 1) % room.rules.maxPlayers;
    this.startRound(room);
    return { ok: true };
  }

  public restartMatch(roomCode: string, sessionId: string): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room } = found;

    if (room.hostSessionId !== sessionId) {
      return { ok: false, error: 'Only the host can restart the match.' };
    }

    this.fillEmptySeatsWithBots(room);
    this.beginMatch(room);
    return { ok: true };
  }

  public returnToLobby(roomCode: string, sessionId: string): { ok: boolean; error?: string } {
    const found = this.getRoomForSession(roomCode, sessionId);
    if (!found) return { ok: false, error: 'Room not found.' };
    const { room } = found;

    if (room.hostSessionId !== sessionId) {
      return { ok: false, error: 'Only the host can return the table to the lobby.' };
    }

    this.clearTimer(room);
    room.phase = 'LOBBY';
    room.currentTrick = [];
    room.playedCardsThisRound = [];
    room.voidEvents = [];
    room.voidSeq = 0;
    room.turnedTrumpCard = null;
    room.trumpSuit = null;
    room.trickWinnerSeatIndex = null;
    room.trickWinnerName = null;
    room.winningCardId = null;
    room.lastCompletedTrick = null;
    room.roundNumber = 0;
    room.currentHandSize = room.rules.handSize;
    room.roundHistory = [];
    for (const s of room.seats) {
      s.hand = [];
      s.bid = null;
      s.tricksWon = 0;
      s.totalScore = 0;
      s.lastRoundPoints = null;
    }

    this.broadcastRoom(room);
    return { ok: true };
  }

  public leaveRoom(roomCode: string, sessionId: string, socketId: string): void {
    const found = this.getRoomForSession(roomCode, sessionId);
    this.socketToRoom.delete(socketId);
    if (!found) return;
    const { room, seat } = found;

    if (room.phase === 'LOBBY') {
      room.seats[seat.seatIndex] = createEmptySeat(seat.seatIndex);
      if (room.hostSessionId === sessionId) {
        const nextHuman = room.seats.find((s) => !s.isBot && s.sessionId !== null);
        if (nextHuman && nextHuman.sessionId) {
          room.hostSessionId = nextHuman.sessionId;
        } else {
          this.clearTimer(room);
          this.rooms.delete(room.roomCode);
          return;
        }
      }
    } else {
      const replacement = this.pickRandomBotProfile(room, seat.seatIndex);
      seat.isBot = true;
      seat.botId = replacement.id;
      seat.sessionId = null;
      seat.socketId = null;
      seat.connected = true;
      seat.name = replacement.name;

      const remainingHuman = room.seats.find((s) => !s.isBot && s.sessionId !== null);
      if (!remainingHuman) {
        this.clearTimer(room);
        this.rooms.delete(room.roomCode);
        return;
      }
      if (room.hostSessionId === sessionId && remainingHuman.sessionId) {
        room.hostSessionId = remainingHuman.sessionId;
      }
      this.scheduleBotIfNeeded(room);
    }

    this.broadcastRoom(room);
  }

  public handleDisconnect(socketId: string): void {
    const mapping = this.socketToRoom.get(socketId);
    if (!mapping) return;
    this.socketToRoom.delete(socketId);

    const found = this.getRoomForSession(mapping.roomCode, mapping.sessionId);
    if (!found) return;
    const { room, seat } = found;

    if (seat.socketId === socketId) {
      seat.connected = false;
      seat.socketId = null;
      this.broadcastRoom(room);
    }
  }
}
