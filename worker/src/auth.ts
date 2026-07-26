// 身份与 token 校验
// Admin: 环境变量 ADMIN_TOKEN
// Host: 创建房间时生成 hostToken
// Player: 加入房间时生成 playerToken

import type { Env } from './env';

// 生成随机 token（URL-safe base64）
export function generateToken(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  // base64url
  const b64 = btoa(String.fromCharCode(...arr));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// 6 位房间码（避开 O/0/I/1 易混字符）
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

// Admin token 校验
export function verifyAdminToken(token: string | null, env: Env): boolean {
  if (!token || !env.ADMIN_TOKEN) return false;
  return timingSafeEqual(token, env.ADMIN_TOKEN);
}

// Host token 校验（从房间状态里比对）
export function verifyHostToken(token: string | null, hostToken: string): boolean {
  if (!token) return false;
  return timingSafeEqual(token, hostToken);
}

// 时间安全字符串比较（防时序攻击）
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// 从请求头拿 token（Authorization: Bearer XXX 或 cookie）
export function extractToken(request: Request): string | null {
  const auth = request.headers.get('Authorization');
  if (auth?.startsWith('Bearer ')) {
    return auth.slice(7);
  }
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:hostToken|playerToken|adminToken)=([^;]+)/);
  return match ? match[1] : null;
}
