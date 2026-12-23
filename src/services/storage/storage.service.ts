import { env } from "../../config/env.js";
import { LocalStorageProvider } from "./local-storage.provider.js";
import type { StorageProvider } from "./storage.provider.js";

export const storageProvider: StorageProvider = new LocalStorageProvider(env.UPLOAD_DIR);
export type { StorageProvider, StoredObject } from "./storage.provider.js";
