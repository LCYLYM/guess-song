// WebSocket 连接 + 状态同步
import { useEffect, useRef, useState, useCallback } from 'react';
import type { Player } from '../lib/api';

export type { Player };

export interface RoomState {
  roomCode: string;
  mode: 'A' | 'B';
  status: string;
  currentRound: number;
  maxSubmissionsPerPlayerPerRound: number;
  isHost: boolean;
  playerOnlineMap: Record<string, { online: boolean; lastHeartbeat: number }>;
}

export interface Submission {
  submissionId: string;
  playerId: string;
  source: string;
  sourceUrl?: string;
  trackName: string;
  artist: string;
  coverUrl: string;
  durationSec: number;
  state: 'queued' | 'playing' | 'revealed';
  resolvedAudioUrl: string | null;
  guessResults: Array<{ playerToken: string; correct: boolean }>;
  votes?: Record<string, string>;
  voteCount: number;
  myVote?: string;
  isMine: boolean;
}

export interface Round {
  roundNumber: number;
  status: string;
  submissionWindowOpen: boolean;
}

export interface QueueSlot {
  slotId: string;
  state: 'queued' | 'playing';
}

export interface PlayState {
  submissionId: string;
  playableUrl: string;
  trackName: string;
  artist: string;
  coverUrl: string;
  durationSec: number;
  serverTimestamp: number;
  submitterId?: string;
  isMine: boolean;
  revealAt?: number;
  nextAt?: number;
}

export function useWebSocket(roomCode: string, token: string) {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [currentRound, setCurrentRound] = useState<Round | null>(null);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [queueSlots, setQueueSlots] = useState<QueueSlot[]>([]);
  const [playState, setPlayState] = useState<PlayState | null>(null);
  const [revealed, setRevealed] = useState<{ submissionId: string; playerId: string; trackName: string; artist: string; coverUrl: string } | null>(null);
  const [revealResult, setRevealResult] = useState<{
    submissionId: string;
    submitterId: string;
    votes: Record<string, string>;
    correctVoters: string[];
  } | null>(null);
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>({});
  const [myVote, setMyVote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const closedByHook = useRef(false);

  useEffect(() => {
    if (!roomCode || !token) return;
    closedByHook.current = false;
    // HTTPS 页面必须用 wss://，否则被 mixed content 拦截
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}/api/room/${roomCode}/ws?token=${token}`);
    wsRef.current = ws;

    ws.onopen = () => setConnected(true);
    ws.onclose = () => {
      setConnected(false);
      if (closedByHook.current) return;
      // 3 秒后重连
      setTimeout(() => location.reload(), 3000);
    };
    ws.onerror = () => setError('连接错误');
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      switch (msg.type) {
        case 'state_sync':
          setRoom(msg.room);
          setPlayers(msg.players);
          setCurrentRound(msg.currentRound);
          setSubmissions(msg.submissions);
          setQueueSlots(msg.queueSlots || []);
          setVoteCounts(msg.voteCounts || {});
          setMyVote(msg.myVote || null);
          // 断线重连：恢复当前 playState
          if (msg.playState) {
            setPlayState(msg.playState);
            // 如果当前播放的已揭晓，恢复 revealResult
            const sub = msg.submissions.find((s: any) => s.submissionId === msg.playState.submissionId);
            if (sub && sub.state === 'revealed' && sub.votes) {
              const correctVoters = Object.entries(sub.votes as Record<string, string>)
                .filter(([, votedFor]) => votedFor === sub.playerId)
                .map(([voter]) => voter);
              setRevealed({
                submissionId: sub.submissionId,
                playerId: sub.playerId,
                trackName: sub.trackName,
                artist: sub.artist,
                coverUrl: sub.coverUrl,
              });
              setRevealResult({
                submissionId: sub.submissionId,
                submitterId: sub.playerId,
                votes: sub.votes,
                correctVoters,
              });
            } else {
              setRevealed(null);
              setRevealResult(null);
            }
          } else {
            setPlayState(null);
            setRevealed(null);
            setRevealResult(null);
            setMyVote(null);
          }
          break;
        case 'submission_added':
          setSubmissions((prev) => [...prev, msg.submission]);
          break;
        case 'play_started':
          setPlayState({
            submissionId: msg.submissionId,
            playableUrl: msg.playableUrl,
            trackName: msg.trackName,
            artist: msg.artist,
            coverUrl: msg.coverUrl,
            durationSec: msg.durationSec,
            serverTimestamp: msg.serverTimestamp,
            submitterId: msg.submitterId,
            isMine: msg.isMine,
            revealAt: msg.revealAt,
            nextAt: msg.nextAt,
          });
          setMyVote(null);
          setRevealed(null);
          setRevealResult(null);
          // 同步更新 submissions 里对应 submission 的 state（否则 canVote 判断不到 playing）
          setSubmissions((prev) => prev.map((s) =>
            s.submissionId === msg.submissionId
              ? { ...s, state: 'playing', voteCount: 0, myVote: undefined }
              : s.state === 'playing'
                ? { ...s, state: 'queued', voteCount: 0, myVote: undefined }
              : s
          ));
          setVoteCounts((prev) => ({ ...prev, [msg.submissionId]: 0 }));
          break;
        case 'revealed':
          setRevealed({
            submissionId: msg.submissionId,
            playerId: msg.playerId,
            trackName: msg.trackName,
            artist: msg.artist,
            coverUrl: msg.coverUrl,
          });
          setSubmissions((prev) => prev.map((s) =>
            s.submissionId === msg.submissionId
              ? { ...s, state: 'revealed', playerId: msg.playerId, trackName: msg.trackName, artist: msg.artist, coverUrl: msg.coverUrl }
              : s
          ));
          break;
        case 'vote_cast':
          setVoteCounts((prev) => ({ ...prev, [msg.submissionId]: msg.voteCount }));
          setSubmissions((prev) => prev.map((s) => (
            s.submissionId === msg.submissionId ? { ...s, voteCount: msg.voteCount } : s
          )));
          break;
        case 'reveal_result':
          setRevealResult({
            submissionId: msg.submissionId,
            submitterId: msg.submitterId,
            votes: msg.votes,
            correctVoters: msg.correctVoters,
          });
          break;
        case 'guess_marked':
          setSubmissions((prev) => prev.map((s) =>
            s.submissionId === msg.submissionId
              ? { ...s, guessResults: [...s.guessResults, { playerToken: msg.guesserToken, correct: msg.correct }] }
              : s
          ));
          break;
        case 'next_song':
          // 下一首：清当前播放/揭晓状态
          setPlayState(null);
          setQueueSlots([]);
          setRevealed(null);
          setRevealResult(null);
          setMyVote(null);
          break;
        case 'round_ended':
          // 轮次结束：清全部播放状态
          setPlayState(null);
          setQueueSlots([]);
          setRevealed(null);
          setRevealResult(null);
          setMyVote(null);
          break;
        case 'error':
          setError(msg.message);
          setTimeout(() => setError(null), 3000);
          break;
      }
    };

    // 心跳
    const heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'heartbeat' }));
      }
    }, 10000);

    return () => {
      closedByHook.current = true;
      clearInterval(heartbeat);
      ws.close();
    };
  }, [roomCode, token]);

  const send = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  return { room, players, currentRound, submissions, queueSlots, playState, revealed, revealResult, voteCounts, myVote, setMyVote, error, connected, send };
}
