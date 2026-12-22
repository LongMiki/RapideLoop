import type { DemoRole } from './roles';

export interface ApiErrorPayload {
  code?: string;
  message?: string;
  details?: Record<string, unknown> | null;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown> | null;

  constructor(message: string, status: number, code = 'HTTP_ERROR', details: Record<string, unknown> | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseError(response: Response, fallback: string): Promise<ApiError> {
  let payload: { error?: ApiErrorPayload } | ApiErrorPayload | null = null;
  try {
    payload = await response.clone().json() as { error?: ApiErrorPayload } | ApiErrorPayload;
  } catch {
    payload = null;
  }
  const error: ApiErrorPayload | null = payload && typeof payload === 'object' && 'error' in payload
    ? (payload as { error?: ApiErrorPayload }).error ?? null
    : payload as ApiErrorPayload | null;
  return new ApiError(
    error?.message ?? `${fallback} 返回 ${response.status}`,
    response.status,
    error?.code ?? `HTTP_${response.status}`,
    error?.details ?? null
  );
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new ApiError('无法连接本地地图服务。请确认 Node 服务已启动。', 0, 'SERVICE_UNAVAILABLE');
  }
  if (!response.ok) {
    throw await parseError(response, url);
  }
  return response.json() as Promise<T>;
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  role?: DemoRole;
  body?: unknown;
}

/** Fetch JSON with the demo role header and a structured API error. */
export async function apiFetch<T>(url: string, options: ApiFetchOptions = {}): Promise<T> {
  const { role, body, headers, ...rest } = options;
  const requestHeaders = new Headers(headers);
  if (role) requestHeaders.set('X-Demo-Role', role);
  let requestBody: BodyInit | undefined;
  if (body !== undefined) {
    if (typeof body === 'string' || body instanceof FormData || body instanceof Blob) {
      requestBody = body;
    } else {
      requestHeaders.set('Content-Type', 'application/json');
      requestBody = JSON.stringify(body);
    }
  }
  return fetchJson<T>(url, {
    ...rest,
    method: options.method ?? (body !== undefined ? 'POST' : 'GET'),
    headers: requestHeaders,
    body: requestBody
  });
}
