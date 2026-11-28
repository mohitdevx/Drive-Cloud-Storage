import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface LocalFolderNode {
  name: string;
  path: string;
  parentPath: string | null;
  hasChildren: boolean;
}

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".cache",
  "__pycache__",
  ".venv",
  "dist",
  ".Trash",
]);

export function indexLocalFolders(
  rootDir = os.homedir(),
  maxDepth = 3
): LocalFolderNode[] {
  const nodes: LocalFolderNode[] = [];

  function walk(dir: string, parentPath: string | null, depth: number) {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;

      const fullPath = path.join(dir, entry.name);
      let hasChildren = false;
      try {
        const sub = fs.readdirSync(fullPath, { withFileTypes: true });
        hasChildren = sub.some(
          (s) => s.isDirectory() && !s.name.startsWith(".") && !SKIP_DIRS.has(s.name)
        );
      } catch {
        hasChildren = false;
      }

      nodes.push({
        name: entry.name,
        path: fullPath,
        parentPath,
        hasChildren,
      });

      if (depth < maxDepth) {
        walk(fullPath, fullPath, depth + 1);
      }
    }
  }

  walk(rootDir, rootDir, 1);
  return nodes;
}
