import type { AppConfig, CallState } from '@/types';
import { api } from './api';

export function showInAppNotification(title: string, body: string, data?: Record<string, any>) {
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, { body, icon: '/favicon.svg', badge: '/favicon.svg', tag: data?.conversationId || undefined, data });
    n.onclick = () => {
      window.focus();
      n.close();
      if (data?.conversationId) window.dispatchEvent(new CustomEvent('veyra:open-conversation', { detail: { conversationId: data.conversationId } }));
    };
  } catch {
    // Some browsers only allow notifications from a service worker; push handles that path.
  }
}

let audioCtx: AudioContext | null = null;
function getAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

function tone(ctx: AudioContext, freq: number, start: number, duration: number, volume: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
}

export function playChime(kind: 'message' | 'call' | 'success' | 'ring' = 'message') {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  if (kind === 'message') {
    tone(ctx, 659.25, now, 0.18, 0.045);
    tone(ctx, 880, now + 0.11, 0.24, 0.04);
  } else if (kind === 'success') {
    tone(ctx, 523.25, now, 0.16, 0.04);
    tone(ctx, 783.99, now + 0.09, 0.24, 0.035);
  } else if (kind === 'ring') {
    tone(ctx, 880, now, 0.28, 0.07);
    tone(ctx, 660, now + 0.24, 0.28, 0.06);
    tone(ctx, 880, now + 0.5, 0.28, 0.07);
    tone(ctx, 660, now + 0.74, 0.3, 0.06);
  } else {
    tone(ctx, 587.33, now, 0.2, 0.05);
    tone(ctx, 739.99, now + 0.14, 0.2, 0.045);
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

export async function enableBrowserNotifications(config: AppConfig | null): Promise<{ push: boolean }> {
  if (!('Notification' in window)) throw new Error('This browser doesn’t support notifications.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission wasn’t granted. You can enable it in your browser settings.');

  let push = false;
  if (config?.pushEnabled && config.vapidPublicKey && 'serviceWorker' in navigator && 'PushManager' in window) {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey),
        });
      }
      const json: any = subscription.toJSON();
      await api('/api/push/subscribe', {
        method: 'POST',
        body: { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } },
      });
      push = true;
    } catch (err) {
      console.warn('Web Push subscription failed; in-tab notifications will still work.', err);
    }
  }
  return { push };
}

export async function disableBrowserNotifications() {
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        const endpoint = subscription.endpoint;
        await subscription.unsubscribe().catch(() => {});
        await api('/api/push/subscribe', { method: 'DELETE', body: { endpoint } }).catch(() => {});
      }
    }
  } catch {
    // ignore
  }
}

export async function sendTestNotification(pushSupported: boolean) {
  if (pushSupported) {
    await api('/api/push/test', { method: 'POST' });
  } else {
    if (Notification.permission !== 'granted') throw new Error('Enable browser notifications first.');
    new Notification('Veyra notifications are on', {
      body: 'You’ll get a gentle nudge here when someone messages you.',
      icon: '/favicon.svg',
    });
  }
}
