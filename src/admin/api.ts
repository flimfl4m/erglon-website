// The admin's only door to the server: /api/admin/*.php, same-origin cookie, CSRF header on every POST.

export class ApiError extends Error {
  status: number;
  code: string;
  errors: Record<string, string>;
  data: Record<string, unknown>;
  constructor(status: number, code: string, errors: Record<string, string> = {}, data: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.data = data;
  }
}

let csrf = '';
export function setCsrf(token: string | null | undefined): void {
  csrf = token ?? '';
}

type Query = Record<string, string | number | boolean | null | undefined>;

export function adminUrl(endpoint: string, query: Query = {}): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '' && v !== false) qs.set(k, String(v));
  const s = qs.toString();
  return `/api/admin/${endpoint}.php${s ? `?${s}` : ''}`;
}

async function parse(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function toError(status: number, data: Record<string, unknown>): ApiError {
  const errors = (data.errors && typeof data.errors === 'object' ? data.errors : {}) as Record<string, string>;
  const code = typeof data.error === 'string' ? data.error : Object.keys(errors).length ? 'invalid' : status >= 500 ? 'server_error' : 'error';
  if (status === 401) window.dispatchEvent(new CustomEvent('admin:unauthorized'));
  return new ApiError(status, code, errors, data);
}

export async function get<T = Record<string, unknown>>(endpoint: string, query: Query = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(adminUrl(endpoint, query), { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = await parse(res);
  if (!res.ok || data.ok === false) throw toError(res.status, data);
  return data as T;
}

export async function post<T = Record<string, unknown>>(endpoint: string, body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(adminUrl(endpoint), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = await parse(res);
  if (!res.ok || data.ok === false) throw toError(res.status, data);
  return data as T;
}

/** multipart POST with upload progress (0..1). */
export function upload<T = Record<string, unknown>>(endpoint: string, form: FormData, onProgress?: (p: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', adminUrl(endpoint));
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-CSRF-Token', csrf);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.responseType = 'text';
    if (onProgress) xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.ok !== false) resolve(data as T);
      else reject(toError(xhr.status, data));
    };
    xhr.send(form);
  });
}
