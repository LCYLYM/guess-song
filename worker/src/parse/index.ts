// 统一解析入口
// GET /api/parse?url=XXX → 自动检测来源 → 调对应解析器 → 返回 ParseResult

import { detectSource } from './types';
import { parseNetease } from './netease';
import { parseBilibili } from './bilibili';
import { parseSpotify } from './spotify';
import type { ParseResult, ParseError } from './types';

interface Env {
  NCM_API?: string;
  NCM_PROXY_TOKEN?: string;
  ITUNES_PROXY?: string;
  NETEASE_COOKIE?: string;
  BILI_API_PROXY?: string;
  BILI_PROXY_TOKEN?: string;
}

export async function handleParse(request: Request, env: Env): Promise<Response> {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Content-Type': 'application/json',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const url = new URL(request.url);
  const targetUrl = url.searchParams.get('url');
  if (!targetUrl) {
    return new Response(JSON.stringify({ error: 'Missing url param', source: 'unknown', url: '', reason: 'Missing url param', recoverable: false } satisfies ParseError), {
      status: 400,
      headers: corsHeaders,
    });
  }

  const source = detectSource(targetUrl);
  if (!source) {
    return new Response(
      JSON.stringify({
        source: 'unknown',
        url: targetUrl,
        reason: '不支持的链接来源，仅支持网易云/B站/Spotify',
        recoverable: false,
      } satisfies ParseError),
      { status: 400, headers: corsHeaders },
    );
  }

  try {
    let result: ParseResult;
    switch (source) {
      case 'netease':
        result = await parseNetease(targetUrl, env);
        break;
      case 'bilibili':
        result = await parseBilibili(targetUrl, env);
        break;
      case 'spotify':
        result = await parseSpotify(targetUrl, env);
        break;
    }

    return new Response(JSON.stringify(result), { headers: corsHeaders });
  } catch (e) {
    const err: ParseError = {
      source,
      url: targetUrl,
      reason: (e as Error).message,
      recoverable: true,
    };
    return new Response(JSON.stringify(err), { status: 502, headers: corsHeaders });
  }
}
