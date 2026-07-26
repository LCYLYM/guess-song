// 网易云音乐解析模块
// 元信息: 旧版 /api/song/detail 端点（无需加密、无需 cookie）✅
// 直链: weapi 加密端点被反爬挡住（非浏览器环境返回空响应）
//   → M1 阶段标记不可播；部署阶段配置外部 NeteaseCloudMusicApi 服务（Vercel 部署）解决
//
// 外部服务配置: env.NCM_API = https://your-ncm.vercel.app
// 调用: GET {NCM_API}/song/url?id=XXX → { data: [{ url }] }

import type { ParseResult } from './types';
import { extractNeteaseId } from './types';

const NETEASE_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const NETEASE_REFERER = 'https://music.163.com';

interface Env {
  NCM_API?: string; // 外部 NeteaseCloudMusicApi 服务地址（部署阶段配置）
  NCM_PROXY_TOKEN?: string; // NCM 反代校验 token
  NETEASE_COOKIE?: string;
}

// 跟随短链重定向拿真实 URL
async function resolveShortUrl(url: string): Promise<string> {
  if (!url.includes('163cn.tv') && !url.includes('y.music.163.com')) {
    return url;
  }
  const head = await fetch(url, { method: 'HEAD', redirect: 'follow' });
  if (head.ok && head.url !== url) return head.url;
  const get = await fetch(url, { redirect: 'follow' });
  return get.url;
}

// 拿歌曲元信息（旧版 API，无需加密）
async function getSongDetail(songId: string): Promise<{
  name: string;
  artist: string;
  coverUrl: string;
  durationMs: number;
}> {
  const url = `https://music.163.com/api/song/detail/?ids=[${songId}]`;
  const resp = await fetch(url, {
    headers: {
      'User-Agent': NETEASE_UA,
      Referer: NETEASE_REFERER,
    },
  });
  if (!resp.ok) {
    throw new Error(`网易云元信息 API 返回 ${resp.status}`);
  }
  const data = (await resp.json()) as {
    songs?: Array<{
      name: string;
      artists?: Array<{ name: string }>;
      album?: { picUrl: string };
      duration: number;
      bMusic?: { playTime: number };
    }>;
  };
  const song = data?.songs?.[0];
  if (!song) {
    throw new Error(`网易云未找到歌曲 ID ${songId}`);
  }
  return {
    name: song.name,
    artist: song.artists?.[0]?.name ?? '未知',
    coverUrl: (song.album?.picUrl ?? '').replace(/^http:\/\//, 'https://'),
    durationMs: song.duration ?? song.bMusic?.playTime ?? 0,
  };
}

// 拿播放直链（通过外部 NCM 服务）
async function getSongUrl(
  songId: string,
  env: Env,
): Promise<{ url: string | null } | null> {
  // 方案 1: 外部 NCM API 服务（部署阶段配置）
  if (env.NCM_API) {
    try {
      const headers: Record<string, string> = {};
      if (env.NCM_PROXY_TOKEN) {
        headers['X-Proxy-Token'] = env.NCM_PROXY_TOKEN;
      }
      const base = env.NCM_API.endsWith('/') ? env.NCM_API : `${env.NCM_API}/`;
      // 新版 NeteaseCloudMusicApi 的 v1 端点对匿名会话更稳定；旧端点保留兼容。
      for (const path of ['song/url/v1', 'song/url']) {
        const endpoint = new URL(path, base);
        endpoint.searchParams.set('id', songId);
        if (path.endsWith('/v1')) endpoint.searchParams.set('level', 'standard');
        const resp = await fetch(endpoint, { headers });
        if (!resp.ok) continue;
        const data = (await resp.json()) as {
          code?: number;
          data?: Array<{ url: string | null }>;
        };
        const url = data?.data?.[0]?.url;
        if ((data.code === undefined || data.code === 200) && url) {
          return { url };
        }
      }
    } catch (e) {
      console.log('NCM API 调用失败:', (e as Error).message);
    }
  }
  // 方案 2: weapi 直连（被反爬挡，保留逻辑待后续修复）
  // 暂不实现，标记不可播
  return null;
}

export async function parseNetease(url: string, env: Env): Promise<ParseResult> {
  // 1. 提取歌曲 ID
  let songId = extractNeteaseId(url);
  if (!songId) {
    const resolvedUrl = await resolveShortUrl(url);
    songId = extractNeteaseId(resolvedUrl);
  }
  if (!songId) {
    throw new Error(`无法从网易云链接提取歌曲 ID: ${url}`);
  }

  // 2. 拿元信息（旧 API，不需 cookie）
  const detail = await getSongDetail(songId);

  // 3. 拿直链（外部 NCM 服务）
  const songUrl = await getSongUrl(songId, env);

  if (!songUrl?.url) {
    // 直链拿不到 → 降级：只返回元信息
    // 常见原因: 未配外部 NCM API、VIP 歌曲、需要 cookie
    return {
      source: 'netease',
      trackName: detail.name,
      artist: detail.artist,
      coverUrl: detail.coverUrl,
      durationSec: Math.floor(detail.durationMs / 1000),
      playableUrl: null,
      expiresAt: 0,
    };
  }

  return {
    source: 'netease',
    trackName: detail.name,
    artist: detail.artist,
    coverUrl: detail.coverUrl,
    durationSec: Math.floor(detail.durationMs / 1000),
    playableUrl: songUrl.url.replace(/^http:\/\//, 'https://'),
    expiresAt: Date.now() + 5 * 60 * 1000,
  };
}
