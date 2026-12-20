import React, { useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Headphones,
  VolumeX,
  Video,
  VideoOff,
  MonitorUp,
  PhoneOff,
  Volume2,
  Wifi,
  WifiOff,
  Loader2,
  UserX,
  ShieldAlert,
  Settings,
} from 'lucide-react';
import { Language, PublicUser, VoiceConnectionState, VoiceParticipant } from '../types';
import { Avatar } from './Avatar';
import { NitroBadge } from './DasmanLogo';
import { t } from '../lib/i18n';

interface VoiceRoomViewProps {
  roomTitle: string;
  currentUser: PublicUser;
  participants: VoiceParticipant[];
  remoteStreams: Record<string, MediaStream>;
  localVideoStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  connectionState: VoiceConnectionState;
  peerStates: Record<string, RTCPeerConnectionState>;
  wsConnected: boolean;
  turnConfigured: boolean;
  audioBlocked: boolean;
  muted: boolean;
  deafened: boolean;
  serverMuted?: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  localSpeaking: boolean;
  peerVolumes: Record<string, number>;
  canMuteMembers?: boolean;
  canStream?: boolean;
  language: Language;
  voiceError: string | null;
  onUnlockAudio: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onOpenSettings?: () => void;
  onAdminMute?: (uid: string, nextMuted: boolean) => void;
  onAdminDisconnect?: (uid: string) => void;
  onLeave: () => void;
  onSetUserVolume: (uid: string, vol: number) => void;
}

const VideoTile: React.FC<{ stream: MediaStream; muted?: boolean; label: string }> = ({
  stream,
  muted = false,
  label,
}) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <div className="relative rounded-2xl overflow-hidden bg-black border border-zinc-800 aspect-video shadow-xl">
      <video ref={ref} autoPlay playsInline muted={muted} className="w-full h-full object-contain" />
      <span className="absolute bottom-2.5 start-2.5 px-2.5 py-1 rounded-md bg-black/75 text-xs text-white font-medium backdrop-blur-sm">
        {label}
      </span>
    </div>
  );
};

