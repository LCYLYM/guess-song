// 头像组件 — dicebear 客户端生成，emoji 兜底
import { useMemo } from 'react';

// 简化版：用 emoji 作为头像（dicebear 打包留给 M4）
// 30 个预设 emoji
const EMOJIS = ['🎵', '🎸', '🎹', '🎺', '🥁', '🎤', '🎧', '🎷', '🎻', '🪕',
  '🐱', '🐶', '🦊', '🐼', '🦁', '🐯', '🐨', '🐰', '🐸', '🐵',
  '🌟', '🌙', '☀️', '🌈', '🎨', '🎯', '🎮', '🎲', '🃏', '👑'];

function hashSeed(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return Math.abs(h);
}

interface AvatarProps {
  seed: string;
  size?: number;
  className?: string;
}

export default function Avatar({ seed, size = 48, className }: AvatarProps) {
  const emoji = useMemo(() => {
    const idx = hashSeed(seed) % EMOJIS.length;
    return EMOJIS[idx];
  }, [seed]);

  // 彩色背景（基于 seed 选色）
  const bg = useMemo(() => {
    const colors = ['#FF5470', '#3A86FF', '#FFD23F', '#2EC4B6', '#9B5DE5', '#FF8C42'];
    return colors[hashSeed(seed + 'bg') % colors.length];
  }, [seed]);

  return (
    <div
      className={className}
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: bg,
        display: 'grid',
        placeItems: 'center',
        fontSize: size * 0.55,
        boxShadow: '3px 3px 0 var(--ink)',
        border: '2px solid var(--ink)',
      }}
    >
      {emoji}
    </div>
  );
}
