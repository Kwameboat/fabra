import { z } from "zod";
import { parseProductUrl } from "../parse-url";
import { ProductNotFoundError, productSchema, productSummarySchema, type Platform, type Product, type ProductProvider, type ProductSummary } from "../types";
import { arr, httpsUrl, int, obj, str, UnsupportedPlatformError, yuanToFen } from "./shared";

export interface OtapiConfig {
  baseUrl: string;
  instanceKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** OTAPI item ids: Taobao/Tmall are the plain id, 1688 is prefixed "abb-". */
export function otapiItemId(platform: Platform, productId: string): string {
  if (platform === "taobao" || platform === "tmall") return productId;
  if (platform === "1688") return `abb-${productId}`;
  throw new UnsupportedPlatformError("OTAPI", platform);
}
function fromOtapiId(id: string): { platform: Platform; productId: string } {
  return id.startsWith("abb-") ? { platform: "1688", productId: id.slice(4) } : { platform: "taobao", productId: id };
}

const OK = new Set(["Ok", "OK", "ok"]);
const sourceUrl = (p: Platform, id: string) => (p === "1688" ? `https://detail.1688.com/offer/${id}.html` : p === "tmall" ? `https://detail.tmall.com/item.htm?id=${id}` : `https://item.taobao.com/item.htm?id=${id}`);
const escapeXml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/**
 * OT Commerce OTAPI (otcommerce.com, docs.otapi.net), JSON flavour. Methods used: GetItemFullInfo
 * (detail with configured SKUs) and BatchSearchItemsFrame (keyword and image search).
 * Prices are taken in the original currency (CNY); anything unexpected fails validation.
 */
export class OtapiProvider implements ProductProvider {
  readonly name = "otapi";
  constructor(private readonly cfg: OtapiConfig) {}

  parseUrl(url: string) {
    return parseProductUrl(url);
  }

  private async call(method: string, params: Record<string, string>): Promise<Record<string, unknown>> {
    const url = new URL(method, this.cfg.baseUrl.endsWith("/") ? this.cfg.baseUrl : `${this.cfg.baseUrl}/`);
    const body = new URLSearchParams({ instanceKey: this.cfg.instanceKey, language: "en", ...params });
    const res = await (this.cfg.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 20_000),
    });
    if (!res.ok) throw new Error(`OTAPI ${method} failed (${res.status})`);
    return obj(await res.json());
  }

  async getProduct(platform: Platform, productId: string): Promise<Product> {
    if (platform === "pinduoduo" || platform === "aliexpress") throw new ProductNotFoundError(platform, productId);
    const json = await this.call("GetItemFullInfo", { itemId: otapiItemId(platform, productId) });
    const code = str(json.ErrorCode) ?? "Ok";
    if (code === "NotFound" || code === "ItemIsNotComplete" || /notfound/i.test(code)) throw new ProductNotFoundError(platform, productId);
    if (!OK.has(code)) throw new Error(`OTAPI GetItemFullInfo error: ${code} ${str(json.ErrorDescription) ?? ""}`.trim());
    const item = obj(json.OtapiItemFullInfo ?? json.Result);
    if (!str(item.Id)) throw new ProductNotFoundError(platform, productId);
    return productSchema.parse({ ...mapOtapiItem(item, platform, productId), raw: json });
  }

  private async search(params: string): Promise<ProductSummary[]> {
    const json = await this.call("BatchSearchItemsFrame", { xmlSearchParameters: `<SearchItemsParameters>${params}</SearchItemsParameters>`, framePosition: "0", frameSize: "20", blockList: "" });
    const code = str(json.ErrorCode) ?? "Ok";
    if (!OK.has(code)) throw new Error(`OTAPI search error: ${code}`);
    const items = arr(obj(obj(obj(json.Result).Items).Items).Content);
    return z.array(productSummarySchema).parse(items.map((i) => mapOtapiSummary(obj(i))).filter((s) => s !== null));
  }

  searchByText(query: string, opts?: { platform?: Platform }) {
    const provider = (opts?.platform ?? "1688") === "1688" ? "Alibaba1688" : "Taobao";
    return this.search(`<ItemTitle>${escapeXml(query)}</ItemTitle><Provider>${provider}</Provider>`);
  }

  /** Image search is a paid OTAPI add-on and needs a public image URL. */
  searchByImage(image: { url?: string; base64?: string }) {
    if (!image.url) throw new Error("OTAPI image search needs an image URL");
    return this.search(`<ImageUrl>${escapeXml(image.url)}</ImageUrl><Provider>Alibaba1688</Provider>`);
  }
}

