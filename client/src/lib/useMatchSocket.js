import { useEffect, useRef, useState } from 'react';

function buildWsUrl(matchId, since) {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${encodeURIComponent(since)}`;
}

/**
 * Reliable WebSocket hook with ordered replay tracking (`since=<lastSeq>`).
 * Automatically reconnects with exponential backoff and catches up without missing a ball.
 */
export function useMatchSocket({
  matchId,
  onBall,
  onReplayComplete,
  onCommentaryUpdate,
  onChat,
  onPredictionScored,
  onInningsSummary,
  onMatchReset,
}) {
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting | offline
  const [replayedCount, setReplayedCount] = useState(0);
  const [lastSeq, setLastSeq] = useState(0);

  const lastSeqRef = useRef(0);
  const retryRef = useRef(0);
  const handlersRef = useRef({});
  handlersRef.current = {
    onBall,
    onReplayComplete,
    onCommentaryUpdate,
    onChat,
    onPredictionScored,
    onInningsSummary,
    onMatchReset,
  };

  useEffect(() => {
    let active = true;
    let ws = null;
    let reconnectTimer = null;

    // Reset lastSeq when switching matches
    lastSeqRef.current = 0;
    setLastSeq(0);

    function connect() {
      if (!active) return;
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus(retryRef.current > 0 ? 'reconnecting' : 'connecting');
      const url = buildWsUrl(matchId, lastSeqRef.current);
      ws = new WebSocket(url);

      ws.onopen = () => {
        if (!active) return;
        retryRef.current = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        if (!active) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ball') {
          if (msg.seq > lastSeqRef.current) {
            lastSeqRef.current = msg.seq;
            setLastSeq(msg.seq);
            handlersRef.current.onBall?.(msg);
          }
        } else if (msg.type === 'replay_complete') {
          if (msg.lastSeq > lastSeqRef.current) {
            lastSeqRef.current = msg.lastSeq;
            setLastSeq(msg.lastSeq);
          }
          if (msg.replayedCount > 0) {
            setReplayedCount(msg.replayedCount);
          }
          handlersRef.current.onReplayComplete?.(msg);
        } else if (msg.type === 'commentary_update') {
          handlersRef.current.onCommentaryUpdate?.(msg);
        } else if (msg.type === 'chat') {
          handlersRef.current.onChat?.(msg.message);
        } else if (msg.type === 'prediction_scored') {
          handlersRef.current.onPredictionScored?.(msg);
        } else if (msg.type === 'innings_summary') {
          handlersRef.current.onInningsSummary?.(msg);
        } else if (msg.type === 'match_reset') {
          handlersRef.current.onMatchReset?.(msg);
        }
      };

      ws.onclose = () => {
        if (!active) return;
        if (!navigator.onLine) {
          setStatus('offline');
          return;
        }
        setStatus('reconnecting');
        const delay = Math.min(8000, 600 * Math.pow(1.6, retryRef.current));
        retryRef.current += 1;
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // Ignore close error
        }
      };
    }

    const handleOnline = () => {
      if (!active) return;
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        retryRef.current = 0;
        connect();
      }
    };
    const handleOffline = () => {
      if (!active) return;
      setStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [matchId]);

  return { status, lastSeq, replayedCount };
}
