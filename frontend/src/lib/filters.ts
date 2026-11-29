import type { Sort } from '../api';

export interface Filters {
  city: string;
  q: string;
  locality: string;
  bhk: string;
  furnishing: string;
  /** Size range "min-max" in sq ft, set from the rent check; empty for any size. */
  area: string;
  budget: string;
  sort: Sort;
  page: number;
}

export const DEFAULT_SORT: Sort = '';

export const SORTS: { value: Sort; text: string }[] = [
  { value: '', text: 'Default order' },
  { value: 'value', text: 'Best value first' },
  { value: 'price_asc', text: 'Rent: low to high' },
  { value: 'price_desc', text: 'Rent: high to low' },
];

export function filtersFromUrl(): Filters {
  const q = new URLSearchParams(window.location.search);
  const sort = q.get('sort') as Sort | null;
  return {
    city: q.get('city') || '',
    q: q.get('q') || '',
    locality: q.get('locality') || '',
    bhk: q.get('bhk') || '',
    furnishing: q.get('furnishing') || '',
    area: /^\d+-\d+$/.test(q.get('area') || '') ? q.get('area')! : '',
    budget: q.get('budget') || '',
    sort: sort && SORTS.some((s) => s.value === sort) ? sort : DEFAULT_SORT,
    page: 1,
  };
}

export function writeUrl(f: Filters) {
  const q = new URLSearchParams();
  (['city', 'q', 'locality', 'bhk', 'furnishing', 'area', 'budget'] as const).forEach((k) => f[k] && q.set(k, f[k]));
  if (f.sort !== DEFAULT_SORT) q.set('sort', f.sort);
  const qs = q.toString();
  window.history.replaceState(null, '', `${qs ? `?${qs}` : window.location.pathname}${window.location.hash}`);
}

/** "800-1200" -> ["800", "1200"]; empty -> ["", ""] */
export const splitArea = (area: string): [string, string] => {
  const [min = '', max = ''] = area.split('-');
  return [min, max];
};

export const EMPTY_FILTERS: Omit<Filters, 'sort'> = {
  city: '', q: '', locality: '', bhk: '', furnishing: '', area: '', budget: '', page: 1,
};
