// Room Durable Object: room state, WebSocket hub, and game state machine.

import type { Env } from './env';
import type { Room, Round, Submission, Player, RoomMode } from './types';
import { extractToken, generateRoomCode, generateToken } from './auth';
import { registerRoom } from './admin';
import { detectSource } from './parse/types';
import { parseNetease } from './parse/netease';
import { parseBilibili } from './parse/bilibili';
import { parseSpotify } from './parse/spotify';

const KEY_ROOM = 'room';
const KEY_PLAYERS = 'players';
const KEY_ROUNDS = 'rounds';
const KEY_SUBMISSIONS = 'submissions';
const KEY_PLAY_START = 'play_start';
const KEY_GAME_TIMER = 'game_timer';
const IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000;
const AUTO_REVEAL_MS = 20 * 1000;
const AUTO_NEXT_MS = 10 * 1000;

type PlayStart = { submissionId: string; serverTimestamp: number };
type GameTimer = { action: 'reveal' | 'next'; dueAt: number; submissionId: string };

type PublicRoom = Omit<Room, 'hostToken' | 'playerOnlineMap'> & {
  isHost: boolean;
  playerOnlineMap: Record<string, { online: boolean; lastHeartbeat: number }>;
};

type PlayerView = Omit<Player, 'playerToken' | 'submissions' | 'guessResults'> & {
  isHost: boolean;
  isSelf: boolean;
  submissions: string[];
  guessResults: Player['guessResults'];
};

type RoundView = Omit<Round, 'submissions' | 'playOrder' | 'decoySlotIds'>;

interface QueueSlot {
  slotId: string;
  state: 'queued' | 'playing';
}

type SubmissionView = Omit<Submission, 'playerToken' | 'votes' | 'audioExpiresAt'> & {
  playerId: string;
  votes?: Record<string, string>;
  voteCount: number;
  myVote?: string;
  isMine: boolean;
};

interface PlayStatePayload {
  submissionId: string;
  serverTimestamp: number;
  playableUrl: string;
  trackName: string;
  artist: string;
  coverUrl: string;
  durationSec: number;
  submitterId?: string;
  isMine: boolean;
  revealAt?: number;
  nextAt?: number;
}

type WSMsg =
  | { type: 'state_sync'; room: PublicRoom; players: PlayerView[]; currentRound: RoundView | null; submissions: SubmissionView[]; queueSlots: QueueSlot[]; playState: PlayStatePayload | null; voteCounts: Record<string, number>; myVote: string | null }
  | { type: 'round_started'; round: RoundView }
  | { type: 'round_ended'; round: RoundView }
  | { type: 'submission_window_closed'; roundNumber: number }
  | { type: 'submission_added'; submission: SubmissionView; roundNumber: number }
  | ({ type: 'play_started' } & PlayStatePayload)
  | { type: 'revealed'; submissionId: string; playerId: string; trackName: string; artist: string; coverUrl: string }
  | { type: 'vote_cast'; submissionId: string; voterId: string; voteCount: number }
  | { type: 'reveal_result'; submissionId: string; submitterId: string; votes: Record<string, string>; correctVoters: string[] }
  | { type: 'player_joined'; player: PlayerView }
  | { type: 'player_left'; playerId: string }
  | { type: 'player_reconnected'; player: PlayerView }
  | { type: 'next_song'; roundNumber: number }
  | { type: 'error'; message: string };

interface WSClient {
  ws: WebSocket;
  playerToken: string;
}

function json(data: unknown, headers: Record<string, string>, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers });
}

function makePlayerId(): string {
  return `p_${generateToken(12)}`;
}

