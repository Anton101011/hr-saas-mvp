import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { noStore, scormApi } from '../../../lib/scorm-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  let grant = '';
  try {
    const body = await request.json() as { grant?: unknown };
    if (typeof body.grant === 'string' && /^[A-Za-z0-9_-]{43}$/.test(body.grant)) grant = body.grant;
  } catch { /* malformed JSON receives the same generic response */ }
  if (!grant) return NextResponse.json({ error: '此学习链接无效或已过期。' }, { status: 401, headers: noStore });
  try {
    const response = await fetch(scormApi('launch-data'), { headers: { authorization: `Bearer ${grant}` }, cache: 'no-store' });
    if (!response.ok) return NextResponse.json({ error: '此学习链接无效或已过期。' }, { status: response.status === 401 ? 401 : 409, headers: noStore });
    const launchData = await response.json() as { launchPath: string; studentId: string; studentName: string; cmiData: Record<string, unknown> };
    if (!launchData.launchPath || !launchData.cmiData || typeof launchData.cmiData !== 'object') return NextResponse.json({ error: '课程包无法启动。' }, { status: 409, headers: noStore });
    const cookieStore = await cookies();
    cookieStore.set('scorm-grant', grant, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: 900 });
    return NextResponse.json(launchData, { headers: noStore });
  } catch {
    return NextResponse.json({ error: '学习服务暂时不可用。' }, { status: 503, headers: noStore });
  }
}
