// localStorage token 管理
const HOST_TOKEN_KEY = 'gs_hostToken';
const PLAYER_TOKEN_KEY = 'gs_playerToken';
const ROOM_CODE_KEY = 'gs_roomCode';
const NICKNAME_KEY = 'gs_nickname';
const AVATAR_KEY = 'gs_avatar';

export function getToken(): { playerToken?: string; hostToken?: string; roomCode?: string } {
  return {
    playerToken: localStorage.getItem(PLAYER_TOKEN_KEY) || undefined,
    hostToken: localStorage.getItem(HOST_TOKEN_KEY) || undefined,
    roomCode: localStorage.getItem(ROOM_CODE_KEY) || undefined,
  };
}

export function setToken(tokens: { playerToken?: string; hostToken?: string; roomCode?: string }): void {
  if (tokens.playerToken) localStorage.setItem(PLAYER_TOKEN_KEY, tokens.playerToken);
  if (tokens.hostToken) localStorage.setItem(HOST_TOKEN_KEY, tokens.hostToken);
  if (tokens.roomCode) localStorage.setItem(ROOM_CODE_KEY, tokens.roomCode);
}

export function clearToken(): void {
  localStorage.removeItem(PLAYER_TOKEN_KEY);
  localStorage.removeItem(HOST_TOKEN_KEY);
  localStorage.removeItem(ROOM_CODE_KEY);
}

export function getProfile(): { nickname: string; avatarSeed: string; avatarStyle: string } {
  return {
    nickname: localStorage.getItem(NICKNAME_KEY) || '',
    avatarSeed: localStorage.getItem(AVATAR_KEY) || '',
    avatarStyle: 'funny',
  };
}

export function setProfile(p: { nickname: string; avatarSeed?: string; avatarStyle?: string }): void {
  localStorage.setItem(NICKNAME_KEY, p.nickname);
  if (p.avatarSeed) localStorage.setItem(AVATAR_KEY, p.avatarSeed);
}
