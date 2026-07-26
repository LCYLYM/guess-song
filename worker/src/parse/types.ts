// 解析结果统一类型

export type { Source } from '../types';

export interface ParseResult {
  source: 'netease' | 'bilibili' | 'spotify';
  trackName: string;
  artist: string;
  coverUrl: string;
  durationSec: number;
  playableUrl: string | null; // null = 不可播（Spotify 降级）
  expiresAt: number; // 直链过期时间戳，0 = 不过期
}

export interface ParseError {
  source: string;
  url: string;
  reason: string;
  recoverable: boolean;
  error?: string; // 简短错误标识
}

// 检测链接来源
export function detectSource(url: string): 'netease' | 'bilibili' | 'spotify' | null {
  const u = url.trim().toLowerCase();
  if (
    u.includes('music.163.com') ||
    u.includes('163cn.tv') ||
    u.includes('y.music.163.com')
  ) {
    return 'netease';
  }
  if (u.includes('bilibili.com') || u.includes('b23.tv')) {
    return 'bilibili';
  }
  if (u.includes('open.spotify.com') || u.includes('spotify.link') || u.startsWith('spotify:')) {
    return 'spotify';
  }
  return null;
}

// 从网易云链接提取歌曲 ID
export function extractNeteaseId(url: string): string | null {
  // 支持: music.163.com/#/song?id=XXX, music.163.com/song?id=XXX, 163cn.tv/短链
  const idMatch = url.match(/[?&]id=(\d+)/);
  if (idMatch) return idMatch[1];
  // 短链需要 fetch 跟随重定向拿真实 URL，这里先返回 null，由解析模块处理
  if (url.includes('163cn.tv') || url.includes('y.music.163.com')) {
    return null; // 标记需要重定向解析
  }
  return null;
}

// 从 B 站链接提取 BV 号
export function extractBvid(url: string): string | null {
  const bvMatch = url.match(/(BV[0-9A-Za-z]{10})/);
  if (bvMatch) return bvMatch[1];
  // b23.tv 短链需要重定向解析
  if (url.includes('b23.tv')) return null;
  return null;
}

// 从 Spotify 链接提取 track ID
export function extractSpotifyId(url: string): string | null {
  // open.spotify.com/track/XXX, spotify:track:XXX
  const trackMatch = url.match(/track[/:]([0-9A-Za-z]{22})/);
  return trackMatch ? trackMatch[1] : null;
}
