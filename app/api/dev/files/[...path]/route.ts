import { devToolsEnabled } from "@/lib/env";
import { getStorage, MockStorage, type Bucket } from "@/lib/storage";

const BUCKETS = new Set<Bucket>(["qc-photos", "search-images", "lead-photos", "receipts"]);

/** Dev-only: serves files from mock storage when the signed URL is valid. */
export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const storage = getStorage();
  if (!devToolsEnabled() || !(storage instanceof MockStorage)) return new Response("Not found", { status: 404 });
  const [bucket, ...rest] = (await params).path;
  const objectPath = rest.join("/");
  const url = new URL(request.url);
  if (!bucket || !BUCKETS.has(bucket as Bucket) || !storage.verify(bucket, objectPath, Number(url.searchParams.get("exp")), url.searchParams.get("sig") ?? "")) {
    return new Response("Forbidden", { status: 403 });
  }
  try {
    const bytes = await storage.read(bucket as Bucket, objectPath);
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": objectPath.endsWith(".webp") ? "image/webp" : "application/octet-stream", "Cache-Control": "private, max-age=300" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
