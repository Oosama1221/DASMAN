import { useCallback, useEffect, useRef, useState } from 'react';
import { CallStatusBanner, IncomingCall, VoiceConnectionState, VoiceParticipant, VoiceSettings } from '../types';
import { apiUrl, getWsUrl } from '../lib/api';
import {
  playMessagePingSound,
  playMuteSound,
  playRingSound,
  playVoiceJoinSound,
  playVoiceLeaveSound,
} from '../lib/sounds';

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

interface UseRealtimeVoiceArgs {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  status: string;
  nitroActive: boolean;
  soundEnabled?: boolean;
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
  soundEnabled = true,
  voiceSettings,
  onMessagePing,
}: UseRealtimeVoiceArgs) {
  const wsRef = useRef<WebSocket | null>(null);
  const iceConfigRef = useRef<RTCConfiguration>({ iceServers: FALLBACK_ICE_SERVERS });
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const ignoreOfferRef = useRef<Map<string, boolean>>(new Map());

  const rawAudioStreamRef = useRef<MediaStream | null>(null);
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const roomIdRef = useRef<string | null>(null);

  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const serverMutedRef = useRef(false);
  const cameraOnRef = useRef(false);
  const screenSharingRef = useRef(false);
  const pttPressedRef = useRef(false);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const soundEnabledRef = useRef(soundEnabled);
  const onMessagePingRef = useRef(onMessagePing);
  const profileRef = useRef({ displayName, username, avatarUrl, status, nitroActive });
  const voiceSettingsRef = useRef(voiceSettings);
  const peerVolumesRef = useRef<Record<string, number>>({});

  soundEnabledRef.current = soundEnabled;
  onMessagePingRef.current = onMessagePing;
  profileRef.current = { displayName, username, avatarUrl, status, nitroActive };
  voiceSettingsRef.current = voiceSettings;

  const [wsConnected, setWsConnected] = useState(false);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const [connectionState, setConnectionState] = useState<VoiceConnectionState>('idle');
  const [peerStates, setPeerStates] = useState<Record<string, RTCPeerConnectionState>>({});
  const [presenceMap, setPresenceMap] = useState<Record<string, string>>({});
  const [voiceRoomsSummary, setVoiceRoomsSummary] = useState<Record<string, VoiceParticipant[]>>({});
  const [typingMap, setTypingMap] = useState<Record<string, Record<string, string>>>({});
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [serverMuted, setServerMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [callStatus, setCallStatus] = useState<CallStatusBanner | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  mutedRef.current = muted;
  deafenedRef.current = deafened;
  serverMutedRef.current = serverMuted;
  cameraOnRef.current = cameraOn;
  screenSharingRef.current = screenSharing;
  peerVolumesRef.current = peerVolumes;

  // Fetch STUN/TURN configuration from backend once
  useEffect(() => {
    let active = true;
    fetch(apiUrl('/api/rtc-config'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data || !Array.isArray(data.iceServers) || data.iceServers.length === 0) return;
        iceConfigRef.current = { iceServers: data.iceServers };
        setTurnConfigured(Boolean(data.turnConfigured));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Re-apply mic gain live when inputVolume changes
  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = (voiceSettings.inputVolume ?? 100) / 100;
    }
  }, [voiceSettings.inputVolume]);

  const sendWs = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const syncAggregateConnectionState = useCallback((nextPeerStates: Record<string, RTCPeerConnectionState>) => {
    if (!roomIdRef.current) {
      setConnectionState('idle');
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setConnectionState('reconnecting');
      return;
    }
    const vals = Object.values(nextPeerStates);
    if (vals.length === 0) {
      setConnectionState('connected');
      return;
    }
    if (vals.some((s) => s === 'connected')) {
      setConnectionState('connected');
    } else if (vals.some((s) => s === 'connecting' || s === 'new')) {
      setConnectionState('connecting');
    } else if (vals.some((s) => s === 'failed')) {
      setConnectionState('failed');
    } else {
      setConnectionState('disconnected');
    }
  }, []);

  const cleanupPeer = useCallback(
    (peerUid: string) => {
      const pc = peersRef.current.get(peerUid);
      if (pc) {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onnegotiationneeded = null;
        pc.onconnectionstatechange = null;
        pc.close();
        peersRef.current.delete(peerUid);
      }
      pendingCandidatesRef.current.delete(peerUid);
      makingOfferRef.current.delete(peerUid);
      ignoreOfferRef.current.delete(peerUid);

      const audioEl = audioElsRef.current.get(peerUid);
      if (audioEl) {
        audioEl.srcObject = null;
        audioEl.remove();
        audioElsRef.current.delete(peerUid);
      }
      setRemoteStreams((prev) => {
        if (!(peerUid in prev)) return prev;
        const next = { ...prev };
        delete next[peerUid];
        return next;
      });
      setPeerStates((prev) => {
        if (!(peerUid in prev)) return prev;
        const next = { ...prev };
        delete next[peerUid];
        syncAggregateConnectionState(next);
        return next;
      });
    },
    [syncAggregateConnectionState]
  );

  const attachLocalTracks = useCallback((pc: RTCPeerConnection) => {
    const existingTrackIds = new Set(pc.getSenders().map((s) => s.track?.id).filter(Boolean));
    const addStreamTracks = (stream: MediaStream | null) => {
      if (!stream) return;
      for (const track of stream.getTracks()) {
        if (!existingTrackIds.has(track.id)) {
          pc.addTrack(track, stream);
        }
      }
    };
    addStreamTracks(localAudioStreamRef.current);
    addStreamTracks(localVideoStreamRef.current);
    addStreamTracks(localScreenStreamRef.current);
  }, []);

  const flushPendingIce = useCallback(async (peerUid: string, pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current.get(peerUid);
    if (!queued || queued.length === 0) return;
    pendingCandidatesRef.current.delete(peerUid);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (peerUid: string) => {
      const existing = peersRef.current.get(peerUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection(iceConfigRef.current);
      peersRef.current.set(peerUid, pc);

      attachLocalTracks(pc);

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendWs({ type: 'voice:ice', targetUid: peerUid, candidate: e.candidate.toJSON() });
        }
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        setPeerStates((prev) => {
          const next = { ...prev, [peerUid]: st };
          syncAggregateConnectionState(next);
          return next;
        });
        if (st === 'failed') {
          // Attempt automatic ICE restart once on polite/impolite failure
          if (typeof pc.restartIce === 'function') {
            pc.restartIce();
          }
        }
      };

      pc.onnegotiationneeded = async () => {
        try {
          makingOfferRef.current.set(peerUid, true);
          await pc.setLocalDescription();
          if (pc.localDescription) {
            sendWs({ type: 'voice:offer', targetUid: peerUid, sdp: pc.localDescription });
          }
        } catch (err) {
          console.warn('Negotiation error:', err);
        } finally {
          makingOfferRef.current.set(peerUid, false);
        }
      };

      pc.ontrack = (e) => {
        const incomingStream = e.streams[0] || new MediaStream([e.track]);
        setRemoteStreams((prev) => {
          const prevStream = prev[peerUid];
          if (!prevStream) return { ...prev, [peerUid]: incomingStream };
          // Merge video/audio tracks safely so camera + audio coexist
          const merged = new MediaStream();
          for (const t of prevStream.getTracks()) {
            if (t.id !== e.track.id && t.readyState === 'live') merged.addTrack(t);
          }
          for (const t of incomingStream.getTracks()) {
            if (!merged.getTracks().some((mt) => mt.id === t.id)) merged.addTrack(t);
          }
          return { ...prev, [peerUid]: merged };
        });

        if (e.track.kind === 'audio') {
          let audioEl = audioElsRef.current.get(peerUid);
          if (!audioEl) {
            audioEl = document.createElement('audio');
            audioEl.autoplay = true;
            audioEl.setAttribute('playsinline', 'true');
            audioEl.style.display = 'none';
            audioElsRef.current.set(peerUid, audioEl);
            document.body.appendChild(audioEl);
          }
          audioEl.srcObject = incomingStream;
          const vol = (peerVolumesRef.current[peerUid] ?? 100) / 100;
          const master = (voiceSettingsRef.current.outputVolume ?? 100) / 100;
          audioEl.volume = deafenedRef.current ? 0 : Math.min(1, Math.max(0, vol * master));
          if (
            'setSinkId' in audioEl &&
            voiceSettingsRef.current.outputDeviceId &&
            voiceSettingsRef.current.outputDeviceId !== 'default'
          ) {
            (audioEl as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
              .setSinkId(voiceSettingsRef.current.outputDeviceId)
              .catch(() => {});
          }
          audioEl.play().then(() => setAudioBlocked(false)).catch(() => setAudioBlocked(true));
        }
      };

      setPeerStates((prev) => {
        const next = { ...prev, [peerUid]: pc.connectionState };
        syncAggregateConnectionState(next);
        return next;
      });

      return pc;
    },
    [attachLocalTracks, sendWs, syncAggregateConnectionState]
  );

  const unlockAudio = useCallback(() => {
    for (const audioEl of audioElsRef.current.values()) {
      audioEl.play().catch(() => {});
    }
    if (audioContextRef.current?.state === 'suspended') {
      audioContextRef.current.resume().catch(() => {});
    }
    setAudioBlocked(false);
  }, []);

  // Sync audio element volumes on deafen / slider / output device change
  useEffect(() => {
    for (const [peerUid, audioEl] of audioElsRef.current.entries()) {
      const vol = (peerVolumes[peerUid] ?? 100) / 100;
      const master = (voiceSettings.outputVolume ?? 100) / 100;
      audioEl.volume = deafened ? 0 : Math.min(1, Math.max(0, vol * master));
      if ('setSinkId' in audioEl && voiceSettings.outputDeviceId && voiceSettings.outputDeviceId !== 'default') {
        (audioEl as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
          .setSinkId(voiceSettings.outputDeviceId)
          .catch(() => {});
      }
    }
  }, [deafened, peerVolumes, voiceSettings.outputVolume, voiceSettings.outputDeviceId]);

  const stopMediaStreams = useCallback(() => {
    if (speakingTimerRef.current) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (rawAudioStreamRef.current) {
      rawAudioStreamRef.current.getTracks().forEach((t) => t.stop());
      rawAudioStreamRef.current = null;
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
    gainNodeRef.current = null;
  }, []);

  const resetVoiceLocalState = useCallback(() => {
    stopMediaStreams();
    for (const peerUid of Array.from(peersRef.current.keys())) {
      cleanupPeer(peerUid);
    }
    roomIdRef.current = null;
    setActiveRoomId(null);
    setParticipants([]);
    setServerMuted(false);
    setCameraOn(false);
    setScreenSharing(false);
    setLocalSpeaking(false);
    setAudioBlocked(false);
    setLocalVideoStream(null);
    setLocalScreenStream(null);
    setConnectionState('idle');
    setPeerStates({});
  }, [cleanupPeer, stopMediaStreams]);

  const leaveVoice = useCallback(() => {
    const wasInRoom = Boolean(roomIdRef.current);
    resetVoiceLocalState();
    sendWs({ type: 'voice:leave' });
    if (wasInRoom) playVoiceLeaveSound(soundEnabledRef.current);
  }, [resetVoiceLocalState, sendWs]);

  // Connect WebSocket once authenticated + auto reconnect & re-join active voice room
  useEffect(() => {
    if (!uid) return;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const targetUrl = getWsUrl();
      try {
        ws = new WebSocket(targetUrl);
      } catch {
        setWsConnected(false);
        if (roomIdRef.current) setConnectionState('reconnecting');
        reconnectTimer = window.setTimeout(connect, 2500);
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        const prof = profileRef.current;
        ws?.send(
          JSON.stringify({
            type: 'auth:identify',
            uid,
            displayName: prof.displayName,
            username: prof.username,
            avatarUrl: prof.avatarUrl,
            status: prof.status,
            nitroActive: prof.nitroActive,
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
        } else if (type === 'auth:ok') {
          // If we reconnected while inside a voice room, seamlessly rejoin on the server!
          if (roomIdRef.current && ws && ws.readyState === WebSocket.OPEN) {
            setConnectionState('connecting');
            ws.send(
              JSON.stringify({
                type: 'voice:join',
                roomId: roomIdRef.current,
                muted: mutedRef.current,
                deafened: deafenedRef.current,
                cameraOn: cameraOnRef.current,
                screenSharing: screenSharingRef.current,
              })
            );
          }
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
          setConnectionState('connected');
          // Ensure peer connections exist for everyone already in the room
          for (const p of list) {
            if (p.uid !== uid) {
              createPeerConnection(p.uid);
            }
          }
        } else if (type === 'voice:peer-joined') {
          const peer = msg.participant as VoiceParticipant;
          if (!peer || peer.uid === uid) return;
          setParticipants((prev) => (prev.some((p) => p.uid === peer.uid) ? prev : [...prev, peer]));
          playVoiceJoinSound(soundEnabledRef.current);
          // Existing member initiates offer cleanly
          const pc = createPeerConnection(peer.uid);
          if (pc.signalingState === 'stable') {
            try {
              makingOfferRef.current.set(peer.uid, true);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              sendWs({ type: 'voice:offer', targetUid: peer.uid, sdp: pc.localDescription });
            } catch (err) {
              console.warn('Offer error:', err);
            } finally {
              makingOfferRef.current.set(peer.uid, false);
            }
          }
        } else if (type === 'voice:peer-left') {
          const peerUid = String(msg.uid || '');
          cleanupPeer(peerUid);
          setParticipants((prev) => prev.filter((p) => p.uid !== peerUid));
          if (peerUid !== uid) playVoiceLeaveSound(soundEnabledRef.current);
        } else if (type === 'voice:peer-state') {
          const peerUid = String(msg.uid || '');
          setParticipants((prev) =>
            prev.map((p) =>
              p.uid === peerUid
                ? {
                    ...p,
                    muted: Boolean(msg.muted),
                    deafened: Boolean(msg.deafened),
                    serverMuted: Boolean(msg.serverMuted),
                    cameraOn: Boolean(msg.cameraOn),
                    screenSharing: Boolean(msg.screenSharing),
                    speaking: Boolean(msg.speaking),
                  }
                : p
            )
          );
        } else if (type === 'voice:server-muted') {
          const isSrvMuted = Boolean(msg.muted);
          setServerMuted(isSrvMuted);
          if (localAudioStreamRef.current) {
            localAudioStreamRef.current.getAudioTracks().forEach((tr) => {
              tr.enabled = !isSrvMuted && !mutedRef.current && (!voiceSettingsRef.current.pushToTalk || pttPressedRef.current);
            });
          }
          if (isSrvMuted) setLocalSpeaking(false);
        } else if (type === 'voice:force-disconnect') {
          resetVoiceLocalState();
          playVoiceLeaveSound(soundEnabledRef.current);
          setVoiceError('تم فصلك من الروم الصوتي بواسطة أحد المشرفين.');
        } else if (type === 'voice:offer') {
          const fromUid = String(msg.fromUid || '');
          if (!fromUid) return;
          const pc = createPeerConnection(fromUid);
          const polite = uid < fromUid;
          const offerCollision = makingOfferRef.current.get(fromUid) || pc.signalingState !== 'stable';
          const ignoreOffer = !polite && offerCollision;
          ignoreOfferRef.current.set(fromUid, ignoreOffer);
          if (ignoreOffer) return;
          try {
            if (offerCollision && pc.signalingState !== 'stable') {
              await pc.setLocalDescription({ type: 'rollback' });
            }
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
            await flushPendingIce(fromUid, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendWs({ type: 'voice:answer', targetUid: fromUid, sdp: pc.localDescription });
          } catch (err) {
            console.warn('Answer error:', err);
          }
        } else if (type === 'voice:answer') {
          const fromUid = String(msg.fromUid || '');
          const pc = peersRef.current.get(fromUid);
          if (pc && pc.signalingState === 'have-local-offer') {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
              await flushPendingIce(fromUid, pc);
            } catch (err) {
              console.warn('Set remote answer error:', err);
            }
          }
        } else if (type === 'voice:ice') {
          const fromUid = String(msg.fromUid || '');
          const candidate = msg.candidate as RTCIceCandidateInit | undefined;
          if (!fromUid || !candidate) return;
          const pc = peersRef.current.get(fromUid);
          if (!pc || !pc.remoteDescription || !pc.remoteDescription.type) {
            const list = pendingCandidatesRef.current.get(fromUid) || [];
            list.push(candidate);
            pendingCandidatesRef.current.set(fromUid, list);
            return;
          }
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch {
            // ignore stale candidate
          }
        } else if (type === 'call:ring') {
          playRingSound(soundEnabledRef.current);
          setIncomingCall({
            fromUid: String(msg.fromUid || ''),
            fromName: String(msg.fromName || ''),
            fromAvatar: String(msg.fromAvatar || ''),
            roomId: String(msg.roomId || ''),
          });
        } else if (type === 'call:decline') {
          const fromName = String(msg.fromName || 'User');
          setCallStatus({ type: 'declined', targetName: fromName });
          window.setTimeout(() => setCallStatus(null), 3500);
        } else if (type === 'call:cancel') {
          setIncomingCall((cur) => (cur && cur.roomId === String(msg.roomId || '') ? null : cur));
        } else if (type === 'call:accept') {
          setCallStatus(null);
        } else if (type === 'notify:message' && onMessagePingRef.current) {
          playMessagePingSound(soundEnabledRef.current);
          onMessagePingRef.current({
            fromUid: String(msg.fromUid || ''),
            fromName: String(msg.fromName || ''),
            threadId: String(msg.threadId || ''),
            preview: String(msg.preview || ''),
          });
        }
      };

      ws.onerror = () => {
        setWsConnected(false);
        if (roomIdRef.current) setConnectionState('reconnecting');
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (roomIdRef.current && !disposed) {
          setConnectionState('reconnecting');
        }
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 2200);
        }
      };
    };

    const onOnline = () => {
      if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
        connect();
      }
    };
    const onOffline = () => {
      setWsConnected(false);
      if (roomIdRef.current) setConnectionState('disconnected');
    };
    const onPageHide = () => {
      if (roomIdRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'voice:leave' }));
      }
    };

    connect();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeunload', onPageHide);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      disposed = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeunload', onPageHide);
      window.removeEventListener('pagehide', onPageHide);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (roomIdRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'voice:leave' }));
      }
      if (wsRef.current) wsRef.current.close();
      resetVoiceLocalState();
    };
  }, [uid, createPeerConnection, cleanupPeer, flushPendingIce, resetVoiceLocalState, sendWs]);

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
        localAudioStreamRef.current.getAudioTracks().forEach((tr) => {
          tr.enabled = !mutedRef.current && !serverMutedRef.current;
        });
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

  const joinVoice = useCallback(
    async (roomId: string) => {
      setVoiceError(null);
      if (roomIdRef.current === roomId) return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setVoiceError(
          'تعذر الاتصال بخادم الصوت الفوري (WebSocket). تأكد من أن خادم DASMAN يعمل ومن رابط الخادم في الإعدادات.'
        );
        setConnectionState('failed');
        return;
      }

      if (roomIdRef.current) {
        leaveVoice();
      }

      setConnectionState('connecting');

      try {
        const vs = voiceSettingsRef.current;
        const audioConstraint: MediaTrackConstraints = {
          echoCancellation: vs.echoCancellation,
          noiseSuppression: vs.noiseSuppression,
          autoGainControl: vs.autoGainControl,
          ...(vs.inputDeviceId && vs.inputDeviceId !== 'default' ? { deviceId: { exact: vs.inputDeviceId } } : {}),
        };
        let rawStream: MediaStream;
        try {
          rawStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
        } catch {
          // Retry with default microphone if specific deviceId disappeared
          rawStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: vs.echoCancellation,
              noiseSuppression: vs.noiseSuppression,
              autoGainControl: vs.autoGainControl,
            },
          });
        }
        rawAudioStreamRef.current = rawStream;

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        audioContextRef.current = ctx;

        const source = ctx.createMediaStreamSource(rawStream);
        const gain = ctx.createGain();
        gain.gain.value = (vs.inputVolume ?? 100) / 100;
        gainNodeRef.current = gain;
        const dest = ctx.createMediaStreamDestination();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(gain);
        gain.connect(analyser);
        gain.connect(dest);

        const outStream = dest.stream;
        outStream.getAudioTracks().forEach((tr) => {
          tr.enabled = !serverMutedRef.current && (vs.pushToTalk ? pttPressedRef.current && !mutedRef.current : !mutedRef.current);
        });
        localAudioStreamRef.current = outStream;

        // Smooth RMS speaking detector synced across all participants
        const timeData = new Uint8Array(analyser.fftSize);
        let prevSpeaking = false;
        let holdUntil = 0;
        speakingTimerRef.current = window.setInterval(() => {
          analyser.getByteTimeDomainData(timeData);
          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const v = (timeData[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / timeData.length);
          const threshold = Math.max(0.012, (100 - voiceSettingsRef.current.voiceSensitivity) * 0.0012);
          const canSpeak =
            !mutedRef.current &&
            !deafenedRef.current &&
            !serverMutedRef.current &&
            (!voiceSettingsRef.current.pushToTalk || pttPressedRef.current);
          const now = Date.now();
          if (canSpeak && rms > threshold) {
            holdUntil = now + 320;
          }
          const isSpeaking = canSpeak && now < holdUntil;
          if (isSpeaking !== prevSpeaking) {
            prevSpeaking = isSpeaking;
            setLocalSpeaking(isSpeaking);
            sendWs({ type: 'voice:state', speaking: isSpeaking });
          }
        }, 90);

        roomIdRef.current = roomId;
        setActiveRoomId(roomId);
        const sent = sendWs({
          type: 'voice:join',
          roomId,
          muted: mutedRef.current,
          deafened: deafenedRef.current,
          cameraOn: false,
          screenSharing: false,
        });
        if (!sent) {
          throw new Error('WebSocket disconnected while joining voice room.');
        }
        playVoiceJoinSound(soundEnabledRef.current);
      } catch (err) {
        stopMediaStreams();
        roomIdRef.current = null;
        setActiveRoomId(null);
        setConnectionState('failed');
        setVoiceError(
          err instanceof Error
            ? err.message
            : 'تعذر الوصول إلى المايكروفون. تأكد من منح صلاحية المايكروفون للمتصفح أو التطبيق.'
        );
      }
    },
    [leaveVoice, sendWs, stopMediaStreams]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (localAudioStreamRef.current) {
        localAudioStreamRef.current.getAudioTracks().forEach((tr) => {
          tr.enabled = !next && !serverMutedRef.current && (!voiceSettingsRef.current.pushToTalk || pttPressedRef.current);
        });
      }
      playMuteSound(next, soundEnabledRef.current);
      sendWs({ type: 'voice:state', muted: next, speaking: next ? false : localSpeaking });
      return next;
    });
  }, [sendWs, localSpeaking]);

  const toggleDeafen = useCallback(() => {
    setDeafened((prev) => {
      const next = !prev;
      if (next) {
        setMuted(true);
        if (localAudioStreamRef.current) {
          localAudioStreamRef.current.getAudioTracks().forEach((tr) => (tr.enabled = false));
        }
      }
      playMuteSound(next, soundEnabledRef.current);
      sendWs({ type: 'voice:state', deafened: next, muted: next ? true : mutedRef.current, speaking: false });
      return next;
    });
  }, [sendWs]);

  const toggleCamera = useCallback(async () => {
    if (!roomIdRef.current) return;
    if (cameraOn && localVideoStreamRef.current) {
      const tracks = localVideoStreamRef.current.getTracks();
      for (const pc of peersRef.current.values()) {
        pc.getSenders().forEach((s) => {
          if (s.track && tracks.includes(s.track)) pc.removeTrack(s);
        });
      }
      tracks.forEach((tr) => tr.stop());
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
      for (const pc of peersRef.current.values()) {
        stream.getVideoTracks().forEach((track) => pc.addTrack(track, stream));
      }
      sendWs({ type: 'voice:state', cameraOn: true });
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Camera permission denied.');
    }
  }, [cameraOn, sendWs]);

  const toggleScreenShare = useCallback(async () => {
    if (!roomIdRef.current) return;
    if (screenSharing && localScreenStreamRef.current) {
      const tracks = localScreenStreamRef.current.getTracks();
      for (const pc of peersRef.current.values()) {
        pc.getSenders().forEach((s) => {
          if (s.track && tracks.includes(s.track)) pc.removeTrack(s);
        });
      }
      tracks.forEach((tr) => tr.stop());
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
        for (const pc of peersRef.current.values()) {
          pc.getSenders().forEach((s) => {
            if (s.track && stream.getTracks().includes(s.track)) pc.removeTrack(s);
          });
        }
        localScreenStreamRef.current = null;
        setLocalScreenStream(null);
        setScreenSharing(false);
        sendWs({ type: 'voice:state', screenSharing: false });
      });
      for (const pc of peersRef.current.values()) {
        stream.getVideoTracks().forEach((track) => pc.addTrack(track, stream));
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

  const acceptIncomingCall = useCallback(
    async (call: IncomingCall) => {
      setIncomingCall(null);
      sendWs({ type: 'call:accept', targetUid: call.fromUid, roomId: call.roomId });
      await joinVoice(call.roomId);
    },
    [joinVoice, sendWs]
  );

  const declineIncomingCall = useCallback(
    (call: IncomingCall) => {
      setIncomingCall(null);
      sendWs({ type: 'call:decline', targetUid: call.fromUid, roomId: call.roomId });
    },
    [sendWs]
  );

  const adminMuteUser = useCallback(
    (targetUid: string, mutedVal: boolean, roomId?: string) => {
      sendWs({ type: 'voice:admin-mute', targetUid, muted: mutedVal, roomId: roomId || roomIdRef.current });
    },
    [sendWs]
  );

  const adminDisconnectUser = useCallback(
    (targetUid: string, roomId?: string) => {
      sendWs({ type: 'voice:admin-disconnect', targetUid, roomId: roomId || roomIdRef.current });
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
    turnConfigured,
    connectionState,
    peerStates,
    presenceMap,
    voiceRoomsSummary,
    typingMap,
    activeRoomId,
    participants,
    muted,
    deafened,
    serverMuted,
    cameraOn,
    screenSharing,
    localSpeaking,
    audioBlocked,
    remoteStreams,
    localVideoStream,
    localScreenStream,
    peerVolumes,
    incomingCall,
    callStatus,
    voiceError,
    setIncomingCall,
    setCallStatus,
    setVoiceError,
    unlockAudio,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    toggleScreenShare,
    emitTyping,
    ringUser,
    acceptIncomingCall,
    declineIncomingCall,
    adminMuteUser,
    adminDisconnectUser,
    setUserVolume,
    notifyMessage,
  };
}
