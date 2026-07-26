import { useState } from 'react';
import { createRoom, joinRoom } from '../lib/api';
import { clearToken, setToken, setProfile, getToken, getProfile } from '../lib/token';
import Avatar from '../components/Avatar';

interface Props {
  navigate: (to: string) => void;
}

export default function Home({ navigate }: Props) {
  const [mode, setMode] = useState<'A' | 'B'>('A');
  const [nickname, setNickname] = useState(getProfile().nickname);
  const [joinCode, setJoinCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const avatarSeed = nickname || 'guest';

  const handleCreate = async () => {
    if (!nickname.trim()) { setError('请输入昵称'); return; }
    setLoading(true); setError(null);
    try {
      const resp = await createRoom({ mode, nickname, avatarSeed, avatarStyle: 'funny' });
      setToken({ hostToken: resp.hostToken, playerToken: resp.player.playerToken, roomCode: resp.roomCode });
      setProfile({ nickname, avatarSeed });
      navigate(`/room/${resp.roomCode}`);
    } catch (e) {
      setError((e as Error).message);
    } finally { setLoading(false); }
  };

  const handleJoin = async () => {
    if (!nickname.trim()) { setError('请输入昵称'); return; }
    if (joinCode.length !== 6) { setError('房间码 6 位'); return; }
    setLoading(true); setError(null);
    try {
      const existing = getToken().playerToken;
      const resp = await joinRoom({ roomCode: joinCode.toUpperCase(), nickname, avatarSeed, avatarStyle: 'funny', playerToken: existing });
      clearToken();
      setToken({ playerToken: resp.player.playerToken, roomCode: resp.roomCode });
      setProfile({ nickname, avatarSeed });
      navigate(`/room/${joinCode.toUpperCase()}`);
    } catch (e) {
      setError((e as Error).message);
    } finally { setLoading(false); }
  };

  return (
    <div className="page">
      <header className="home-hero">
        <span className="hero-kicker">
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--c-accent)' }} />
          群友团建 · 猜歌之夜
        </span>
        <h1>
          谁的<span>歌单</span>？
        </h1>
        <p>
          投一首歌，全员连麦猜是谁分享的。B站/网易云/Spotify 都能投。
        </p>
        <div className="hero-meter" aria-label="游戏流程">
          <span>DROP A LINK</span><i />
          <span>LISTEN</span><i />
          <span>VOTE</span><i />
          <span>REVEAL</span>
        </div>
      </header>

      <div className="home-actions">
        {/* 创建房间 */}
        <section className="home-panel create-panel">
          <h2 style={{ margin: '0 0 16px', fontSize: 22, fontWeight: 800 }}>创建房间</h2>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: 'var(--muted)', letterSpacing: '.07em', textTransform: 'uppercase', marginBottom: 8 }}>昵称</label>
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="你的昵称"
              style={{ width: '100%', padding: '12px 16px', border: '2px solid var(--line)', borderRadius: 14, fontSize: 15 }}
            />
            <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
              <Avatar seed={avatarSeed} size={48} />
              <span style={{ color: 'var(--muted)', fontSize: 14 }}>你的头像预览</span>
            </div>
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: 'var(--muted)', letterSpacing: '.07em', textTransform: 'uppercase', marginBottom: 8 }}>模式</label>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setMode('A')}
                style={{
                  flex: 1, padding: '12px', borderRadius: 14, fontWeight: 800,
                  background: mode === 'A' ? 'var(--c-primary)' : '#fff',
                  color: mode === 'A' ? '#fff' : 'var(--ink)',
                  boxShadow: mode === 'A' ? 'var(--shadow-pink)' : 'inset 0 0 0 2px var(--line)',
                }}
              >
                A · 房主当 MC
              </button>
              <button
                onClick={() => setMode('B')}
                style={{
                  flex: 1, padding: '12px', borderRadius: 14, fontWeight: 800,
                  background: mode === 'B' ? 'var(--c-secondary)' : '#fff',
                  color: mode === 'B' ? '#fff' : 'var(--ink)',
                  boxShadow: mode === 'B' ? 'var(--shadow-blue)' : 'inset 0 0 0 2px var(--line)',
                }}
              >
                B · 房主也玩
              </button>
            </div>
            <p style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: 13 }}>
              {mode === 'A' ? '房主能看到谁投的哪首，不参与猜' : '房主看不到提交者，跟群友一起猜'}
            </p>
          </div>
          <button
            onClick={handleCreate}
            disabled={loading}
            style={{
              width: '100%', padding: '14px', borderRadius: 999,
              background: 'var(--c-accent)', color: 'var(--ink)',
              fontWeight: 800, fontSize: 16,
              boxShadow: '0 12px 26px rgba(255,210,63,.24)',
            }}
          >
            {loading ? '创建中...' : '创建房间 →'}
          </button>
        </section>

        {/* 加入房间 */}
        <section className="home-panel join-panel">
          <h2 style={{ margin: '0 0 16px', fontSize: 22, fontWeight: 800 }}>加入房间</h2>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: 'rgba(255,255,255,.88)', letterSpacing: '.07em', textTransform: 'uppercase', marginBottom: 8 }}>房间码</label>
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
              placeholder="6 位码"
              style={{
                width: '100%', padding: '14px 16px', borderRadius: 14, fontSize: 24,
                fontWeight: 800, letterSpacing: '.3em', textAlign: 'center',
                border: '2px solid rgba(255,255,255,.3)', background: 'rgba(255,255,255,.15)',
                color: '#fff',
              }}
            />
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: 'rgba(255,255,255,.88)', letterSpacing: '.07em', textTransform: 'uppercase', marginBottom: 8 }}>昵称</label>
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="你的昵称"
              style={{
                width: '100%', padding: '12px 16px', borderRadius: 14, fontSize: 15,
                border: '2px solid rgba(255,255,255,.3)', background: 'rgba(255,255,255,.15)',
                color: '#fff',
              }}
            />
          </div>
          <button
            onClick={handleJoin}
            disabled={loading || joinCode.length !== 6}
            style={{
              width: '100%', padding: '14px', borderRadius: 999,
              background: 'var(--ink)', color: '#fff',
              fontWeight: 800, fontSize: 16,
            }}
          >
            {loading ? '加入中...' : '加入房间 →'}
          </button>
        </section>
      </div>

      {error && (
        <div style={{ marginTop: 24, padding: 16, background: '#fee', borderRadius: 14, color: 'var(--c-primary)', fontWeight: 700 }}>
          {error}
        </div>
      )}

      <footer className="home-footer">
        <p>实时房间由 Cloudflare Workers + Durable Objects 驱动</p>
        <button onClick={() => navigate('/admin')} style={{ marginTop: 12, padding: '6px 16px', borderRadius: 999, background: 'transparent', color: 'var(--muted)', border: '2px solid var(--line)', fontWeight: 700, fontSize: 12 }}>
          Admin
        </button>
      </footer>
    </div>
  );
}
