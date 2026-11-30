// Object storage behind an interface (decision 0004):
// local disk in dev/test, S3-compatible (Cloudflare R2, Scaleway, OCI) elsewhere.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export interface ObjectStore {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

/** Document key: derived from its fingerprint, hence idempotent. */
export const documentKey = (restaurantId: string, sha256: string) => `restaurants/${restaurantId}/${sha256}`;

export class LocalStore implements ObjectStore {
  constructor(private readonly root: string) {}

  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Invalid storage key");
    return full;
  }

  async put(key: string, data: Buffer) {
    const file = this.resolve(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
  }

  async get(key: string) {
    return readFile(this.resolve(key));
  }

  async delete(key: string) {
    await rm(this.resolve(key), { force: true });
  }
}

export class S3Store implements ObjectStore {
  private readonly client: S3Client;

  constructor(private readonly bucket: string, config: {
    endpoint: string; region: string; accessKeyId: string; secretAccessKey: string;
  }) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true, // required by some S3-compatible services, harmless elsewhere
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  async put(key: string, data: Buffer, contentType: string) {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: data, ContentType: contentType,
      ServerSideEncryption: process.env.S3_SSE === "off" ? undefined : "AES256",
    }));
  }

  async get(key: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/** Picks the implementation from STORAGE_DRIVER (local by default). */
export function storeFromEnv(): ObjectStore {
  if (process.env.STORAGE_DRIVER === "s3") {
    const need = (k: string) => {
      const v = process.env[k];
      if (!v) throw new Error(`${k} is missing`);
      return v;
    };
    return new S3Store(need("S3_BUCKET"), {
      endpoint: need("S3_ENDPOINT"),
      region: process.env.S3_REGION ?? "auto",
      accessKeyId: need("S3_ACCESS_KEY_ID"),
      secretAccessKey: need("S3_SECRET_ACCESS_KEY"),
    });
  }
  return new LocalStore(process.env.LOCAL_STORAGE_DIR ?? path.join(process.cwd(), ".storage"));
}
