// Shared API client: bearer token, error normalization, 401 -> login redirect. Same-origin (/api proxied by Vite).
const BASE = '/api/v1';
const TOKEN_KEY = 'hrms_token';

export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (t) => sessionStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => sessionStorage.removeItem(TOKEN_KEY);

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

function buildUrl(path, query) {
  const url = BASE + path;
  if (!query) return url;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') sp.append(k, String(v));
  const s = sp.toString();
  return s ? `${url}?${s}` : url;
}

async function toError(res) {
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON */ }
  const e = body?.error;
  return new ApiError(res.status, e?.code || 'HTTP_ERROR', e?.message || `Request failed (${res.status})`, e?.details);
}

async function send(method, path, { body, query, formData, signal, raw } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (formData) payload = formData;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    res = await fetch(buildUrl(path, query), { method, headers, body: payload, signal });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Is the API running?');
  }
  if (!res.ok) {
    const err = await toError(res);
    // Expired/invalid session: clear token and bounce to /login. (Wrong-password 401s on login/change-password do not.)
    if (res.status === 401 && err.code === 'UNAUTHENTICATED') { clearToken(); onUnauthorized(); }
    throw err;
  }
  if (raw) return res;
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  get: (path, opts) => send('GET', path, opts),
  post: (path, body, opts) => send('POST', path, { ...opts, body }),
  put: (path, body, opts) => send('PUT', path, { ...opts, body }),
  patch: (path, body, opts) => send('PATCH', path, { ...opts, body }),
  delete: (path, opts) => send('DELETE', path, opts),
  /** multipart upload: api.upload('/employees/1/photo', { photo: file }) */
  upload: (path, fields, opts) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return send('POST', path, { ...opts, formData: fd });
  },
  /** Authenticated binary fetch -> Blob (e.g. photos). Path may be a full /api/v1/... url. */
  blob: async (path, opts) => {
    const p = path.startsWith(BASE) ? path.slice(BASE.length) : path;
    return (await send('GET', p, { ...opts, raw: true })).blob();
  },
};
