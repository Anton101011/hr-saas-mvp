import { normalizeApiBase } from './api';
// Set at build time for this system's own server. Not an employee form field.
export const mobileApiBase = normalizeApiBase(process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:4000/api/v1');
