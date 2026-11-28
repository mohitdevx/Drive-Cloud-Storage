"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Cloud,
  Download,
  File,
  Folder,
  FolderPlus,
  HardDrive,
  Laptop,
  LogOut,
  RefreshCw,
  Terminal,
  Trash2,
  Upload,
  CheckCircle2,
  AlertCircle,
  Lock,
  Unlock,
  Search,
} from "lucide-react";
import { encryptFileClient } from "@/lib/crypto-client";
import { theme } from "@/lib/theme";

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
}

interface Quota {
  limit?: string;
  usage?: string;
}

interface LocalFolderNode {
  name: string;
  path: string;
  parentPath: string | null;
  hasChildren: boolean;
}

interface TrackedFolder {
  id: string;
  localPath: string;
  label: string;
  driveFolderId: string | null;
  enabled: boolean;
  lastSyncedAt: string | null;
  fileCount: number;
  status: string;
}

interface SyncLogEntry {
  id: string;
  timestamp: string;
  action: string;
  path: string;
  message: string;
}

function formatBytes(bytes?: string | number) {
  const num = Number(bytes || 0);
  if (!num) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let val = num;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export default function DashboardClient({ username }: { username: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<"drive" | "local" | "agent">("drive");

  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [agentKey, setAgentKey] = useState("");
  const [localTree, setLocalTree] = useState<{
    hostName: string;
    homeDir: string;
    nodes: LocalFolderNode[];
    updatedAt: string | null;
  }>({ hostName: "", homeDir: "", nodes: [], updatedAt: null });
  const [trackedFolders, setTrackedFolders] = useState<TrackedFolder[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);

  const [files, setFiles] = useState<DriveFile[]>([]);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string | null; name: string }[]>([
    { id: null, name: "DriveCloudStorage_Sync" },
  ]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState("");

  const [localParent, setLocalParent] = useState<string | null>(null);
  const [customPath, setCustomPath] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [encryptEnabled, setEncryptEnabled] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [analytics, setAnalytics] = useState<{
    totalFiles: number;
    encryptedFiles: number;
    totalBytes: number;
  }>({ totalFiles: 0, encryptedFiles: 0, totalBytes: 0 });
  const [uploadProgress, setUploadProgress] = useState<{
    fileName: string;
    loaded: number;
    total: number;
    percent: number;
  } | null>(null);
  const uploadXhrRef = useRef<XMLHttpRequest | null>(null);
  const uploadSessionUrlRef = useRef<string | null>(null);

  const currentFolderId = breadcrumbs[breadcrumbs.length - 1]?.id || null;

  const loadAppState = useCallback(async () => {
    const res = await fetch("/api/folders");
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    const data = await res.json();
    setGoogleConnected(Boolean(data.googleConnected));
    setGoogleEmail(data.googleEmail || null);
    setAgentKey(data.agentKey || "");
    setLocalTree(data.localTree || { hostName: "", homeDir: "", nodes: [], updatedAt: null });
    setTrackedFolders(data.trackedFolders || []);
    setSyncLogs(data.syncLogs || []);
    if (data.analytics) setAnalytics(data.analytics);
  }, [router]);

  const loadDriveFiles = useCallback(async (folderId: string | null) => {
    setLoadingDrive(true);
    setDriveError("");
    try {
      const qs = folderId ? `?folderId=${encodeURIComponent(folderId)}` : "";
      const res = await fetch(`/api/drive/files${qs}`);
      const data = await res.json();
      if (!res.ok) {
        setDriveError(data.error || "Unable to load Drive files");
        setFiles([]);
        return;
      }
      setFiles(data.files || []);
      setQuota(data.quota || null);
      if (!folderId && data.rootFolderId) {
        setBreadcrumbs([{ id: data.rootFolderId, name: "DriveCloudStorage_Sync" }]);
      }
    } catch {
      setDriveError("Failed to contact Drive API");
    } finally {
      setLoadingDrive(false);
    }
  }, []);

  useEffect(() => {
    loadAppState();
  }, [loadAppState]);

  useEffect(() => {
    if (googleConnected) {
      loadDriveFiles(currentFolderId);
    }
  }, [googleConnected, currentFolderId, loadDriveFiles]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setDriveError("");

    if (encryptEnabled && !passphrase) {
      setDriveError("Enter an encryption secret before uploading encrypted files.");
      return;
    }

    let uploadPayload: Blob = file;
    let uploadName = file.name;
    let uploadMime = file.type || "application/octet-stream";

    if (encryptEnabled) {
      const encrypted = await encryptFileClient(file, passphrase);
      uploadPayload = encrypted.blob;
      uploadName = encrypted.encryptedName;
      uploadMime = "application/octet-stream";
    }

    setUploadProgress({
      fileName: uploadName,
      loaded: 0,
      total: uploadPayload.size,
      percent: 0,
    });

    try {
      const sessionRes = await fetch("/api/drive/upload-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: uploadName,
          mimeType: uploadMime,
          size: uploadPayload.size,
          parentId: currentFolderId,
        }),
      });
      const sessionData = await sessionRes.json();
      if (!sessionRes.ok || !sessionData.uploadUrl) {
        throw new Error(sessionData.error || "Failed to initialize upload");
      }
      uploadSessionUrlRef.current = sessionData.uploadUrl;

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        uploadXhrRef.current = xhr;
        xhr.open("PUT", sessionData.uploadUrl, true);
        xhr.setRequestHeader("Content-Type", uploadMime);

        xhr.upload.onprogress = (evt) => {
          if (!evt.lengthComputable) return;
          const percent = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
          setUploadProgress({
            fileName: uploadName,
            loaded: evt.loaded,
            total: evt.total,
            percent,
          });
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error(`Drive upload failed (${xhr.status})`));
          }
        };
        xhr.onerror = () => reject(new Error("Network error during upload"));
        xhr.onabort = () => reject(new Error("UPLOAD_CANCELLED"));
        xhr.send(uploadPayload);
      });

      await fetch("/api/drive/upload-session", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: uploadName, size: uploadPayload.size }),
      });

      await Promise.all([loadDriveFiles(currentFolderId), loadAppState()]);
    } catch (err) {
      if (!(err instanceof Error && err.message === "UPLOAD_CANCELLED")) {
        setDriveError(err instanceof Error ? err.message : "Upload failed");
      }
    } finally {
      uploadXhrRef.current = null;
      uploadSessionUrlRef.current = null;
      setUploadProgress(null);
    }
  }

  async function handleDecryptDownload(file: DriveFile) {
    setDriveError("");
    if (!passphrase) {
      setDriveError("Enter your encryption secret to decrypt and download this file.");
      return;
    }
    try {
      const res = await fetch(`/api/drive/decrypt/${file.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Decryption failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name.endsWith(".enc") ? file.name.slice(0, -4) : file.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : "Decryption failed");
    }
  }

  async function handleCancelUpload() {
    const fileName = uploadProgress?.fileName || "file";
    const uploadUrl = uploadSessionUrlRef.current;
    uploadXhrRef.current?.abort();
    if (uploadUrl) {
      await fetch("/api/drive/upload-session", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadUrl, name: fileName }),
      }).catch(() => {});
      await loadAppState();
    }
  }

  async function handleCreateDriveFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    await fetch("/api/drive/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newFolderName.trim(), parentId: currentFolderId }),
    });
    setNewFolderName("");
    await Promise.all([loadDriveFiles(currentFolderId), loadAppState()]);
  }

  async function handleDeleteDriveFile(file: DriveFile) {
    await fetch(
      `/api/drive/files?fileId=${encodeURIComponent(file.id)}&name=${encodeURIComponent(file.name)}`,
      { method: "DELETE" }
    );
    await Promise.all([loadDriveFiles(currentFolderId), loadAppState()]);
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) {
      await loadDriveFiles(currentFolderId);
      return;
    }
    setLoadingDrive(true);
    try {
      const res = await fetch(`/api/drive/search?q=${encodeURIComponent(searchQuery.trim())}`);
      const data = await res.json();
      if (res.ok && Array.isArray(data.files)) {
        setFiles(
          data.files.map((f: { driveFileId: string; name: string; mimeType: string; size?: number; modifiedTime?: string }) => ({
            id: f.driveFileId,
            name: f.name,
            mimeType: f.mimeType,
            size: f.size ? String(f.size) : undefined,
            modifiedTime: f.modifiedTime,
          }))
        );
      }
    } finally {
      setLoadingDrive(false);
    }
  }

  async function handleToggleTrack(localPath: string, label?: string) {
    await fetch("/api/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localPath, label }),
    });
    await loadAppState();
  }

  async function handleRemoveTracked(id: string) {
    await fetch(`/api/folders?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadAppState();
  }

  const visibleLocalNodes = localTree.nodes.filter((n) =>
    localParent
      ? n.parentPath === localParent
      : n.parentPath === localTree.homeDir || n.parentPath === null
  );

  const trackedSet = new Set(trackedFolders.filter((f) => f.enabled).map((f) => f.localPath));

  return (
    <div className={theme.layout.page}>
      <header className={theme.layout.header}>
        <div className={`${theme.layout.container} py-3.5 flex flex-wrap items-center justify-between gap-3`}>
          <div className="flex items-center gap-3">
            <div className={theme.badges.iconBox}>
              <HardDrive className="h-5 w-5" />
            </div>
            <div>
              <h1 className={theme.text.title}>Drive Cloud Storage</h1>
              <p className={theme.text.muted}>
                {username}
                {googleConnected && googleEmail ? ` • ${googleEmail}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {quota?.limit && (
              <span className={`hidden sm:inline-flex ${theme.badges.neutral}`}>
                {formatBytes(quota.usage)} / {formatBytes(quota.limit)}
              </span>
            )}
            {!googleConnected ? (
              <a href="/api/google/connect" className={theme.buttons.primary}>
                <Cloud className="h-3.5 w-3.5" />
                Connect Google Drive
              </a>
            ) : (
              <>
                <span className={theme.badges.success}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Drive Connected
                </span>
                <a href="/api/google/connect" className={theme.buttons.secondary}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reconnect
                </a>
              </>
            )}
            <button onClick={handleLogout} className={theme.buttons.secondary}>
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className={theme.layout.main}>
        <div className={theme.nav.segmentedTrack}>
          <button
            onClick={() => setTab("drive")}
            className={tab === "drive" ? theme.nav.segmentedItemActive : theme.nav.segmentedItemIdle}
          >
            <Cloud className="h-3.5 w-3.5" />
            Cloud Drive
          </button>
          <button
            onClick={() => setTab("local")}
            className={tab === "local" ? theme.nav.segmentedItemActive : theme.nav.segmentedItemIdle}
          >
            <Laptop className="h-3.5 w-3.5" />
            Local Folders ({trackedFolders.filter((f) => f.enabled).length})
          </button>
          <button
            onClick={() => setTab("agent")}
            className={tab === "agent" ? theme.nav.segmentedItemActive : theme.nav.segmentedItemIdle}
          >
            <Terminal className="h-3.5 w-3.5" />
            Agent & OS Recovery
          </button>
        </div>

        {tab === "drive" && (
          <section className="space-y-4">
            {!googleConnected ? (
              <div className={`${theme.surfaces.card} p-10 text-center space-y-3`}>
                <AlertCircle className="h-9 w-9 text-status-warning mx-auto" />
                <h2 className={theme.text.title}>Connect Your Google Drive</h2>
                <p className={`${theme.text.body} max-w-md mx-auto`}>
                  Authorize Google Drive once so your remote web interface and local sync agent can mirror and manage your files.
                </p>
                <div className="pt-1">
                  <a href="/api/google/connect" className={theme.buttons.primary}>
                    <Cloud className="h-4 w-4" />
                    Connect Google Drive
                  </a>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-sm">
                    {breadcrumbs.map((b, idx) => (
                      <button
                        key={b.id || idx}
                        onClick={() => setBreadcrumbs(breadcrumbs.slice(0, idx + 1))}
                        className={theme.text.link}
                      >
                        {idx > 0 ? `/ ${b.name}` : b.name}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <form onSubmit={handleCreateDriveFolder} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="New folder..."
                        className={theme.inputs.compact}
                      />
                      <button type="submit" className={theme.buttons.secondary}>
                        <FolderPlus className="h-3.5 w-3.5" />
                        New Folder
                      </button>
                    </form>

                    <label className={theme.buttons.primary}>
                      <Upload className="h-3.5 w-3.5" />
                      Upload
                      <input type="file" onChange={handleUpload} className="hidden" />
                    </label>

                    <button
                      onClick={() => loadDriveFiles(currentFolderId)}
                      className={theme.buttons.secondary}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingDrive ? "animate-spin" : ""}`} />
                      Refresh
                    </button>
                  </div>
                </div>

                <div className={`${theme.surfaces.cardSubtle} px-4 py-2.5 flex flex-wrap items-center justify-between gap-3`}>
                  <form onSubmit={handleSearch} className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-ink-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Instant DB search..."
                        className={`${theme.inputs.compact} pl-8 w-48 sm:w-64`}
                      />
                    </div>
                    <button type="submit" className={theme.buttons.secondary}>
                      Search
                    </button>
                  </form>
                  <div className={`flex flex-wrap items-center gap-2 text-[11px] ${theme.text.muted}`}>
                    <span>{analytics.totalFiles} indexed</span>
                    <span>•</span>
                    <span>{analytics.encryptedFiles} encrypted</span>
                    <span>•</span>
                    <span>{formatBytes(analytics.totalBytes)}</span>
                  </div>
                </div>

                <div className={`${theme.surfaces.cardSubtle} px-4 py-2.5 flex flex-wrap items-center justify-between gap-3`}>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={encryptEnabled}
                      onChange={(e) => setEncryptEnabled(e.target.checked)}
                      className="rounded border-hairline accent-accent-primary"
                    />
                    <Lock className="h-3.5 w-3.5 text-accent-primary" />
                    Encrypt uploads (AES-256-GCM)
                  </label>
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Enter secret passphrase for encrypt / decrypt..."
                    className={`${theme.inputs.compact} w-full sm:w-72`}
                  />
                </div>

                {uploadProgress && (
                  <div className={`${theme.surfaces.card} p-4 space-y-2.5`}>
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className={`font-medium truncate ${theme.text.heading}`}>
                        Uploading {uploadProgress.fileName}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className={theme.text.muted}>
                          {formatBytes(uploadProgress.loaded)} / {formatBytes(uploadProgress.total)} (
                          {uploadProgress.percent}%)
                        </span>
                        <button
                          type="button"
                          onClick={handleCancelUpload}
                          className={theme.buttons.dangerGhost}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                    <div className={theme.progress.track}>
                      <div
                        className={theme.progress.fill}
                        style={{ width: `${uploadProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {driveError && <div className={theme.badges.dangerBox}>{driveError}</div>}

                <div className={`${theme.surfaces.card} overflow-hidden`}>
                  <table className="w-full text-left text-sm">
                    <thead className={theme.surfaces.tableHeader}>
                      <tr>
                        <th className="px-5 py-3">Name</th>
                        <th className="px-5 py-3">Size</th>
                        <th className="px-5 py-3">Modified</th>
                        <th className="px-5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {files.length === 0 ? (
                        <tr>
                          <td colSpan={4} className={`px-5 py-10 text-center ${theme.text.muted}`}>
                            {loadingDrive ? "Loading Drive files..." : "This folder is empty."}
                          </td>
                        </tr>
                      ) : (
                        files.map((file) => {
                          const isFolder = file.mimeType === "application/vnd.google-apps.folder";
                          return (
                            <tr key={file.id} className="hover:bg-surface-hover transition-colors">
                              <td className="px-5 py-3">
                                {isFolder ? (
                                  <button
                                    onClick={() =>
                                      setBreadcrumbs([...breadcrumbs, { id: file.id, name: file.name }])
                                    }
                                    className={`inline-flex items-center gap-2.5 ${theme.text.link}`}
                                  >
                                    <Folder className="h-4 w-4" />
                                    {file.name}
                                  </button>
                                ) : (
                                  <span className={`inline-flex items-center gap-2.5 ${theme.text.heading}`}>
                                    <File className="h-4 w-4 text-ink-tertiary" />
                                    {file.name}
                                  </span>
                                )}
                              </td>
                              <td className={`px-5 py-3 ${theme.text.muted}`}>
                                {isFolder ? "Folder" : formatBytes(file.size)}
                              </td>
                              <td className={`px-5 py-3 ${theme.text.muted}`}>
                                {file.modifiedTime
                                  ? new Date(file.modifiedTime).toLocaleString()
                                  : "—"}
                              </td>
                              <td className="px-5 py-3 text-right space-x-2">
                                {!isFolder && file.name.endsWith(".enc") && (
                                  <button
                                    type="button"
                                    onClick={() => handleDecryptDownload(file)}
                                    className={theme.buttons.primary}
                                  >
                                    <Unlock className="h-3 w-3" />
                                    Decrypt
                                  </button>
                                )}
                                {!isFolder && (
                                  <a
                                    href={`/api/drive/download/${file.id}`}
                                    className={theme.buttons.secondary}
                                  >
                                    <Download className="h-3 w-3" />
                                    {file.name.endsWith(".enc") ? "Raw .enc" : "Download"}
                                  </a>
                                )}
                                <button
                                  onClick={() => handleDeleteDriveFile(file)}
                                  className={theme.buttons.dangerGhost}
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {tab === "local" && (
          <section className="grid gap-6 md:grid-cols-2">
            <div className={`${theme.surfaces.card} p-5 space-y-4`}>
              <div className="flex items-center justify-between">
                <div>
                  <h2 className={theme.text.heading}>Host File System</h2>
                  <p className={theme.text.muted}>
                    {localTree.hostName
                      ? `${localTree.hostName} • Updated ${new Date(localTree.updatedAt || "").toLocaleTimeString()}`
                      : "Start the local sync agent to browse host folders remotely."}
                  </p>
                </div>
                {localParent && (
                  <button
                    onClick={() => setLocalParent(null)}
                    className={`text-xs ${theme.text.link}`}
                  >
                    Home Root
                  </button>
                )}
              </div>

              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {visibleLocalNodes.length === 0 ? (
                  <p className={`${theme.text.muted} py-8 text-center`}>
                    No folders indexed at this level yet.
                  </p>
                ) : (
                  visibleLocalNodes.map((node) => {
                    const isTracked = trackedSet.has(node.path);
                    return (
                      <div
                        key={node.path}
                        className={`${theme.surfaces.row} px-3.5 py-2.5 flex items-center justify-between`}
                      >
                        <button
                          onClick={() => setLocalParent(node.path)}
                          className={`inline-flex items-center gap-2.5 text-xs font-medium truncate ${theme.text.link}`}
                        >
                          <Folder className="h-4 w-4 shrink-0" />
                          <span className="truncate">{node.name}</span>
                        </button>
                        <button
                          onClick={() => handleToggleTrack(node.path, node.name)}
                          className={
                            isTracked ? theme.buttons.trackActive : theme.buttons.trackIdle
                          }
                        >
                          {isTracked ? "Tracked" : "Track"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customPath.trim()) return;
                  handleToggleTrack(customPath.trim());
                  setCustomPath("");
                }}
                className="flex gap-2 pt-3 border-t border-hairline"
              >
                <input
                  type="text"
                  value={customPath}
                  onChange={(e) => setCustomPath(e.target.value)}
                  placeholder="/home/user/projects"
                  className={`flex-1 ${theme.inputs.compact}`}
                />
                <button type="submit" className={theme.buttons.primary}>
                  Add Path
                </button>
              </form>
            </div>

            <div className={`${theme.surfaces.card} p-5 space-y-4`}>
              <h2 className={theme.text.heading}>Tracked Sync Folders</h2>
              <div className="space-y-2.5">
                {trackedFolders.length === 0 ? (
                  <p className={`${theme.text.muted} py-8 text-center`}>
                    No folders selected for sync yet.
                  </p>
                ) : (
                  trackedFolders.map((tf) => (
                    <div key={tf.id} className={`${theme.surfaces.cardSubtle} p-3.5 space-y-1.5`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-semibold truncate ${theme.text.heading}`}>
                          {tf.localPath}
                        </span>
                        <button
                          onClick={() => handleRemoveTracked(tf.id)}
                          className={theme.buttons.dangerGhost}
                        >
                          Remove
                        </button>
                      </div>
                      <div className={`flex items-center justify-between text-[11px] ${theme.text.muted}`}>
                        <span>
                          Status: <strong className="text-ink-primary">{tf.status}</strong> •{" "}
                          {tf.fileCount} files
                        </span>
                        <span>
                          {tf.lastSyncedAt
                            ? `Synced ${new Date(tf.lastSyncedAt).toLocaleTimeString()}`
                            : "Waiting for agent"}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}

        {tab === "agent" && (
          <section className="grid gap-6 md:grid-cols-2">
            <div className={`${theme.surfaces.card} p-5 space-y-3.5`}>
              <h2 className={theme.text.heading}>Local Sync Agent Setup</h2>
              <p className={theme.text.muted}>
                Configure <code className="font-mono">agent/.env</code> with these keys to connect your host machine to this web app.
              </p>
              <div className={`${theme.surfaces.codeBlock} space-y-1`}>
                <div>AGENT_API_KEY={agentKey}</div>
                <div>REMOTE_APP_URL=http://localhost:3000</div>
              </div>
              <div className={`${theme.surfaces.codeBlock} space-y-1`}>
                <div className="text-ink-primary font-medium"># Start local sync daemon</div>
                <div>cd agent &amp;&amp; pnpm dev</div>
                <div className="text-ink-primary font-medium pt-2"># Restore onto a fresh OS</div>
                <div>cd agent &amp;&amp; pnpm restore</div>
              </div>
            </div>

            <div className={`${theme.surfaces.card} p-5 space-y-3.5`}>
              <h2 className={theme.text.heading}>Recent Sync Activity</h2>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {syncLogs.length === 0 ? (
                  <p className={`${theme.text.muted} py-8 text-center`}>No sync events yet.</p>
                ) : (
                  syncLogs.map((log) => (
                    <div
                      key={log.id}
                      className={`${theme.surfaces.cardSubtle} px-3.5 py-2 flex items-center justify-between gap-2 text-xs`}
                    >
                      <span className="text-ink-primary truncate">{log.message}</span>
                      <span className={`text-[11px] shrink-0 ${theme.text.muted}`}>
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
