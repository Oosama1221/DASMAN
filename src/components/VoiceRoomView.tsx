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
} from 'lucide-react';
import { Language, PublicUser, VoiceParticipant } from '../types';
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
  muted: boolean;
  deafened: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  localSpeaking: boolean;
  peerVolumes: Record<string, number>;
  language: Language;
  voiceError: string | null;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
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
    <div className="relative rounded-2xl overflow-hidden bg-black border border-zinc-800 aspect-video">
      <video ref={ref} autoPlay playsInline muted={muted} className="w-full h-full object-contain" />
      <span className="absolute bottom-2 start-2 px-2.5 py-1 rounded-md bg-black/70 text-xs text-white font-medium">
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
  muted,
  deafened,
  cameraOn,
  screenSharing,
  localSpeaking,
  peerVolumes,
  language,
  voiceError,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  onLeave,
  onSetUserVolume,
}) => {
  const hasVideoStreams =
    Boolean(localVideoStream) ||
    Boolean(localScreenStream) ||
    Object.values(remoteStreams).some((s) => s.getVideoTracks().length > 0);

  return (
    <div className="flex-1 flex flex-col bg-[#0F1015] text-zinc-100 h-full overflow-hidden">
      <header className="h-12 shrink-0 px-5 border-b border-zinc-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Volume2 className="w-5 h-5 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">{roomTitle}</h2>
          <span className="text-xs text-zinc-500">·</span>
          <span className="text-xs text-emerald-400 font-medium">{t(language, 'voiceConnected')}</span>
        </div>
        <span className="text-xs text-zinc-400 tabular-nums">
          {participants.length || 1} {language === 'ar' ? 'متصل' : 'connected'}
        </span>
      </header>

      {voiceError && (
        <div className="mx-5 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
          {voiceError}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Live Screen Shares & Cameras */}
        {hasVideoStreams && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {localScreenStream && (
              <VideoTile stream={localScreenStream} muted label={`${currentUser.displayName} (Screen)`} />
            )}
            {localVideoStream && (
              <VideoTile stream={localVideoStream} muted label={`${currentUser.displayName} (Camera)`} />
            )}
            {Object.entries(remoteStreams).map(([peerUid, stream]) => {
              if (stream.getVideoTracks().length === 0) return null;
              const p = participants.find((item) => item.uid === peerUid);
              return (
                <VideoTile key={peerUid} stream={stream} label={p?.displayName || 'Participant'} />
              );
            })}
          </div>
        )}

        {/* Participants Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {participants.map((p) => {
            const isSelf = p.uid === currentUser.uid;
            const speakingNow = isSelf ? localSpeaking : p.speaking;
            const vol = peerVolumes[p.uid] ?? 100;

            return (
              <div
                key={p.uid}
                className={`rounded-2xl bg-[#181922] border p-6 flex flex-col items-center justify-center gap-3 transition-all ${
                  speakingNow ? 'border-emerald-500 shadow-[0_0_24px_rgba(34,197,94,0.2)]' : 'border-zinc-800'
                }`}
              >
                <Avatar
                  src={p.avatarUrl}
                  name={p.displayName}
                  size={72}
                  speaking={speakingNow}
                />
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-sm text-white truncate max-w-[160px]">{p.displayName}</span>
                  {p.nitroActive && <NitroBadge size={14} />}
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  {(isSelf ? muted : p.muted) && <MicOff className="w-3.5 h-3.5 text-rose-400" />}
                  {(isSelf ? deafened : p.deafened) && <VolumeX className="w-3.5 h-3.5 text-rose-400" />}
                  {(isSelf ? cameraOn : p.cameraOn) && <Video className="w-3.5 h-3.5 text-violet-400" />}
                  {(isSelf ? screenSharing : p.screenSharing) && <MonitorUp className="w-3.5 h-3.5 text-emerald-400" />}
                  {!p.muted && !p.deafened && (
                    <span className={speakingNow ? 'text-emerald-400' : 'text-zinc-500'}>
                      {speakingNow
                        ? language === 'ar'
                          ? 'يتحدث الآن'
                          : 'Speaking'
                        : language === 'ar'
                          ? 'جاهز'
                          : 'Listening'}
                    </span>
                  )}
                </div>

                {!isSelf && (
                  <div className="w-full pt-2 space-y-1">
                    <div className="flex justify-between text-[11px] text-zinc-500">
                      <span>{language === 'ar' ? 'مستوى صوت العضو' : 'User Volume'}</span>
                      <span className="tabular-nums">{vol}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      value={vol}
                      onChange={(e) => onSetUserVolume(p.uid, Number(e.target.value))}
                      className="w-full accent-violet-500"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Voice Controls */}
      <div className="h-20 shrink-0 bg-[#14151C] border-t border-zinc-800 flex items-center justify-center gap-3 px-4">
        <button
          type="button"
          onClick={onToggleMute}
          title={muted ? t(language, 'unmute') : t(language, 'mute')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
            muted ? 'bg-rose-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100'
          }`}
        >
          {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onToggleDeafen}
          title={deafened ? t(language, 'undeafen') : t(language, 'deafen')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
            deafened ? 'bg-rose-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100'
          }`}
        >
          {deafened ? <VolumeX className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onToggleCamera}
          title={cameraOn ? t(language, 'cameraOff') : t(language, 'cameraOn')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
            cameraOn ? 'bg-violet-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100'
          }`}
        >
          {cameraOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onToggleScreenShare}
          title={screenSharing ? t(language, 'stopScreenShare') : t(language, 'shareScreen')}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
            screenSharing ? 'bg-emerald-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100'
          }`}
        >
          <MonitorUp className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onLeave}
          title={t(language, 'disconnect')}
          className="px-5 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm flex items-center gap-2 transition-colors"
        >
          <PhoneOff className="w-4 h-4" />
          <span className="hidden sm:inline">{t(language, 'disconnect')}</span>
        </button>
      </div>
    </div>
  );
};
