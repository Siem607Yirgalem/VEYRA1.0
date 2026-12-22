import type { UploadFile } from '@/types';

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

export function getCsrfToken() {
  return csrfToken;
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: any;

  constructor(status: number, code: string, message: string, details?: any) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface ApiOptions extends Omit<RequestInit, 'body'> {
  body?: any;
  skipAuthEvent?: boolean;
}

function buildError(status: number, payload: any): ApiClientError {
  const err = payload?.error;
  return new ApiClientError(status, err?.code || 'REQUEST_FAILED', err?.message || 'Something went wrong. Please try again.', err?.details);
}

export async function api<T = any>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  let body: BodyInit | undefined;

  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      body = options.body;
    } else {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(options.body);
    }
  }
  if (method !== 'GET' && method !== 'HEAD' && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      method,
      headers,
      body,
      credentials: 'include',
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Can’t reach Veyra right now. Check your connection and try again.');
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const error = buildError(response.status, payload);
    if (response.status === 401 && !options.skipAuthEvent && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new CustomEvent('veyra:unauthorized'));
    }
    throw error;
  }
  return payload as T;
}

export function uploadFiles(files: File[], onProgress?: (percent: number) => void): Promise<{ files: UploadFile[] }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const file of files) form.append('files', file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads');
    xhr.withCredentials = true;
    if (csrfToken) xhr.setRequestHeader('X-CSRF-Token', csrfToken);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => reject(new ApiClientError(0, 'NETWORK_ERROR', 'Upload failed. Check your connection and try again.'));
    xhr.onabort = () => reject(new ApiClientError(0, 'ABORTED', 'Upload cancelled.'));
    xhr.onload = () => {
      let payload: any = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(payload);
      } else {
        if (xhr.status === 401) window.dispatchEvent(new CustomEvent('veyra:unauthorized'));
        reject(buildError(xhr.status, payload));
      }
    };
    xhr.send(form);
  });
}

export function uploadSingleFile(url: string, file: File, field = 'file'): Promise<any> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append(field, file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    if (csrfToken) xhr.setRequestHeader('X-CSRF-Token', csrfToken);
    xhr.onerror = () => reject(new ApiClientError(0, 'NETWORK_ERROR', 'Upload failed. Please try again.'));
    xhr.onload = () => {
      let payload: any = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(payload);
      else reject(buildError(xhr.status, payload));
    };
    xhr.send(form);
  });
}

export async function downloadWithProgress(
  url: string,
  fileName: string,
  onProgress?: (percent: number | null) => void,
): Promise<void> {
  const response = await fetch(url, { credentials: 'include' });
  if (!response.ok) {
    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      // ignore
    }
    throw buildError(response.status, payload);
  }
  const total = Number(response.headers.get('content-length') || 0);
  if (!response.body) {
    const blob = await response.blob();
    triggerBlobDownload(blob, fileName);
    return;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  onProgress?.(total ? 0 : null);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.length;
      if (total) onProgress?.(Math.min(100, Math.round((received / total) * 100)));
    }
  }
  const blob = new Blob(chunks as BlobPart[], { type: response.headers.get('content-type') || 'application/octet-stream' });
  triggerBlobDownload(blob, fileName);
  onProgress?.(100);
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
