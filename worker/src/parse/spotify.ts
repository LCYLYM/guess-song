// Spotify 解析模块
// 无 key 方案：oEmbed 拿元信息（不需认证）→ iTunes Search 拿 30s preview
// 有 key 时优先 Web API 拿更准的元信息
//
// 注: cobalt 公共 API 已强制 Turnstile+JWT（2025），不可直接调

import type { ParseResult } from './types';
import { extractSpotifyId } from './types';

interface Env {
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  NCM_PROXY_TOKEN?: string; // 复用同一个反代 token
  ITUNES_PROXY?: string; // 可选的 iTunes Search API 反代
}

// Spotify Web API token 缓存（DO 级，1 小时有效）
let tokenCache: { token: string; expiresAt: number } | null = null;

function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

async function resolveSpotifyUrl(url: string): Promise<string> {
  if (!url.includes('spotify.link')) return url;
  const resp = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GuessSong/1.0)' },
  });
  return resp.url;
}

async function getSpotifyToken(env: Env): Promise<string | null> {
  if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) {
    return null;
  }
  if (tokenCache && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }
  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: env.SPOTIFY_CLIENT_ID,
      client_secret: env.SPOTIFY_CLIENT_SECRET,
    }),
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { access_token: string; expires_in: number };
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return data.access_token;
}

// Spotify Web API 拿 track 元信息（需 key）
async function getSpotifyTrack(
  trackId: string,
  env: Env,
): Promise<{ name: string; artist: string; coverUrl: string; durationMs: number } | null> {
  const token = await getSpotifyToken(env);
  if (!token) return null;
  const resp = await fetch(`https://api.spotify.com/v1/tracks/${trackId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as {
    name: string;
    artists: Array<{ name: string }>;
    album: { images: Array<{ url: string }> };
    duration_ms: number;
  };
  return {
    name: data.name,
    artist: data.artists?.[0]?.name ?? '未知',
    coverUrl: data.album?.images?.[0]?.url ?? '',
    durationMs: data.duration_ms ?? 0,
  };
}

// Spotify oEmbed 拿元信息（无需 key，公开端点）
async function getSpotifyOEmbed(
  trackUrl: string,
): Promise<{ name: string; artist: string; coverUrl: string; durationMs: number } | null> {
  try {
    const resp = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(trackUrl)}&format=json`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { title: string; thumbnail_url: string };
    const parts = data.title.split(' - ');
    return {
      name: parts[0] || data.title,
      artist: parts.slice(1).join(' - ') || '未知',
      coverUrl: data.thumbnail_url || '',
      durationMs: 0, // oEmbed 不返回时长
    };
  } catch (e) {
    console.log('Spotify oEmbed 失败:', (e as Error).message);
    return null;
  }
}

// iTunes Search API 拿 30s preview（无需认证）
// Worker 直连 itunes.apple.com 可能被挡，走 VPS 反代（ITUNES_PROXY env）
async function searchItunes(
  trackName: string,
  artist: string,
  env: Env,
): Promise<{ previewUrl: string; coverUrl: string; durationMs: number; artist: string } | null> {
  const term = `${trackName} ${artist}`.trim();
  if (!term) return null;
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  };
  if (env.NCM_PROXY_TOKEN) headers['X-Proxy-Token'] = env.NCM_PROXY_TOKEN;

  const url = env.ITUNES_PROXY
    ? `${env.ITUNES_PROXY}/search?term=${encodeURIComponent(term)}&limit=8&media=music&entity=song`
    : `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&limit=8&media=music&entity=song`;

  const resp = await fetch(url, { headers });
  if (!resp.ok) return null;
  const data = (await resp.json()) as {
    resultCount: number;
    results: Array<{
      previewUrl: string;
      artworkUrl100: string;
      trackTimeMillis: number;
      trackName: string;
      artistName: string;
    }>;
  };
  const targetName = normalizeForMatch(trackName);
  const targetArtist = normalizeForMatch(artist);
  const candidates = data.results.filter((result) => result.previewUrl);
  if (data.resultCount === 0 || candidates.length === 0) return null;
  const r = candidates
    .map((result) => {
      const resultName = normalizeForMatch(result.trackName || '');
      const resultArtist = normalizeForMatch(result.artistName || '');
      let score = 0;
      if (resultName === targetName) score += 12;
      else if (resultName.includes(targetName) || targetName.includes(resultName)) score += 6;
      if (targetArtist && resultArtist === targetArtist) score += 8;
      else if (targetArtist && (resultArtist.includes(targetArtist) || targetArtist.includes(resultArtist))) score += 4;
      return { result, score };
    })
    .sort((a, b) => b.score - a.score)[0].result;
  const coverUrl = r.artworkUrl100?.replace('100x100bb', '300x300bb') ?? '';
  return {
    previewUrl: r.previewUrl,
    coverUrl,
    durationMs: r.trackTimeMillis ?? 0,
    artist: r.artistName ?? '',
  };
}

export async function parseSpotify(url: string, env: Env): Promise<ParseResult> {
  const resolvedUrl = await resolveSpotifyUrl(url);
  const trackId = extractSpotifyId(resolvedUrl);
  if (!trackId) {
    throw new Error(`无法从 Spotify 链接提取 track ID: ${url}`);
  }

  // 路径 1：有 key → Spotify Web API 拿最准元信息
  let trackInfo: { name: string; artist: string; coverUrl: string; durationMs: number } | null = null;
  if (env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET) {
    try {
      trackInfo = await getSpotifyTrack(trackId, env);
    } catch (e) {
      console.log('Spotify Web API 失败:', (e as Error).message);
    }
  }

  // 路径 2：无 key 或 Web API 失败 → oEmbed 拿元信息
  if (!trackInfo) {
    try {
      trackInfo = await getSpotifyOEmbed(resolvedUrl);
    } catch (e) {
      console.log('oEmbed exception:', (e as Error).message);
    }
  }

  // 都失败 → 抛错
  if (!trackInfo) {
    throw new Error('Spotify 解析失败：oEmbed 和 Web API 都不可用');
  }

  // 用元信息去 iTunes 拿 30s preview
  // artist 为"未知"时只用歌名搜（避免拼成"歌名 未知"搜不到）
  const searchArtist = (trackInfo.artist && trackInfo.artist !== '未知') ? trackInfo.artist : '';
  let itunes = null;
  try {
    itunes = await searchItunes(trackInfo.name, searchArtist, env);
  } catch (e) {
    console.log('iTunes exception:', (e as Error).message);
  }

  if (itunes) {
    // oEmbed 可能只拿到歌名没 artist，用 iTunes 的 artist 补全
    const finalArtist = (trackInfo.artist && trackInfo.artist !== '未知')
      ? trackInfo.artist
      : (itunes.artist || '未知');
    return {
      source: 'spotify',
      trackName: trackInfo.name,
      artist: finalArtist,
      coverUrl: itunes.coverUrl || trackInfo.coverUrl,
      durationSec: Math.floor(itunes.durationMs / 1000),
      playableUrl: itunes.previewUrl,
      expiresAt: 0,
    };
  }

  // 降级：iTunes 无匹配，只返回元信息不可播
  return {
    source: 'spotify',
    trackName: trackInfo.name,
    artist: trackInfo.artist,
    coverUrl: trackInfo.coverUrl,
    durationSec: Math.floor(trackInfo.durationMs / 1000),
    playableUrl: null,
    expiresAt: 0,
  };
}
