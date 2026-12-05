import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import {
  publishArticleToInstagram,
  publishNextPendingNewsToInstagram,
  refreshInstagramTokenIfNeeded,
} from '@/lib/services/instagram-publisher';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    const url = new URL(request.url);

    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      const key = url.searchParams.get('key');
      if (key !== cronSecret) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
    }

    const action = url.searchParams.get('action');
    const articleId = url.searchParams.get('articleId');

    if (action === 'refresh-token') {
      const refreshResult = await refreshInstagramTokenIfNeeded(true);
      return NextResponse.json({
        status: refreshResult.refreshed ? 'ok' : 'skipped',
        timestamp: new Date().toISOString(),
        ...refreshResult,
      });
    }

    const result = articleId
      ? await publishArticleToInstagram(articleId, {
          force: url.searchParams.get('force') === '1',
        })
      : await publishNextPendingNewsToInstagram();

    revalidatePath('/superadmin');

    return NextResponse.json({
      status: result.success ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
      ...result,
    });
  } catch (error) {
    console.error('Error running publish-instagram cron:', error);
    return NextResponse.json(
      { status: 'error', error: (error as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