function makeSubmissionId(): string {
  return `sub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] % maxExclusive;
}

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export class RoomDO implements DurableObject {
  state: DurableObjectState;
  env: Env;
  clients: Set<WSClient> = new Set();

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.state.blockConcurrencyWhile(async () => {
      const room = await this.getRoom();
      if (room && room.status !== 'ended') await this.scheduleNextAlarm(room);
    });
  }

  async alarm(): Promise<void> {
    const room = await this.getRoom();
    if (!room) return;

    const timer = await this.getGameTimer();
    if (timer && timer.dueAt <= Date.now()) {
      await this.state.storage.delete(KEY_GAME_TIMER);
      if (timer.action === 'reveal') {
        await this.revealSubmission(timer.submissionId);
      } else {
        await this.advanceToNextSong();
      }
      return;
    }

    const idleMs = Date.now() - room.lastActivityAt;
    if (room.status !== 'ended' && idleMs < IDLE_TIMEOUT_MS) {
      await this.scheduleNextAlarm(room);
      return;
    }

    this.broadcast({ type: 'error', message: '房间已闲置 24 小时，自动归档' });
    for (const c of this.clients) {
      try { c.ws.close(); } catch {}
    }
    this.clients.clear();
    await this.state.storage.deleteAll();
  }

  async getRoom(): Promise<Room | null> {
    return (await this.state.storage.get<Room>(KEY_ROOM)) ?? null;
  }

  async putRoom(room: Room): Promise<void> {
    room.lastActivityAt = Date.now();
    await this.state.storage.put(KEY_ROOM, room);
    await this.scheduleNextAlarm(room);
  }

  async getGameTimer(): Promise<GameTimer | null> {
    return (await this.state.storage.get<GameTimer>(KEY_GAME_TIMER)) ?? null;
  }

  async setGameTimer(timer: GameTimer): Promise<void> {
    await this.state.storage.put(KEY_GAME_TIMER, timer);
    const room = await this.getRoom();
    if (room) await this.scheduleNextAlarm(room, timer);
  }

  async clearGameTimer(): Promise<void> {
    await this.state.storage.delete(KEY_GAME_TIMER);
    const room = await this.getRoom();
    if (room) await this.scheduleNextAlarm(room, null);
  }

  async scheduleNextAlarm(room: Room, knownTimer?: GameTimer | null): Promise<void> {
    if (room.status === 'ended') return;
    const timer = knownTimer === undefined ? await this.getGameTimer() : knownTimer;
    const idleAt = room.lastActivityAt + IDLE_TIMEOUT_MS;
    const dueAt = timer ? Math.min(timer.dueAt, idleAt) : idleAt;
    await this.state.storage.setAlarm(dueAt);
  }

  async getPlayers(): Promise<Map<string, Player>> {
    const obj = await this.state.storage.get<Record<string, Player>>(KEY_PLAYERS);
    return new Map(obj ? Object.entries(obj) : []);
  }

  async putPlayers(players: Map<string, Player>): Promise<void> {
    await this.state.storage.put(KEY_PLAYERS, Object.fromEntries(players));
  }

  async getRounds(): Promise<Round[]> {
    return (await this.state.storage.get<Round[]>(KEY_ROUNDS)) || [];
  }

  async putRounds(rounds: Round[]): Promise<void> {
    await this.state.storage.put(KEY_ROUNDS, rounds);
  }

  async getSubmissions(): Promise<Map<string, Submission>> {
    const obj = await this.state.storage.get<Record<string, Submission>>(KEY_SUBMISSIONS);
    return new Map(obj ? Object.entries(obj) : []);
  }

  async putSubmissions(submissions: Map<string, Submission>): Promise<void> {
    await this.state.storage.put(KEY_SUBMISSIONS, Object.fromEntries(submissions));
  }

  broadcast(msg: WSMsg, exceptToken?: string): void {
    const text = JSON.stringify(msg);
    for (const c of this.clients) {
      if (exceptToken && c.playerToken === exceptToken) continue;
      try { c.ws.send(text); } catch { this.clients.delete(c); }
    }
  }

  sendTo(playerToken: string, msg: WSMsg): void {
    const text = JSON.stringify(msg);
    for (const c of this.clients) {
      if (c.playerToken === playerToken) {
        try { c.ws.send(text); } catch { this.clients.delete(c); }
      }
    }
  }

  playerView(player: Player, room: Room, viewerToken?: string): PlayerView {
    const { playerToken: _token, ...rest } = player;
    const isSelf = player.playerToken === viewerToken;
    return {
      ...rest,
      isHost: player.playerToken === room.hostToken,
      isSelf,
      submissions: isSelf ? player.submissions : [],
      guessResults: isSelf ? player.guessResults : [],
    };
  }

  publicRoom(room: Room, players: Map<string, Player>, viewerToken: string): PublicRoom {
    const { hostToken: _hostToken, playerOnlineMap: _onlineMap, ...rest } = room;
    const playerOnlineMap: PublicRoom['playerOnlineMap'] = {};
    for (const [token, state] of Object.entries(room.playerOnlineMap)) {
      const p = players.get(token);
      if (p) playerOnlineMap[p.playerId] = state;
    }
    return { ...rest, isHost: viewerToken === room.hostToken, playerOnlineMap };
  }

  roundView(round: Round | null): RoundView | null {
    if (!round) return null;
    const { submissions: _submissions, playOrder: _playOrder, decoySlotIds: _decoySlotIds, ...view } = round;
    return view;
  }

  ensureRoundQueue(round: Round): void {
    if (!round.playOrder) round.playOrder = shuffled(round.submissions);
    if (!round.decoySlotIds) {
      const decoyCount = 2 + randomInt(2);
      round.decoySlotIds = Array.from({ length: decoyCount }, (_, index) => `blind_${round.roundNumber}_${index}_${generateToken(4)}`);
    }
  }

  buildQueueSlots(round: Round | null, submissions: Map<string, Submission>): QueueSlot[] {
    if (!round || round.status !== 'playing') return [];
    this.ensureRoundQueue(round);
    const realSlots = (round.playOrder || [])
      .map((submissionId, index) => ({ sub: submissions.get(submissionId), index }))
      .filter(({ sub }) => sub && sub.state !== 'revealed')
      .map(({ sub, index }) => ({
        slotId: `slot_${round.roundNumber}_${index}`,
        state: sub!.state === 'playing' ? 'playing' as const : 'queued' as const,
      }));
    const decoySlots = (round.decoySlotIds || []).map((slotId) => ({ slotId, state: 'queued' as const }));
    return [...realSlots, ...decoySlots];
  }

  canViewSubmission(s: Submission, room: Room, viewerToken: string, playingSubmissionId?: string): boolean {
    if (s.state === 'revealed' || s.submissionId === playingSubmissionId || s.playerToken === viewerToken) return true;
    return room.mode === 'A' && viewerToken === room.hostToken;
  }

  buildSubmissionView(s: Submission, room: Room, viewerToken: string, viewerId: string | null): SubmissionView {
    const isHost = viewerToken === room.hostToken;
    const isMine = s.playerToken === viewerToken;
    const isRevealed = s.state === 'revealed';
    const showSong = isRevealed || isMine || (room.mode === 'A' && isHost);
    const showSubmitter = isRevealed || isMine || (room.mode === 'A' && isHost);

    return {
      submissionId: s.submissionId,
      playerId: showSubmitter ? s.playerId : '??',
      source: s.source,
      sourceUrl: showSong ? s.sourceUrl : '',
      resolvedAudioUrl: showSong ? s.resolvedAudioUrl : null,
      trackName: showSong ? s.trackName : '???',
      artist: showSong ? s.artist : '',
      durationSec: s.durationSec,
      coverUrl: showSong ? s.coverUrl : '',
      state: s.state,
      submittedAt: s.submittedAt,
      guessResults: isRevealed ? s.guessResults : [],
      votes: isRevealed ? { ...s.votes } : undefined,
      voteCount: Object.keys(s.votes).length,
      myVote: viewerId ? s.votes[viewerId] : undefined,
      isMine,
    };
  }

  buildPlayStateView(
    sub: Submission,
    room: Room,
    viewerToken: string,
    serverTimestamp: number,
    timer: GameTimer | null,
  ): PlayStatePayload {
    const isHost = viewerToken === room.hostToken;
    const isMine = sub.playerToken === viewerToken;
    const showInfo = sub.state === 'revealed' || isMine || (room.mode === 'A' && isHost);
    return {
      submissionId: sub.submissionId,
      serverTimestamp,
      playableUrl: sub.resolvedAudioUrl || '',
      trackName: showInfo ? sub.trackName : '???',
      artist: showInfo ? sub.artist : '',
      coverUrl: showInfo ? sub.coverUrl : '',
      durationSec: sub.durationSec,
      submitterId: sub.state === 'revealed' ? sub.playerId : undefined,
      isMine,
      revealAt: timer?.action === 'reveal' ? timer.dueAt : undefined,
      nextAt: timer?.action === 'next' ? timer.dueAt : undefined,
    };
  }

  async parseSubmissionUrl(sourceUrl: string) {
    const source = detectSource(sourceUrl);
    if (!source) throw new Error('不支持的链接来源，仅支持网易云/B站/Spotify');
    switch (source) {
      case 'netease':
        return parseNetease(sourceUrl, this.env);
      case 'bilibili':
        return parseBilibili(sourceUrl, this.env);
      case 'spotify':
        return parseSpotify(sourceUrl, this.env);
    }
  }

  async broadcastState(exceptToken?: string): Promise<void> {
    const room = await this.getRoom();
    if (!room) return;
    const players = await this.getPlayers();
    const rounds = await this.getRounds();
    const submissions = await this.getSubmissions();
    const currentRound = rounds.find((r) => r.roundNumber === room.currentRound) || null;
    const allSubs = Array.from(submissions.values());
    const playStart = await this.state.storage.get<PlayStart>(KEY_PLAY_START);
    const playingSub = playStart ? submissions.get(playStart.submissionId) : null;
    const gameTimer = await this.getGameTimer();
    const queueSlots = this.buildQueueSlots(currentRound, submissions);

    for (const c of this.clients) {
      if (exceptToken && c.playerToken === exceptToken) continue;
      const viewer = players.get(c.playerToken);
      const viewerId = viewer?.playerId ?? null;
      const playState = playStart && playingSub
        ? this.buildPlayStateView(playingSub, room, c.playerToken, playStart.serverTimestamp, gameTimer)
        : null;
      const msg: WSMsg = {
        type: 'state_sync',
        room: this.publicRoom(room, players, c.playerToken),
        players: Array.from(players.values()).map((p) => this.playerView(p, room, c.playerToken)),
        currentRound: this.roundView(currentRound),
        submissions: allSubs
          .filter((s) => this.canViewSubmission(s, room, c.playerToken, playStart?.submissionId))
          .map((s) => this.buildSubmissionView(s, room, c.playerToken, viewerId)),
        queueSlots,
        playState,
        voteCounts: playingSub ? { [playingSub.submissionId]: Object.keys(playingSub.votes).length } : {},
        myVote: playStart && playingSub && viewerId ? playingSub.votes[viewerId] || null : null,
      };
      try { c.ws.send(JSON.stringify(msg)); } catch { this.clients.delete(c); }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Content-Type': 'application/json',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers });

    const segments = path.split('/').filter(Boolean);
    const action = segments[segments.length - 1];
    if (action === 'create' && request.method === 'POST') return this.handleCreateRoom(request, headers);
    if (action === 'join' && request.method === 'POST') return this.handleJoinRoom(request, headers);
    if (action === 'ws') return this.handleWebSocket(request, headers);
    if (action === 'state' && request.method === 'GET') return this.handleGetState(request, headers);
    return new Response('Not found: ' + path, { status: 404, headers });
  }

  async handleCreateRoom(request: Request, headers: Record<string, string>): Promise<Response> {
    const body = await request.json() as { mode: RoomMode; nickname: string; avatarSeed: string; avatarStyle: string; roomCode?: string };
    if (!body.nickname || !body.mode) return json({ error: '缺少 nickname 或 mode' }, headers, 400);

    if (body.mode === 'B') {
      const id = this.env.ADMIN.idFromName('global');
      const allowResp = await this.env.ADMIN.get(id).fetch(new Request('https://internal/admin/mode'));
      const allow = allowResp.ok ? await allowResp.json() as { allowB?: boolean } : { allowB: true };
      if (allow.allowB === false) return json({ error: '当前暂未开放 B 模式' }, headers, 403);
    }

    const roomCode = body.roomCode || generateRoomCode();
    const hostToken = generateToken();
    const now = Date.now();
    const room: Room = {
      roomCode,
      mode: body.mode,
      hostToken,
      createdAt: now,
      lastActivityAt: now,
      status: 'lobby',
      currentRound: 0,
      maxSubmissionsPerPlayerPerRound: 3,
      playerOnlineMap: {},
    };
    const hostPlayer: Player = {
      playerToken: hostToken,
      playerId: makePlayerId(),
      nickname: body.nickname,
      avatarSeed: body.avatarSeed || body.nickname,
      avatarStyle: body.avatarStyle || 'funny',
      submissions: [],
      guessResults: [],
      score: 0,
      joinedAt: now,
      lastSeenAt: now,
    };
    const players = new Map<string, Player>([[hostToken, hostPlayer]]);
    room.playerOnlineMap[hostToken] = { online: true, lastHeartbeat: now };
    await this.putRoom(room);
    await this.putPlayers(players);
    await this.putRounds([]);
    await this.putSubmissions(new Map());
    await this.state.storage.setAlarm(now + 24 * 60 * 60 * 1000);
    await registerRoom(this.env, { roomCode, mode: body.mode, status: 'lobby', createdAt: now });
    return json({ roomCode, hostToken, player: hostPlayer }, headers);
  }

  async handleJoinRoom(request: Request, headers: Record<string, string>): Promise<Response> {
    const body = await request.json() as { nickname: string; avatarSeed: string; avatarStyle: string; playerToken?: string };
    if (!body.nickname) return json({ error: '缺少 nickname' }, headers, 400);

    const room = await this.getRoom();
    if (!room) return json({ error: '房间不存在' }, headers, 404);
    if (room.status === 'ended') return json({ error: '本场已结束，不能再加入' }, headers, 410);
    const players = await this.getPlayers();
    const now = Date.now();

    if (body.playerToken && players.has(body.playerToken)) {
      const player = players.get(body.playerToken)!;
      player.lastSeenAt = now;
      room.playerOnlineMap[body.playerToken] = { online: true, lastHeartbeat: now };
      await this.putPlayers(players);
      await this.putRoom(room);
      await this.broadcastState();
      return json({ player, roomCode: room.roomCode, reconnected: true }, headers);
    }

    const playerToken = generateToken();
    const player: Player = {
      playerToken,
      playerId: makePlayerId(),
      nickname: body.nickname,
      avatarSeed: body.avatarSeed || body.nickname,
      avatarStyle: body.avatarStyle || 'funny',
      submissions: [],
      guessResults: [],
      score: 0,
      joinedAt: now,
      lastSeenAt: now,
    };
    players.set(playerToken, player);
    room.playerOnlineMap[playerToken] = { online: true, lastHeartbeat: now };
    await this.putPlayers(players);
    await this.putRoom(room);
    this.broadcast({ type: 'player_joined', player: this.playerView(player, room) });
    await this.broadcastState();
    return json({ player, roomCode: room.roomCode }, headers);
  }

  async handleWebSocket(request: Request, headers: Record<string, string>): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426, headers });
    const url = new URL(request.url);
    const playerToken = url.searchParams.get('token');
    if (!playerToken) return new Response('Missing token', { status: 401, headers });

    const room = await this.getRoom();
    if (!room) return new Response('Room not found', { status: 404, headers });
    const players = await this.getPlayers();
    if (!players.has(playerToken)) return new Response('Invalid token', { status: 403, headers });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const wsClient: WSClient = { ws: server, playerToken };
    this.clients.add(wsClient);
    server.accept();

    const player = players.get(playerToken)!;
    player.lastSeenAt = Date.now();
    room.playerOnlineMap[playerToken] = { online: true, lastHeartbeat: Date.now() };
    await this.putPlayers(players);
    await this.putRoom(room);
    await this.broadcastState();

    server.addEventListener('message', (event) => {
      this.handleWSMessage(wsClient, event.data as string).catch((e) => console.error('WS message error:', e));
    });
    server.addEventListener('close', () => {
      this.clients.delete(wsClient);
      this.handlePlayerDisconnect(playerToken);
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  async handleWSMessage(client: WSClient, data: string): Promise<void> {
    let msg: any;
    try { msg = JSON.parse(data); } catch { return; }
    switch (msg.type) {
      case 'heartbeat':
        await this.handleHeartbeat(client.playerToken);
        break;
      case 'start_round':
        await this.handleStartRound(client.playerToken, msg.maxSubmissions);
        break;
      case 'close_submission_window':
        await this.handleCloseSubmissionWindow(client.playerToken);
        break;
      case 'submit_song':
        await this.handleSubmitSong(client.playerToken, msg.sourceUrl);
        break;
      case 'play_song':
        await this.handlePlaySong(client.playerToken, msg.submissionId);
        break;
      case 'play_next':
        await this.handlePlayNext(client.playerToken);
        break;
      case 'reveal':
        await this.handleReveal(client.playerToken, msg.submissionId);
        break;
      case 'vote':
        await this.handleVote(client.playerToken, msg.submissionId, msg.votedForId);
        break;
      case 'next_song':
        await this.handleNextSong(client.playerToken);
        break;
      case 'end_room':
        await this.handleEndRoom(client.playerToken);
        break;
    }
  }

  async handleHeartbeat(playerToken: string): Promise<void> {
    const room = await this.getRoom();
    if (!room) return;
    room.playerOnlineMap[playerToken] = { online: true, lastHeartbeat: Date.now() };
    await this.putRoom(room);
  }

  async handlePlayerDisconnect(playerToken: string): Promise<void> {
    const room = await this.getRoom();
    const players = await this.getPlayers();
    if (!room) return;
    if (room.playerOnlineMap[playerToken]) {
      room.playerOnlineMap[playerToken].online = false;
      await this.putRoom(room);
    }
    const player = players.get(playerToken);
    if (player) this.broadcast({ type: 'player_left', playerId: player.playerId });
  }

  async handleStartRound(actorToken: string, maxSubmissions?: number): Promise<void> {
    const room = await this.getRoom();
    if (!room || actorToken !== room.hostToken || room.status === 'in-round') return;
    const now = Date.now();
    room.currentRound += 1;
    room.status = 'in-round';
    if (maxSubmissions && maxSubmissions > 0) room.maxSubmissionsPerPlayerPerRound = maxSubmissions;
    const round: Round = {
      roundNumber: room.currentRound,
      status: 'collecting',
      submissionWindowOpen: true,
      submissions: [],
      startedAt: now,
      endedAt: 0,
    };
    const rounds = await this.getRounds();
    rounds.push(round);
    await this.putRounds(rounds);
    await this.putRoom(room);
    this.broadcast({ type: 'round_started', round: this.roundView(round)! });
    await this.broadcastState();
  }

  async handleCloseSubmissionWindow(actorToken: string): Promise<void> {
    const room = await this.getRoom();
    if (!room || actorToken !== room.hostToken) return;
    const rounds = await this.getRounds();
    const round = rounds.find((r) => r.roundNumber === room.currentRound);
    if (!round || round.status !== 'collecting') return;
    if (round.submissions.length === 0) {
      this.sendTo(actorToken, { type: 'error', message: '至少有一首可播放歌曲后才能开始' });
      return;
    }
    round.submissionWindowOpen = false;
    round.status = 'playing';
    this.ensureRoundQueue(round);
    await this.putRounds(rounds);
    await this.putRoom(room);
    this.broadcast({ type: 'submission_window_closed', roundNumber: round.roundNumber });
    await this.broadcastState();
  }

  async handleSubmitSong(playerToken: string, sourceUrl: string): Promise<void> {
    const room = await this.getRoom();
    if (!room) return;
    if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) {
      this.sendTo(playerToken, { type: 'error', message: '请先粘贴歌曲链接' });
      return;
    }
    sourceUrl = sourceUrl.trim();
    if (room.mode === 'A' && playerToken === room.hostToken) {
      this.sendTo(playerToken, { type: 'error', message: 'A 模式房主作为 MC 不投歌' });
      return;
    }
    const rounds = await this.getRounds();
    const round = rounds.find((r) => r.roundNumber === room.currentRound);
    const canAddToCurrentRound = room.status === 'in-round'
      && !!round
      && (round.status === 'collecting' || round.status === 'playing');
    if (!canAddToCurrentRound || !round) {
      this.sendTo(playerToken, { type: 'error', message: '这一轮已经结束，不能再加歌' });
      return;
    }

    const players = await this.getPlayers();
    const player = players.get(playerToken);
    if (!player) return;
    const submissions = await this.getSubmissions();
    const mySubsThisRound = round.submissions.filter((sid) => submissions.get(sid)?.playerToken === playerToken);
    if (mySubsThisRound.length >= room.maxSubmissionsPerPlayerPerRound) {
      this.sendTo(playerToken, { type: 'error', message: `本轮最多投 ${room.maxSubmissionsPerPlayerPerRound} 首` });
      return;
    }

    let parsed;
    try {
      parsed = await this.parseSubmissionUrl(sourceUrl);
    } catch (e) {
      this.sendTo(playerToken, { type: 'error', message: `解析失败：${(e as Error).message}` });
      return;
    }
    if (!parsed.playableUrl) {
      this.sendTo(playerToken, { type: 'error', message: '这首歌暂时拿不到可播放音频，请换一个链接' });
      return;
    }

    const submissionId = makeSubmissionId();
    const submission: Submission = {
      submissionId,
      playerToken,
      playerId: player.playerId,
      source: parsed.source,
      sourceUrl,
      resolvedAudioUrl: parsed.playableUrl,
      trackName: parsed.trackName,
      artist: parsed.artist,
      durationSec: parsed.durationSec,
      coverUrl: parsed.coverUrl,
      audioExpiresAt: parsed.expiresAt,
      state: 'queued',
      submittedAt: Date.now(),
      guessResults: [],
      votes: {},
    };
    submissions.set(submissionId, submission);
    round.submissions.push(submissionId);
    if (!round.submissionWindowOpen) {
      this.ensureRoundQueue(round);
      const order = round.playOrder!;
      const firstQueuedIndex = order.findIndex((id) => submissions.get(id)?.state === 'queued');
      const insertStart = firstQueuedIndex < 0 ? order.length : firstQueuedIndex;
      const insertAt = insertStart + randomInt(order.length - insertStart + 1);
      order.splice(insertAt, 0, submissionId);
    }
    player.submissions.push(submissionId);
    await this.putSubmissions(submissions);
    await this.putRounds(rounds);
    await this.putPlayers(players);

    await this.broadcastState();
  }

  async ensurePlayableSubmission(sub: Submission): Promise<void> {
    const stillFresh = !!sub.resolvedAudioUrl && (!sub.audioExpiresAt || sub.audioExpiresAt > Date.now() + AUTO_REVEAL_MS);
    if (stillFresh) return;

    const parsed = await this.parseSubmissionUrl(sub.sourceUrl);
    if (!parsed.playableUrl) throw new Error('播放直链已过期且重新解析失败');
    sub.resolvedAudioUrl = parsed.playableUrl;
    sub.trackName = parsed.trackName;
    sub.artist = parsed.artist;
    sub.durationSec = parsed.durationSec;
    sub.coverUrl = parsed.coverUrl;
    sub.audioExpiresAt = parsed.expiresAt;
  }

  nextQueuedSubmissionId(round: Round, submissions: Map<string, Submission>): string | null {
    this.ensureRoundQueue(round);
    return round.playOrder?.find((id) => submissions.get(id)?.state === 'queued') || null;
  }

  async startPlayingSubmission(room: Room, sub: Submission, submissions: Map<string, Submission>): Promise<void> {
    try {
      await this.ensurePlayableSubmission(sub);
    } catch (e) {
      throw new Error(`无法播放这首歌：${(e as Error).message}`);
    }

    for (const other of submissions.values()) {
      if (other.submissionId !== sub.submissionId && other.state === 'playing') {
        other.state = 'queued';
        other.votes = {};
      }
    }
    sub.state = 'playing';
    sub.votes = {};
    await this.putSubmissions(submissions);
    await this.putRoom(room);

    const serverTimestamp = Date.now();
    const timer: GameTimer = { action: 'reveal', dueAt: serverTimestamp + AUTO_REVEAL_MS, submissionId: sub.submissionId };
    await this.state.storage.put(KEY_PLAY_START, { submissionId: sub.submissionId, serverTimestamp } satisfies PlayStart);
    await this.setGameTimer(timer);
    for (const c of this.clients) {
      const msg: WSMsg = { type: 'play_started', ...this.buildPlayStateView(sub, room, c.playerToken, serverTimestamp, timer) };
      try { c.ws.send(JSON.stringify(msg)); } catch { this.clients.delete(c); }
    }
    await this.broadcastState();
  }

  async handlePlaySong(actorToken: string, submissionId: string): Promise<void> {
    const room = await this.getRoom();
    if (!room || actorToken !== room.hostToken) return;
    const rounds = await this.getRounds();
    const round = rounds.find((r) => r.roundNumber === room.currentRound);
    const submissions = await this.getSubmissions();
    if (!round || round.submissionWindowOpen || round.status !== 'playing') {
      this.sendTo(actorToken, { type: 'error', message: '请先关闭投递窗口再播放' });
      return;
    }
    if (await this.state.storage.get<PlayStart>(KEY_PLAY_START)) {
      this.sendTo(actorToken, { type: 'error', message: '当前歌曲还未结束' });
      return;
    }
    const nextId = this.nextQueuedSubmissionId(round, submissions);
    if (!nextId) {
      this.sendTo(actorToken, { type: 'error', message: '队列里没有可播放歌曲' });
      return;
    }
    if (submissionId !== nextId) {
      this.sendTo(actorToken, { type: 'error', message: '本轮已随机洗牌，请从下一首开始' });
      return;
    }
    const sub = submissions.get(nextId)!;
    try {
      await this.startPlayingSubmission(room, sub, submissions);
    } catch (e) {
      this.sendTo(actorToken, { type: 'error', message: (e as Error).message });
    }
  }

  async handlePlayNext(actorToken: string): Promise<void> {
    const room = await this.getRoom();
    if (!room || actorToken !== room.hostToken) return;
    const rounds = await this.getRounds();
    const round = rounds.find((r) => r.roundNumber === room.currentRound);
    const submissions = await this.getSubmissions();
    if (!round || round.submissionWindowOpen || round.status !== 'playing') return;
    if (await this.state.storage.get<PlayStart>(KEY_PLAY_START)) {
      this.sendTo(actorToken, { type: 'error', message: '当前歌曲还未结束' });
      return;
    }
    const nextId = this.nextQueuedSubmissionId(round, submissions);
    if (!nextId) {
      this.sendTo(actorToken, { type: 'error', message: '队列里没有可播放歌曲' });
      return;
    }
    try {
      await this.startPlayingSubmission(room, submissions.get(nextId)!, submissions);
    } catch (e) {
      this.sendTo(actorToken, { type: 'error', message: (e as Error).message });
    }
  }

  async handleReveal(actorToken: string, submissionId: string): Promise<void> {
    const room = await this.getRoom();
    if (!room || actorToken !== room.hostToken) return;
    const playStart = await this.state.storage.get<PlayStart>(KEY_PLAY_START);
    if (!playStart || playStart.submissionId !== submissionId) return;
    await this.revealSubmission(submissionId);
  }

  async revealSubmission(submissionId: string): Promise<void> {
    const room = await this.getRoom();
    if (!room) return;
    const playStart = await this.state.storage.get<PlayStart>(KEY_PLAY_START);
    if (!playStart || playStart.submissionId !== submissionId) return;
    const submissions = await this.getSubmissions();
    const sub = submissions.get(submissionId);
    if (!sub || sub.state !== 'playing') return;
    sub.state = 'revealed';

    const correctVoters = Object.entries(sub.votes)
      .filter(([, votedFor]) => votedFor === sub.playerId)
      .map(([voter]) => voter);
    const players = await this.getPlayers();
    const playersById = new Map(Array.from(players.values()).map((p) => [p.playerId, p]));
    for (const voterId of correctVoters) {
      const voter = playersById.get(voterId);
      if (voter) {
        voter.score += 1;
        voter.guessResults.push({ roundNumber: room.currentRound, submissionId, guessedPlayerToken: sub.playerId, correct: true });
      }
    }
    await this.putSubmissions(submissions);
    await this.putPlayers(players);
    await this.putRoom(room);
    await this.setGameTimer({ action: 'next', dueAt: Date.now() + AUTO_NEXT_MS, submissionId });

    this.broadcast({ type: 'revealed', submissionId, playerId: sub.playerId, trackName: sub.trackName, artist: sub.artist, coverUrl: sub.coverUrl });
    this.broadcast({ type: 'reveal_result', submissionId, submitterId: sub.playerId, votes: { ...sub.votes }, correctVoters });
    await this.broadcastState();
  }

  async handleVote(voterToken: string, submissionId: string, votedForId: string): Promise<void> {
    const room = await this.getRoom();
    if (!room) return;
    const players = await this.getPlayers();
    const voter = players.get(voterToken);
    if (!voter) return;
    const votedFor = Array.from(players.values()).find((p) => p.playerId === votedForId);
    if (!votedFor) return;

    const playStart = await this.state.storage.get<PlayStart>(KEY_PLAY_START);
    if (!playStart || playStart.submissionId !== submissionId) {
      this.sendTo(voterToken, { type: 'error', message: '当前不可投票' });
      return;
    }
    const submissions = await this.getSubmissions();
    const sub = submissions.get(submissionId);
    if (!sub || sub.state !== 'playing') {
      this.sendTo(voterToken, { type: 'error', message: '当前不可投票' });
      return;
    }
    if (voter.playerId === sub.playerId) {
      this.sendTo(voterToken, { type: 'error', message: '不能给自己分享的歌投票' });
      return;
    }
    if (room.mode === 'A' && voterToken === room.hostToken) {
      this.sendTo(voterToken, { type: 'error', message: 'A 模式房主不参与投票' });
      return;
    }
    if (room.mode === 'A' && votedFor.playerToken === room.hostToken) {
      this.sendTo(voterToken, { type: 'error', message: 'A 模式房主不是候选人' });
      return;
    }
    if (voter.playerId === votedForId) {
      this.sendTo(voterToken, { type: 'error', message: '不能投给自己' });
      return;
    }

    sub.votes[voter.playerId] = votedForId;
    await this.putSubmissions(submissions);
    this.broadcast({ type: 'vote_cast', submissionId, voterId: voter.playerId, voteCount: Object.keys(sub.votes).length });
    await this.broadcastState();
  }

  async handleNextSong(actorToken: string): Promise<void> {
    const room = await this.getRoom();
    if (!room || actorToken !== room.hostToken) return;
    const playStart = await this.state.storage.get<PlayStart>(KEY_PLAY_START);
    const submissions = await this.getSubmissions();
    const current = playStart ? submissions.get(playStart.submissionId) : null;
    if (!playStart || !current || current.state !== 'revealed') {
      this.sendTo(actorToken, { type: 'error', message: '请先揭晓当前歌曲' });
      return;
    }
    await this.advanceToNextSong();
  }

  async advanceToNextSong(): Promise<void> {
    const room = await this.getRoom();
    if (!room || room.status !== 'in-round') return;
    const rounds = await this.getRounds();
    const round = rounds.find((r) => r.roundNumber === room.currentRound);
    if (!round) return;
    const submissions = await this.getSubmissions();
    await this.state.storage.delete(KEY_PLAY_START);
    await this.clearGameTimer();
    const nextId = this.nextQueuedSubmissionId(round, submissions);
    if (!nextId) {
      round.status = 'done';
      round.endedAt = Date.now();
      await this.putRounds(rounds);
      room.status = 'lobby';
      await this.putRoom(room);
      this.broadcast({ type: 'round_ended', round: this.roundView(round)! });
      await this.broadcastState();
    } else {
      this.broadcast({ type: 'next_song', roundNumber: round.roundNumber });
      try {
        await this.startPlayingSubmission(room, submissions.get(nextId)!, submissions);
      } catch (e) {
        this.broadcast({ type: 'error', message: (e as Error).message });
        await this.broadcastState();
      }
    }
  }

  async handleEndRoom(actorToken: string): Promise<void> {
    const room = await this.getRoom();
    if (!room || actorToken !== room.hostToken) return;
    room.status = 'ended';
    await this.state.storage.delete(KEY_PLAY_START);
    await this.state.storage.delete(KEY_GAME_TIMER);
    await this.state.storage.put(KEY_ROOM, room);
    await this.broadcastState();
  }

  async handleGetState(request: Request, headers: Record<string, string>): Promise<Response> {
    const token = new URL(request.url).searchParams.get('token') || extractToken(request);
    const room = await this.getRoom();
    if (!room) return new Response('Not found', { status: 404 });
    const players = await this.getPlayers();
    if (!token || !players.has(token)) return json({ error: '无权访问' }, headers, 403);
    const rounds = await this.getRounds();
    const submissions = await this.getSubmissions();
    const currentRound = rounds.find((r) => r.roundNumber === room.currentRound) || null;
    const viewer = players.get(token);
    const allSubs = Array.from(submissions.values());
    const playStart = await this.state.storage.get<PlayStart>(KEY_PLAY_START);
    const playingSub = playStart ? submissions.get(playStart.submissionId) : null;
    const gameTimer = await this.getGameTimer();
    return json({
      room: this.publicRoom(room, players, token),
      players: Array.from(players.values()).map((p) => this.playerView(p, room, token)),
      currentRound: this.roundView(currentRound),
      submissions: allSubs
        .filter((s) => this.canViewSubmission(s, room, token, playStart?.submissionId))
        .map((s) => this.buildSubmissionView(s, room, token, viewer?.playerId ?? null)),
      queueSlots: this.buildQueueSlots(currentRound, submissions),
      playState: playStart && playingSub ? this.buildPlayStateView(playingSub, room, token, playStart.serverTimestamp, gameTimer) : null,
      voteCounts: playingSub ? { [playingSub.submissionId]: Object.keys(playingSub.votes).length } : {},
      myVote: playStart && playingSub && viewer ? playingSub.votes[viewer.playerId] || null : null,
    }, headers);
  }
}
