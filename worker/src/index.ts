// Worker 入口 — 路由分发
import { handleParse } from './parse';
import { handleBilibiliStream } from './stream/bilibili-proxy';
import { RoomDO } from './room-do';
import { AdminDO } from './admin-do';
import { handleAdmin } from './admin';
import type { Env } from './env';

export { RoomDO, AdminDO };

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // CORS 预检
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }

    // 解析端点
    if (path === '/api/parse') {
      return handleParse(request, env);
    }

    // B站音频流反代
    if (path === '/api/stream/bilibili') {
      return handleBilibiliStream(request);
    }

    // 健康检查
    if (path === '/api/health') {
      return new Response(JSON.stringify({ ok: true, ts: Date.now() }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Admin 路由
    if (path.startsWith('/api/admin')) {
      return handleAdmin(request, env);
    }

    // 房间内操作（/api/room/:code/*）→ 路由到对应 RoomDO
    const roomMatch = path.match(/^\/api\/room\/([A-Z0-9]{6})(\/.*)?$/);
    if (roomMatch) {
      const roomCode = roomMatch[1];
      const id = env.ROOM.idFromName(roomCode);
      const stub = env.ROOM.get(id);
      return stub.fetch(request);
    }

    // 静态资源由 Workers Assets 接管（[assets] 配置）。
    // 兜底：返回 index.html（SPA hash 路由）
    // 注：Workers Assets 配置 not_found_handling = "single-page-application" 后，
    // 非 /api 路径会自动 fallback，这里不再需要手动返回。
    return new Response('Not found', { status: 404 });
  },
};
