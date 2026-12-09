import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import type { AppConfig } from "../config/env.js";
import { sha256Hex } from "../utils/crypto.js";

export interface StoredObject {
  storageDriver: "local" | "s3" | "supabase";
  storageKey: string;
  sizeBytes: number;
  sha256: string;
}

export class StorageService {
  private s3Client: S3Client | null = null;
  private localDir: string;

  constructor(private readonly config: AppConfig) {
    this.localDir = path.resolve(process.cwd(), config.localStorageDir);
    if (config.storageDriver === "local") {
      fs.mkdirSync(this.localDir, { recursive: true });
    } else if (config.storageDriver === "s3") {
      if (!config.s3Bucket || !config.s3AccessKeyId || !config.s3SecretAccessKey) {
        throw new Error("S3 storage driver selected, but S3_BUCKET / credentials are missing.");
      }
      this.s3Client = new S3Client({
        region: config.s3Region,
        endpoint: config.s3Endpoint,
        forcePathStyle: Boolean(config.s3Endpoint),
        credentials: {
          accessKeyId: config.s3AccessKeyId,
          secretAccessKey: config.s3SecretAccessKey
        }
      });
    } else if (config.storageDriver === "supabase") {
      if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
        throw new Error(
          "Supabase storage driver selected, but SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are missing."
        );
      }
    }
  }

  private buildSafeKey(prefix: string, fileName: string): string {
    const ext = path.extname(fileName).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12);
    const id = crypto.randomUUID();
    const dateFolder = new Date().toISOString().slice(0, 10);
    return `${prefix}/${dateFolder}/${id}${ext}`;
  }

  async putObject(
    buffer: Buffer,
    mimeType: string,
    originalName: string,
    prefix = "media"
  ): Promise<StoredObject> {
    const storageKey = this.buildSafeKey(prefix, originalName);
    const hash = sha256Hex(buffer);

    if (this.config.storageDriver === "local") {
      const fullPath = path.resolve(this.localDir, storageKey);
      if (!fullPath.startsWith(this.localDir)) {
        throw new Error("Invalid storage path");
      }
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, buffer);
      return {
        storageDriver: "local",
        storageKey,
        sizeBytes: buffer.length,
        sha256: hash
      };
    }

    if (this.config.storageDriver === "s3" && this.s3Client) {
      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.config.s3Bucket,
          Key: storageKey,
          Body: buffer,
          ContentType: mimeType
        })
      );
      return {
        storageDriver: "s3",
        storageKey,
        sizeBytes: buffer.length,
        sha256: hash
      };
    }

    if (this.config.storageDriver === "supabase") {
      const url = `${this.config.supabaseUrl}/storage/v1/object/${this.config.supabaseStorageBucket}/${storageKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.supabaseServiceRoleKey}`,
          apikey: this.config.supabaseServiceRoleKey!,
          "Content-Type": mimeType,
          "x-upsert": "true"
        },
        body: new Uint8Array(buffer)
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Supabase Storage upload failed (${res.status}): ${text}`);
      }
      return {
        storageDriver: "supabase",
        storageKey,
        sizeBytes: buffer.length,
        sha256: hash
      };
    }

    throw new Error(`Unsupported storage driver: ${this.config.storageDriver}`);
  }

  async getObject(storageDriver: string, storageKey: string): Promise<Buffer> {
    if (storageDriver === "local") {
      const fullPath = path.resolve(this.localDir, storageKey);
      if (!fullPath.startsWith(this.localDir)) {
        throw new Error("Invalid storage path");
      }
      return fs.readFileSync(fullPath);
    }

    if (storageDriver === "s3" && this.s3Client) {
      const resp = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.config.s3Bucket,
          Key: storageKey
        })
      );
      const bytes = await resp.Body?.transformToByteArray();
      if (!bytes) throw new Error("Empty S3 response body");
      return Buffer.from(bytes);
    }

    if (storageDriver === "supabase") {
      const url = `${this.config.supabaseUrl}/storage/v1/object/${this.config.supabaseStorageBucket}/${storageKey}`;
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${this.config.supabaseServiceRoleKey}`,
          apikey: this.config.supabaseServiceRoleKey!
        }
      });
      if (!res.ok) {
        throw new Error(`Supabase Storage download failed (${res.status})`);
      }
      const arr = await res.arrayBuffer();
      return Buffer.from(arr);
    }

    throw new Error(`Unsupported storage driver: ${storageDriver}`);
  }
}
