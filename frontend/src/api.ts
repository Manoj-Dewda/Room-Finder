// Typed client for the Room Finder Flask API.

export const API_URL = (
  import.meta.env.VITE_API_URL || 'https://room-finder-api.onrender.com'
).replace(/\/$/, '');

export type City = 'Lucknow' | 'Noida';
export const CITIES: City[] = ['Lucknow', 'Noida'];
export const FURNISHING = ['un-furnished', 'semi furnished', 'fully furnished'] as const;
export type Furnishing = (typeof FURNISHING)[number];
export type Sort = '' | 'price_asc' | 'price_desc' | 'value';

export interface Listing {
  id: string;
  title: string;
  subtitle: string;
  price: number;
  area: string;
  property_details: string;
  first_image_url: string;
  city: string;
  location: string;
  bhk: number | null;
  /** Out-of-fold model estimate: what a model that never saw this listing predicts. */
  estimate: number | null;
  /** Asking rent is so far from the estimate that the ad is probably wrong. */
  unusual: boolean;
}

export interface SearchParams {
  city?: string;
  location?: string;
  locality?: string;
  bhk?: string;
  furnishing?: string;
  min_area?: string;
  max_area?: string;
  budget?: string;
  sort?: Sort;
  page: number;
  limit: number;
}

export interface SearchResponse {
  results: Listing[];
  pagination: { total_results: number; total_pages: number; current_page: number; page_size: number };
}

export interface ListingDetails {
  id: string;
  url: string | null;
  first_image_url: string | null;
  highlights: string | null; // JSON-encoded string[]
  location: string | null;
  table_data: string | null; // JSON-encoded Record<string, string>
}

export interface Prediction {
  success: true;
  prediction: string;
  details: { city: string; location: string; bhk: number; area: number; furnishing: string };
  low_confidence: boolean;
  note?: string;
}

export interface ModelInfo {
  algorithm: string;
  training_rows: number;
  cv_model: { mae: number; median_ae: number; median_ape?: number; r2: number };
  cv_baseline: { mae: number; median_ae: number; median_ape?: number; r2: number };
  baseline: string;
  typical_error_pct: number | null;
  locations: Record<string, number>;
}

export class ApiError extends Error {
  status: number;
  suggestions: string[];
  /** The request never reached the server (offline, DNS, refused), as opposed to a slow answer. */
  unreachable: boolean;
  constructor(message: string, status: number, suggestions: string[] = [], unreachable = false) {
    super(message);
    this.status = status;
    this.suggestions = suggestions;
    this.unreachable = unreachable;
  }
}

/** Thrown when the caller cancelled the request (a newer one replaced it); callers ignore it. */
export class CancelledError extends Error {}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 20000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const outer = init?.signal;
  const cancel = () => controller.abort();
  outer?.addEventListener('abort', cancel);
  try {
    const resp = await fetch(`${API_URL}${path}`, { ...init, signal: controller.signal });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const message =
        resp.status === 429
          ? 'Too many requests in a short time. Wait a minute, then try again.'
          : body.error || `The server returned an error (${resp.status}).`;
      throw new ApiError(message, resp.status, body.suggestions || []);
    }
    return body as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (outer?.aborted) throw new CancelledError('cancelled');
    if ((err as Error).name === 'AbortError') throw new ApiError('The server took too long to answer.', 0);
    throw new ApiError("Couldn't reach the server. Check your connection and try again.", 0, [], true);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', cancel);
  }
}

export const api = {
  health: (timeoutMs?: number) => request<{ status: string; listings: number }>('/health', undefined, timeoutMs),

  search: (params: SearchParams, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    return request<SearchResponse>(`/search?${qs}`, { signal });
  },

  details: (id: string, signal?: AbortSignal) =>
    request<ListingDetails>(`/property-details?id=${encodeURIComponent(id)}`, { signal }),

  locations: () => request<Record<City, string[]>>('/locations'),

  comparables: (params: {
    city: string;
    locality: string;
    bhk: string;
    furnishing: string;
    min_area: string;
    max_area: string;
  }, signal?: AbortSignal) =>
    request<{ count: number; items: { price: number; estimate: number | null; unusual: boolean }[] }>(
      `/comparables?${new URLSearchParams(params)}`,
      { signal },
    ),

  modelInfo: () => request<ModelInfo>('/model-info'),

  predict: (
    input: { city: string; location: string; bhk: number; area: number; furnishing: Furnishing },
    signal?: AbortSignal,
  ) =>
    request<Prediction>('/predict', {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }),
};

/** Parse the JSON-encoded columns of a details record without throwing. */
export function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
