/** Written colour/size choice for listings without an options list: cart lines and quotes keep it for staff. */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
const U = "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c";

describe.skipIf(!url)("customer's written choice", async () => {
  const sql = postgres(url ?? "", { max: 1 });
  const { addToCart, listCart } = await import("@/lib/cart/service");
  const { createQuote } = await import("@/lib/quotes/service");

  async function cleanup() {
    await sql`delete from public.quotes where user_id = ${U}`;
    await sql`delete from public.cart_items where user_id = ${U}`;
    await sql`delete from auth.users where id = ${U}`;
  }
  beforeAll(async () => {
    await cleanup();
    await sql`insert into auth.users (id, phone) values (${U}, '233241229901')`;
  });
  afterAll(async () => {
    await cleanup();
    await sql.end();
  });

  it("keeps different written choices as separate cart lines, and adds to a line with the same choice", async () => {
    const line = { platform: "1688" as const, productId: "624596478123", skuId: "T01", quantity: 5 };
    await addToCart(U, { ...line, note: "Black, size 42" });
    await addToCart(U, { ...line, note: "Black, size 42" });
    await addToCart(U, { ...line, note: "White" });
    const cart = await listCart(U);
    expect(cart.map((c) => [c.quantity, c.snapshot.note])).toEqual([
      [10, "Black, size 42"],
      [5, "White"],
    ]);
    expect(cart[0]!.snapshot.variantLabel).toContain("Your choice: Black, size 42");
  });

  it("puts the choice on the quoted option so staff see it on the order", async () => {
    const { quoteId } = await createQuote({ userId: U, method: "air", lines: [{ platform: "1688", productId: "624596478123", skuId: "T01", quantity: 10, note: "Black, size 42" }] });
    const [item] = await sql`select product_snapshot from public.quote_items where quote_id = ${quoteId}`;
    expect((item!.product_snapshot as { selectedVariant: { attributes: Record<string, string> } }).selectedVariant.attributes["Your choice"]).toBe("Black, size 42");
  });
});
