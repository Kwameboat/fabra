import Link from "next/link";
import { PageTitle, Table } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { catalogueOverview, LOCAL_ENOUGH, SEARCH_MEMORY_DAYS } from "@/lib/catalog/library";
import { toggleHidden } from "./actions";
import { productImageSrc } from "@/lib/catalog/image-url";

export const metadata = { title: "Catalogue" };

const yuan = (fen: number) => `¥${(fen / 100).toFixed(2)}`;

export default async function CataloguePage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const o = await catalogueOverview(q);
  return (
    <section className="space-y-4">
      <PageTitle>FaBraH catalogue</PageTitle>
      <p className="text-sm text-muted-foreground">
        Every product found through a paid Elim search, or opened from a pasted link, is saved here. Customer searches are answered from this catalogue
        when {LOCAL_ENOUGH} or more saved products match, or when the same words were searched in the last {SEARCH_MEMORY_DAYS} days. Only new searches
        cost an Elim request.
      </p>
      <ul className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <li className="rounded-md border p-3">
          <span className="block text-2xl font-bold">{o.products}</span> products saved
        </li>
        <li className="rounded-md border p-3">
          <span className="block text-2xl font-bold">{o.hidden}</span> hidden
        </li>
        <li className="rounded-md border p-3">
          <span className="block text-2xl font-bold">{o.last30}</span> paid searches, last 30 days
        </li>
        <li className="rounded-md border p-3">
          <span className="block text-2xl font-bold">{o.searches}</span> different searches ever
        </li>
      </ul>
      <form action="/admin/catalogue" method="get" className="flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">
          Search the catalogue
        </label>
        <Input id="q" name="q" defaultValue={q ?? ""} placeholder="Search saved products" />
        <Button type="submit">Search</Button>
      </form>
      <Table>
        <thead>
          <tr>
            <th>Product</th>
            <th>Price</th>
            <th>Seen</th>
            <th>Search results</th>
          </tr>
        </thead>
        <tbody>
          {o.rows.length === 0 ? (
            <tr>
              <td colSpan={4} className="text-muted-foreground">
                {q ? "No saved products match." : "Nothing saved yet. Products appear here after customers search."}
              </td>
            </tr>
          ) : null}
          {o.rows.map((r) => (
            <tr key={`${r.platform}:${r.product_id}`} className={r.hidden ? "opacity-50" : undefined}>
              <td>
                <div className="flex items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- marketplace CDN thumbnail */}
                  <img src={productImageSrc(r.image)} alt="" width={40} height={40} className="h-10 w-10 rounded object-cover" loading="lazy" />
                  <Link href={`/p/${r.platform}/${r.product_id}`} className="underline">
                    {r.title_en}
                  </Link>
                </div>
              </td>
              <td>{yuan(Number(r.price_fen))}</td>
              <td>{r.times_seen}×</td>
              <td>
                <form action={toggleHidden}>
                  <input type="hidden" name="platform" value={r.platform} />
                  <input type="hidden" name="productId" value={r.product_id} />
                  <input type="hidden" name="hidden" value={r.hidden ? "false" : "true"} />
                  <button type="submit" className="text-sm underline">
                    {r.hidden ? "Show" : "Hide"}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
