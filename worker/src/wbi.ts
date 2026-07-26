// B站 wbi 签名算法
// 参考: https://github.com/SocialSisterYi/bilibili-API-collect
// wbi 签名 = img_key + sub_key 拼接后按特定置换表重排，取前 32 字符作为 key，
// 再对查询参数 + ts 做 MD5(参数排序后拼接 + key)

// Workers nodejs_compat 下 node:crypto 可用
import { createHash } from 'node:crypto';

interface BiliEnv {
  BILI_API_PROXY?: string;
  BILI_PROXY_TOKEN?: string;
}

// wbi 置换表（固定值，B站客户端用）
const MIXIN_KEY_ENC_TAB: number[] = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

// 从 img_url 和 sub_url 提取 key
export function getMixinKey(orig: string): string {
  const mixinKey = orig.slice(0, 32);
  return MIXIN_KEY_ENC_TAB.map((i) => mixinKey[i]).join('');
}

// 对查询参数做 wbi 签名
export function signWbi(
  params: Record<string, string | number>,
  imgKey: string,
  subKey: string,
): { w_rid: string; wts: number } {
  const mixinKey = getMixinKey(imgKey + subKey);
  const wts = Math.floor(Date.now() / 1000);
  const paramsWithTs: Record<string, string | number> = { ...params, wts };

  // 按 key 字典序排序后拼接
  const query = Object.keys(paramsWithTs)
    .sort()
    .map((k) => `${k}=${paramsWithTs[k]}`)
    .join('&');

  const wRid = createHash('md5').update(query + mixinKey).digest('hex');
  return { w_rid: wRid, wts };
}

// 获取 wbi keys（img_url + sub_url），有缓存
let wbiKeysCache: { imgKey: string; subKey: string; fetchedAt: number } | null = null;
const WBI_KEY_TTL = 30 * 60 * 1000; // 30 分钟

export async function getWbiKeys(env: BiliEnv): Promise<{ imgKey: string; subKey: string }> {
  if (wbiKeysCache && Date.now() - wbiKeysCache.fetchedAt < WBI_KEY_TTL) {
    return wbiKeysCache;
  }

  const url = env.BILI_API_PROXY
    ? `${env.BILI_API_PROXY}/x/web-interface/nav`
    : 'https://api.bilibili.com/x/web-interface/nav';
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Referer': 'https://www.bilibili.com',
  };
  if (env.BILI_PROXY_TOKEN) headers['X-Proxy-Token'] = env.BILI_PROXY_TOKEN;

  const resp = await fetch(url, { headers });
  const data = (await resp.json()) as any;
  const imgUrl: string = data.data.wbi_img.img_url;
  const subUrl: string = data.data.wbi_img.sub_url;

  const imgKey = imgUrl.slice(imgUrl.lastIndexOf('/') + 1, imgUrl.lastIndexOf('.'));
  const subKey = subUrl.slice(subUrl.lastIndexOf('/') + 1, subUrl.lastIndexOf('.'));

  wbiKeysCache = { imgKey, subKey, fetchedAt: Date.now() };
  return { imgKey, subKey };
}