const priceOf = (p: unknown): number | null => {
  const o = obj(p);
  return yuanToFen(o.OriginalPrice ?? o.MarginPrice ?? o.ConvertedPriceWithoutSign);
};

export function mapOtapiItem(item: Record<string, unknown>, platform: Platform, productId: string): Omit<Product, "raw"> {
  const attrs = arr(item.Attributes).map(obj);
  const attrKey = (pid: unknown, vid: unknown) => attrs.find((a) => str(a.Pid) === str(pid) && str(a.Vid) === str(vid));
  const basePrice = priceOf(item.Price);
  const variants = arr(item.ConfiguredItems)
    .map(obj)
    .map((c) => {
      const skuId = str(c.Id);
      const priceFen = priceOf(c.Price) ?? basePrice;
      if (!skuId || priceFen === null) return null;
      const attributes: Record<string, string> = {};
      const original: Record<string, string> = {};
      let image: string | null = null;
      for (const conf of arr(c.Configurators).map(obj)) {
        const a = attrKey(conf.Pid, conf.Vid);
        if (!a) continue;
        const name = str(a.PropertyName) ?? str(a.OriginalPropertyName);
        const value = str(a.Value) ?? str(a.OriginalValue);
        if (name && value) attributes[name] = value;
        const oName = str(a.OriginalPropertyName);
        const oValue = str(a.OriginalValue);
        if (oName && oValue) original[oName] = oValue;
        image ??= httpsUrl(a.ImageUrl ?? a.MiniImageUrl);
      }
      return { skuId, attributes, ...(Object.keys(original).length ? { attributesOriginal: original } : {}), priceFen, stock: int(c.Quantity), ...(image ? { image } : {}) };
    })
    .filter((v) => v !== null);
  if (!variants.length && basePrice !== null) variants.push({ skuId: productId, attributes: {}, priceFen: basePrice, stock: int(item.MasterQuantity) });
  const pictures = arr(item.Pictures).map((p) => httpsUrl(obj(obj(p).Large).Url ?? obj(p).Url)).filter((u): u is string => !!u);
  const main = httpsUrl(item.MainPictureUrl);
  const images = pictures.length ? pictures : main ? [main] : [];
  const tiers = arr(obj(item.QuantityRanges).Content ?? item.QuantityRanges)
    .map(obj)
    .map((r) => ({ minQty: int(r.MinQuantity) ?? 0, priceFen: priceOf(r.Price) ?? -1 }))
    .filter((t) => t.minQty > 0 && t.priceFen >= 0);
  const weight = Number(obj(item.PhysicalParameters).Weight);
  const score = Number(item.VendorScore);
  return {
    sourceUrl: str(item.TaobaoItemUrl) ?? str(item.ExternalItemUrl) ?? sourceUrl(platform, productId),
    platform,
    productId,
    title: str(item.OriginalTitle) ?? str(item.Title) ?? "",
    titleEn: str(item.Title) ?? str(item.OriginalTitle) ?? "",
    images,
    variants,
    priceTiers: tiers,
    moq: Math.max(1, int(item.FirstLotQuantity) ?? 1),
    sellerName: str(item.VendorDisplayName) ?? str(item.VendorName) ?? "Seller",
    sellerId: str(item.VendorId) ?? undefined,
    // OTAPI vendor scores run 0–20 (Taobao credit levels); show them on a 0–5 scale.
    sellerRating: Number.isFinite(score) && score > 0 ? Math.min(5, Math.round((score / 4) * 10) / 10) : null,
    weightKg: Number.isFinite(weight) && weight > 0 ? weight : null,
    category: "default",
  };
}

export function mapOtapiSummary(i: Record<string, unknown>): ProductSummary | null {
  const id = str(i.Id);
  const image = httpsUrl(i.MainPictureUrl ?? obj(arr(i.Pictures)[0]).Url);
  const priceFen = priceOf(i.Price);
  if (!id || !image || priceFen === null) return null;
  const { platform, productId } = fromOtapiId(id);
  const score = Number(i.VendorScore);
  return { platform, productId, titleEn: str(i.Title) ?? "", image, priceFen, moq: Math.max(1, int(i.FirstLotQuantity) ?? 1), sellerRating: Number.isFinite(score) && score > 0 ? Math.min(5, Math.round((score / 4) * 10) / 10) : null };
}
