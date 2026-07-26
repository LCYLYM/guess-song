import { useState, useEffect } from 'react';
import { getToken, setToken } from '../lib/token';

interface Props {
  navigate: (to: string) => void;
}

interface RoomMeta {
  roomCode: string;
  mode: 'A' | 'B';
  status: string;
  createdAt: number;
}

export default function Admin({ navigate }: Props) {
  const [adminToken, setAdminToken] = useState('');
  const [loggedIn, setLoggedIn] = useState(!!getToken().hostToken);
  const [rooms, setRooms] = useState<RoomMeta[]>([]);
  const [allowB, setAllowB] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const token = getToken().hostToken || '';

  const fetchRooms = async () => {
    try {
      const resp = await fetch('/api/admin/rooms', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setRooms(data.rooms || []);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const fetchMode = async () => {
    const resp = await fetch('/api/admin/mode', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (resp.ok) {
      const data = await resp.json();
      setAllowB(data.allowB);
    }
  };

  useEffect(() => {
    if (loggedIn) {
      fetchRooms();
      fetchMode();
    }
  }, [loggedIn]);

  const handleLogin = () => {
    if (!adminToken.trim()) { setError('请输入 admin token'); return; }
    setToken({ hostToken: adminToken });
    setLoggedIn(true);
    setAdminToken('');
  };

  const toggleB = async () => {
    const newVal = !allowB;
    setAllowB(newVal);
    await fetch('/api/admin/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ allowB: newVal }),
    });
  };

  if (!loggedIn) {
    return (
      <div className="page">
        <div style={{ maxWidth: 400, margin: '80px auto' }}>
          <div style={{ background: '#fff', borderRadius: 'var(--r-lg)', padding: 32, boxShadow: 'var(--shadow-soft)' }}>
            <h1 style={{ margin: '0 0 16px', fontSize: 24, fontWeight: 800 }}>Admin 登录</h1>
            <input
              value={adminToken}
              onChange={(e) => setAdminToken(e.target.value)}
              placeholder="ADMIN_TOKEN"
              type="password"
              style={{ width: '100%', padding: 12, border: '2px solid var(--line)', borderRadius: 14, marginBottom: 16 }}
            />
            <button
              onClick={handleLogin}
              style={{ width: '100%', padding: 14, borderRadius: 999, background: 'var(--ink)', color: '#fff', fontWeight: 800 }}
            >
              登录
            </button>
            {error && <p style={{ color: 'var(--c-primary)', marginTop: 12 }}>{error}</p>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800 }}>Admin 面板</h1>
        <button
          onClick={() => { localStorage.removeItem('gs_hostToken'); setLoggedIn(false); navigate('/'); }}
          style={{ padding: '8px 16px', borderRadius: 999, background: 'var(--c-primary)', color: '#fff', fontWeight: 700 }}
        >
          退出
        </button>
      </header>

      {/* 模式开关 */}
      <section style={{ background: 'var(--c-accent)', borderRadius: 'var(--r-lg)', padding: 20, marginBottom: 24, boxShadow: '0 10px 24px rgba(255,210,63,.18)' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 800 }}>全局模式开关</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <span style={{ fontWeight: 700 }}>允许 B 模式（房主当玩家）</span>
          <button
            onClick={toggleB}
            style={{
              padding: '10px 20px', borderRadius: 999, fontWeight: 800,
              background: allowB ? 'var(--c-mint)' : '#ccc',
              color: allowB ? '#fff' : 'var(--ink)',
            }}
          >
            {allowB ? '已开启' : '已关闭'}
          </button>
        </div>
      </section>

      {/* 房间列表 */}
      <section style={{ background: '#fff', borderRadius: 'var(--r-lg)', padding: 20, boxShadow: 'var(--shadow-soft)' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 800 }}>活跃房间 · {rooms.length}</h2>
        <button onClick={fetchRooms} style={{ marginBottom: 16, padding: '8px 16px', borderRadius: 999, background: 'var(--c-secondary)', color: '#fff', fontWeight: 700, fontSize: 13 }}>
          刷新
        </button>
        {rooms.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>暂无活跃房间</p>
        ) : (
          <div>
            {rooms.map((r) => (
              <div key={r.roomCode} style={{ display: 'flex', gap: 16, padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
                <span style={{ fontWeight: 800, fontFamily: 'monospace', fontSize: 18 }}>{r.roomCode}</span>
                <span style={{ background: r.mode === 'A' ? 'var(--c-primary)' : 'var(--c-secondary)', color: '#fff', padding: '2px 8px', borderRadius: 999, fontSize: 12, fontWeight: 800 }}>
                  模式 {r.mode}
                </span>
                <span style={{ color: 'var(--muted)' }}>{r.status}</span>
                <span style={{ color: 'var(--muted)', fontSize: 13 }}>{new Date(r.createdAt).toLocaleString('zh-CN')}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {error && <p style={{ color: 'var(--c-primary)', marginTop: 16 }}>{error}</p>}
    </div>
  );
}
