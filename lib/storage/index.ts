import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Private buckets (created in the auth_storage migration). */
export type Bucket = "qc-photos" | "search-images" | "lead-photos" | "receipts";

export interface StorageService {
  readonly name: "mock" | "supabase";
  upload(bucket: Bucket, objectPath: string, bytes: Buffer, contentType: string): Promise<void>;
  /** Short-lived URL for a private object. */
  signedUrl(bucket: Bucket, objectPath: string, expiresInSeconds?: number): Promise<string>;
}

const SAFE_PATH = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,200}$/;
function assertSafe(objectPath: string) {
  if (!SAFE_PATH.test(objectPath) || objectPath.includes("..")) throw new Error(`Unsafe storage path: ${objectPath}`);
}

class SupabaseStorage implements StorageService {
  readonly name = "supabase" as const;
  private client() {
    const c = createSupabaseAdminClient();
    if (!c) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
    return c;
  }
  async upload(bucket: Bucket, objectPath: string, bytes: Buffer, contentType: string) {
    assertSafe(objectPath);
    const { error } = await this.client().storage.from(bucket).upload(objectPath, bytes, { contentType, upsert: false });
    if (error) throw new Error(`Storage upload failed: ${error.message}`);
  }
  async signedUrl(bucket: Bucket, objectPath: string, expiresInSeconds = 3600) {
    const { data, error } = await this.client().storage.from(bucket).createSignedUrl(objectPath, expiresInSeconds);
    if (error || !data) throw new Error(`Signed URL failed: ${error?.message}`);
    return data.signedUrl;
  }
}

/** Dev/test storage on local disk, served by /api/dev/files with an HMAC-signed, expiring URL. */
export class MockStorage implements StorageService {
  readonly name = "mock" as const;
  constructor(
    private readonly dir: string,
    private readonly secret: string,
  ) {}
  private file(bucket: Bucket, objectPath: string) {
    assertSafe(objectPath);
    return path.join(this.dir, bucket, objectPath);
  }
  async upload(bucket: Bucket, objectPath: string, bytes: Buffer, _contentType?: string) {
    const f = this.file(bucket, objectPath);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, bytes, { flag: "wx" });
  }
  async read(bucket: Bucket, objectPath: string) {
    return readFile(this.file(bucket, objectPath));
  }
  sign(bucket: string, objectPath: string, exp: number) {
    return createHmac("sha256", this.secret).update(`${bucket}/${objectPath}:${exp}`).digest("hex");
  }
  verify(bucket: string, objectPath: string, exp: number, sig: string) {
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
    const a = Buffer.from(this.sign(bucket, objectPath, exp));
    const b = Buffer.from(sig);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  async signedUrl(bucket: Bucket, objectPath: string, expiresInSeconds = 3600) {
    assertSafe(objectPath);
    const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
    return `/api/dev/files/${bucket}/${objectPath}?${new URLSearchParams({ exp: String(exp), sig: this.sign(bucket, objectPath, exp) })}`;
  }
}

let cached: StorageService | undefined;
export function getStorage(): StorageService {
  if (cached) return cached;
  const e = env();
  cached = e.STORAGE_MODE === "supabase" ? new SupabaseStorage() : new MockStorage(path.resolve(e.STORAGE_MOCK_DIR), e.SEND_SMS_HOOK_SECRET || "fabra-mock-storage");
  return cached;
}
