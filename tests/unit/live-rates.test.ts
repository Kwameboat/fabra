import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { DhlExpressRates } from "@/lib/shipping/live/dhl";
import { coordinatesFor, SeaRatesRates } from "@/lib/shipping/live/searates";
import { majorToMinor, type LiveQuoteRequest } from "@/lib/shipping/live/types";
import { server } from "../msw/server";

const req: LiveQuoteRequest = {
  origin: { country: "CN", city: "Guangzhou" },
  destination: { country: "GH" },
  packages: [{ lengthCm: 50, widthCm: 40, heightCm: 30.2, weightKg: 12, quantity: 2 }],
  cargoType: "general",
  date: "2026-12-17",
};
const DHL = "https://dhl.test/mydhlapi";

describe("DHL Express live rates", () => {
  const dhl = new DhlExpressRates({ baseUrl: DHL, apiKey: "key", apiSecret: "secret", accountNumber: "123456789" });

  it("asks for door-to-door express rates and keeps the cheapest product", async () => {
    let body: Record<string, unknown> = {};
    let auth = "";
    server.use(
      http.post(`${DHL}/rates`, async ({ request }) => {
        auth = request.headers.get("authorization") ?? "";
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          products: [
            { productName: "EXPRESS 12:00", productCode: "T", totalPrice: [{ currencyType: "BILLC", priceCurrency: "USD", price: 410.5 }], deliveryCapabilities: { totalTransitDays: "3" } },
            { productName: "EXPRESS WORLDWIDE", productCode: "P", totalPrice: [{ currencyType: "PULCL", priceCurrency: "CNY", price: 2000 }, { currencyType: "BILLC", priceCurrency: "USD", price: 288.4 }], deliveryCapabilities: { totalTransitDays: "4" } },
            { productName: "ODD", productCode: "X", totalPrice: [{ currencyType: "BILLC", priceCurrency: "EUR", price: 1 }] },
          ],
        });
      }),
    );
    const [card, ...rest] = await dhl.quote(req);
    expect(rest).toEqual([]);
    expect(auth).toBe(`Basic ${Buffer.from("key:secret").toString("base64")}`);
    expect(body).toMatchObject({
      customerDetails: { shipperDetails: { cityName: "Guangzhou", countryCode: "CN" }, receiverDetails: { cityName: "Accra", countryCode: "GH" } },
      accounts: [{ typeCode: "shipper", number: "123456789" }],
      unitOfMeasurement: "metric",
      packages: [{ weight: 12, dimensions: { length: 50, width: 40, height: 31 } }, { weight: 12, dimensions: { length: 50, width: 40, height: 31 } }],
    });
    expect(card).toMatchObject({ id: "live:dhl_express:P", method: "express", currency: "USD", pricing: { type: "quote", priceMinor: 28_840 }, transitDaysMin: 4, transitDaysMax: 6, validTo: "2026-12-17", live: { source: "dhl_express", product: "P" } });
  });

  it("returns nothing for lanes DHL won't serve or cargo it can't take as express", async () => {
    server.use(http.post(`${DHL}/rates`, () => HttpResponse.json({ detail: "no product" }, { status: 404 })));
    expect(await dhl.quote(req)).toEqual([]);
    expect(await dhl.quote({ ...req, cargoType: "batteries" })).toEqual([]);
    expect(await dhl.quote({ ...req, origin: { country: "BR" } })).toEqual([]);
    server.use(http.post(`${DHL}/rates`, () => new HttpResponse(null, { status: 500 })));
    await expect(dhl.quote(req)).rejects.toThrow(/500/);
  });
});

describe("SeaRates live rates", () => {
  const TOKEN = "https://searates.test/token";
  const GQL = "https://searates.test/graphql";
  const sr = new SeaRatesRates({ platformId: "p1", apiKey: "k1", tokenUrl: TOKEN, graphqlUrl: GQL });

  it("knows the main cargo places", () => {
    expect(coordinatesFor("CN", "Yiwu")).toEqual([29.3069, 120.0751]);
    expect(coordinatesFor("GH")).toEqual([5.6698, -0.0166]);
    expect(coordinatesFor("BR")).toBeNull();
  });

  it("gets a token once and prices air and LCL, cheapest valid rate per mode", async () => {
    let tokenCalls = 0;
    const types: string[] = [];
    server.use(
      http.get(TOKEN, ({ request }) => {
        tokenCalls++;
        const u = new URL(request.url);
        return u.searchParams.get("id") === "p1" && u.searchParams.get("api_key") === "k1" ? HttpResponse.json({ "s-token": "tok" }) : new HttpResponse(null, { status: 401 });
      }),
      http.post(GQL, async ({ request }) => {
        if (request.headers.get("authorization") !== "Bearer tok") return new HttpResponse(null, { status: 401 });
        const { variables } = (await request.json()) as { variables: { shippingType: string; volume: number | null; weight: number | null } };
        types.push(variables.shippingType);
        if (variables.shippingType === "AIR") {
          return HttpResponse.json({ data: { rates: [{ general: { totalPrice: 95.5, totalCurrency: "USD", totalTransitTime: 6, expired: false }, points: [{ provider: "Air Co" }] }] } });
        }
        return HttpResponse.json({
          data: {
            rates: [
              { general: { totalPrice: "180", totalCurrency: "USD", totalTransitTime: 40, expired: true }, points: [] },
              { general: { totalPrice: "210", totalCurrency: "USD", totalTransitTime: 38, expired: false }, points: [{ provider: null }, { provider: "Sea Co" }] },
              { general: { totalPrice: "200", totalCurrency: "EUR", totalTransitTime: 30, expired: false }, points: [] },
            ],
          },
        });
      }),
    );
    const cards = await sr.quote(req);
    await sr.quote(req);
    expect(tokenCalls).toBe(1);
    expect(types.sort()).toEqual(["AIR", "AIR", "LCL", "LCL"]); // no FCL for 0.12 m³
    expect(cards.map((c) => [c.method, c.pricing, c.transitDaysMin, c.forwarder])).toEqual([
      ["air", { type: "quote", priceMinor: 9550 }, 6, "Air Co (live rate, port to port)"],
      ["sea_lcl", { type: "quote", priceMinor: 21_000 }, 38, "Sea Co (live rate, port to port)"],
    ]);
  });

  it("handles places it doesn't know and token failures", async () => {
    expect(await sr.quote({ ...req, origin: { country: "BR" } })).toEqual([]);
    const fresh = new SeaRatesRates({ platformId: "p1", apiKey: "bad", tokenUrl: TOKEN, graphqlUrl: GQL });
    server.use(http.get(TOKEN, () => new HttpResponse(null, { status: 401 })));
    await expect(fresh.quote(req)).rejects.toThrow(/token failed/);
  });

  it("parses money amounts", () => {
    expect(majorToMinor("12.34")).toBe(1234);
    expect(majorToMinor(-1)).toBeNull();
    expect(majorToMinor("x")).toBeNull();
  });
});
