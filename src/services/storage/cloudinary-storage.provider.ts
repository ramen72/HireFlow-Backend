import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import type { StorageProvider, StoredObject } from "./storage.provider.js";

export type CloudinaryRequestOptions = Record<string, unknown>;

export interface CloudinaryUploadResult {
  public_id?: string;
  bytes?: number;
  format?: string;
  resource_type?: string;
  type?: string;
  [key: string]: unknown;
}

export interface CloudinarySdk {
  uploader: {
    upload(buffer: Buffer, options: CloudinaryRequestOptions): Promise<CloudinaryUploadResult>;
    destroy(publicId: string, options?: CloudinaryRequestOptions): Promise<unknown>;
  };
  api: {
    resource(publicId: string, options?: CloudinaryRequestOptions): Promise<unknown>;
  };
  utils: {
    private_download_url(publicId: string, format: string, options?: CloudinaryRequestOptions): string;
  };
}

export interface CloudinaryStorageProviderOptions {
  cloudinaryUrl: string;
  sdk?: CloudinarySdk;
  fetchImpl?: typeof fetch;
}

interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const RESOURCE_TYPE = "raw";
const DELIVERY_TYPE = "authenticated";

function parseCloudinaryUrl(value: string): CloudinaryCredentials {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid CLOUDINARY_URL");
  }
  const apiKey = url.username;
  const apiSecret = url.password;
  const cloudName = url.hostname;
  const hasUnexpectedParts =
    (url.pathname !== "" && url.pathname !== "/") || url.search !== "" || url.hash !== "";
  if (
    url.protocol !== "cloudinary:" ||
    !apiKey ||
    !apiSecret ||
    !cloudName ||
    hasUnexpectedParts ||
    /[<>]|your_api/i.test(value)
  ) {
    throw new Error(
      "Invalid CLOUDINARY_URL: expected cloudinary://<api_key>:<api_secret>@<cloud_name>"
    );
  }
  return { cloudName, apiKey, apiSecret };
}

function assertValidStorageKey(key: string): void {
  if (
    !key ||
    key.startsWith("/") ||
    key.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(key) ||
    key.split("/").some((segment) => segment.length === 0 || segment === "." || segment === "..")
  ) {
    throw new Error("Invalid storage key");
  }
}

function downloadFormat(key: string): string {
  const filename = key.slice(key.lastIndexOf("/") + 1);
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) return "";
  return filename.slice(dot + 1).toLowerCase();
}

function extractErrorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const candidate = error as { message?: unknown; error?: unknown };
    if (typeof candidate.message === "string") return candidate.message;
    if (typeof candidate.error === "string") return candidate.error;
    if (candidate.error && typeof candidate.error === "object") {
      const nested = (candidate.error as { message?: unknown }).message;
      if (typeof nested === "string") return nested;
    }
  }
  return "unknown error";
}

function safeErrorMessage(error: unknown, secrets: string[] = []): string {
  let message = extractErrorMessage(error).replace(/cloudinary:\/\/\S+/gi, "[redacted]");
  for (const secret of secrets) {
    if (secret) message = message.split(secret).join("[redacted]");
  }
  return message
    .replace(/\b(api_key|api_secret|signature|password|secret|auth)=([^&\s]+)/gi, "$1=[redacted]")
    .slice(0, 300);
}

function cloudinaryError(action: string, error: unknown, secrets: string[] = []): Error {
  return new Error(`Cloudinary ${action} failed: ${safeErrorMessage(error, secrets)}`);
}

function isCloudinaryNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    http_code?: unknown;
    status?: unknown;
    error?: { http_code?: unknown; status?: unknown; error?: { http_code?: unknown } };
  };
  return (
    candidate.http_code === 404 ||
    candidate.status === 404 ||
    candidate.error?.http_code === 404 ||
    candidate.error?.status === 404 ||
    candidate.error?.error?.http_code === 404
  );
}

