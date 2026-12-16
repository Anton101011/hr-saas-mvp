// Brazilian taxpayer numbers. Pure functions, no I/O.
// CNPJ: since July 2026 (IN RFB 2.229/2024) the first 12 positions may be letters or digits; the two check digits stay
// numeric and use the same modulo-11 weights, with each character valued as its ASCII code minus 48.

const CNPJ_PATTERN = /^[0-9A-Z]{12}\d{2}$/;
const CPF_PATTERN = /^\d{11}$/;

/** Removes the usual punctuation (".", "/", "-", spaces) and upper-cases letters. */
export function normalizeDocument(value: string): string {
  return value.replace(/[.\/\-\s]/g, '').toUpperCase();
}

function checkDigit(values: number[], weights: number[]): number {
  const sum = values.reduce((total, value, index) => total + value * weights[index], 0);
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

/** True for a well-formed CNPJ (numeric or alphanumeric) whose two check digits match. */
export function isValidCnpj(input: string): boolean {
  const value = normalizeDocument(input);
  if (!CNPJ_PATTERN.test(value) || /^(\d)\1{13}$/.test(value)) return false;
  const values = [...value].map(char => char.charCodeAt(0) - 48);
  const first = checkDigit(values.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit([...values.slice(0, 12), first], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return values[12] === first && values[13] === second;
}

/** True for an 11-digit CPF whose two check digits match. */
export function isValidCpf(input: string): boolean {
  const value = normalizeDocument(input);
  if (!CPF_PATTERN.test(value) || /^(\d)\1{10}$/.test(value)) return false;
  const digits = [...value].map(Number);
  const digit = (count: number): number => {
    const sum = digits.slice(0, count).reduce((total, value, index) => total + value * (count + 1 - index), 0);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return digits[9] === digit(9) && digits[10] === digit(10);
}

/** Employer identifier type as the MTE layouts code it: "1" CNPJ, "2" CPF; null when neither is valid. */
export function employerDocumentType(input: string): '1' | '2' | null {
  if (isValidCnpj(input)) return '1';
  if (isValidCpf(input)) return '2';
  return null;
}
