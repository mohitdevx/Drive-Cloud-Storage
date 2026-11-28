import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface GoogleTokens {
  access_token?: string | null;
  refresh_token?: string | null;
  expiry_date?: number | null;
  scope?: string | null;
  email?: string | null;
}

export interface LocalFolderNode {
  name: string;
  path: string;
  parentPath: string | null;
  hasChildren: boolean;
}

export interface TrackedFolder {
  id: string;
  localPath: string;
  label: string;
  driveFolderId: string | null;
  ignorePatterns: string[];
  enabled: boolean;
  lastSyncedAt: string | null;
  fileCount: number;
  status: "idle" | "syncing" | "synced" | "error";
}

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  action: "upload" | "mkdir" | "delete" | "restore" | "error";
  path: string;
  message: string;
}

export interface AppStore {
  sessionSecret: string;
  agentKey: string;
  googleTokens: GoogleTokens | null;
  driveRootFolderId: string | null;
  localTree: {
    hostName: string;
    homeDir: string;
    nodes: LocalFolderNode[];
    updatedAt: string | null;
  };
  trackedFolders: TrackedFolder[];
  syncLogs: SyncLogEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const STORE_PATH = path.join(DATA_DIR, "store.json");

function createDefaultStore(): AppStore {
  return {
    sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
    agentKey: process.env.AGENT_API_KEY || crypto.randomBytes(24).toString("hex"),
    googleTokens: null,
    driveRootFolderId: null,
    localTree: {
      hostName: "",
      homeDir: "",
      nodes: [],
      updatedAt: null,
    },
    trackedFolders: [],
    syncLogs: [],
  };
}

export function readStore(): AppStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createDefaultStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  }
  const raw = fs.readFileSync(STORE_PATH, "utf8");
  const parsed = JSON.parse(raw) as Partial<AppStore>;
  const defaults = createDefaultStore();
  return {
    ...defaults,
    ...parsed,
    localTree: { ...defaults.localTree, ...(parsed.localTree || {}) },
    trackedFolders: parsed.trackedFolders || [],
    syncLogs: parsed.syncLogs || [],
  };
}

export function writeStore(updater: (current: AppStore) => AppStore): AppStore {
  const current = readStore();
  const next = updater(current);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmpPath, STORE_PATH);
  return next;
}

export function appendSyncLog(entry: Omit<SyncLogEntry, "id" | "timestamp">) {
  writeStore((store) => {
    const nextEntry: SyncLogEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...entry,
    };
    return {
      ...store,
      syncLogs: [nextEntry, ...store.syncLogs].slice(0, 100),
    };
  });
}
