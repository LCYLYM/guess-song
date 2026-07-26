// Admin 面板 — 路由到全局 AdminDO
// AdminDO 存活跃房间列表 + A/B 模式开关（替代 KV）
import type { Env } from './env';
import { verifyAdminToken, extractToken } from './auth';

interface RoomMeta {
  roomCode: string;
  mode: 'A' | 'B';
  status: string;
  createdAt: number;
}

// 注册房间到全局 AdminDO（创建房间时调用）
export async function registerRoom(env: Env, meta: RoomMeta): Promise<void> {
  if (!env.ADMIN) return; // AdminDO 未绑则跳过（不阻塞核心功能）
  const id = env.ADMIN.idFromName('global');
  const stub = env.ADMIN.get(id);
  await stub.fetch(new Request('https://internal/admin/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(meta),
  }));
}

// Admin HTTP 处理 — 转发到 AdminDO
export async function handleAdmin(request: Request, env: Env): Promise<Response> {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Type': 'application/json',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { headers });
  }

  const token = extractToken(request);
  if (!verifyAdminToken(token, env)) {
    return new Response(JSON.stringify({ error: '无权访问' }), { status: 403, headers });
  }

  // 转发到 AdminDO
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/admin/, '/admin');
  const id = env.ADMIN.idFromName('global');
  const stub = env.ADMIN.get(id);
  return stub.fetch(new Request(`https://internal${path}${url.search}`, {
    method: request.method,
    headers: request.headers,
    body: request.method === 'POST' ? await request.text() : undefined,
  }));
}
