import { useEffect, useRef } from 'react';
import type { Player, RoomState, Submission } from '../hooks/useWebSocket';

interface Props {
  type: 'personal' | 'activity';
  player?: Player;
  room?: RoomState;
  submissions?: Submission[];
  players?: Player[];
  onClose?: () => void;
}

const W = 1080;
const H = 1350;
const COLORS = {
  ink: '#1A1330',
  paper: '#FFF9F0',
  white: '#FFFFFF',
  pink: '#FF5470',
  blue: '#3A86FF',
  yellow: '#FFD23F',
  mint: '#2EC4B6',
  orange: '#FF8C42',
  muted: '#6B6478',
  line: '#E9DFD2',
};

function hash(value: string): number {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) result = Math.imul(result ^ value.charCodeAt(i), 16777619);
  return result >>> 0;
}

function avatarGlyph(seed: string): string {
  const glyphs = ['M', 'V', 'C', 'K', 'R', 'S', 'A', 'J'];
  return glyphs[hash(seed) % glyphs.length];
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fillRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string) {
  ctx.fillStyle = color;
  roundedRect(ctx, x, y, w, h, r);
  ctx.fill();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}...`).width > maxWidth) trimmed = trimmed.slice(0, -1);
  return `${trimmed}...`;
}

function drawWaveform(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, color: string, seed: string) {
  const values = Array.from({ length: 48 }, (_, index) => 12 + ((hash(`${seed}-${index}`) % 44) / 44) * 58);
  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  values.forEach((height, index) => {
    const px = x + index * (width / values.length);
    ctx.beginPath();
    ctx.moveTo(px, y - height / 2);
    ctx.lineTo(px, y + height / 2);
    ctx.stroke();
  });
}

function drawAvatar(ctx: CanvasRenderingContext2D, player: Player, x: number, y: number, size: number) {
  const palette = [COLORS.pink, COLORS.blue, COLORS.mint, COLORS.orange, COLORS.yellow];
  const color = palette[hash(player.avatarSeed || player.nickname) % palette.length];
  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  ctx.arc(x + 9, y + 10, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS.white;
  ctx.font = `800 ${Math.round(size * 0.42)}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(avatarGlyph(player.avatarSeed || player.nickname), x, y + 4);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

