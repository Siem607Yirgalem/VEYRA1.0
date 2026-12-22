import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { callManager } from '@/lib/callManager';
import { Avatar } from '@/components/ui';
import { cn, formatDuration } from '@/lib/utils';

function VideoSurface({
  stream,
  muted,
  mirrored,
  className,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) void el.play().catch(() => {});
  }, [stream]);
  if (!stream) return null;
  return <video ref={ref} autoPlay playsInline muted={muted} className={cn('h-full w-full object-cover', mirrored && 'scale-x-[-1]', className)} />;
}

function useCallTimer(startedAt: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [startedAt]);
  return startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
}

export default function CallOverlay() {
  const call = useAppStore((s) => s.call);
  const me = useAppStore((s) => s.user);
  const seconds = useCallTimer(call?.startedAt ?? null);

  if (!call) return null;

  const isIncoming = call.phase === 'incoming';
  const peerList = Object.values(call.peers);
  const connectedCount = peerList.filter((p) => p.state === 'connected').length;
  const title = call.isGroup ? call.conversationName : call.direction === 'incoming' ? call.initiator.name : call.conversationName;
  const avatarName = call.isGroup ? call.conversationName : call.initiator.name;
  const avatarSrc = call.isGroup ? call.conversationAvatar : call.initiator.avatarUrl || call.conversationAvatar;

  if (isIncoming) {
    return createPortal(
      <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0b0a14]/85 p-4 backdrop-blur-md animate-fade-in" role="dialog" aria-modal="true" aria-label="Incoming call">
        <div className="w-full max-w-sm rounded-[2rem] border border-white/10 bg-[#15142a] px-6 pb-8 pt-10 text-center text-white shadow-2xl animate-scale-in">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/60">
            Incoming {call.type === 'VIDEO' ? 'video' : 'voice'} call{call.isGroup ? ' · Group' : ''}
          </p>
          <div className="relative mx-auto mt-7 flex h-32 w-32 items-center justify-center">
            <span className="absolute inset-0 rounded-full border border-white/20 animate-ring" />
            <span className="absolute -inset-3 rounded-full border border-white/10" />
            <span className="absolute inset-0 rounded-full bg-primary/30 blur-xl" />
            <Avatar name={avatarName} src={avatarSrc} size={112} seed={call.initiator.username} className="relative ring-4 ring-white/15" />
          </div>
          <h2 className="mt-6 font-display text-2xl font-bold tracking-[-0.02em]">{title}</h2>
          <p className="mt-1.5 text-sm text-white/65">
            {call.isGroup ? `${call.initiator.name} started a group call` : call.type === 'VIDEO' ? 'wants to video chat' : 'is calling you'}
          </p>

          <div className="mt-9 flex items-center justify-center gap-10">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => callManager.declineCall()}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-danger text-white shadow-lg transition hover:brightness-110 active:scale-95"
                aria-label="Decline call"
              >
                <PhoneOff size={24} />
              </button>
              <span className="text-xs font-semibold text-white/60">Decline</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => void callManager.acceptCall()}
                className="flex h-16 w-16 animate-soft-pulse items-center justify-center rounded-full bg-success text-white shadow-lg transition hover:brightness-110 active:scale-95"
                aria-label="Accept call"
              >
                {call.type === 'VIDEO' ? <Video size={24} /> : <Phone size={24} />}
              </button>
              <span className="text-xs font-semibold text-white/60">Accept</span>
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  const statusText =
    call.phase === 'ringing'
      ? call.isGroup
        ? 'Starting group call…'
        : 'Ringing…'
      : call.phase === 'connecting'
        ? 'Connecting…'
        : formatDuration(seconds);
  const localStream = callManager.getLocalStream();
  const showVideoStage = call.type === 'VIDEO';
  const gridCols = peerList.length <= 1 ? 'grid-cols-1' : peerList.length <= 4 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3';

  return createPortal(
    <div className="fixed inset-0 z-[95] flex flex-col bg-[#0b0a14] text-white animate-fade-in" role="dialog" aria-modal="true" aria-label="Active call">
      <div className="pointer-events-none absolute inset-0 opacity-70" style={{ background: 'radial-gradient(circle at 20% 10%, rgba(90,79,234,.35), transparent 45%), radial-gradient(circle at 85% 90%, rgba(255,122,89,.22), transparent 45%)' }} />

      <header className="relative flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={avatarName} src={avatarSrc} size={40} seed={call.isGroup ? call.conversationName : call.initiator.username} />
          <div className="min-w-0">
            <p className="truncate font-display text-base font-bold leading-tight">{title}</p>
            <p className="mt-0.5 flex items-center gap-2 text-xs font-medium text-white/65">
              {call.phase !== 'ongoing' && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-success" />}
              {statusText}
              {call.isGroup && call.phase === 'ongoing' && <span>· {connectedCount + 1} on the call</span>}
            </p>
          </div>
        </div>
        <span className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-white/75 ring-1 ring-white/10">
          {call.type === 'VIDEO' ? 'Video call' : 'Voice call'}
        </span>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-4 pb-4 sm:px-8">
        {showVideoStage ? (
          <div className="flex h-full w-full max-w-6xl flex-col">
            {peerList.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <div className="relative flex h-36 w-36 items-center justify-center">
                  <span className="absolute inset-0 rounded-full border border-white/15 animate-ring" />
                  <span className="absolute inset-0 rounded-full bg-primary/25 blur-2xl" />
                  <Avatar name={avatarName} src={avatarSrc} size={124} seed={call.isGroup ? call.conversationName : call.initiator.username} className="relative ring-4 ring-white/10" />
                </div>
                <p className="mt-6 font-display text-2xl font-bold">{title}</p>
                <p className="mt-1.5 text-sm text-white/60">{statusText}</p>
              </div>
            ) : (
              <div className={cn('grid flex-1 content-center gap-3', gridCols)}>
                {peerList.map((peer) => {
                  const stream = callManager.getRemoteStream(peer.userId);
                  return (
                    <div key={peer.userId} className="relative flex aspect-video min-h-[140px] items-center justify-center overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04]">
                      {stream ? (
                        <VideoSurface stream={stream} className="absolute inset-0" />
                      ) : (
                        <div className="flex flex-col items-center gap-3 text-center">
                          <Avatar name={peer.name} src={peer.avatarUrl} size={72} seed={peer.userId} />
                          <span className="text-xs font-semibold text-white/65">{peer.state === 'connected' ? 'Camera off' : 'Connecting…'}</span>
                        </div>
                      )}
                      <span className="absolute bottom-2.5 left-3 rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white/90 backdrop-blur">
                        {peer.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-3 flex items-end justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {call.isGroup && peerList.length > 0 && (
                  <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] px-3 py-2">
                    <Avatar name="You" src={me?.avatarUrl} size={28} />
                    <span className="text-xs font-semibold text-white/80">You</span>
                  </div>
                )}
              </div>
              <div className="relative ml-auto h-28 w-40 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-white/[0.06] shadow-xl sm:h-36 sm:w-52">
                {localStream && !call.camOff ? (
                  <VideoSurface stream={localStream} muted mirrored className="absolute inset-0" />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-center">
                    <VideoOff size={20} className="text-white/50" />
                    <span className="text-[11px] font-semibold text-white/55">{localStream ? 'Camera off' : 'Starting camera…'}</span>
                  </div>
                )}
                <span className="absolute bottom-1.5 left-2 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-semibold text-white/85">You</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <div className="relative flex h-44 w-44 items-center justify-center">
              <span className={cn('absolute inset-0 rounded-full border border-white/15', call.phase !== 'ongoing' && 'animate-ring')} />
              <span className="absolute -inset-4 rounded-full border border-white/10" />
              <span className="absolute inset-0 rounded-full bg-primary/30 blur-2xl" />
              <Avatar name={avatarName} src={avatarSrc} size={148} seed={call.isGroup ? call.conversationName : call.initiator.username} className="relative ring-4 ring-white/10" />
            </div>
            <h2 className="mt-7 font-display text-3xl font-bold tracking-[-0.02em]">{title}</h2>
            <p className="mt-2 text-sm font-medium text-white/65">{statusText}</p>
            {peerList.length > 0 && (
              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                {peerList.map((peer) => (
                  <div key={peer.userId} className="flex flex-col items-center gap-1.5">
                    <div className={cn('rounded-full p-0.5', peer.state === 'connected' ? 'ring-2 ring-success' : 'ring-2 ring-white/15')}>
                      <Avatar name={peer.name} src={peer.avatarUrl} size={48} seed={peer.userId} />
                    </div>
                    <span className="max-w-[84px] truncate text-[11px] font-semibold text-white/70">{peer.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <footer className="relative flex items-center justify-center gap-5 px-6 pb-9 pt-3 sm:gap-7">
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => callManager.toggleMic()}
            className={cn(
              'flex h-14 w-14 items-center justify-center rounded-full border transition active:scale-95',
              call.micMuted ? 'border-transparent bg-white text-[#15142a]' : 'border-white/15 bg-white/10 text-white hover:bg-white/20',
            )}
            aria-label={call.micMuted ? 'Unmute microphone' : 'Mute microphone'}
            title={call.micMuted ? 'Unmute' : 'Mute'}
          >
            {call.micMuted ? <MicOff size={21} /> : <Mic size={21} />}
          </button>
          <span className="text-[11px] font-semibold text-white/60">{call.micMuted ? 'Unmute' : 'Mute'}</span>
        </div>

        {call.type === 'VIDEO' && (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => callManager.toggleCam()}
              className={cn(
                'flex h-14 w-14 items-center justify-center rounded-full border transition active:scale-95',
                call.camOff ? 'border-transparent bg-white text-[#15142a]' : 'border-white/15 bg-white/10 text-white hover:bg-white/20',
              )}
              aria-label={call.camOff ? 'Turn camera on' : 'Turn camera off'}
              title={call.camOff ? 'Camera on' : 'Camera off'}
            >
              {call.camOff ? <VideoOff size={21} /> : <Video size={21} />}
            </button>
            <span className="text-[11px] font-semibold text-white/60">{call.camOff ? 'Camera on' : 'Camera off'}</span>
          </div>
        )}

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => callManager.endCall()}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-danger text-white shadow-[0_12px_30px_-8px_rgba(220,67,75,.7)] transition hover:brightness-110 active:scale-95"
            aria-label="End call"
          >
            <PhoneOff size={24} />
          </button>
          <span className="text-[11px] font-semibold text-white/60">{call.phase === 'ringing' && call.direction === 'outgoing' ? 'Cancel' : 'End call'}</span>
        </div>
      </footer>
    </div>,
    document.body,
  );
}
