// 软同步音频播放器
// host 点播放带时间戳 T，客户端瞄准 T+网络延迟起播
// 落后者 seek 追赶，领先者正常播，不做帧级锁死
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayState } from './useWebSocket';

const NETWORK_DELAY_MS = 800; // 估算网络延迟

export function useAudioSync(playState: PlayState | null) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!playState) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setAutoplayBlocked(false);
      return;
    }

    audio.src = playState.playableUrl;
    setAutoplayBlocked(false);

    // 计算起播时间：serverTimestamp + NETWORK_DELAY - now
    const targetStart = playState.serverTimestamp + NETWORK_DELAY_MS;
    const now = Date.now();
    const offset = targetStart - now;

    const startPlayback = () => {
      audio.play().then(() => setAutoplayBlocked(false)).catch((e) => {
        console.log('播放失败:', e);
        setAutoplayBlocked(true);
      });
    };

    if (offset > 0) {
      // 还没到起播时间，延迟起播
      const timer = setTimeout(() => {
        startPlayback();
      }, offset);
      return () => clearTimeout(timer);
    } else {
      // 已经过了起播时间，seek 到对应位置
      const elapsedSec = -offset / 1000;
      audio.currentTime = Math.min(elapsedSec, playState.durationSec || 0);
      startPlayback();
    }
  }, [playState?.submissionId, playState?.serverTimestamp, playState?.playableUrl]);

  const resumeAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.play().then(() => setAutoplayBlocked(false)).catch(() => setAutoplayBlocked(true));
  }, []);

  return { audioRef, autoplayBlocked, resumeAudio };
}
