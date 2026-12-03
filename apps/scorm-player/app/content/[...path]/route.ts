import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { noStore, scormApi } from '../../../lib/scorm-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const grant = (await cookies()).get('scorm-grant')?.value;
  const { path } = await context.params;
  if (!grant || !Array.isArray(path) || !path.length || path.some(part => !part || part === '.' || part === '..' || part.includes('\\'))) return new NextResponse('Not found', { status: 404, headers: noStore });
  try {
    const packagePath = path.join('/');
    const url = scormApi('file');
    url.searchParams.set('path', packagePath);
    const response = await fetch(url, { headers: { authorization: `Bearer ${grant}`, ...(request.headers.get('range') ? { range: request.headers.get('range')! } : {}) }, cache: 'no-store', redirect: 'error' });
    if (response.status === 416) return new NextResponse(null, { status: 416, headers: { ...noStore, ...(response.headers.get('accept-ranges') ? { 'accept-ranges': response.headers.get('accept-ranges')! } : {}), ...(response.headers.get('content-range') ? { 'content-range': response.headers.get('content-range')! } : {}) } });
    if (!response.ok || !response.body) return new NextResponse('Not found', { status: response.status, headers: noStore });
    return new NextResponse(response.body, { status: response.status, headers: { ...noStore, 'content-type': response.headers.get('content-type') ?? 'application/octet-stream', 'content-disposition': 'inline', ...(response.headers.get('accept-ranges') ? { 'accept-ranges': response.headers.get('accept-ranges')! } : {}), ...(response.headers.get('content-range') ? { 'content-range': response.headers.get('content-range')! } : {}), ...(response.headers.get('content-length') ? { 'content-length': response.headers.get('content-length')! } : {}) } });
  } catch {
    return new NextResponse('Package unavailable', { status: 503, headers: noStore });
  }
}
