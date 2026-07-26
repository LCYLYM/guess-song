import { useEffect, useState } from 'react';
import { useWebSocket } from '../hooks/useWebSocket';
import { useAudioSync } from '../hooks/useAudioSync';
import { joinRoom } from '../lib/api';
import { clearToken, getToken, getProfile, setProfile, setToken } from '../lib/token';
import Avatar from '../components/Avatar';
import ShareCard from '../components/ShareCard';

interface Props {
  roomCode: string;
  navigate: (to: string) => void;
}

export default function Room({ roomCode, navigate }: Props) {
  const storedToken = getToken();
  const token = storedToken.roomCode && storedToken.roomCode !== roomCode
    ? ''
    : storedToken.playerToken || storedToken.hostToken || '';
  const profile = getProfile();
  const ws = useWebSocket(roomCode, token);
  const { audioRef, autoplayBlocked, resumeAudio } = useAudioSync(ws.playState);
  const [submitUrl, setSubmitUrl] = useState('');
  const [parsing, setParsing] = useState(false);
  const [showShareCard, setShowShareCard] = useState<'personal' | 'activity' | null>(null);
  const [joinNickname, setJoinNickname] = useState(profile.nickname);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const isHost = !!ws.room?.isHost;
  const myPlayer = ws.players.find((p) => p.isSelf);
  const mode = ws.room?.mode || 'A';
  const canSubmit = ws.room?.status === 'in-round'
    && (ws.currentRound?.status === 'collecting' || ws.currentRound?.status === 'playing')
    && !(mode === 'A' && isHost);
  const isLiveAdd = canSubmit && !ws.currentRound?.submissionWindowOpen;

  const playingSub = ws.submissions.find((s) => s.submissionId === ws.playState?.submissionId);
  const revealedSubs = ws.submissions.filter((s) => s.state === 'revealed');

  // 当前是否可投票：播放中 + 不是提交者 + （B模式所有人 或 A模式非房主）
  const canVote = ws.playState && playingSub && playingSub.state === 'playing'
    && !ws.playState.isMine
    && !(mode === 'A' && isHost);

  useEffect(() => {
    if (!ws.playState) ws.setMyVote(null);
  }, [ws.playState?.submissionId]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const isRevealed = ws.revealResult?.submissionId === ws.playState?.submissionId;
  const timerAt = isRevealed ? ws.playState?.nextAt : ws.playState?.revealAt;
  const secondsLeft = timerAt ? Math.max(0, Math.ceil((timerAt - now) / 1000)) : null;

  if (!token) {
    return (
      <div className="page">
        <div style={{ textAlign: 'center', padding: 48 }}>
          <span style={{ display: 'inline-block', padding: '6px 12px', borderRadius: 999, background: 'var(--c-mint)', color: '#fff', fontSize: 12, fontWeight: 800 }}>房间进行中也能加入</span>
          <h1 style={{ margin: '16px 0 8px', fontSize: 28 }}>加入房间 {roomCode}</h1>
          <p style={{ color: 'var(--muted)' }}>进来就能听当前歌曲，也可以把自己的歌随机插入本轮。</p>
          <input
            value={joinNickname}
            onChange={(event) => setJoinNickname(event.target.value)}
            placeholder="你的昵称"
            style={{ width: 'min(100%, 340px)', padding: '12px 16px', border: '2px solid var(--line)', borderRadius: 12, fontSize: 15 }}
          />
          <button
            onClick={async () => {
              if (!joinNickname.trim()) { setJoinError('请输入昵称'); return; }
              setJoining(true); setJoinError(null);
              try {
                const avatarSeed = joinNickname.trim();
                const resp = await joinRoom({ roomCode, nickname: joinNickname.trim(), avatarSeed, avatarStyle: 'funny' });
                clearToken();
                setToken({ playerToken: resp.player.playerToken, roomCode: resp.roomCode });
                setProfile({ nickname: joinNickname.trim(), avatarSeed });
                window.location.reload();
              } catch (e) {
                setJoinError((e as Error).message);
              } finally {
                setJoining(false);
              }
            }}
            disabled={joining}
            style={{ display: 'block', width: 'min(100%, 340px)', margin: '12px auto 0', padding: 12, borderRadius: 12, background: 'var(--c-accent)', fontWeight: 800 }}
          >
            {joining ? '加入中...' : '立即加入'}
          </button>
          {joinError && <p style={{ color: 'var(--c-primary)', fontWeight: 700 }}>{joinError}</p>}
          <button onClick={() => navigate('/')} style={{ marginTop: 16, background: 'transparent', color: 'var(--muted)', textDecoration: 'underline' }}>回首页</button>
        </div>
      </div>
    );
  }

  const handleSubmit = async () => {
    if (!submitUrl.trim()) return;
    setParsing(true);
    try {
      ws.send({
        type: 'submit_song',
        sourceUrl: submitUrl.trim(),
      });
      setSubmitUrl('');
    } catch (e) {
      alert('投递失败: ' + (e as Error).message);
    } finally {
      setParsing(false);
    }
  };

  const handlePlayNext = () => {
    ws.send({ type: 'play_next' });
    ws.setMyVote(null);
  };

  const handleReveal = () => {
    if (ws.playState) {
      ws.send({ type: 'reveal', submissionId: ws.playState.submissionId });
    }
  };

  const handleVote = (votedForId: string) => {
    if (ws.playState) {
      ws.send({ type: 'vote', submissionId: ws.playState.submissionId, votedForId });
      ws.setMyVote(votedForId);
    }
  };

  const handleNextSong = () => {
    ws.send({ type: 'next_song' });
    ws.setMyVote(null);
  };

  const handleStartRound = () => {
    ws.send({ type: 'start_round', maxSubmissions: 3 });
  };

  const handleCloseWindow = () => {
    ws.send({ type: 'close_submission_window' });
  };

  const currentVoteCount = ws.playState ? (ws.voteCounts[ws.playState.submissionId] ?? 0) : 0;
  return (
    <div className="page">
      {/* 顶部信息 */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'var(--c-grape)', color: '#fff', padding: '6px 12px', borderRadius: 999, fontSize: 12, fontWeight: 800 }}>
            模式 {mode} · {isHost ? '房主' : '群友'}
          </span>
          <h1 style={{ margin: '8px 0 0', fontSize: 28, fontWeight: 800 }}>
            房间 {roomCode}
          </h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Avatar seed={profile.nickname || 'guest'} size={40} />
          <div>
            <div style={{ fontWeight: 800 }}>{profile.nickname || '玩家'}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>积分 {myPlayer?.score ?? 0}</div>
          </div>
          <button
            onClick={() => setShowShareCard('personal')}
            style={{ padding: '6px 12px', borderRadius: 999, background: 'var(--c-grape)', color: '#fff', fontWeight: 700, fontSize: 12 }}
          >
            我的卡片
          </button>
          <button
            onClick={() => setShowShareCard('activity')}
            style={{ padding: '6px 12px', borderRadius: 999, background: 'var(--c-mint)', color: '#fff', fontWeight: 700, fontSize: 12 }}
          >
            活动卡片
          </button>
        </div>
      </header>

      {/* 在线玩家墙 */}
      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 14, fontWeight: 800, color: 'var(--muted)', letterSpacing: '.07em', textTransform: 'uppercase', marginBottom: 12 }}>
          在线 · {ws.players.filter((p) => ws.room?.playerOnlineMap[p.playerId]?.online).length} 人
        </h2>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {ws.players.map((p) => (
            <div key={p.playerId} style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: '#fff', padding: '8px 14px 8px 8px', borderRadius: 999,
              boxShadow: 'var(--shadow-soft)',
              opacity: ws.room?.playerOnlineMap[p.playerId]?.online ? 1 : 0.4,
            }}>
              <Avatar seed={p.avatarSeed || p.nickname} size={32} />
              <span style={{ fontWeight: 700, fontSize: 14 }}>{p.nickname}</span>
              {p.isHost && <span style={{ fontSize: 11, color: 'var(--c-primary)', fontWeight: 800 }}>房主</span>}
            </div>
          ))}
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr)', gap: 24 }}>
        {/* 左：投歌 + 队列 + 记录板 */}
        <section>
          {/* 投歌表单 */}
          {canSubmit && (
            <div style={{ background: '#fff', borderRadius: 'var(--r-lg)', padding: 24, boxShadow: 'var(--shadow-soft)', marginBottom: 20 }}>
              <h3 style={{ margin: '0 0 4px', fontSize: 18, fontWeight: 800 }}>{isLiveAdd ? '中途加一首歌' : '投一首歌'}</h3>
              {isLiveAdd && <p style={{ margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }}>会随机插入还没播放的盲盒队列</p>}
              <input
                value={submitUrl}
                onChange={(e) => setSubmitUrl(e.target.value)}
                placeholder="粘贴网易云 / B站 / Spotify 链接"
                style={{ width: '100%', padding: '12px 16px', border: '2px solid var(--line)', borderRadius: 14, fontSize: 15 }}
              />
              <button
                onClick={handleSubmit}
                disabled={parsing || !submitUrl.trim()}
                style={{
                  marginTop: 12, width: '100%', padding: 12, borderRadius: 999,
                  background: 'var(--c-mint)', color: '#fff', fontWeight: 800,
                }}
              >
                {parsing ? '解析中...' : '投递 →'}
              </button>
            </div>
          )}

          {/* 房主控制 */}
          {isHost && (
            <div style={{ background: 'var(--c-accent)', borderRadius: 'var(--r-lg)', padding: 20, boxShadow: '0 10px 24px rgba(255,210,63,.18)', marginBottom: 20 }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 800 }}>房主控制</h3>
              {ws.room?.status === 'lobby' && (
                <button onClick={handleStartRound} style={{ width: '100%', padding: 12, borderRadius: 999, background: 'var(--ink)', color: '#fff', fontWeight: 800 }}>
                  开第 {(ws.room?.currentRound || 0) + 1} 轮
                </button>
              )}
              {ws.currentRound?.submissionWindowOpen && (
                <button onClick={handleCloseWindow} style={{ width: '100%', padding: 12, borderRadius: 999, background: 'var(--c-primary)', color: '#fff', fontWeight: 800 }}>
                  关闭投递窗口
                </button>
              )}
              {ws.room?.status === 'in-round' && !ws.currentRound?.submissionWindowOpen && (
                <div>
                  <p style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 700 }}>盲盒队列已洗牌，新歌仍可中途加入</p>
                  {!ws.playState && ws.queueSlots.length > 0 && (
                    <button onClick={handlePlayNext} style={{ width: '100%', padding: 12, borderRadius: 12, background: 'var(--ink)', color: '#fff', fontWeight: 800 }}>
                      开始下一首
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 播放队列 */}
          <div style={{ background: '#fff', borderRadius: 'var(--r-lg)', padding: 20, boxShadow: 'var(--shadow-soft)', marginBottom: 20 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 800 }}>
              盲盒队列
            </h3>
            {ws.currentRound?.submissionWindowOpen && <p style={{ color: 'var(--muted)', fontSize: 14, margin: 0 }}>收歌中，关闭后会自动洗牌。</p>}
            {!ws.currentRound && <p style={{ color: 'var(--muted)', fontSize: 14, margin: 0 }}>等待本轮开始。</p>}
            {!ws.currentRound?.submissionWindowOpen && ws.queueSlots.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))', gap: 10 }}>
                {ws.queueSlots.map((slot, index) => (
                  <div key={slot.slotId} style={{
                    minHeight: 78, padding: 12, borderRadius: 12,
                    background: slot.state === 'playing' ? 'var(--c-primary)' : index % 3 === 0 ? '#FFF4C6' : index % 3 === 1 ? '#E7F8F5' : '#EEF4FF',
                    color: slot.state === 'playing' ? '#fff' : 'var(--ink)',
                    border: '2px solid rgba(26,19,48,.08)',
                  }}>
                    <div style={{ fontSize: 11, fontWeight: 800, opacity: .74 }}>{slot.state === 'playing' ? '播放中' : '未揭晓片段'}</div>
                    <div style={{ marginTop: 6, fontSize: 14, fontWeight: 800 }}>{slot.state === 'playing' ? '正在猜' : '盲盒'}</div>
                  </div>
                ))}
              </div>
            )}
            {!ws.currentRound?.submissionWindowOpen && ws.currentRound && ws.queueSlots.length === 0 && <p style={{ color: 'var(--muted)', fontSize: 14, margin: 0 }}>本轮盲盒已揭晓。</p>}
          </div>

          {/* 记录板 — 已揭晓歌曲 + 投票明细 */}
          {revealedSubs.length > 0 && (
            <div style={{ background: '#fff', borderRadius: 'var(--r-lg)', padding: 20, boxShadow: 'var(--shadow-soft)' }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 800 }}>
                📋 本场记录 · {revealedSubs.length} 首
              </h3>
              {revealedSubs.slice().reverse().map((s) => {
                const submitter = ws.players.find((p) => p.playerId === s.playerId);
                const sVotes = s.votes || {};
                return (
                  <div key={s.submissionId} style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      {s.coverUrl && <img src={s.coverUrl} alt="" referrerPolicy="no-referrer" style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover' }} />}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.trackName}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>出自 {submitter?.nickname || '?'} · {s.artist}</div>
                      </div>
                    </div>
                    {Object.keys(sVotes).length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                        {Object.entries(sVotes).map(([voter, votedFor]) => {
                          const voterP = ws.players.find((p) => p.playerId === voter);
                          const correct = votedFor === s.playerId;
                          return (
                            <span key={voter} style={{
                              fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999,
                              background: correct ? 'var(--c-mint)' : '#eee',
                              color: correct ? '#fff' : 'var(--ink)',
                            }}>
                              {voterP?.nickname || '?'} {correct ? '✓' : '✗'}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 右：播放器 + 投票/揭晓 */}
        <section>
          {/* 播放器 */}
          {ws.playState ? (
            <div style={{ background: 'var(--c-primary)', color: '#fff', borderRadius: 'var(--r-lg)', padding: 24, boxShadow: 'var(--shadow-pink)', marginBottom: 20 }}>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 16 }}>
                {ws.playState.coverUrl && <img src={ws.playState.coverUrl} alt="" referrerPolicy="no-referrer" style={{ width: 64, height: 64, borderRadius: 14, objectFit: 'cover' }} />}
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '.07em', textTransform: 'uppercase', opacity: .88 }}>播放中</div>
                  <div style={{ fontSize: 20, fontWeight: 800 }}>
                    {isRevealed ? (ws.revealed?.trackName || ws.playState.trackName) : '???'}
                  </div>
                  <div style={{ fontSize: 14, opacity: .88 }}>
                    {isRevealed ? (ws.revealed?.artist || ws.playState.artist) : '猜猜是谁的歌'}
                  </div>
                </div>
              </div>
              <audio ref={audioRef} controls style={{ width: '100%' }} />
              {/* 投票状态 */}
              {!isRevealed && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 8, fontSize: 13, fontWeight: 700, opacity: .9 }}>
                  <span>已投票 {currentVoteCount} 人</span>
                  {secondsLeft !== null && <span>{secondsLeft}s 后自动揭晓</span>}
                </div>
              )}
              {isRevealed && secondsLeft !== null && (
                <div style={{ marginTop: 8, fontSize: 13, fontWeight: 800, opacity: .9, textAlign: 'center' }}>
                  {secondsLeft}s 后自动开始下一首
                </div>
              )}
              {autoplayBlocked && (
                <button onClick={resumeAudio} style={{ marginTop: 12, width: '100%', padding: 10, borderRadius: 12, background: '#fff', color: 'var(--ink)', fontWeight: 800 }}>
                  开启本机声音
                </button>
              )}
              {/* 房主揭晓按钮 */}
              {isHost && !isRevealed && (
                <button onClick={handleReveal} style={{ marginTop: 12, width: '100%', padding: 12, borderRadius: 999, background: 'var(--ink)', color: '#fff', fontWeight: 800 }}>
                  揭晓
                </button>
              )}
            </div>
          ) : (
            <div style={{ background: '#fff', borderRadius: 'var(--r-lg)', padding: 32, textAlign: 'center', boxShadow: 'var(--shadow-soft)', marginBottom: 20 }}>
              <p style={{ color: 'var(--muted)', margin: 0 }}>等待房主播放...</p>
            </div>
          )}

          {/* 投票区 — 播放中，群友选头像投 */}
          {canVote && !isRevealed && (
            <div style={{ background: '#fff', borderRadius: 'var(--r-lg)', padding: 20, boxShadow: 'var(--shadow-soft)', marginBottom: 20, border: '3px solid var(--c-secondary)' }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 800 }}>🗳️ 猜是谁分享的？</h3>
              <p style={{ color: 'var(--muted)', fontSize: 13, margin: '0 0 12px' }}>点头像投票，揭晓前可改</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: 10 }}>
                {ws.players
                  .filter((p) => p.playerId !== myPlayer?.playerId && !(mode === 'A' && p.isHost) && ws.room?.playerOnlineMap[p.playerId]?.online)
                  .map((p) => (
                    <button
                      key={p.playerId}
                      onClick={() => handleVote(p.playerId)}
                      style={{
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
                        padding: 10, borderRadius: 14, cursor: 'pointer',
                        background: ws.myVote === p.playerId ? 'var(--c-secondary)' : '#f7f5f0',
                        border: ws.myVote === p.playerId ? '2px solid var(--c-secondary)' : '2px solid transparent',
                        boxShadow: ws.myVote === p.playerId ? '0 4px 12px rgba(58,134,255,.3)' : 'none',
                        transition: 'all .15s',
                      }}
                    >
                      <Avatar seed={p.avatarSeed || p.nickname} size={36} />
                      <span style={{ fontSize: 11, fontWeight: 700, maxWidth: 64, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nickname}</span>
                      {ws.myVote === p.playerId && <span style={{ fontSize: 10, color: 'var(--c-secondary)', fontWeight: 800 }}>已投</span>}
                    </button>
                  ))}
              </div>
              {ws.myVote && (
                <p style={{ marginTop: 10, fontSize: 12, color: 'var(--c-secondary)', fontWeight: 700 }}>
                  已投票，揭晓前可改 →
                </p>
              )}
            </div>
          )}

          {/* 揭晓结果展示 — 所有玩家可见 */}
          {isRevealed && ws.revealResult && (
            <div style={{
              background: '#fff', borderRadius: 'var(--r-lg)', padding: 24,
              boxShadow: 'var(--shadow-soft)', marginBottom: 20,
              border: '3px solid var(--c-accent)',
              animation: 'popIn .4s ease-out',
            }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800 }}>
                🎉 揭晓！
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                <Avatar seed={ws.players.find((p) => p.playerId === ws.revealResult?.submitterId)?.avatarSeed || '?'} size={48} />
                <div>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>
                    是 <span style={{ color: 'var(--c-primary)' }}>
                      {ws.players.find((p) => p.playerId === ws.revealResult?.submitterId)?.nickname || '?'}
                    </span> 分享的
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--muted)' }}>{ws.revealed?.trackName || ws.playState?.trackName} — {ws.revealed?.artist || ws.playState?.artist}</div>
                </div>
              </div>

              {/* 投票结果明细 */}
              {Object.keys(ws.revealResult.votes).length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <p style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>投票结果：</p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {Object.entries(ws.revealResult.votes).map(([voter, votedFor]) => {
                      const voterP = ws.players.find((p) => p.playerId === voter);
                      const votedP = ws.players.find((p) => p.playerId === votedFor);
                      const correct = votedFor === ws.revealResult!.submitterId;
                      const isMe = voter === myPlayer?.playerId;
                      return (
                        <div key={voter} style={{
                          display: 'flex', alignItems: 'center', gap: 10,
                          padding: 8, borderRadius: 12,
                          background: correct ? 'rgba(46,196,182,.1)' : 'rgba(255,84,112,.08)',
                          animation: correct ? 'popIn .5s ease-out' : 'shakeX .4s',
                        }}>
                          <Avatar seed={voterP?.avatarSeed || '?'} size={32} />
                          <span style={{ flex: 1, fontWeight: 700, fontSize: 13 }}>
                            {voterP?.nickname || '?'}
                            {isMe && <span style={{ fontSize: 11, color: 'var(--c-grape)', marginLeft: 4 }}>（你）</span>}
                          </span>
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                            投了 {votedP?.nickname || '?'}
                          </span>
                          {correct ? (
                            <span style={{ fontSize: 20 }}>✨</span>
                          ) : (
                            <span style={{ fontSize: 18 }}>😅</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 猜对统计 */}
              {ws.revealResult.correctVoters.length > 0 && (
                <div style={{ marginTop: 12, padding: 12, background: 'rgba(46,196,182,.12)', borderRadius: 14, textAlign: 'center' }}>
                  <span style={{ fontWeight: 800, color: 'var(--c-mint)' }}>
                    🎊 {ws.revealResult.correctVoters.length} 人猜对！+1 分
                  </span>
                </div>
              )}

              {/* 房主：下一首 */}
              {isHost && (
                <button onClick={handleNextSong} style={{ marginTop: 16, width: '100%', padding: 12, borderRadius: 999, background: 'var(--c-secondary)', color: '#fff', fontWeight: 800 }}>
                  下一首 →
                </button>
              )}
              {!isHost && (
                <p style={{ marginTop: 12, textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
                  等待房主开始下一首...
                </p>
              )}
            </div>
          )}

          {/* 错误提示 */}
          {ws.error && (
            <div style={{ padding: 12, background: '#fee', borderRadius: 14, color: 'var(--c-primary)', fontWeight: 700, marginBottom: 20 }}>
              {ws.error}
            </div>
          )}

          {/* 连接状态 */}
          {!ws.connected && (
            <div style={{ padding: 12, background: 'var(--c-accent)', borderRadius: 14, textAlign: 'center', fontWeight: 700 }}>
              断线重连中...
            </div>
          )}
        </section>
      </div>

      {/* 分享卡片弹窗 */}
      {showShareCard && myPlayer && ws.room && (
        <ShareCard
          type={showShareCard}
          player={myPlayer}
          room={ws.room}
          submissions={ws.submissions}
          players={ws.players}
          onClose={() => setShowShareCard(null)}
        />
      )}

      {/* 动画 keyframes（内联 style 标签）*/}
      <style>{`
        @keyframes popIn {
          0% { transform: scale(.85); opacity: 0; }
          60% { transform: scale(1.04); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes shakeX {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-4px); }
          75% { transform: translateX(4px); }
        }
      `}</style>
    </div>
  );
}
