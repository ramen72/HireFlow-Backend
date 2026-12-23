import { createHash } from "node:crypto";
import type { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { CloudinaryStorageProvider, type CloudinarySdk } from "../src/services/storage/cloudinary-storage.provider.js";
import { LocalStorageProvider } from "../src/services/storage/local-storage.provider.js";
import { createStorageProvider } from "../src/services/storage/storage.service.js";

const CLOUDINARY_URL = "cloudinary://test-key:test-secret@demo-cloud";

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function createFakeSdk(overrides: Partial<CloudinarySdk> = {}) {
  const upload = vi.fn(async (_buffer: Buffer, options: Record<string, unknown>) => ({
    public_id: String(options.public_id)
  }));
  const destroy = vi.fn(async () => ({ result: "ok" }));
  const resource = vi.fn(async (publicId: string) => ({ public_id: publicId }));
  const privateDownloadUrl = vi.fn(
    (publicId: string, format: string, _options: Record<string, unknown>) =>
      `https://res.cloudinary.test/download?public_id=${encodeURIComponent(publicId)}&format=${format}&signature=signed`
  );
  const sdk = {
    uploader: { upload, destroy },
    api: { resource },
    utils: { private_download_url: privateDownloadUrl },
    ...overrides
  } as unknown as CloudinarySdk;
  return { sdk, upload, destroy, resource, privateDownloadUrl };
}

function createFetch(response: Response | Error) {
  return vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
}

describe("CloudinaryStorageProvider", () => {
  it("validates configuration and rejects unsafe storage keys", async () => {
    expect(() => new CloudinaryStorageProvider({ cloudinaryUrl: "http://key:secret@demo" })).toThrow(
      "Invalid CLOUDINARY_URL"
    );
    expect(
      () =>
        new CloudinaryStorageProvider({
          cloudinaryUrl: "cloudinary://<your_api_key>:<your_api_secret>@demo"
        })
    ).toThrow("Invalid CLOUDINARY_URL");
    expect(
      () =>
        new CloudinaryStorageProvider({
          cloudinaryUrl: "cloudinary://key:secret@demo/extra/path"
        })
    ).toThrow("Invalid CLOUDINARY_URL");

    const { sdk } = createFakeSdk();
    const provider = new CloudinaryStorageProvider({ cloudinaryUrl: CLOUDINARY_URL, sdk });
    for (const key of ["", "/absolute.pdf", "../escape.pdf", "folder//file.pdf", "folder\\file.pdf"]) {
      await expect(provider.put(key, Buffer.from("%PDF-"), "application/pdf")).rejects.toThrow(
        "Invalid storage key"
      );
      await expect(provider.exists(key)).rejects.toThrow("Invalid storage key");
      await expect(provider.getStream(key)).rejects.toThrow("Invalid storage key");
      await expect(provider.delete(key)).rejects.toThrow("Invalid storage key");
    }
  });

  it("stores raw authenticated assets and streams through signed private download URLs", async () => {
    const { sdk, upload, destroy, resource, privateDownloadUrl } = createFakeSdk();
    const payload = Buffer.from("%PDF-1.7\ncloudinary resume\n%%EOF");
    const signedUrl = "https://res.cloudinary.test/download?signature=signed&api_key=test-key";
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array(payload), { status: 200 }));
    const provider = new CloudinaryStorageProvider({ cloudinaryUrl: CLOUDINARY_URL, sdk, fetchImpl });

    const key = "org-1/candidate-1/resume.pdf";
    const stored = await provider.put(key, payload, "application/pdf");
    expect(stored).toEqual({
      key,
      mimeType: "application/pdf",
      size: payload.length,
      checksumSha256: sha256(payload)
    });
    expect(upload).toHaveBeenCalledWith(
      payload,
      expect.objectContaining({
        cloud_name: "demo-cloud",
        api_key: "test-key",
        api_secret: "test-secret",
        public_id: key,
        filename: "resume.pdf",
        resource_type: "raw",
        type: "authenticated",
        overwrite: false
      })
    );

    privateDownloadUrl.mockReturnValue(signedUrl);
    const before = Math.floor(Date.now() / 1000);
    const stream = await provider.getStream(key);
    expect(await readAll(stream)).toEqual(payload);
    expect(privateDownloadUrl).toHaveBeenCalledWith(
      key,
      "pdf",
      expect.objectContaining({
        cloud_name: "demo-cloud",
        api_key: "test-key",
        api_secret: "test-secret",
        resource_type: "raw",
        type: "authenticated",
        expires_at: expect.any(Number)
      })
    );
    const expiresAt = privateDownloadUrl.mock.calls[0]?.[2]?.expires_at as number;
    expect(expiresAt).toBeGreaterThanOrEqual(before + 60);
    expect(fetchImpl).toHaveBeenCalledWith(
      signedUrl,
      expect.objectContaining({ method: "GET", signal: expect.any(AbortSignal) })
    );

    await expect(provider.exists(key)).resolves.toBe(true);
    expect(resource).toHaveBeenCalledWith(
      key,
      expect.objectContaining({ resource_type: "raw", type: "authenticated" })
    );

    await provider.delete(key);
    expect(destroy).toHaveBeenCalledWith(
      key,
      expect.objectContaining({
        resource_type: "raw",
        type: "authenticated",
        invalidate: true
      })
    );
  });

  it("handles missing assets, cleans up key mismatches, and redacts credentials in errors", async () => {
    const { sdk, upload, destroy, resource } = createFakeSdk();
    const provider = new CloudinaryStorageProvider({
      cloudinaryUrl: CLOUDINARY_URL,
      sdk: { ...sdk, uploader: { ...sdk.uploader, upload } },
      fetchImpl: vi.fn(async () => new Response("not found", { status: 404 }))
    });

    resource.mockRejectedValueOnce(Object.assign(new Error("Resource not found"), { http_code: 404 }));
    await expect(provider.exists("org/c/file.pdf")).resolves.toBe(false);
    resource.mockRejectedValueOnce(
      Object.assign(new Error("forbidden"), { status: 404 })
    );
    await expect(provider.exists("org/c/file.pdf")).resolves.toBe(false);

    resource.mockRejectedValueOnce(
      new Error("auth failed for cloudinary://test-key:test-secret@demo-cloud api_secret=test-secret")
    );
    const existsError = await provider.exists("org/c/file.pdf").catch((error: Error) => error);
    expect(existsError).toBeInstanceOf(Error);
    expect((existsError as Error).message).toContain("Cloudinary exists check failed");
    expect((existsError as Error).message).not.toContain("test-secret");
    expect((existsError as Error).message).not.toContain("test-key");
    expect((existsError as Error).message).toContain("[redacted]");

    upload.mockRejectedValueOnce(new Error("upload rejected with test-secret"));
    await expect(provider.put("org/c/file.pdf", Buffer.from("%PDF-"), "application/pdf")).rejects.not.toThrow(
      "test-secret"
    );

    upload.mockResolvedValueOnce({ public_id: "org/c/renamed.pdf" });
    await expect(provider.put("org/c/file.pdf", Buffer.from("%PDF-"), "application/pdf")).rejects.toThrow(
      "Cloudinary upload did not preserve storage key"
    );
    expect(destroy).toHaveBeenCalledWith(
      "org/c/renamed.pdf",
      expect.objectContaining({ resource_type: "raw", type: "authenticated" })
    );

    await expect(provider.getStream("org/c/file.pdf")).rejects.toThrow("Stored object not found");
    const failingFetch = vi.fn(async () => {
      throw new Error("network failed using test-secret and cloudinary://test-key:test-secret@demo-cloud");
    });
    const networkProvider = new CloudinaryStorageProvider({
      cloudinaryUrl: CLOUDINARY_URL,
      sdk,
      fetchImpl: failingFetch
    });
    const networkError = await networkProvider
      .getStream("org/c/file.pdf")
      .catch((error: Error) => error);
    expect((networkError as Error).message).toContain("Cloudinary download failed");
    expect((networkError as Error).message).not.toContain("test-secret");
    expect((networkError as Error).message).not.toContain("test-key");

    destroy.mockRejectedValueOnce(Object.assign(new Error("not found"), { http_code: 404 }));
    await expect(provider.delete("org/c/file.pdf")).resolves.toBeUndefined();
    destroy.mockRejectedValueOnce(new Error("delete failed with test-secret"));
    const deleteError = await provider.delete("org/c/file.pdf").catch((error: Error) => error);
    expect((deleteError as Error).message).toContain("Cloudinary delete failed");
    expect((deleteError as Error).message).not.toContain("test-secret");
  });
});

describe("createStorageProvider", () => {
  it("selects local by default and cloudinary when a URL is configured", () => {
    expect(createStorageProvider({ uploadDir: "uploads" })).toBeInstanceOf(LocalStorageProvider);
    expect(
      createStorageProvider({ uploadDir: "uploads", cloudinaryUrl: CLOUDINARY_URL })
    ).toBeInstanceOf(CloudinaryStorageProvider);
    expect(
      createStorageProvider({ uploadDir: "uploads", provider: "local", cloudinaryUrl: CLOUDINARY_URL })
    ).toBeInstanceOf(LocalStorageProvider);
    expect(() =>
      createStorageProvider({ uploadDir: "uploads", provider: "cloudinary" })
    ).toThrow("CLOUDINARY_URL is required");
  });
});
