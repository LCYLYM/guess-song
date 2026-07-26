// Admin Durable Object — 全局状态单例
// 替代 KV：活跃房间列表 + 全局模式开关
// 单例：idFromName('global')

interface RoomMeta {
  roomCode: string;
  mode: 'A' | 'B';
  status: string;
  createdAt: number;
}

const KEY_ROOMS = 'active_rooms';
const KEY_ALLOW_B = 'allow_b';

export class AdminDO implements DurableObject {
  state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Content-Type': 'application/json',
    };
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // 注册房间（RoomDO 创建房间时调用）
    if (path === '/admin/register' && request.method === 'POST') {
      const meta = await request.json() as RoomMeta;
      const list = await this.getRooms();
      // 去重：同 roomCode 更新
      const idx = list.findIndex((r) => r.roomCode === meta.roomCode);
      if (idx >= 0) list[idx] = meta;
      else list.push(meta);
      await this.state.storage.put(KEY_ROOMS, list);
      return new Response(JSON.stringify({ ok: true }), { headers: corsHeaders });
    }

    // 列出活跃房间（admin 面板）
    if (path === '/admin/rooms' && request.method === 'GET') {
      const rooms = await this.getRooms();
      // 过滤掉已结束超过 25h 的（兜底清理）
      const cutoff = Date.now() - 25 * 60 * 60 * 1000;
      const active = rooms.filter((r) => r.createdAt > cutoff || r.status !== 'ended');
      return new Response(JSON.stringify({ rooms: active }), { headers: corsHeaders });
    }

    // 模式开关
    if (path === '/admin/mode' && request.method === 'POST') {
      const body = await request.json() as { allowB: boolean };
      await this.state.storage.put(KEY_ALLOW_B, String(body.allowB));
      return new Response(JSON.stringify({ ok: true, allowB: body.allowB }), { headers: corsHeaders });
    }
    if (path === '/admin/mode' && request.method === 'GET') {
      const v = await this.state.storage.get<string>(KEY_ALLOW_B);
      return new Response(JSON.stringify({ allowB: v !== 'false' }), { headers: corsHeaders });
    }

    return new Response('Not found', { status: 404, headers: corsHeaders });
  }

  async getRooms(): Promise<RoomMeta[]> {
    return (await this.state.storage.get<RoomMeta[]>(KEY_ROOMS)) || [];
  }
}
