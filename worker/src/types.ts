// 共享类型 — Room / Round / Submission / Player

export type RoomMode = 'A' | 'B';
export type RoomStatus = 'lobby' | 'in-round' | 'revealing' | 'ended';
export type Source = 'netease' | 'bilibili' | 'spotify';

export interface Room {
  roomCode: string;
  mode: RoomMode;
  hostToken: string;
  createdAt: number;
  lastActivityAt: number;
  status: RoomStatus;
  currentRound: number;
  maxSubmissionsPerPlayerPerRound: number;
  playerOnlineMap: Record<string, { online: boolean; lastHeartbeat: number }>;
}

export type RoundStatus = 'collecting' | 'playing' | 'done';

export interface Round {
  roundNumber: number;
  status: RoundStatus;
  submissionWindowOpen: boolean;
  submissions: string[]; // submissionId 按提交顺序
  // 关窗后生成。真人歌曲按此顺序播放，前端不会拿到真实 submissionId 顺序。
  playOrder?: string[];
  // 仅作队列视觉遮罩，永远不会成为 Submission 或进入计分逻辑。
  decoySlotIds?: string[];
  startedAt: number;
  endedAt: number;
}

export type SubmissionState = 'queued' | 'playing' | 'revealed';

export interface GuessResult {
  playerToken: string;
  correct: boolean;
}

export interface Submission {
  submissionId: string;
  playerToken: string;
  playerId: string;
  source: Source;
  sourceUrl: string;
  resolvedAudioUrl: string | null;
  trackName: string;
  artist: string;
  durationSec: number;
  coverUrl: string;
  // 解析直链的过期时间。0 或缺失代表不需要重解析。
  audioExpiresAt?: number;
  state: SubmissionState;
  submittedAt: number;
  guessResults: GuessResult[];
  // 投票机制：投票者 playerId -> 被投者 playerId
  votes: Record<string, string>;
}

export interface PlayerGuessRecord {
  roundNumber: number;
  submissionId: string;
  guessedPlayerToken: string;
  correct: boolean;
}

export interface Player {
  playerToken: string;
  playerId: string;
  nickname: string;
  avatarSeed: string;
  avatarStyle: string;
  submissions: string[];
  guessResults: PlayerGuessRecord[];
  score: number;
  joinedAt: number;
  lastSeenAt: number;
}
