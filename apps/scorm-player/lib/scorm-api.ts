const originValue = process.env.SCORM_API_ORIGIN || process.env.INTERNAL_API_ORIGIN || 'http://127.0.0.1:4000';
const origin = new URL(originValue);
if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('SCORM_API_ORIGIN must be a plain HTTP(S) origin');

export const scormApi = (path: string) => new URL(`/api/v1/learning/scorm/runtime/${path}`, origin);
export const noStore = { 'Cache-Control': 'no-store, private', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
