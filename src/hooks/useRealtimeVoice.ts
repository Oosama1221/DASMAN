import { useCallback, useEffect, useRef, useState } from 'react';
import { IncomingCall, VoiceParticipant, VoiceSettings } from '../types';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface UseRealtimeVoiceArgs {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  status: string;
  nitroActive: boolean;
  voiceSettings: VoiceSettings;
  onMessagePing?: (payload: { fromUid: string; fromName: string; threadId: string; preview: string }) => void;
}

export function useRealtimeVoice({
  uid,
  displayName,
  username,
  avatarUrl,
  status,
  nitroActive,
  voiceSettings,
  onMessagePing,
}: UseRealtimeVoiceArgs) {
  const wsRef = useRef<WebSocket | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const roomIdRef = useRef<string | null>(null);
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const pttPressedRef = useRef(false);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const [wsConnected, setWsConnected] = useState(false);
  const [presenceMap, setPresenceMap] = useState<Record<string, string>>({});
  const [voiceRoomsSummary, setVoiceRoomsSummary] = useState<Record<string, VoiceParticipant[]>>({});
  const [typingMap, setTypingMap] = useState<Record<string, Record<string, string>>>({});
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  mutedRef.current = muted;
  deafenedRef.current = deafened;

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const cleanupPeer = useCallback((peerUid: string) => {
    const pc = peersRef.current.get(peerUid);
    if (pc) {
      pc.close();
      peersRef.current.delete(peerUid);
    }
    const audioEl = audioElsRef.current.get(peerUid);
    if (audioEl) {
      audioEl.srcObject = null;
      audioEl.remove();
      audioElsRef.current.delete(peerUid);
    }
    setRemoteStreams((prev) => {
      const next = { ...prev };
      delete next[peerUid];
      return next;
    });
  }, []);

  const createPeerConnection = useCallback(
    (peerUid: string) => {
      const existing = peersRef.current.get(peerUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(peerUid, pc);

      if (localAudioStreamRef.current) {
        for (const track of localAudioStreamRef.current.getAudioTracks()) {
          pc.addTrack(track, localAudioStreamRef.current);
        }
      }
      if (localVideoStreamRef.current) {
        for (const track of localVideoStreamRef.current.getVideoTracks()) {
          pc.addTrack(track, localVideoStreamRef.current);
        }
      }
      if (localScreenStreamRef.current) {
        for (const track of localScreenStreamRef.current.getVideoTracks()) {
          pc.addTrack(track, localScreenStreamRef.current);
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendWs({ type: 'voice:ice', targetUid: peerUid, candidate: e.candidate.toJSON() });
        }
      };

      pc.ontrack = (e) => {
        const stream = e.streams[0];
        if (!stream) return;
        setRemoteStreams((prev) => ({ ...prev, [peerUid]: stream }));

        if (e.track.kind === 'audio') {
          let audioEl = audioElsRef.current.get(peerUid);
          if (!audioEl) {
            audioEl = document.createElement('audio');
            audioEl.autoplay = true;
            audioEl.setAttribute('playsinline', 'true');
            audioElsRef.current.set(peerUid, audioEl);
            document.body.appendChild(audioEl);
          }
          audioEl.srcObject = stream;
          const vol = (peerVolumes[peerUid] ?? 100) / 100;
          const master = voiceSettings.outputVolume / 100;
          audioEl.volume = deafenedRef.current ? 0 : Math.min(1, Math.max(0, vol * master));
          if ('setSinkId' in audioEl && voiceSettings.outputDeviceId && voiceSettings.outputDeviceId !== 'default') {
            (audioEl as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
              .setSinkId(voiceSettings.outputDeviceId)
              .catch(() => {});
          }
        }
      };

      return pc;
    },
    [sendWs, peerVolumes, voiceSettings.outputVolume, voiceSettings.outputDeviceId]
  );

  // Sync audio elements volume on deafen or slider change
  useEffect(() => {
    for (const [peerUid, audioEl] of audioElsRef.current.entries()) {
      const vol = (peerVolumes[peerUid] ?? 100) / 100;
      const master = voiceSettings.outputVolume / 100;
      audioEl.volume = deafened ? 0 : Math.min(1, Math.max(0, vol * master));
      if ('setSinkId' in audioEl && voiceSettings.outputDeviceId && voiceSettings.outputDeviceId !== 'default') {
        (audioEl as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
          .setSinkId(voiceSettings.outputDeviceId)
          .catch(() => {});
      }
    }
  }, [deafened, peerVolumes, voiceSettings.outputVolume, voiceSettings.outputDeviceId]);

  // Connect WebSocket once authenticated
  useEffect(() => {
    if (!uid) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'auth:identify',
            uid,
            displayName,
            username,
            avatarUrl,
            status,
            nitroActive,
          })
        );
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        const type = String(msg.type || '');

        if (type === 'presence:snapshot') {
          setPresenceMap((msg.presence as Record<string, string>) || {});
          setVoiceRoomsSummary((msg.voiceRooms as Record<string, VoiceParticipant[]>) || {});
        } else if (type === 'presence:update') {
          const targetUid = String(msg.uid || '');
          const nextStatus = String(msg.status || 'offline');
          setPresenceMap((prev) => ({ ...prev, [targetUid]: nextStatus }));
        } else if (type === 'voice:rooms-update') {
          setVoiceRoomsSummary((msg.voiceRooms as Record<string, VoiceParticipant[]>) || {});
        } else if (type === 'typing:start') {
          const key = String(msg.channelKey || '');
          const tUid = String(msg.uid || '');
          const tName = String(msg.displayName || '');
          if (!key || !tUid) return;
          setTypingMap((prev) => ({ ...prev, [key]: { ...(prev[key] || {}), [tUid]: tName } }));
        } else if (type === 'typing:stop') {
          const key = String(msg.channelKey || '');
          const tUid = String(msg.uid || '');
          if (!key || !tUid) return;
          setTypingMap((prev) => {
            const copy = { ...(prev[key] || {}) };
            delete copy[tUid];
            return { ...prev, [key]: copy };
          });
        } else if (type === 'voice:joined') {
          const list = (msg.participants as VoiceParticipant[]) || [];
          setParticipants(list);
        } else if (type === 'voice:peer-joined') {
          const peer = msg.participant as VoiceParticipant;
          if (!peer || peer.uid === uid) return;
          setParticipants((prev) => (prev.some((p) => p.uid === peer.uid) ? prev : [...prev, peer]));
          const pc = createPeerConnection(peer.uid);
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendWs({ type: 'voice:offer', targetUid: peer.uid, sdp: pc.localDescription });
          } catch (err) {
            console.error('Offer error:', err);
          }
        } else if (type === 'voice:peer-left') {
          const peerUid = String(msg.uid || '');
          cleanupPeer(peerUid);
          setParticipants((prev) => prev.filter((p) => p.uid !== peerUid));
        } else if (type === 'voice:peer-state') {
          const peerUid = String(msg.uid || '');
          setParticipants((prev) =>
            prev.map((p) =>
              p.uid === peerUid
                ? {
                    ...p,
                    muted: Boolean(msg.muted),
                    deafened: Boolean(msg.deafened),
                    cameraOn: Boolean(msg.cameraOn),
                    screenSharing: Boolean(msg.screenSharing),
                    speaking: Boolean(msg.speaking),
                  }
                : p
            )
          );
        } else if (type === 'voice:offer') {
          const fromUid = String(msg.fromUid || '');
          if (!fromUid) return;
          const pc = createPeerConnection(fromUid);
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendWs({ type: 'voice:answer', targetUid: fromUid, sdp: pc.localDescription });
          } catch (err) {
            console.error('Answer error:', err);
          }
        } else if (type === 'voice:answer') {
          const fromUid = String(msg.fromUid || '');
          const pc = peersRef.current.get(fromUid);
          if (pc) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
            } catch (err) {
              console.error('Set remote answer error:', err);
            }
          }
        } else if (type === 'voice:ice') {
          const fromUid = String(msg.fromUid || '');
          const pc = peersRef.current.get(fromUid);
          if (pc && msg.candidate) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate as RTCIceCandidateInit));
            } catch {
              // ignore stale candidate
            }
          }
        } else if (type === 'call:ring') {
          setIncomingCall({
            fromUid: String(msg.fromUid || ''),
            fromName: String(msg.fromName || ''),
            fromAvatar: String(msg.fromAvatar || ''),
            roomId: String(msg.roomId || ''),
          });
        } else if (type === 'notify:message' && onMessagePing) {
          onMessagePing({
            fromUid: String(msg.fromUid || ''),
            fromName: String(msg.fromName || ''),
            threadId: String(msg.threadId || ''),
            preview: String(msg.preview || ''),
          });
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [uid]);

  // Push status/profile updates over open socket
  useEffect(() => {
    if (!wsConnected) return;
    sendWs({ type: 'presence:set', status });
    sendWs({ type: 'profile:refresh', displayName, avatarUrl, nitroActive });
  }, [wsConnected, status, displayName, avatarUrl, nitroActive, sendWs]);

  // Push-to-Talk keyboard listener
  useEffect(() => {
    if (!activeRoomId || !voiceSettings.pushToTalk) return;
    const keyCode = voiceSettings.pushToTalkKey || 'KeyV';

    const onDown = (e: KeyboardEvent) => {
      if (e.code !== keyCode || e.repeat) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      pttPressedRef.current = true;
      if (localAudioStreamRef.current) {
        localAudioStreamRef.current.getAudioTracks().forEach((tr) => (tr.enabled = !mutedRef.current));
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code !== keyCode) return;
      pttPressedRef.current = false;
      if (localAudioStreamRef.current) {
        localAudioStreamRef.current.getAudioTracks().forEach((tr) => (tr.enabled = false));
      }
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [activeRoomId, voiceSettings.pushToTalk, voiceSettings.pushToTalkKey]);

  const leaveVoice = useCallback(() => {
    if (speakingTimerRef.current) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (localAudioStreamRef.current) {
      localAudioStreamRef.current.getTracks().forEach((t) => t.stop());
      localAudioStreamRef.current = null;
    }
    if (localVideoStreamRef.current) {
      localVideoStreamRef.current.getTracks().forEach((t) => t.stop());
      localVideoStreamRef.current = null;
    }
    if (localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      localScreenStreamRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    for (const peerUid of Array.from(peersRef.current.keys())) {
      cleanupPeer(peerUid);
    }
    roomIdRef.current = null;
    setActiveRoomId(null);
    setParticipants([]);
    setCameraOn(false);
    setScreenSharing(false);
    setLocalSpeaking(false);
    setLocalVideoStream(null);
    setLocalScreenStream(null);
    sendWs({ type: 'voice:leave' });
  }, [cleanupPeer, sendWs]);

  const joinVoice = useCallback(
    async (roomId: string) => {
      setVoiceError(null);
      if (roomIdRef.current === roomId) return;
      if (roomIdRef.current) leaveVoice();

      try {
        const audioConstraint: MediaTrackConstraints = {
          echoCancellation: voiceSettings.echoCancellation,
          noiseSuppression: voiceSettings.noiseSuppression,
          autoGainControl: voiceSettings.autoGainControl,
          deviceId:
            voiceSettings.inputDeviceId && voiceSettings.inputDeviceId !== 'default'
              ? { exact: voiceSettings.inputDeviceId }
              : undefined,
        };
        const rawStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
        const ctx = new AudioContext();
        audioContextRef.current = ctx;
        const source = ctx.createMediaStreamSource(rawStream);
        const gain = ctx.createGain();
        gain.gain.value = voiceSettings.inputVolume / 100;
        gainNodeRef.current = gain;
        const dest = ctx.createMediaStreamDestination();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(gain);
        gain.connect(analyser);
        gain.connect(dest);

        const outStream = dest.stream;
        outStream.getAudioTracks().forEach((tr) => {
          tr.enabled = voiceSettings.pushToTalk ? pttPressedRef.current && !mutedRef.current : !mutedRef.current;
        });
        localAudioStreamRef.current = outStream;

        const dataArr = new Uint8Array(analyser.frequencyBinCount);
        let prevSpeaking = false;
        speakingTimerRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(dataArr);
          const avg = dataArr.reduce((acc, v) => acc + v, 0) / dataArr.length;
          const threshold = Math.max(4, (100 - voiceSettings.voiceSensitivity) * 0.65);
          const isSpeaking =
            !mutedRef.current &&
            !deafenedRef.current &&
            (!voiceSettings.pushToTalk || pttPressedRef.current) &&
            avg > threshold;
          if (isSpeaking !== prevSpeaking) {
            prevSpeaking = isSpeaking;
            setLocalSpeaking(isSpeaking);
            sendWs({ type: 'voice:state', speaking: isSpeaking });
          }
        }, 120);

        roomIdRef.current = roomId;
        setActiveRoomId(roomId);
        sendWs({ type: 'voice:join', roomId, muted: mutedRef.current, deafened: deafenedRef.current });
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Microphone permission denied.');
      }
    },
    [leaveVoice, sendWs, voiceSettings]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (localAudioStreamRef.current) {
        localAudioStreamRef.current.getAudioTracks().forEach((tr) => {
          tr.enabled = !next && (!voiceSettings.pushToTalk || pttPressedRef.current);
        });
      }
      sendWs({ type: 'voice:state', muted: next, speaking: next ? false : localSpeaking });
      return next;
    });
  }, [sendWs, localSpeaking, voiceSettings.pushToTalk]);

  const toggleDeafen = useCallback(() => {
    setDeafened((prev) => {
      const next = !prev;
      if (next) {
        setMuted(true);
        if (localAudioStreamRef.current) {
          localAudioStreamRef.current.getAudioTracks().forEach((tr) => (tr.enabled = false));
        }
      }
      sendWs({ type: 'voice:state', deafened: next, muted: next ? true : mutedRef.current });
      return next;
    });
  }, [sendWs]);

  const toggleCamera = useCallback(async () => {
    if (!roomIdRef.current) return;
    if (cameraOn && localVideoStreamRef.current) {
      localVideoStreamRef.current.getTracks().forEach((tr) => tr.stop());
      localVideoStreamRef.current = null;
      setLocalVideoStream(null);
      setCameraOn(false);
      sendWs({ type: 'voice:state', cameraOn: false });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      setCameraOn(true);
      for (const [peerUid, pc] of peersRef.current.entries()) {
        stream.getVideoTracks().forEach((track) => pc.addTrack(track, stream));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({ type: 'voice:offer', targetUid: peerUid, sdp: pc.localDescription });
      }
      sendWs({ type: 'voice:state', cameraOn: true });
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Camera permission denied.');
    }
  }, [cameraOn, sendWs]);

  const toggleScreenShare = useCallback(async () => {
    if (!roomIdRef.current) return;
    if (screenSharing && localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach((tr) => tr.stop());
      localScreenStreamRef.current = null;
      setLocalScreenStream(null);
      setScreenSharing(false);
      sendWs({ type: 'voice:state', screenSharing: false });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      localScreenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setScreenSharing(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        localScreenStreamRef.current = null;
        setLocalScreenStream(null);
        setScreenSharing(false);
        sendWs({ type: 'voice:state', screenSharing: false });
      });
      for (const [peerUid, pc] of peersRef.current.entries()) {
        stream.getVideoTracks().forEach((track) => pc.addTrack(track, stream));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({ type: 'voice:offer', targetUid: peerUid, sdp: pc.localDescription });
      }
      sendWs({ type: 'voice:state', screenSharing: true });
    } catch (err) {
      if (!(err instanceof Error && err.name === 'NotAllowedError')) {
        setVoiceError(err instanceof Error ? err.message : 'Screen sharing failed.');
      }
    }
  }, [screenSharing, sendWs]);

  const emitTyping = useCallback(
    (channelKey: string, isTyping: boolean) => {
      sendWs({ type: isTyping ? 'typing:start' : 'typing:stop', channelKey });
    },
    [sendWs]
  );

  const ringUser = useCallback(
    (targetUid: string, roomId: string) => {
      sendWs({ type: 'call:ring', targetUid, roomId });
    },
    [sendWs]
  );

  const setUserVolume = useCallback((peerUid: string, vol: number) => {
    setPeerVolumes((prev) => ({ ...prev, [peerUid]: vol }));
  }, []);

  const notifyMessage = useCallback(
    (targetUid: string, threadId: string, preview: string) => {
      sendWs({ type: 'notify:message', targetUid, threadId, preview });
    },
    [sendWs]
  );

  return {
    wsConnected,
    presenceMap,
    voiceRoomsSummary,
    typingMap,
    activeRoomId,
    participants,
    muted,
    deafened,
    cameraOn,
    screenSharing,
    localSpeaking,
    remoteStreams,
    localVideoStream,
    localScreenStream,
    peerVolumes,
    incomingCall,
    voiceError,
    setIncomingCall,
    setVoiceError,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    toggleScreenShare,
    emitTyping,
    ringUser,
    setUserVolume,
    notifyMessage,
  };
}
