// B站解析模块
// 流程: BV号 → /x/web-interface/view 拿 cid+元信息 → /x/player/wbi/playurl 拿 DASH 音频流
// 音频流有 referer/UA 限制，浏览器不能直接播，需走 Worker 反代 /api/stream/bilibili
//
// B站封 Cloudflare Workers IP（返回 412 request was banned）
// 如 Cloudflare 出口被上游限制，可通过 BILI_API_PROXY 配置自有反代。
// 音频流域名 bilivideo.com 不封 Worker，Worker 自己反代

import type { ParseResult } from './types';
import { extractBvid } from './types';
import { getWbiKeys, signWbi } from '../wbi';
import type { Env } from '../env';

const BILI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const BILI_REFERER = 'https://www.bilibili.com';

interface BiliEnv {
  BILI_API_PROXY?: string;
  BILI_PROXY_TOKEN?: string;
}

// 构造 B站 API URL（走反代或直连）
function biliApiUrl(path: string, env: BiliEnv): string {
  if (env.BILI_API_PROXY) {
    // 反代格式: {PROXY}/x/web-interface/view?bvid=XXX
    // PROXY 已含 /bili 前缀（如 http://69.28.49.132:8788/bili）
    return `${env.BILI_API_PROXY}${path}`;
  }
  return `https://api.bilibili.com${path}`;
}

// 反代请求 header（带 token）
function biliHeaders(env: BiliEnv): Record<string, string> {
  const h: Record<string, string> = {
    'User-Agent': BILI_UA,
    'Referer': BILI_REFERER,
    'Accept': 'application/json, text/plain, */*',
  };
  if (env.BILI_PROXY_TOKEN) {
    h['X-Proxy-Token'] = env.BILI_PROXY_TOKEN;
  }
  return h;
}

interface BiliVideoInfo {
  bvid: string;
  cid: number;
  title: string;
  upName: string;
  coverUrl: string;
  durationSec: number;
}

// 跟随 b23.tv 短链
async function resolveShortUrl(url: string): Promise<string> {
  if (!url.includes('b23.tv')) return url;
  const resp = await fetch(url, { method: 'HEAD', redirect: 'follow' });
  return resp.url;
}

// 获取视频信息（cid + 元数据）
async function getVideoInfo(bvid: string, env: BiliEnv): Promise<BiliVideoInfo> {
  const url = biliApiUrl(`/x/web-interface/view?bvid=${bvid}`, env);
  const resp = await fetch(url, { headers: biliHeaders(env) });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`B站 view API 返回 ${resp.status}: ${body.slice(0, 200)}`);
  }
  const data = (await resp.json()) as any;
  if (data.code !== 0) {
    throw new Error(`B站 view API 错误: code=${data.code} message=${data.message}`);
  }
  const d = data.data;
  return {
    bvid,
    cid: d.cid,
    title: d.title,
    upName: d.owner?.name ?? '未知',
    coverUrl: (d.pic || '').replace(/^http:\/\//, 'https://'),
    durationSec: d.duration ?? 0,
  };
}

// 获取 DASH 音频流 URL（需 wbi 签名）
async function getAudioStreamUrl(bvid: string, cid: number, env: BiliEnv): Promise<string> {
  const { imgKey, subKey } = await getWbiKeys(env);
  const params = {
    bvid,
    cid: String(cid),
    fnval: '16', // DASH 格式
    fnver: '0',
    qn: '64',
  };
  const { w_rid, wts } = signWbi(params, imgKey, subKey);
  const query = new URLSearchParams({
    ...params,
    w_rid,
    wts: String(wts),
  }).toString();

  const url = biliApiUrl(`/x/player/wbi/playurl?${query}`, env);
  const resp = await fetch(url, { headers: biliHeaders(env) });
  if (!resp.ok) {
    throw new Error(`B站 playurl API 返回 ${resp.status}`);
  }
  const data = (await resp.json()) as any;
  if (data.code !== 0) {
    throw new Error(`B站 playurl API 错误: code=${data.code} message=${data.message}`);
  }

  const audioStreams = data.data?.dash?.audio;
  if (!audioStreams || audioStreams.length === 0) {
    throw new Error('B站返回无音频流');
  }

  // 取码率最低的（猜歌不需要高音质，省带宽）
  const audio = audioStreams[audioStreams.length - 1];
  return audio.baseUrl || audio.base_url;
}

export async function parseBilibili(url: string, env: BiliEnv): Promise<ParseResult> {
  // 1. 提取 BV 号
  let bvid = extractBvid(url);
  if (!bvid) {
    const resolvedUrl = await resolveShortUrl(url);
    bvid = extractBvid(resolvedUrl);
  }
  if (!bvid) {
    throw new Error(`无法从 B 站链接提取 BV 号: ${url}`);
  }

  // 2. 拿视频信息
  const info = await getVideoInfo(bvid, env);

  // 3. 拿音频流 URL
  const audioUrl = await getAudioStreamUrl(bvid, info.cid, env);

  // 4. playableUrl 走 Worker 反代（音频流 bilivideo.com 需加 referer + CORS）
  const playableUrl = `/api/stream/bilibili?url=${encodeURIComponent(audioUrl)}`;

  return {
    source: 'bilibili',
    trackName: info.title,
    artist: info.upName,
    coverUrl: info.coverUrl,
    durationSec: info.durationSec,
    playableUrl,
    expiresAt: Date.now() + 2 * 60 * 60 * 1000, // 2 小时
  };
}

// 导出常量供反代模块用
export { BILI_UA, BILI_REFERER };
