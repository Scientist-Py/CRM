"use client";

import React, { useEffect, useState } from "react";
import type { AuthUser } from "@crm/shared";
import { apiFetch } from "@/lib/api";
import { CafeBrandMark } from "./CafeBrandMark";

interface AuthScreenProps {
  setupRequired: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthScreen({ setupRequired, onAuthenticated }: AuthScreenProps) {
  const [isSetup, setIsSetup] = useState(setupRequired);

  useEffect(() => {
    setIsSetup(setupRequired);
  }, [setupRequired]);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = isSetup ? "/auth/setup" : "/auth/login";
      const body = isSetup ? { email, name, password } : { email, password };
      const res = await apiFetch<{ user: AuthUser }>(endpoint, {
        method: "POST",
        body: JSON.stringify(body)
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
      if (isSetup && err instanceof Error && err.message.includes("already been completed")) {
        setIsSetup(false);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-[#f0f2f5] p-4 dark:bg-[#0b141a]">
      <div className="w-full max-w-md rounded-lg border border-[#e9edef] bg-white p-8 shadow-sm dark:border-[#222e35] dark:bg-[#111b21]">
        <div className="mb-6 flex items-center gap-3">
          <CafeBrandMark size={40} />
          <div>
            <h1 className="text-lg font-semibold text-[#111b21] dark:text-[#e9edef]">
              Chapter One Cafe
            </h1>
            <p className="text-xs text-[#667781] dark:text-[#8696a0]">
              WhatsApp CRM &amp; Messaging Desktop
            </p>
          </div>
        </div>

        <h2 className="mb-1 text-base font-medium text-[#111b21] dark:text-[#e9edef]">
          {isSetup ? "Create Initial Administrator Account" : "Sign in to Workspace"}
        </h2>
        <p className="mb-5 text-xs text-[#667781] dark:text-[#8696a0]">
          {isSetup
            ? "First-time setup: create the primary administrator login for this CRM instance."
            : "Enter your staff credentials to access customer conversations."}
        </p>

        {error && (
          <div className="mb-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isSetup && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#667781] dark:text-[#8696a0]">
                Full Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Tushar Chauhan"
                className="w-full rounded-md border border-[#d1d7db] bg-white px-3 py-2 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#202c33] dark:text-[#e9edef]"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#667781] dark:text-[#8696a0]">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@chapteronecafe.com"
              className="w-full rounded-md border border-[#d1d7db] bg-white px-3 py-2 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#202c33] dark:text-[#e9edef]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#667781] dark:text-[#8696a0]">
              Password
            </label>
            <input
              type="password"
              required
              minLength={isSetup ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSetup ? "Minimum 8 characters" : "Enter password"}
              className="w-full rounded-md border border-[#d1d7db] bg-white px-3 py-2 text-sm text-[#111b21] outline-none focus:border-[#008069] dark:border-[#2a3942] dark:bg-[#202c33] dark:text-[#e9edef]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-[#008069] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#017561] disabled:opacity-60"
          >
            {loading
              ? "Please wait..."
              : isSetup
                ? "Create Admin & Launch CRM"
                : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
