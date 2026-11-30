// Stockage objet derrière une interface (décision 0004) :
// disque local en dev/test, S3 compatible (Cloudflare R2, Scaleway, OCI) ailleurs.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export interface ObjectStore {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
}

/** Clé d'un document : dérivée de son empreinte, donc idempotente. */
export const documentKey = (restaurantId: string, sha256: string) => `restaurants/${restaurantId}/${sha256}`;

export class LocalStore implements ObjectStore {
  constructor(private readonly root: string) {}

  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Clé de stockage invalide");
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
}

export class S3Store implements ObjectStore {
  private readonly client: S3Client;

  constructor(private readonly bucket: string, config: {
    endpoint: string; region: string; accessKeyId: string; secretAccessKey: string;
  }) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true, // requis par certains services S3 compatibles, sans effet gênant ailleurs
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
}

/** Choisit l'implémentation selon STORAGE_DRIVER (local par défaut). */
export function storeFromEnv(): ObjectStore {
  if (process.env.STORAGE_DRIVER === "s3") {
    const need = (k: string) => {
      const v = process.env[k];
      if (!v) throw new Error(`${k} manquant`);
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