export const VoiceRoomView: React.FC<VoiceRoomViewProps> = ({
  roomTitle,
  currentUser,
  participants,
  remoteStreams,
  localVideoStream,
  localScreenStream,
  connectionState,
  peerStates,
  wsConnected,
  turnConfigured,
  audioBlocked,
  muted,
  deafened,
  serverMuted = false,
  cameraOn,
  screenSharing,
  localSpeaking,
  peerVolumes,
  canMuteMembers = false,
  canStream = true,
  language,
  voiceError,
  onUnlockAudio,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  onOpenSettings,
  onAdminMute,
  onAdminDisconnect,
  onLeave,
  onSetUserVolume,
}) => {
  const hasVideoStreams =
    Boolean(localVideoStream) ||
    Boolean(localScreenStream) ||
    Object.values(remoteStreams).some((s) => s.getVideoTracks().length > 0);

  const displayParticipants: VoiceParticipant[] =
    participants.length > 0
      ? participants
      : [
          {
            uid: currentUser.uid,
            displayName: currentUser.displayName,
            username: currentUser.username,
            avatarUrl: currentUser.avatarUrl,
            nitroActive: currentUser.nitroActive,
            muted: muted || serverMuted,
            deafened,
            serverMuted,
            cameraOn,
            screenSharing,
            speaking: localSpeaking,
          },
        ];

  const getConnMeta = () => {
    if (!wsConnected || connectionState === 'reconnecting') {
      return {
        label: language === 'ar' ? 'جارٍ إعادة الاتصال...' : 'Reconnecting...',
        color: 'text-amber-400',
        icon: <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />,
      };
    }
    if (connectionState === 'connecting') {
      return {
        label: language === 'ar' ? 'جارٍ الاتصال...' : 'Connecting...',
        color: 'text-amber-400',
        icon: <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />,
      };
    }
    if (connectionState === 'failed' || connectionState === 'disconnected') {
      return {
        label: language === 'ar' ? 'انقطع الاتصال' : 'Disconnected',
        color: 'text-rose-400',
        icon: <WifiOff className="w-3.5 h-3.5 text-rose-400" />,
      };
    }
    return {
      label: language === 'ar' ? 'متصل' : 'Connected',
      color: 'text-emerald-400',
      icon: <Wifi className="w-3.5 h-3.5 text-emerald-400" />,
    };
  };

  const conn = getConnMeta();

  return (
    <div className="flex-1 flex flex-col bg-[#1E1F22] dark:bg-[#0D0E12] text-zinc-100 h-full overflow-hidden">
      {/* Header */}
      <header className="h-12 shrink-0 px-5 border-b border-zinc-800/90 flex items-center justify-between gap-2 bg-[#14151B]">
        <div className="flex items-center gap-2.5 min-w-0">
          <Volume2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <h2 className="text-sm font-bold text-white truncate">{roomTitle}</h2>
          <span className="text-zinc-600">·</span>
          <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${conn.color}`}>
            {conn.icon}
            <span>{conn.label}</span>
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-400 shrink-0">
          {!turnConfigured && (
            <span
              title={
                language === 'ar'
                  ? 'لم يُضبط خادم TURN في متغيرات البيئة؛ قد تتعثر الاتصالات بين شبكات مختلفة مقيدة (Symmetric NAT).'
                  : 'No TURN relay configured on server; cross-NAT calls may require TURN env vars.'
              }
              className="hidden sm:inline-flex items-center gap-1 text-amber-400/90"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>STUN Only</span>
            </span>
          )}
          <span className="tabular-nums font-medium">
            {displayParticipants.length} {language === 'ar' ? 'في الروم' : 'in room'}
          </span>
        </div>
      </header>

      {voiceError && (
        <div className="mx-5 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{voiceError}</span>
        </div>
      )}

      {audioBlocked && (
        <div className="mx-5 mt-3 p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200 flex items-center justify-between gap-3">
          <span>
            {language === 'ar'
              ? 'قام المتصفح بتعطيل التشغيل التلقائي للصوت. اضغط تفعيل لسماع الأعضاء.'
              : 'Browser blocked audio autoplay. Click enable to hear participants.'}
          </span>
          <button
            type="button"
            onClick={onUnlockAudio}
            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold shrink-0"
          >
            {language === 'ar' ? 'تفعيل الصوت' : 'Enable Audio'}
          </button>
        </div>
      )}

      {/* Stage Area */}
      <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center gap-8">
        {/* Room Name Centered like Discord Voice Stage */}
        <div className="text-center space-y-1">
          <h3 className="text-2xl font-display font-bold text-white tracking-tight">{roomTitle}</h3>
          <p className="text-xs text-zinc-400">
            {displayParticipants.length === 1
              ? language === 'ar'
                ? 'أنت داخل الروم الصوتي — في انتظار انضمام الأعضاء'
                : 'You are in voice — waiting for others to join'
              : `${displayParticipants.length} ${language === 'ar' ? 'أعضاء متصلون صوتيًا' : 'participants connected'}`}
          </p>
        </div>

        {/* Live Video & Screen Shares */}
        {hasVideoStreams && (
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 gap-4">
            {localScreenStream && (
              <VideoTile stream={localScreenStream} muted label={`${currentUser.displayName} (Screen)`} />
            )}
            {localVideoStream && (
              <VideoTile stream={localVideoStream} muted label={`${currentUser.displayName} (Camera)`} />
            )}
            {Object.entries(remoteStreams).map(([peerUid, stream]) => {
              if (stream.getVideoTracks().length === 0) return null;
              const p = displayParticipants.find((item) => item.uid === peerUid);
              return <VideoTile key={peerUid} stream={stream} label={p?.displayName || 'Participant'} />;
            })}
          </div>
        )}

        {/* Big Circular Avatars Stage with Glowing Green Speaking Ring */}
        <div className="w-full max-w-4xl flex flex-wrap items-start justify-center gap-8">
          {displayParticipants.map((p) => {
            const isSelf = p.uid === currentUser.uid;
            const speakingNow = isSelf ? localSpeaking : p.speaking;
            const vol = peerVolumes[p.uid] ?? 100;
            const peerRtcState = !isSelf ? peerStates[p.uid] : undefined;
            const isMutedNow = isSelf ? muted || serverMuted : p.muted;
            const isDeafNow = isSelf ? deafened : p.deafened;

            return (
              <div key={p.uid} className="flex flex-col items-center gap-3 w-44">
                <div className="relative">
                  <div
                    className={`rounded-full p-1 transition-all duration-150 ${
                      speakingNow
                        ? 'ring-4 ring-emerald-500 shadow-[0_0_28px_rgba(34,197,94,0.55)]'
                        : 'ring-2 ring-zinc-800'
                    }`}
                  >
                    <Avatar src={p.avatarUrl} name={p.displayName} size={112} />
                  </div>
                  {(isMutedNow || isDeafNow) && (
                    <div className="absolute -bottom-1 -end-1 flex items-center gap-1 bg-[#14151B] border border-zinc-700 rounded-full px-1.5 py-1 shadow-lg">
                      {isMutedNow && (
                        <MicOff
                          className={`w-3.5 h-3.5 ${p.serverMuted || (isSelf && serverMuted) ? 'text-amber-400' : 'text-rose-400'}`}
                        />
                      )}
                      {isDeafNow && <VolumeX className="w-3.5 h-3.5 text-rose-400" />}
                    </div>
                  )}
                  {(isSelf ? screenSharing : p.screenSharing) && (
                    <span className="absolute top-1 end-0 px-1.5 py-0.5 rounded bg-rose-600 text-[9px] font-bold text-white uppercase tracking-wide shadow">
                      LIVE
                    </span>
                  )}
                </div>

                <div className="text-center space-y-0.5 w-full">
                  <div className="flex items-center justify-center gap-1 text-sm font-bold text-white">
                    <span className="truncate max-w-[130px]">{p.displayName}</span>
                    {p.nitroActive && <NitroBadge size={13} />}
                  </div>
                  <div className="text-[11px] font-medium">
                    {isSelf ? (
                      <span className={speakingNow ? 'text-emerald-400' : 'text-zinc-400'}>
                        {serverMuted
                          ? language === 'ar'
                            ? 'مكتوم من الإدارة'
                            : 'Server muted'
                          : speakingNow
                            ? language === 'ar'
                              ? 'تتحدث الآن'
                              : 'Speaking'
                            : language === 'ar'
                              ? 'أنت'
                              : 'You'}
                      </span>
                    ) : peerRtcState === 'connected' ? (
                      <span className={speakingNow ? 'text-emerald-400' : 'text-emerald-400/80'}>
                        {speakingNow
                          ? language === 'ar'
                            ? 'يتحدث الآن'
                            : 'Speaking'
                          : language === 'ar'
                            ? 'متصل صوتيًا'
                            : 'Audio connected'}
                      </span>
                    ) : peerRtcState === 'failed' ? (
                      <span className="text-rose-400">
                        {language === 'ar' ? 'فشل اتصال الصوت' : 'Audio failed'}
                      </span>
                    ) : (
                      <span className="text-amber-400">
                        {language === 'ar' ? 'جارٍ ربط الصوت...' : 'Linking audio...'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Independent Peer Volume Control & Mod Controls */}
                {!isSelf && (
                  <div className="w-full rounded-xl bg-[#16171E] border border-zinc-800/80 p-2.5 space-y-2">
                    <div className="flex justify-between text-[10px] text-zinc-400">
                      <span>{language === 'ar' ? 'مستوى الصوت' : 'Volume'}</span>
                      <span className="tabular-nums font-mono-tabular">{vol}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      value={vol}
                      onChange={(e) => onSetUserVolume(p.uid, Number(e.target.value))}
                      className="w-full accent-violet-500 h-1.5"
                    />
                    {canMuteMembers && (
                      <div className="flex items-center gap-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onAdminMute?.(p.uid, !p.serverMuted)}
                          title={language === 'ar' ? 'كتم/إلغاء كتم العضو' : 'Server Mute/Unmute'}
                          className={`flex-1 py-1 rounded-md text-[10px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                            p.serverMuted
                              ? 'bg-amber-600 text-white'
                              : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                          }`}
                        >
                          <MicOff className="w-3 h-3" />
                          <span>{p.serverMuted ? (language === 'ar' ? 'فك الكتم' : 'Unmute') : language === 'ar' ? 'كتم' : 'Mute'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onAdminDisconnect?.(p.uid)}
                          title={language === 'ar' ? 'فصل من الروم' : 'Disconnect user'}
                          className="p-1.5 rounded-md bg-rose-600/20 hover:bg-rose-600 text-rose-400 hover:text-white transition-colors"
                        >
                          <UserX className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Centered Bottom Discord-Style Call Control Bar */}
      <div className="h-20 shrink-0 bg-[#0D0E12] border-t border-zinc-800/80 flex items-center justify-center gap-3 px-4">
        <button
          type="button"
          onClick={onToggleScreenShare}
          disabled={!canStream}
          title={screenSharing ? t(language, 'stopScreenShare') : t(language, 'shareScreen')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all disabled:opacity-40 ${
            screenSharing ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-900/40' : 'bg-[#23252C] hover:bg-[#31333B] text-zinc-100'
          }`}
        >
          <MonitorUp className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onToggleCamera}
          disabled={!canStream}
          title={cameraOn ? t(language, 'cameraOff') : t(language, 'cameraOn')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all disabled:opacity-40 ${
            cameraOn ? 'bg-violet-600 text-white shadow-lg shadow-violet-900/40' : 'bg-[#23252C] hover:bg-[#31333B] text-zinc-100'
          }`}
        >
          {cameraOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onLeave}
          title={t(language, 'disconnect')}
          className="px-6 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center gap-2 transition-colors shadow-lg shadow-rose-950/50"
        >
          <PhoneOff className="w-4 h-4" />
          <span>{language === 'ar' ? 'إنهاء المكالمة' : 'LEAVE CALL'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          title={muted ? t(language, 'unmute') : t(language, 'mute')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${
            muted || serverMuted ? 'bg-rose-600 text-white' : 'bg-[#23252C] hover:bg-[#31333B] text-zinc-100'
          }`}
        >
          {muted || serverMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onToggleDeafen}
          title={deafened ? t(language, 'undeafen') : t(language, 'deafen')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${
            deafened ? 'bg-rose-600 text-white' : 'bg-[#23252C] hover:bg-[#31333B] text-zinc-100'
          }`}
        >
          {deafened ? <VolumeX className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
        </button>

        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            title={t(language, 'voiceVideo')}
            className="w-12 h-12 rounded-full bg-[#23252C] hover:bg-[#31333B] text-zinc-300 flex items-center justify-center transition-colors"
          >
            <Settings className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
};
