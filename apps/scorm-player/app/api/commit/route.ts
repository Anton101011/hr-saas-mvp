import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { noStore, scormApi } from '../../../lib/scorm-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function forward(request: Request, endpoint: 'commit' | 'finish') {
  const grant = (await cookies()).get('scorm-grant')?.value;
  if (!grant) return NextResponse.json({ error: '此学习链接无效或已过期。' }, { status: 401, headers: noStore });
  try {
    const body = await request.text();
    if (body.length > 160_000) return NextResponse.json({ error: '学习状态超出允许大小。' }, { status: 413, headers: noStore });
    const response = await fetch(scormApi(endpoint), { method: endpoint === 'commit' ? 'PUT' : 'POST', headers: { authorization: `Bearer ${grant}`, 'content-type': 'application/json' }, body, cache: 'no-store' });
    const text = await response.text();
    const cookieStore = await cookies();
    if (endpoint === 'finish' && response.ok) cookieStore.delete('scorm-grant');
    else if (endpoint === 'commit' && response.ok) cookieStore.set('scorm-grant', grant, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: 900 });
    return new NextResponse(text, { status: response.status, headers: { ...noStore, 'content-type': response.headers.get('content-type') ?? 'application/json' } });
  } catch {
    return NextResponse.json({ error: '学习服务暂时不可用。' }, { status: 503, headers: noStore });
  }
}

export const PUT = (request: Request) => forward(request, 'commit');
export const POST = (request: Request) => forward(request, 'finish');
