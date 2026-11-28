import chokidar, { FSWatcher } from "chokidar";
import dotenv from "dotenv";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createDriveClient,
  RemoteSyncState,
  restoreDriveFolder,
  syncSingleFile,
  syncTrackedFolder,
} from "./drive-sync";
import { decryptFileNative } from "./crypto";
import { indexLocalFolders } from "./tree-indexer";

dotenv.config();

const REMOTE_APP_URL = (process.env.REMOTE_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const AGENT_API_KEY = process.env.AGENT_API_KEY || "";

async function apiGetState(): Promise<RemoteSyncState> {
  const res = await fetch(`${REMOTE_APP_URL}/api/agent/sync-state`, {
    headers: { "x-agent-key": AGENT_API_KEY },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch sync state (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as RemoteSyncState;
}

async function apiPost(payload: Record<string, unknown>) {
  await fetch(`${REMOTE_APP_URL}/api/agent/sync-state`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-agent-key": AGENT_API_KEY,
    },
    body: JSON.stringify(payload),
  });
}

async function runRestore() {
  console.log("[restore] Fetching tracked folders from remote app...");
  const state = await apiGetState();
  if (!state.googleConfigured || !state.driveRootFolderId) {
    throw new Error("Google Drive is not connected on the remote app yet.");
  }

  const drive = createDriveClient(state);
  for (const folder of state.trackedFolders) {
    if (!folder.driveFolderId) {
      console.log(`[restore] Skipping ${folder.localPath} (no Drive folder ID yet)`);
      continue;
    }
    console.log(`[restore] Restoring -> ${folder.localPath}`);
    const count = await restoreDriveFolder(drive, folder.driveFolderId, folder.localPath);
    console.log(`[restore] Restored ${count} files to ${folder.localPath}`);

    if (fs.existsSync(path.join(folder.localPath, "package.json"))) {
      console.log(`[restore] Detected package.json in ${folder.localPath} (run 'npm install' to re-init dependencies)`);
    }
    if (fs.existsSync(path.join(folder.localPath, "requirements.txt"))) {
      console.log(`[restore] Detected requirements.txt in ${folder.localPath} (run 'pip install -r requirements.txt')`);
    }
  }
  console.log("[restore] Completed.");
}

async function runDaemon() {
  if (!AGENT_API_KEY) {
    console.error("Missing AGENT_API_KEY. Copy it from the web UI 'Agent & OS Recovery' tab.");
    process.exit(1);
  }

  console.log(`[agent] Connecting to ${REMOTE_APP_URL}`);
  const watchers = new Map<string, { watcher: FSWatcher; driveFolderId: string }>();

  async function pushLocalTree() {
    const homeDir = os.homedir();
    const nodes = indexLocalFolders(homeDir, 3);
    await apiPost({
      type: "local_tree",
      hostName: os.hostname(),
      homeDir,
      nodes,
    });
    console.log(`[agent] Pushed ${nodes.length} local folder nodes from ${homeDir}`);
  }

  async function reconcileSync() {
    const state = await apiGetState();
    if (!state.googleConfigured || !state.driveRootFolderId) {
      console.log("[agent] Waiting for Google Drive connection in the web UI...");
      return;
    }

    const drive = createDriveClient(state);

    for (const folder of state.trackedFolders) {
      if (!fs.existsSync(folder.localPath)) continue;
      if (watchers.has(folder.id)) continue;

      console.log(`[sync] Initial sync for ${folder.localPath}`);
      await apiPost({ type: "folder_status", id: folder.id, status: "syncing" });

      const result = await syncTrackedFolder(
        drive,
        folder.localPath,
        state.driveRootFolderId,
        folder.label,
        folder.ignorePatterns
      );

      await apiPost({
        type: "folder_status",
        id: folder.id,
        driveFolderId: result.driveFolderId,
        fileCount: result.fileCount,
        status: "synced",
        lastSyncedAt: new Date().toISOString(),
      });

      await apiPost({
        type: "log",
        action: "upload",
        path: folder.localPath,
        message: `Synced ${folder.label}: ${result.uploadedCount} uploaded (${result.fileCount} total)`,
      });

      const watcher = chokidar.watch(folder.localPath, {
        ignoreInitial: true,
        ignored: (filePath) =>
          folder.ignorePatterns.some((pat) => filePath.split(path.sep).includes(pat)),
      });

      watcher.on("add", async (filePath) => {
        await syncSingleFile(drive, folder.localPath, filePath, result.driveFolderId);
        await apiPost({
          type: "log",
          action: "upload",
          path: filePath,
          message: `Synced new file ${path.basename(filePath)}`,
        });
      });

      watcher.on("change", async (filePath) => {
        await syncSingleFile(drive, folder.localPath, filePath, result.driveFolderId);
        await apiPost({
          type: "log",
          action: "upload",
          path: filePath,
          message: `Updated ${path.basename(filePath)}`,
        });
      });

      watchers.set(folder.id, { watcher, driveFolderId: result.driveFolderId });
    }
  }

  await pushLocalTree();
  await reconcileSync();

  setInterval(() => {
    reconcileSync().catch((err) => console.error("[agent] Sync error:", err.message));
  }, 15_000);
}

async function runDecrypt() {
  const inputPath = process.argv[3];
  const outputPath =
    process.argv[4] ||
    (inputPath?.endsWith(".enc") ? inputPath.slice(0, -4) : `${inputPath}.decrypted`);
  const passphrase = process.env.ENCRYPTION_PASSPHRASE || process.argv[5] || "";

  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error("Usage: pnpm decrypt <file.enc> [outputPath] [passphrase]");
  }
  if (!passphrase) {
    throw new Error("Set ENCRYPTION_PASSPHRASE or pass passphrase as the 3rd argument.");
  }

  const engine = await decryptFileNative(inputPath, outputPath, passphrase);
  const size = fs.statSync(outputPath).size;
  console.log(`[decrypt:${engine}] Decrypted -> ${outputPath} (${size} bytes)`);
}

const command = process.argv[2];
if (command === "restore") {
  runRestore().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else if (command === "decrypt") {
  runDecrypt().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  runDaemon().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
