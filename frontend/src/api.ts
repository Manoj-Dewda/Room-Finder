// Typed client for the Room Finder Flask API.

export const API_URL = (
  import.meta.env.VITE_API_URL || 'https://room-finder-api.onrender.com'
).replace(/\/$/, '');

export type City = 'Lucknow' | 'Noida';
export const CITIES: City[] = ['Lucknow', 'Noida'];
export const FURNISHING = ['un-furnished', 'semi furnished', 'fully furnished'] as const;
export type Furnishing = (typeof FURNISHING)[number];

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
  cv_model: { mae: number; median_ae: number; r2: number };
  cv_baseline: { mae: number; median_ae: number; r2: number };
  baseline: string;
  locations: Record<string, number>;
}

export class ApiError extends Error {
  status: number;
  suggestions: string[];
  constructor(message: string, status: number, suggestions: string[] = []) {
    super(message);
    this.status = status;
    this.suggestions = suggestions;
  }
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 20000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${API_URL}${path}`, { ...init, signal: controller.signal });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const message =
        resp.status === 429
          ? 'Too many requests. Please wait a minute and try again.'
          : body.error || `Request failed (${resp.status})`;
      throw new ApiError(message, resp.status, body.suggestions || []);
    }
    return body as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error).name === 'AbortError') throw new ApiError('The server took too long to respond.', 0);
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  health: (timeoutMs?: number) => request<{ status: string; listings: number }>('/health', undefined, timeoutMs),

  search: (params: { city?: string; location?: string; budget?: string; page: number; limit: number }) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    return request<SearchResponse>(`/search?${qs}`);
  },

  details: (id: string) => request<ListingDetails>(`/property-details?id=${encodeURIComponent(id)}`),

  locations: () => request<Record<City, string[]>>('/locations'),

  modelInfo: () => request<ModelInfo>('/model-info'),

  predict: (input: { city: string; location: string; bhk: number; area: number; furnishing: Furnishing }) =>
    request<Prediction>('/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }),
};

export const formatRupees = (n: number) =>
  `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Parse the JSON-encoded columns of a details record without throwing. */
export function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
