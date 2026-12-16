import { describe, expect, it, vi } from "vitest";
import { WhatsAppCloudClient } from "@/lib/whatsapp/client";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("WhatsAppCloudClient (free-form and media)", () => {
  it("sends free-form text to the WhatsApp id, cut to 4096 characters", async () => {
    const fetchImpl = vi.fn(async () => json({ messages: [{ id: "wamid.1" }] }));
    const c = new WhatsAppCloudClient({ apiVersion: "v23.0", phoneNumberId: "PN", accessToken: "T", fetchImpl });
    expect(await c.sendText("+233241234567", "x".repeat(5000))).toEqual({ messageId: "wamid.1" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v23.0/PN/messages");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ to: "233241234567", type: "text" });
    expect(body.text.body).toHaveLength(4096);
  });

  it("downloads media only from Meta's hosts and within the size limit", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const ok = vi.fn(async (u: string) => (u.includes("/MEDIA") ? json({ url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1", mime_type: "image/jpeg", file_size: 3 }) : new Response(bytes)));
    const c = new WhatsAppCloudClient({ apiVersion: "v23.0", phoneNumberId: "PN", accessToken: "T", fetchImpl: ok as unknown as typeof fetch });
    expect((await c.downloadMedia("MEDIA", 10)).bytes).toEqual(bytes);

    const evil = vi.fn(async () => json({ url: "https://evil.example/x", mime_type: "image/jpeg" }));
    const c2 = new WhatsAppCloudClient({ apiVersion: "v23.0", phoneNumberId: "PN", accessToken: "T", fetchImpl: evil as unknown as typeof fetch });
    await expect(c2.downloadMedia("MEDIA", 10)).rejects.toThrow(/unexpected media host/);
    expect(evil).toHaveBeenCalledTimes(1);

    await expect(c.downloadMedia("MEDIA", 2)).rejects.toThrow(/too large/);
  });
});
