import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import type { StorageProvider, StoredObject } from "./storage.provider.js";

export class LocalStorageProvider implements StorageProvider {
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveKey(key: string): string {
    if (!key || path.isAbsolute(key)) throw new Error("Invalid storage key");
    const fullPath = path.resolve(this.rootDir, key);
    if (fullPath !== this.rootDir && !fullPath.startsWith(`${this.rootDir}${path.sep}`)) {
      throw new Error("Invalid storage key");
    }
    return fullPath;
  }

  async put(key: string, buffer: Buffer, mimeType: string): Promise<StoredObject> {
    const fullPath = this.resolveKey(key);
    await mkdir(path.dirname(fullPath), { recursive: true });
    const checksumSha256 = createHash("sha256").update(buffer).digest("hex");
    await writeFile(fullPath, buffer);
    return { key, mimeType, size: buffer.length, checksumSha256 };
  }

  async exists(key: string): Promise<boolean> {
    try {
      const info = await stat(this.resolveKey(key));
      return info.isFile();
    } catch {
      return false;
    }
  }

  async getStream(key: string): Promise<Readable> {
    const fullPath = this.resolveKey(key);
    const info = await stat(fullPath);
    if (!info.isFile()) throw new Error("Stored object not found");
    return createReadStream(fullPath);
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.resolveKey(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}
