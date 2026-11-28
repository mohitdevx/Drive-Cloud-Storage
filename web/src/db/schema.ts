import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  bigint,
} from "drizzle-orm/pg-core";

export const appConfig = pgTable("app_config", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const devices = pgTable("devices", {
  id: text("id").primaryKey(),
  hostName: text("host_name").notNull(),
  homeDir: text("home_dir").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const localFolderNodes = pgTable("local_folder_nodes", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull(),
  name: text("name").notNull(),
  path: text("path").notNull(),
  parentPath: text("parent_path"),
  hasChildren: boolean("has_children").default(false).notNull(),
});

export const trackedFolders = pgTable("tracked_folders", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").default("default").notNull(),
  localPath: text("local_path").notNull(),
  label: text("label").notNull(),
  driveFolderId: text("drive_folder_id"),
  ignorePatterns: jsonb("ignore_patterns").$type<string[]>().notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  lastSyncedAt: timestamp("last_synced_at"),
  fileCount: integer("file_count").default(0).notNull(),
  status: text("status").default("idle").notNull(),
});

export const fileIndex = pgTable("file_index", {
  driveFileId: text("drive_file_id").primaryKey(),
  name: text("name").notNull(),
  mimeType: text("mime_type").notNull(),
  size: bigint("size", { mode: "number" }).default(0).notNull(),
  md5Checksum: text("md5_checksum"),
  isEncrypted: boolean("is_encrypted").default(false).notNull(),
  parentDriveId: text("parent_drive_id"),
  modifiedTime: timestamp("modified_time"),
  indexedAt: timestamp("indexed_at").defaultNow().notNull(),
});

export const fileChunks = pgTable("file_chunks", {
  id: text("id").primaryKey(),
  fileGroupId: text("file_group_id").notNull(),
  fileName: text("file_name").notNull(),
  chunkIndex: integer("chunk_index").notNull(),
  driveChunkId: text("drive_chunk_id").notNull(),
  byteSize: bigint("byte_size", { mode: "number" }).notNull(),
  sha256: text("sha256").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const syncLogs = pgTable("sync_logs", {
  id: text("id").primaryKey(),
  timestamp: timestamp("timestamp").defaultNow().notNull(),
  action: text("action").notNull(),
  path: text("path").notNull(),
  message: text("message").notNull(),
});
