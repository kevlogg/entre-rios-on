import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { renderInstagramNewsCard } from '@/lib/services/instagram-card';
import { resolveEffectiveCategory } from '@/lib/utils/news-categories';
import { isReutersArticle } from '@/lib/utils/news-mix';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ error: 'Falta el ID de la noticia' }, { status: 400 });
    }

    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('community_events')
      .select('id, title, category, date, formatted_date, location, city_id, city_name, image_url, excerpt, full_story, author_name, author_avatar_url, read_time_minutes, is_featured')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({ error: 'Noticia no encontrada' }, { status: 404 });
    }

    const resolvedCategory = resolveEffectiveCategory(data.category, data.full_story);

    const isReuters = isReutersArticle({
      id: data.id,
      title: data.title,
      category: resolvedCategory,
      date: data.date,
      formattedDate: data.formatted_date || data.date,
      location: data.location || data.city_name,
      cityId: data.city_id,
      cityName: data.city_name,
      imageUrl: data.image_url,
      readTimeMinutes: data.read_time_minutes || 4,
      excerpt: data.excerpt,
      fullStory: data.full_story,
      isFeatured: data.is_featured ?? false,
      author: {
        name: data.author_name || '',
        avatarUrl: data.author_avatar_url || '',
      },
    });

    const jpegBuffer = await renderInstagramNewsCard({
      title: data.title,
      excerpt: data.excerpt,
      category: resolvedCategory,
      cityName: data.city_name,
      formattedDate: data.formatted_date,
      date: data.date,
      imageUrl: data.image_url,
      isReuters,
    });

    return new Response(new Uint8Array(jpegBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch (err) {
    console.error('[IG Card Route] Error generando placa:', err);
    return NextResponse.json(
      { error: (err as Error).message || 'Error generando placa de Instagram' },
      { status: 500 }
    );
  }
}
