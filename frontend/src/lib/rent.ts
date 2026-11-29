// Formatting and the "is this rent as expected?" verdict shared by the hero and listing cards.

/** Fallback if /model-info hasn't loaded: the model's median absolute % error at training time. */
export const DEFAULT_TYPICAL_ERROR = 0.124;

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** ₹18,300 -> "₹18.3k" for tight labels */
export const rupeesShort = (n: number) =>
  n >= 100000 ? `₹${(n / 100000).toFixed(1).replace(/\.0$/, '')}L` : `₹${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;

/** Round to a figure people actually quote for rent (nearest ₹100). */
export const roundRent = (n: number) => Math.round(n / 100) * 100;

export type VerdictKind = 'below' | 'typical' | 'above' | 'unusual';

export interface Verdict {
  kind: VerdictKind;
  /** Asking rent minus estimate, rounded to ₹100. */
  diff: number;
  low: number;
  high: number;
  /** Short stamp text, e.g. "₹2,700 under" */
  stamp: string;
  /** Plain-language answer to "is the rent fair?" */
  answer: string;
}

/**
 * Compare an asking rent with the model's estimate for that flat. The expected range
 * is the estimate ± the model's median error, so a rent is only called under or over
 * when the gap is bigger than the model's usual miss.
 */
export function verdict(
  price: number,
  estimate: number,
  typicalError = DEFAULT_TYPICAL_ERROR,
  unusual = false,
): Verdict {
  const low = roundRent(estimate * (1 - typicalError));
  const high = roundRent(estimate * (1 + typicalError));
  const diff = roundRent(price - estimate);
  if (unusual)
    return {
      kind: 'unusual',
      diff,
      low,
      high,
      stamp: 'Check the ad',
      answer: `This rent is far from what similar flats ask (estimate ${rupees(roundRent(estimate))}), so the ad may contain a mistake.`,
    };
  if (price < low)
    return { kind: 'below', diff, low, high, stamp: `${rupees(-diff)} under`, answer: `Cheaper than expected for a flat like this (estimate ${rupees(roundRent(estimate))}).` };
  if (price > high)
    return { kind: 'above', diff, low, high, stamp: `${rupees(diff)} over`, answer: `Pricier than expected for a flat like this (estimate ${rupees(roundRent(estimate))}).` };
  return { kind: 'typical', diff, low, high, stamp: 'As expected', answer: 'About right for this flat.' };
}

/** "2 BHK Flat for rent in Sector 137" -> "2 BHK flat" */
export const shortTitle = (title: string) =>
  (title.replace(/\s+for rent in\s+.*$/i, '').trim() || title).replace(/\b(Flat|House|Floor|Villa|Apartment)\b/g, (w) => w.toLowerCase());

/** "1425 sq.ft" -> "1,425 sq ft" */
export const formatArea = (area: string) => {
  const n = Number(area.replace(/[^\d.]/g, ''));
  return n ? `${n.toLocaleString('en-IN')} sq ft` : area;
};

/** "Semi furnished" / "Un-furnished" -> "Semi-furnished" / "Unfurnished" */
export const formatFurnishing = (s: string) => {
  const v = s.trim().toLowerCase();
  if (v === 'semi furnished') return 'Semi-furnished';
  if (v === 'fully furnished') return 'Fully furnished';
  if (v === 'un-furnished') return 'Unfurnished';
  return s;
};

/** Numeric-aware sort so "Sector 2" comes before "Sector 100". */
export const naturalSort = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
