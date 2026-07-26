// 网易云 weapi 加密实现
// 算法: AES-CBC(参数, presetKey) + AES-CBC(secretKey, presetKey) + RSA(pubKey, secretKey)
// 参考: NeteaseCloudMusicApi (Binaryify) + meting-workers (Zxis233)
// Workers WebCrypto API 实现

// 网易云固定密钥
const presetKey = Buffer.from('0CoJUm6Qyw8W8jud', 'utf-8');
const pubKey = '010001';
// 正确的 RSA modulus（多源核对：Jack-Cherish/python-spider、metowolf、blog.imadx）
const modulus = '00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7';
const iv = Buffer.from('0102030405060708', 'utf-8');

// 生成随机 16 字节 secretKey（base64）
function genSecretKey(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let key = '';
  for (let i = 0; i < 16; i++) {
    key += chars[Math.floor(Math.random() * chars.length)];
  }
  return key;
}

// AES-CBC 加密
async function aesEncrypt(text: string, key: Buffer): Promise<string> {
  // 手动 PKCS7 padding（WebCrypto 的 importKey 对 raw key 长度有要求）
  const dataBuf = Buffer.from(text, 'utf-8');
  const padLen = 16 - (dataBuf.length % 16);
  const padded = Buffer.concat([dataBuf, Buffer.alloc(padLen, padLen)]);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key as unknown as ArrayBuffer,
    { name: 'AES-CBC', length: 128 },
    false,
    ['encrypt'],
  );
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: iv as unknown as ArrayBuffer },
    cryptoKey,
    padded as unknown as ArrayBuffer,
  );
  return Buffer.from(encrypted).toString('base64');
}

// RSA 加密（公钥指数 e=0x10001，模数固定）
// Workers WebCrypto 不直接支持 RSA-OAEP with 自定义公钥导入为 JWK
// 用 jsbn 纯 JS 实现替代
function rsaEncrypt(text: string): string {
  // 简易 RSA: result = text^e mod n
  // 网易云用 noPadding，直接模幂
  // 这里用 BigInt 实现
  const n = BigInt('0x' + modulus);
  const e = BigInt(pubKey);

  // text 转 byte array，再转 BigInt（big-endian）
  const bytes = Buffer.from(text, 'utf-8');
  let m = 0n;
  for (let i = 0; i < bytes.length; i++) {
    m = (m << 8n) | BigInt(bytes[i]);
  }

  // 模幂
  let result = 1n;
  let base = m % n;
  let exp = e;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % n;
    base = (base * base) % n;
    exp >>= 1n;
  }

  // 转 hex，补到 256 字符
  let hex = result.toString(16);
  while (hex.length < 256) hex = '0' + hex;
  return hex;
}

// weapi 加密：返回 { params, encSecKey }
export async function weapiEncrypt(data: object): Promise<{ params: string; encSecKey: string }> {
  const text = JSON.stringify(data);
  const secretKey = genSecretKey();

  // 两层 AES
  const enc1 = await aesEncrypt(text, presetKey);
  const enc2 = await aesEncrypt(enc1, Buffer.from(secretKey, 'utf-8'));

  // RSA 加密 secretKey
  const encSecKey = rsaEncrypt(secretKey);

  return {
    params: enc2,
    encSecKey,
  };
}
