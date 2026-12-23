import { env } from "../../config/env.js";
import { CloudinaryStorageProvider } from "./cloudinary-storage.provider.js";
import { LocalStorageProvider } from "./local-storage.provider.js";
import type { StorageProvider } from "./storage.provider.js";

export type StorageProviderName = "local" | "cloudinary";

export interface CreateStorageProviderOptions {
  provider?: StorageProviderName | undefined;
  uploadDir: string;
  cloudinaryUrl?: string | undefined;
}

export function createStorageProvider(options: CreateStorageProviderOptions): StorageProvider {
  const cloudinaryUrl = options.cloudinaryUrl?.trim();
  const provider = options.provider ?? (cloudinaryUrl ? "cloudinary" : "local");
  if (provider === "cloudinary") {
    if (!cloudinaryUrl) {
      throw new Error("CLOUDINARY_URL is required when STORAGE_PROVIDER=cloudinary");
    }
    return new CloudinaryStorageProvider({ cloudinaryUrl });
  }
  return new LocalStorageProvider(options.uploadDir);
}

export const storageProvider: StorageProvider = createStorageProvider({
  ...(env.STORAGE_PROVIDER ? { provider: env.STORAGE_PROVIDER } : {}),
  uploadDir: env.UPLOAD_DIR,
  ...(env.CLOUDINARY_URL?.trim() ? { cloudinaryUrl: env.CLOUDINARY_URL.trim() } : {})
});

export type { StorageProvider, StoredObject } from "./storage.provider.js";