export default function ShareCard({ type, player, room, submissions = [], players = [], onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const drawCard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = 2;
    canvas.width = W * scale;
    canvas.height = H * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, W, H);

    ctx.fillStyle = COLORS.paper;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(0, 0, W, 24);
    ctx.fillStyle = type === 'personal' ? COLORS.pink : COLORS.blue;
    ctx.fillRect(0, 24, W, 16);

    ctx.save();
    ctx.translate(W - 160, 190);
    ctx.rotate(-0.17);
    fillRoundRect(ctx, -220, -44, 430, 88, 20, COLORS.yellow);
    ctx.fillStyle = COLORS.ink;
    ctx.font = '800 27px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(type === 'personal' ? 'MY GUESSING REPORT' : 'THE ROOM REPORT', 0, 10);
    ctx.restore();
    ctx.textAlign = 'left';

    if (type === 'personal' && player) {
      thisDrawPersonal(ctx, player, room, submissions);
    } else if (room) {
      thisDrawActivity(ctx, room, submissions, players);
    }

    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(46, H - 98, W - 92, 2);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '600 20px Arial, "PingFang SC", sans-serif';
    ctx.fillText('群友团建猜歌', 48, H - 56);
    ctx.textAlign = 'right';
    ctx.fillText('GUESS SONG · PLAYLIST IN DISGUISE', W - 48, H - 56);
    ctx.textAlign = 'left';
  };

  useEffect(() => {
    drawCard();
  }, [type, player, room, submissions, players]);

  const download = () => {
    drawCard();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `猜歌${type === 'personal' ? '战绩' : '活动'}战报.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,19,48,.76)', display: 'grid', placeItems: 'center', zIndex: 100, padding: 16 }}>
      <section style={{ width: 'min(100%, 760px)', maxHeight: '94vh', overflow: 'auto', background: '#fff', borderRadius: 8, padding: 18, boxShadow: '0 20px 56px rgba(0,0,0,.28)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 800 }}>{type === 'personal' ? '个人战报' : '房间战报'}</div>
            <h2 style={{ fontSize: 19, margin: 0 }}>{type === 'personal' ? '我的猜歌夜' : '这场猜歌夜'}</h2>
          </div>
          {onClose && <button aria-label="关闭" title="关闭" onClick={onClose} style={{ width: 36, height: 36, borderRadius: 8, background: '#F4EEE5', color: 'var(--ink)', fontSize: 23, lineHeight: 1 }}>x</button>}
        </div>
        <canvas ref={canvasRef} style={{ display: 'block', width: '100%', borderRadius: 6, border: '1px solid var(--line)', background: 'var(--bg)' }} />
        <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          <button onClick={drawCard} style={{ flex: 1, minHeight: 44, borderRadius: 8, background: 'var(--c-secondary)', color: '#fff', fontWeight: 800 }}>重新生成</button>
          <button onClick={download} style={{ flex: 1, minHeight: 44, borderRadius: 8, background: 'var(--c-accent)', color: 'var(--ink)', fontWeight: 800 }}>下载 PNG</button>
        </div>
      </section>
    </div>
  );
}

function thisDrawPersonal(ctx: CanvasRenderingContext2D, player: Player, room: RoomState | undefined, submissions: Submission[]) {
  const revealedMine = submissions.filter((sub) => sub.playerId === player.playerId && sub.state === 'revealed');
  const correct = player.guessResults?.filter((result) => result.correct).length || player.score;
  let y = 138;

  ctx.fillStyle = COLORS.ink;
  ctx.font = '800 52px Arial, "PingFang SC", sans-serif';
  ctx.fillText('我的猜歌夜', 52, y);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '600 22px Arial, "PingFang SC", sans-serif';
  ctx.fillText(room ? `房间 ${room.roomCode}  ·  模式 ${room.mode}` : '群友团建猜歌', 54, y + 38);
  y += 128;

  drawAvatar(ctx, player, 118, y + 54, 116);
  ctx.fillStyle = COLORS.ink;
  ctx.font = '800 48px Arial, "PingFang SC", sans-serif';
  ctx.fillText(fitText(ctx, player.nickname, 500), 208, y + 36);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '600 23px Arial, "PingFang SC", sans-serif';
  ctx.fillText('把歌单藏进盲盒里的人', 210, y + 76);
  y += 174;

  fillRoundRect(ctx, 52, y, 976, 236, 24, COLORS.ink);
  ctx.fillStyle = COLORS.yellow;
  ctx.font = '800 20px Arial, sans-serif';
  ctx.fillText('CORRECT GUESSES', 84, y + 52);
  ctx.fillStyle = COLORS.white;
  ctx.font = '800 126px Arial, sans-serif';
  ctx.fillText(String(correct), 80, y + 174);
  ctx.fillStyle = 'rgba(255,255,255,.78)';
  ctx.font = '700 28px Arial, "PingFang SC", sans-serif';
  ctx.fillText('次命中', 216, y + 164);
  drawWaveform(ctx, 570, y + 130, 380, COLORS.pink, `${player.playerId}-${correct}`);
  y += 286;

  ctx.fillStyle = COLORS.ink;
  ctx.font = '800 32px Arial, "PingFang SC", sans-serif';
  ctx.fillText('我放进盲盒的歌', 54, y);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '600 20px Arial, "PingFang SC", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${revealedMine.length} 首已揭晓`, 1026, y);
  ctx.textAlign = 'left';
  y += 32;

  if (revealedMine.length === 0) {
    fillRoundRect(ctx, 52, y, 976, 128, 18, COLORS.white);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '700 24px Arial, "PingFang SC", sans-serif';
    ctx.fillText('下一首，就把你的歌单放进来。', 82, y + 74);
    return;
  }

  revealedMine.slice(0, 4).forEach((song, index) => {
    const color = [COLORS.pink, COLORS.blue, COLORS.mint, COLORS.orange][index % 4];
    fillRoundRect(ctx, 52, y, 976, 116, 18, COLORS.white);
    fillRoundRect(ctx, 52, y, 14, 116, 8, color);
    ctx.fillStyle = COLORS.ink;
    ctx.font = '800 25px Arial, "PingFang SC", sans-serif';
    ctx.fillText(fitText(ctx, song.trackName, 690), 92, y + 48);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '600 20px Arial, "PingFang SC", sans-serif';
    ctx.fillText(fitText(ctx, song.artist || '未知艺术家', 650), 92, y + 80);
    ctx.fillStyle = color;
    ctx.font = '800 22px Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`0${index + 1}`, 990, y + 66);
    ctx.textAlign = 'left';
    y += 136;
  });
}

