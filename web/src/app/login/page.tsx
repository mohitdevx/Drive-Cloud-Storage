"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, HardDrive } from "lucide-react";
import { theme } from "@/lib/theme";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Login failed");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error while signing in");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={`${theme.layout.page} flex items-center justify-center p-4`}>
      <div className={`w-full max-w-sm ${theme.surfaces.card} p-7`}>
        <div className="flex items-center gap-3.5 mb-6">
          <div className={theme.badges.iconBox}>
            <HardDrive className="h-5 w-5" />
          </div>
          <div>
            <h1 className={theme.text.title}>Drive Cloud Storage</h1>
            <p className={theme.text.muted}>Sign in to access your synced files</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${theme.text.body}`}>
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              required
              className={theme.inputs.field}
            />
          </div>

          <div>
            <label className={`block text-xs font-medium mb-1.5 ${theme.text.body}`}>
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              className={theme.inputs.field}
            />
          </div>

          {error && <p className={theme.badges.dangerBox}>{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className={`w-full ${theme.buttons.primary} py-2.5`}
          >
            <Lock className="h-3.5 w-3.5" />
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
