/**
 * International E.164 phone normalization and privacy-preserving SHA-256 hashing.
 * Runs identically in modern browsers (Web Crypto API) and Node.js 22+.
 */

export interface PhoneNormalizationResult {
  valid: boolean;
  e164: string;
  error?: string;
}

const E164_REGEX = /^\+[1-9]\d{6,14}$/;
const REPEATED_DIGIT_REGEX = /^(\d)\1+$/;

/**
 * Normalizes a national or international phone string (plus an optional selected country dial code
 * such as "+44" or "+1-684") into strict international E.164 format (e.g. "+447700900077").
 *
 * Ensures formatting tricks (spaces, hyphens, parentheses, leading "0", "00" IDD prefix,
 * or repeating the country code inside the national field) produce the exact same E.164 string.
 */
export function normalizePhoneToE164(
  rawPhone: string,
  countryDialCode?: string
): PhoneNormalizationResult {
  const input = (rawPhone || '').trim();
  if (!input) {
    return { valid: false, e164: '', error: 'Please enter a valid phone number.' };
  }

  // Remove "(0)" trunk notation like "+44 (0) 7700 900077" before stripping non-digits
  const withoutParenZero = input.replace(/\(\s*0+\s*\)/g, '');
  const dialDigits = (countryDialCode || '').replace(/\D/g, '');

  let candidateDigits = '';

  if (withoutParenZero.startsWith('+')) {
    const rawDigits = withoutParenZero.slice(1).replace(/\D/g, '');
    if (dialDigits && rawDigits.startsWith(dialDigits)) {
      const rest = rawDigits.slice(dialDigits.length).replace(/^0+/, '');
      candidateDigits = `${dialDigits}${rest}`;
    } else {
      candidateDigits = rawDigits;
    }
  } else if (withoutParenZero.startsWith('00')) {
    const rawDigits = withoutParenZero.slice(2).replace(/\D/g, '');
    if (dialDigits && rawDigits.startsWith(dialDigits)) {
      const rest = rawDigits.slice(dialDigits.length).replace(/^0+/, '');
      candidateDigits = `${dialDigits}${rest}`;
    } else {
      candidateDigits = rawDigits;
    }
  } else {
    let nationalDigits = withoutParenZero.replace(/\D/g, '');
    if (dialDigits) {
      // If user pasted the country code into the local box (e.g. "447700900077" with +44 selected)
      if (
        nationalDigits.startsWith(dialDigits) &&
        nationalDigits.length - dialDigits.length >= 6 &&
        nationalDigits.length >= 10
      ) {
        nationalDigits = nationalDigits.slice(dialDigits.length);
      } else if (countryDialCode?.includes('-')) {
        // Handle hyphenated NANP dial codes (e.g. "+1-684") if user pasted "6845550192"
        const [rootPart, areaPart] = countryDialCode.split('-');
        const rootDigits = (rootPart || '').replace(/\D/g, '');
        const areaDigits = (areaPart || '').replace(/\D/g, '');
        if (
          rootDigits &&
          areaDigits &&
          nationalDigits.startsWith(areaDigits) &&
          nationalDigits.length >= areaDigits.length + 7
        ) {
          nationalDigits = nationalDigits.slice(areaDigits.length);
        }
      }
      const subscriber = nationalDigits.replace(/^0+/, '');
      candidateDigits = `${dialDigits}${subscriber}`;
    } else {
      candidateDigits = nationalDigits;
    }
  }

  const e164 = `+${candidateDigits}`;
  if (!E164_REGEX.test(e164)) {
    return {
      valid: false,
      e164: '',
      error: 'Please enter a valid international phone number (7–15 digits).',
    };
  }

  const subscriberPortion =
    dialDigits && candidateDigits.startsWith(dialDigits)
      ? candidateDigits.slice(dialDigits.length)
      : candidateDigits;

  if (subscriberPortion.length < 4 || REPEATED_DIGIT_REGEX.test(subscriberPortion)) {
    return {
      valid: false,
      e164: '',
      error: 'Please enter a valid phone number.',
    };
  }

  return { valid: true, e164 };
}

/**
 * Computes a deterministic SHA-256 hex digest for an E.164 phone number so
 * uniqueness checks never store or expose a public directory of plaintext phone numbers.
 */
export async function hashE164Phone(e164Phone: string): Promise<string> {
  const clean = e164Phone.trim();
  if (!E164_REGEX.test(clean)) {
    throw new Error('Cannot hash an invalid E.164 phone number.');
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Cryptographic hashing is unavailable in this environment.');
  }

  const bytes = new TextEncoder().encode(clean);
  const digest = await subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
