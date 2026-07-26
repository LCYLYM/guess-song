// Worker 环境变量类型
export interface Env {
  ADMIN_TOKEN: string;
  NCM_API?: string; // 外部 NeteaseCloudMusicApi 服务（部署阶段配置）
  NCM_PROXY_TOKEN?: string; // NCM 反代校验 token
  ITUNES_PROXY?: string; // iTunes API 反代（Spotify preview）
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  NETEASE_COOKIE?: string;
  // 可选 B站 API 反代。不要在仓库中提交真实地址或 token。
  BILI_API_PROXY?: string;
  BILI_PROXY_TOKEN?: string; // 反代校验 token
  ROOM: DurableObjectNamespace;
  ADMIN: DurableObjectNamespace;
}