/**
 * Cloudinary-backed StorageProvider adapter. Resumes are stored as raw,
 * authenticated assets (never public `upload` delivery URLs) and streamed back
 * through short-lived signed download URLs fetched server-side.
 */
export class CloudinaryStorageProvider implements StorageProvider {
  private readonly credentials: CloudinaryCredentials;
  private readonly sdk: CloudinarySdk;
  private readonly fetchImpl: typeof fetch;

  constructor(options: CloudinaryStorageProviderOptions) {
    this.credentials = parseCloudinaryUrl(options.cloudinaryUrl);
    this.sdk = options.sdk ?? (cloudinary as unknown as CloudinarySdk);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private authOptions(): CloudinaryRequestOptions {
    return {
      cloud_name: this.credentials.cloudName,
      api_key: this.credentials.apiKey,
      api_secret: this.credentials.apiSecret
    };
  }

  private redactionSecrets(): string[] {
    return [this.credentials.apiSecret, this.credentials.apiKey];
  }

  private fail(action: string, error: unknown): Error {
    return cloudinaryError(action, error, this.redactionSecrets());
  }

  async put(key: string, buffer: Buffer, mimeType: string): Promise<StoredObject> {
    assertValidStorageKey(key);
    const checksumSha256 = createHash("sha256").update(buffer).digest("hex");
    let result: CloudinaryUploadResult | null | undefined;
    try {
      result = await this.sdk.uploader.upload(buffer, {
        ...this.authOptions(),
        public_id: key,
        filename: key.slice(key.lastIndexOf("/") + 1),
        resource_type: RESOURCE_TYPE,
        type: DELIVERY_TYPE,
        overwrite: false
      });
    } catch (error) {
      throw this.fail("upload", error);
    }

    const uploadedKey =
      result && typeof result.public_id === "string" && result.public_id.length > 0
        ? result.public_id
        : "";
    if (uploadedKey !== key) {
      await this.delete(uploadedKey || key).catch(() => undefined);
      throw new Error("Cloudinary upload did not preserve storage key");
    }

    return { key, mimeType, size: buffer.length, checksumSha256 };
  }

  async exists(key: string): Promise<boolean> {
    assertValidStorageKey(key);
    try {
      await this.sdk.api.resource(key, {
        ...this.authOptions(),
        resource_type: RESOURCE_TYPE,
        type: DELIVERY_TYPE
      });
      return true;
    } catch (error) {
      if (isCloudinaryNotFound(error)) return false;
      throw this.fail("exists check", error);
    }
  }

  async getStream(key: string): Promise<Readable> {
    assertValidStorageKey(key);
    let signedUrl: string;
    try {
      signedUrl = this.sdk.utils.private_download_url(key, downloadFormat(key), {
        ...this.authOptions(),
        resource_type: RESOURCE_TYPE,
        type: DELIVERY_TYPE,
        expires_at: Math.floor(Date.now() / 1000) + DOWNLOAD_URL_TTL_SECONDS
      });
    } catch (error) {
      throw this.fail("download URL generation", error);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(signedUrl, {
        method: "GET",
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
      });
    } catch (error) {
      throw this.fail("download", error);
    }

    if (response.status === 404) throw new Error("Stored object not found");
    if (!response.ok || !response.body) {
      throw new Error(`Cloudinary download failed with status ${response.status}`);
    }
    return Readable.fromWeb(response.body as import("node:stream/web").ReadableStream<Uint8Array>);
  }

  async delete(key: string): Promise<void> {
    assertValidStorageKey(key);
    try {
      await this.sdk.uploader.destroy(key, {
        ...this.authOptions(),
        resource_type: RESOURCE_TYPE,
        type: DELIVERY_TYPE,
        invalidate: true
      });
    } catch (error) {
      if (isCloudinaryNotFound(error)) return;
      throw this.fail("delete", error);
    }
  }
}