function thisDrawActivity(ctx: CanvasRenderingContext2D, room: RoomState, submissions: Submission[], players: Player[]) {
  const revealed = submissions.filter((sub) => sub.state === 'revealed');
  const winner = [...players].sort((a, b) => b.score - a.score)[0];
  const totalCorrect = revealed.reduce((sum, song) => sum + Object.values(song.votes || {}).filter((vote) => vote === song.playerId).length, 0);
  let y = 138;

  ctx.fillStyle = COLORS.ink;
  ctx.font = '800 52px Arial, "PingFang SC", sans-serif';
  ctx.fillText('这场猜歌夜', 52, y);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '600 22px Arial, "PingFang SC", sans-serif';
  ctx.fillText(`房间 ${room.roomCode}  ·  模式 ${room.mode}`, 54, y + 38);
  y += 96;

  const stats = [
    { value: String(players.length), label: '参与的人', color: COLORS.yellow },
    { value: String(revealed.length), label: '揭晓的歌', color: COLORS.mint },
    { value: String(totalCorrect), label: '精准命中', color: COLORS.pink },
  ];
  stats.forEach((stat, index) => {
    const x = 52 + index * 326;
    fillRoundRect(ctx, x, y, 300, 170, 18, stat.color);
    ctx.fillStyle = COLORS.ink;
    ctx.font = '800 66px Arial, sans-serif';
    ctx.fillText(stat.value, x + 28, y + 90);
    ctx.font = '800 21px Arial, "PingFang SC", sans-serif';
    ctx.fillText(stat.label, x + 30, y + 132);
  });
  y += 232;

  fillRoundRect(ctx, 52, y, 976, 186, 24, COLORS.ink);
  ctx.fillStyle = COLORS.yellow;
  ctx.font = '800 19px Arial, sans-serif';
  ctx.fillText('TOP GUESSER', 84, y + 44);
  if (winner) {
    drawAvatar(ctx, winner, 124, y + 112, 84);
    ctx.fillStyle = COLORS.white;
    ctx.font = '800 38px Arial, "PingFang SC", sans-serif';
    ctx.fillText(fitText(ctx, winner.nickname, 470), 196, y + 108);
    ctx.fillStyle = COLORS.yellow;
    ctx.font = '800 30px Arial, "PingFang SC", sans-serif';
    ctx.fillText(`${winner.score} 分`, 196, y + 148);
  } else {
    ctx.fillStyle = COLORS.white;
    ctx.font = '800 30px Arial, "PingFang SC", sans-serif';
    ctx.fillText('下一轮等你上榜', 84, y + 112);
  }
  y += 248;

  ctx.fillStyle = COLORS.ink;
  ctx.font = '800 32px Arial, "PingFang SC", sans-serif';
  ctx.fillText('已揭晓歌单', 54, y);
  y += 34;
  const songs = revealed.slice().reverse().slice(0, 6);
  if (songs.length === 0) {
    fillRoundRect(ctx, 52, y, 976, 130, 18, COLORS.white);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '700 24px Arial, "PingFang SC", sans-serif';
    ctx.fillText('第一首歌马上就会写进这张战报。', 82, y + 76);
    return;
  }
  songs.forEach((song, index) => {
    const owner = players.find((candidate) => candidate.playerId === song.playerId);
    const color = [COLORS.blue, COLORS.pink, COLORS.mint, COLORS.orange][index % 4];
    fillRoundRect(ctx, 52, y, 976, 102, 16, COLORS.white);
    ctx.fillStyle = color;
    ctx.font = '800 20px Arial, sans-serif';
    ctx.fillText(`0${index + 1}`, 82, y + 58);
    ctx.fillStyle = COLORS.ink;
    ctx.font = '800 24px Arial, "PingFang SC", sans-serif';
    ctx.fillText(fitText(ctx, song.trackName, 590), 154, y + 44);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '600 18px Arial, "PingFang SC", sans-serif';
    ctx.fillText(fitText(ctx, `${song.artist || '未知'} · ${owner?.nickname || '匿名'}`, 690), 154, y + 74);
    y += 120;
  });
}
