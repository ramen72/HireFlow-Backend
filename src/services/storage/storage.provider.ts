import type { Readable } from "node:stream";

export interface StoredObject {
  key: string;
  mimeType: string;
  size: number;
  checksumSha256: string;
}

export interface StorageProvider {
  put(key: string, buffer: Buffer, mimeType: string): Promise<StoredObject>;
  exists(key: string): Promise<boolean>;
  getStream(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
}
