// API 调用
const API_BASE = '/api';

export interface ParseResult {
  source: string;
  trackName: string;
  artist: string;
  coverUrl: string;
  durationSec: number;
  playableUrl: string | null;
  expiresAt: number;
}

export interface CreateRoomResp {
  roomCode: string;
  hostToken: string;
  player: Player;
}

export interface JoinRoomResp {
  player: Player;
  roomCode: string;
  reconnected?: boolean;
}

export interface Player {
  playerToken: string;
  playerId: string;
  nickname: string;
  avatarSeed: string;
  avatarStyle: string;
  submissions: string[];
  guessResults?: Array<{ roundNumber: number; submissionId: string; guessedPlayerToken: string; correct: boolean }>;
  score: number;
  joinedAt: number;
  lastSeenAt?: number;
  isHost?: boolean;
  isSelf?: boolean;
}

export async function parseUrl(url: string): Promise<ParseResult> {
  const resp = await fetch(`${API_BASE}/parse?url=${encodeURIComponent(url)}`);
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.reason || data.error || `解析失败 (${resp.status})`);
  }
  if (!data.playableUrl) {
    throw new Error('这首歌暂时拿不到可播放音频，请换一个链接');
  }
  return data;
}

async function jsonOrThrow<T>(resp: Response): Promise<T> {
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error || data.reason || `请求失败 (${resp.status})`);
  }
  return data as T;
}

export async function createRoom(params: {
  mode: 'A' | 'B';
  nickname: string;
  avatarSeed: string;
  avatarStyle: string;
  roomCode?: string;
}): Promise<CreateRoomResp> {
  // 先生成 roomCode，调 DO 创建
  const code = params.roomCode || genTempCode();
  const resp = await fetch(`${API_BASE}/room/${code}/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: params.mode,
      nickname: params.nickname,
      avatarSeed: params.avatarSeed,
      avatarStyle: params.avatarStyle,
      roomCode: code,
    }),
  });
  return jsonOrThrow<CreateRoomResp>(resp);
}

export async function joinRoom(params: {
  roomCode: string;
  nickname: string;
  avatarSeed: string;
  avatarStyle: string;
  playerToken?: string;
}): Promise<JoinRoomResp> {
  const resp = await fetch(`${API_BASE}/room/${params.roomCode}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nickname: params.nickname,
      avatarSeed: params.avatarSeed,
      avatarStyle: params.avatarStyle,
      playerToken: params.playerToken,
    }),
  });
  return jsonOrThrow<JoinRoomResp>(resp);
}

// 临时 6 位 code（客户端生成，DO 用这个作为 idFromName）
function genTempCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}
