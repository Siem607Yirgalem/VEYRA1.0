import type { Socket } from 'socket.io-client';
import type { CallState, Conversation } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { formatDuration } from './utils';
import { playChime } from './notify';

type PeerInfo = { userId: string; name: string; avatarUrl: string | null };

let socket: Socket | null = null;
let localStream: MediaStream | null = null;
let activeCallId: string | null = null;
let attached = false;
let cleanupListeners: (() => void) | null = null;

const peerConnections = new Map<string, RTCPeerConnection>();
const remoteStreams = new Map<string, MediaStream>();
const pendingCandidates = new Map<string, RTCIceCandidateInit[]>();

let ringInterval: number | null = null;

function store() {
  return useAppStore.getState();
}

function patchCall(patch: Partial<CallState>) {
  const cur = store().call;
  if (!cur) return;
  store().setCall({ ...cur, ...patch, tick: cur.tick + 1 });
}

function addPeer(peer: PeerInfo, state: 'connecting' | 'connected' | 'disconnected' = 'connecting') {
  const cur = store().call;
  if (!cur) return;
  store().setCall({
    ...cur,
    peers: {
      ...cur.peers,
      [peer.userId]: { userId: peer.userId, name: peer.name, avatarUrl: peer.avatarUrl || null, state },
    },
    tick: cur.tick + 1,
  });
}

function updatePeer(userId: string, patch: Partial<CallState['peers'][string]>) {
  const cur = store().call;
  if (!cur || !cur.peers[userId]) return;
  store().setCall({ ...cur, peers: { ...cur.peers, [userId]: { ...cur.peers[userId], ...patch } }, tick: cur.tick + 1 });
}

function bumpTick() {
  const cur = store().call;
  if (cur) store().setCall({ ...cur, tick: cur.tick + 1 });
}

function startRing() {
  stopRing();
  const tick = () => playChime('ring');
  tick();
  ringInterval = window.setInterval(tick, 2400);
}

function stopRing() {
  if (ringInterval !== null) {
    window.clearInterval(ringInterval);
    ringInterval = null;
  }
}

function mediaErrorMessage(err: unknown): string {
  const name = (err as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera or microphone permission was blocked. Allow access in your browser settings and try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera or microphone was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera or microphone is already in use by another app.';
  }
  if (name === 'OverconstrainedError') {
    return 'This device doesn’t support the requested media settings.';
  }
  return 'Could not access your camera or microphone.';
}

async function requestMedia(type: 'VOICE' | 'VIDEO'): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('WebRTC is not supported in this browser.'), { name: 'NotSupportedError' });
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video:
      type === 'VIDEO'
        ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' }
        : false,
  });
}

function stopLocalStream() {
  if (localStream) {
    for (const track of localStream.getTracks()) track.stop();
    localStream = null;
  }
}

function closePeer(userId: string) {
  const pc = peerConnections.get(userId);
  if (pc) {
    try {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
    } catch {
      // ignore
    }
  }
  peerConnections.delete(userId);
  remoteStreams.delete(userId);
  pendingCandidates.delete(userId);
}

function cleanupCall() {
  stopRing();
  for (const userId of Array.from(peerConnections.keys())) closePeer(userId);
  remoteStreams.clear();
  pendingCandidates.clear();
  stopLocalStream();
  activeCallId = null;
  store().setCall(null);
}

function createPeerConnection(peer: PeerInfo): RTCPeerConnection {
  const existing = peerConnections.get(peer.userId);
  if (existing) {
    try {
      existing.close();
    } catch {
      // ignore
    }
    peerConnections.delete(peer.userId);
  }
  const config = store().config;
  const pc = new RTCPeerConnection({
    iceServers: config?.iceServers?.length ? config.iceServers : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
  });
  const callId = activeCallId;
  if (localStream) {
    for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
  }
  pc.onicecandidate = (event) => {
    if (event.candidate && callId) {
      socket?.emit('webrtc:ice', { callId, toUserId: peer.userId, candidate: event.candidate.toJSON() });
    }
  };
  pc.ontrack = (event) => {
    let stream = event.streams[0];
    if (!stream) {
      stream = remoteStreams.get(peer.userId) || new MediaStream();
      stream.addTrack(event.track);
    }
    remoteStreams.set(peer.userId, stream);
    bumpTick();
  };
  pc.onconnectionstatechange = () => {
    if (activeCallId !== callId) return;
    if (pc.connectionState === 'connected') {
      updatePeer(peer.userId, { state: 'connected' });
      const cur = store().call;
      if (cur && cur.phase !== 'ongoing') {
        patchCall({ phase: 'ongoing', startedAt: cur.startedAt ?? Date.now() });
      }
    } else if (pc.connectionState === 'failed') {
      updatePeer(peer.userId, { state: 'disconnected' });
    } else if (pc.connectionState === 'disconnected') {
      updatePeer(peer.userId, { state: 'disconnected' });
    }
  };
  peerConnections.set(peer.userId, pc);
  return pc;
}

