import { preload } from 'react-dom';
import AppShell from '@/valexapp/shell';

/**
 * Single route for the whole redesigned app - the desk-to-board camera
 * flight needs one continuous React tree, not a per-segment Next navigation.
 * AppShell resolves the real view client-side from the initial path below.
 */
export default function CatchAllPage({
  params,
  searchParams,
}: {
  params: { slug?: string[] };
  searchParams: Record<string, string | string[] | undefined>;
}) {
  // Tight (rcb.woff2) is used for nearly every piece of text in this app;
  // Big (sg.woff2) is the first thing painted, the desk's giant hero numbers.
  preload('/valex/a/rcb.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  preload('/valex/a/sg.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  // The desk's default theme paints its surface with this image - it's the
  // largest contentful element on first load, and otherwise isn't discovered
  // until the desk theme's CSS variable resolves.
  preload('/valex/c/cream.webp', { as: 'image' });

  const pathname = '/' + (params.slug?.join('/') ?? '');
  const search = new URLSearchParams(
    Object.entries(searchParams).flatMap(([k, v]) =>
      v == null ? [] : Array.isArray(v) ? v.map((x) => [k, x] as [string, string]) : [[k, v] as [string, string]]
    )
  ).toString();
  return <AppShell initialPath={search ? `${pathname}?${search}` : pathname} />;
}
