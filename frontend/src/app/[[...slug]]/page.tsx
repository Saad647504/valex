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
  const pathname = '/' + (params.slug?.join('/') ?? '');
  const search = new URLSearchParams(
    Object.entries(searchParams).flatMap(([k, v]) =>
      v == null ? [] : Array.isArray(v) ? v.map((x) => [k, x] as [string, string]) : [[k, v] as [string, string]]
    )
  ).toString();
  return <AppShell initialPath={search ? `${pathname}?${search}` : pathname} />;
}