async function flushCandidates(userId: string, pc: RTCPeerConnection) {
  const queued = pendingCandidates.get(userId);
  if (!queued?.length) return;
  pendingCandidates.delete(userId);
  for (const candidate of queued) {
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // ignore stale candidates
    }
  }
}

async function makeOffer(peer: PeerInfo) {
  if (!socket || !activeCallId) return;
  const callId = activeCallId;
  try {
    const pc = createPeerConnection(peer);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit('webrtc:offer', { callId, toUserId: peer.userId, sdp: pc.localDescription });
  } catch (err) {
    console.error('[call] failed to create offer', err);
  }
}

async function handleOffer(payload: any) {
  if (!socket || !activeCallId || payload.callId !== activeCallId) return;
  const from: PeerInfo = payload.from
    ? { userId: payload.fromUserId, name: payload.from.name, avatarUrl: payload.from.avatarUrl || null }
    : { userId: payload.fromUserId, name: 'Participant', avatarUrl: null };
  if (!store().call?.peers[from.userId]) addPeer(from, 'connecting');
  try {
    let pc = peerConnections.get(from.userId);
    if (!pc) pc = createPeerConnection(from);
    await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
    await flushCandidates(from.userId, pc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit('webrtc:answer', { callId: activeCallId, toUserId: from.userId, sdp: pc.localDescription });
  } catch (err) {
    console.error('[call] failed to answer offer', err);
  }
}

async function handleAnswer(payload: any) {
  if (!activeCallId || payload.callId !== activeCallId) return;
  const pc = peerConnections.get(payload.fromUserId);
  if (!pc) return;
  try {
    await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
    await flushCandidates(payload.fromUserId, pc);
  } catch (err) {
    console.error('[call] failed to apply answer', err);
  }
}

async function handleIce(payload: any) {
  if (!activeCallId || payload.callId !== activeCallId || !payload.candidate) return;
  const pc = peerConnections.get(payload.fromUserId);
  if (!pc) return;
  if (pc.remoteDescription?.type) {
    try {
      await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
    } catch {
      // ignore
    }
  } else {
    const queue = pendingCandidates.get(payload.fromUserId) || [];
    queue.push(payload.candidate);
    pendingCandidates.set(payload.fromUserId, queue);
  }
}

function handleIncoming(data: any) {
  if (!data?.callId) return;
  const current = store().call;
  if (current) {
    // Busy: politely decline so the caller doesn't ring forever.
    socket?.emit('call:decline', { callId: data.callId });
    return;
  }
  activeCallId = data.callId;
  store().setCall({
    callId: data.callId,
    conversationId: data.conversationId,
    conversationName: data.conversation?.name || data.initiator?.name || 'Call',
    conversationAvatar: data.conversation?.avatarUrl ?? data.initiator?.avatarUrl ?? null,
    isGroup: Boolean(data.conversation?.isGroup),
    type: data.type === 'VIDEO' ? 'VIDEO' : 'VOICE',
    direction: 'incoming',
    phase: 'incoming',
    initiator: data.initiator,
    peers: {},
    micMuted: false,
    camOff: false,
    startedAt: null,
    error: null,
    tick: 0,
  });
  startRing();
}

function handlePeerJoined(payload: any) {
  if (!activeCallId || payload.callId !== activeCallId) return;
  const me = store().user;
  const peer = payload.peer as PeerInfo;
  if (!peer || peer.userId === me?.id) return;
  if (store().call?.peers[peer.userId]) return;
  addPeer(peer, 'connecting');
}

function handlePeerLeft(payload: any) {
  if (!activeCallId || payload.callId !== activeCallId) return;
  const cur = store().call;
  if (!cur || !cur.peers[payload.userId]) return;
  const name = cur.peers[payload.userId].name;
  closePeer(payload.userId);
  const peers = { ...cur.peers };
  delete peers[payload.userId];
  store().setCall({ ...cur, peers, tick: cur.tick + 1 });
  store().toast(`${name} left the call`, 'info');
}

function handleDeclined(payload: any) {
  if (!activeCallId || payload.callId !== activeCallId) return;
  const cur = store().call;
  if (!cur) return;
  const name = cur.peers[payload.userId]?.name || 'The other person';
  store().toast(`${name} declined the call`, 'info');
}

function handleCallEnded(payload: any) {
  if (!activeCallId || payload.callId !== activeCallId) return;
  const cur = store().call;
  const wasOngoing = cur?.phase === 'ongoing';
  const duration = cur?.startedAt ? Math.round((Date.now() - cur.startedAt) / 1000) : 0;
  cleanupCall();
  void store().loadCalls();
  const reason = payload.reason || 'ended';
  if (reason === 'declined') store().toast('Call declined', 'info');
  else if (reason === 'no-answer') store().toast('No answer', 'info');
  else if (reason === 'cancelled') store().toast('Call cancelled', 'info');
  else if (wasOngoing && duration > 0) store().toast(`Call ended · ${formatDuration(duration)}`, 'info');
  else store().toast('Call ended', 'info');
}

async function startCall(conversation: Conversation, type: 'VOICE' | 'VIDEO') {
  const app = store();
  if (!socket) return app.toast('Connecting… please try again in a moment.', 'error');
  if (app.call) return app.toast('You’re already on a call.', 'info');
  const user = app.user;
  if (!user) return;
  let stream: MediaStream;
  try {
    stream = await requestMedia(type);
  } catch (err) {
    app.toast(mediaErrorMessage(err), 'error');
    return;
  }
  localStream = stream;
  const displayName = conversation.type === 'GROUP' ? conversation.name : conversation.otherUser?.name || conversation.name;
  const displayAvatar = conversation.type === 'GROUP' ? conversation.avatarUrl : conversation.otherUser?.avatarUrl ?? conversation.avatarUrl;
  const placeholderId = `pending-${Date.now()}`;
  app.setCall({
    callId: '',
    conversationId: conversation.id,
    conversationName: displayName,
    conversationAvatar: displayAvatar || null,
    isGroup: conversation.type === 'GROUP',
    type,
    direction: 'outgoing',
    phase: 'ringing',
    initiator: { id: user.id, name: user.name, username: user.username, avatarUrl: user.avatarUrl || null },
    peers: {},
    micMuted: false,
    camOff: false,
    startedAt: null,
    error: null,
    tick: 0,
  });
  socket.emit('call:start', { conversationId: conversation.id, type }, (res: any) => {
    const cur = store().call;
    if (!cur || cur.conversationId !== conversation.id) {
      // Call was cancelled before the server acknowledged it.
      if (res?.ok && res.callId) socket?.emit('call:cancel', { callId: res.callId });
      return;
    }
    if (!res?.ok) {
      cleanupCall();
      store().toast(res?.error || 'Could not start the call.', 'error');
      return;
    }
    activeCallId = res.callId;
    patchCall({
      callId: res.callId,
      conversationName: res.conversation?.name || displayName,
      conversationAvatar: res.conversation?.avatarUrl ?? displayAvatar ?? null,
    });
    void placeholderId;
  });
}

async function acceptCall() {
  const cur = store().call;
  if (!cur || cur.phase !== 'incoming' || !socket) return;
  const callId = cur.callId;
  stopRing();
  let stream: MediaStream;
  try {
    stream = await requestMedia(cur.type);
  } catch (err) {
    socket.emit('call:decline', { callId });
    cleanupCall();
    store().toast(mediaErrorMessage(err), 'error');
    return;
  }
  localStream = stream;
  patchCall({ phase: 'connecting' });
  socket.emit('call:accept', { callId }, (res: any) => {
    const now = store().call;
    if (!now || now.callId !== callId) return;
    if (!res?.ok) {
      cleanupCall();
      store().toast(res?.error || 'Could not join the call.', 'error');
      return;
    }
    activeCallId = callId;
    patchCall({
      phase: res.peers?.length ? 'connecting' : 'ongoing',
      startedAt: Date.now(),
      initiator: res.initiator || now.initiator,
      conversationName: res.conversation?.name || now.conversationName,
      conversationAvatar: res.conversation?.avatarUrl ?? now.conversationAvatar,
      isGroup: Boolean(res.conversation?.isGroup ?? now.isGroup),
      type: res.type || now.type,
    });
    const peers: PeerInfo[] = res.peers || [];
    for (const peer of peers) {
      addPeer(peer, 'connecting');
      void makeOffer(peer);
    }
  });
}

function declineCall() {
  const cur = store().call;
  if (!cur) return;
  if (socket && cur.callId) socket.emit('call:decline', { callId: cur.callId });
  cleanupCall();
}

function cancelCall() {
  const cur = store().call;
  if (!cur) return;
  if (socket && cur.callId) socket.emit('call:cancel', { callId: cur.callId });
  cleanupCall();
}

function endCall() {
  const cur = store().call;
  if (!cur) return;
  if (cur.phase === 'incoming') return declineCall();
  if (cur.phase === 'ringing' && cur.direction === 'outgoing') return cancelCall();
  const duration = cur.startedAt ? Math.round((Date.now() - cur.startedAt) / 1000) : 0;
  if (socket && cur.callId) socket.emit('call:leave', { callId: cur.callId });
  cleanupCall();
  void store().loadCalls();
  if (duration > 0) store().toast(`Call ended · ${formatDuration(duration)}`, 'info');
}

function toggleMic() {
  const cur = store().call;
  if (!cur || !localStream) return;
  const next = !cur.micMuted;
  localStream.getAudioTracks().forEach((track) => {
    track.enabled = !next;
  });
  patchCall({ micMuted: next });
}

function toggleCam() {
  const cur = store().call;
  if (!cur || !localStream || cur.type !== 'VIDEO') return;
  const next = !cur.camOff;
  localStream.getVideoTracks().forEach((track) => {
    track.enabled = !next;
  });
  patchCall({ camOff: next });
}

function attach(socketInstance: Socket) {
  detach();
  socket = socketInstance;
  attached = true;
  const on = (event: string, handler: (payload: any) => void) => socketInstance.on(event, handler);
  on('call:incoming', handleIncoming);
  on('call:peer-joined', handlePeerJoined);
  on('call:peer-left', handlePeerLeft);
  on('call:participant-declined', handleDeclined);
  on('call:ended', handleCallEnded);
  on('call:invite-expired', (payload) => {
    if (activeCallId && payload?.callId === activeCallId) store().toast('Some invitees didn’t answer', 'info');
  });
  on('webrtc:offer', (payload) => void handleOffer(payload));
  on('webrtc:answer', (payload) => void handleAnswer(payload));
  on('webrtc:ice', (payload) => void handleIce(payload));
  on('disconnect', () => {
    if (store().call) {
      cleanupCall();
      store().toast('Call ended — connection lost', 'error');
      void store().loadCalls();
    }
  });
  cleanupListeners = () => {
    socketInstance.off('call:incoming', handleIncoming);
    socketInstance.off('call:peer-joined', handlePeerJoined);
    socketInstance.off('call:peer-left', handlePeerLeft);
    socketInstance.off('call:participant-declined', handleDeclined);
    socketInstance.off('call:ended', handleCallEnded);
    socketInstance.off('webrtc:offer');
    socketInstance.off('webrtc:answer');
    socketInstance.off('webrtc:ice');
  };
}

function detach() {
  if (cleanupListeners) cleanupListeners();
  cleanupListeners = null;
  if (store().call) cleanupCall();
  socket = null;
  attached = false;
}

export const callManager = {
  attach,
  detach,
  startCall,
  acceptCall,
  declineCall,
  cancelCall,
  endCall,
  toggleMic,
  toggleCam,
  isAttached: () => attached,
  getLocalStream: () => localStream,
  getRemoteStream: (userId: string) => remoteStreams.get(userId) || null,
};
