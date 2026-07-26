// B站音频流反代
// B站音频流有 referer/UA 限制，浏览器 <audio> 直接播会被 403
// Worker fetch 带 referer + UA，流式透传 + 加 CORS 头
// 流式响应不计 CPU 时间（Cloudflare 官方确认）

import { BILI_UA, BILI_REFERER } from '../parse/bilibili';

export async function handleBilibiliStream(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const targetUrl = url.searchParams.get('url');
  if (!targetUrl) {
    return new Response('Missing url param', { status: 400 });
  }

  // 安全校验：B站音频流 CDN 域名变种多（bilivideo.com/mountaintoys.cn/bilibili.com 等），
  // 用路径特征 + 域名后缀双重匹配
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return new Response('Invalid url', { status: 400 });
  }
  // B站音频流路径特征：含 /upgcxcode/ 或 /upos/
  const isBiliPath = parsed.pathname.includes('/upgcxcode/') || parsed.pathname.includes('/upos/');
  // 域名特征：含 bili 关键词或已知 CDN
  const isBiliHost =
    parsed.hostname.includes('bilivideo') ||
    parsed.hostname.includes('bilibili') ||
    parsed.hostname.includes('mountaintoys') ||
    parsed.hostname.includes('bilivideo.cn') ||
    parsed.hostname.endsWith('.cn') && parsed.pathname.includes('/upgcxcode/');
  if (!isBiliPath && !isBiliHost) {
    return new Response('Forbidden host', { status: 403 });
  }

  // 透传 Range 请求头（音频拖拽）
  const reqHeaders: Record<string, string> = {
    'User-Agent': BILI_UA,
    Referer: BILI_REFERER,
  };
  const range = request.headers.get('Range');
  if (range) {
    reqHeaders['Range'] = range;
  }

  const upstream = await fetch(targetUrl, { headers: reqHeaders });

  if (!upstream.ok && upstream.status !== 206) {
    return new Response(`Upstream ${upstream.status}`, { status: 502 });
  }

  // 流式透传 + 加 CORS 头
  const respHeaders = new Headers();
  respHeaders.set('Access-Control-Allow-Origin', '*');
  respHeaders.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  respHeaders.set('Access-Control-Allow-Headers', 'Range');
  respHeaders.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');

  // 透传上游关键头
  const passthrough = ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges'];
  for (const h of passthrough) {
    const v = upstream.headers.get(h);
    if (v) respHeaders.set(h, v);
  }

  // 处理 OPTIONS 预检
  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: respHeaders });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });
}
