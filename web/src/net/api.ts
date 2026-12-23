const base: string = import.meta.env.VITE_API ?? '';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base + path, {
      method, credentials: 'include', signal: AbortSignal.timeout(12_000),
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Server belum bisa dihubungi. Periksa koneksi, lalu coba lagi.', 0);
  }
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (!res.ok) throw new ApiError(data?.error ?? 'Server sedang bermasalah, coba lagi.', res.status);
  return data as T;
}

export const socketUrl = (code: string) => (base || location.origin).replace(/^http/, 'ws') + '/ws/' + encodeURIComponent(code);
