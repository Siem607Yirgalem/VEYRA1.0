import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function openSocket(): Socket {
  if (socket) return socket;
  socket = io(window.location.origin, {
    path: '/socket.io',
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 6000,
    timeout: 15000,
  });
  return socket;
}

export function getSocket(): Socket | null {
  return socket;
}

export function closeSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}
