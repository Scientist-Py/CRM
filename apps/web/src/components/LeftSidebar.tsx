"use client";

import React from "react";
import {
  Archive,
  FileText,
  LogOut,
  Megaphone,
  MessageSquare,
  Moon,
  Settings,
  Star,
  Sun,
  Users
} from "lucide-react";
import type { AuthUser } from "@crm/shared";
import type { NavSection } from "@/lib/types";
import { getInitials } from "@/lib/api";

interface LeftSidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  totalUnread: number;
  themeMode: "light" | "dark";
  onToggleTheme: () => void;
  user: AuthUser;
  onLogout: () => void;
}

export function LeftSidebar({
  activeSection,
  onSelectSection,
  totalUnread,
  themeMode,
  onToggleTheme,
  user,
  onLogout
}: LeftSidebarProps) {
  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: "chats",
      label: "Chats",
      icon: <MessageSquare className="h-5 w-5" />,
      badge: totalUnread > 0 ? totalUnread : undefined
    },
    {
      id: "archived",
      label: "Archived",
      icon: <Archive className="h-5 w-5" />
    },
    {
      id: "starred",
      label: "Starred",
      icon: <Star className="h-5 w-5" />
    },
    {
      id: "contacts",
      label: "Contacts",
      icon: <Users className="h-5 w-5" />
    },
    {
      id: "templates",
      label: "Templates",
      icon: <FileText className="h-5 w-5" />
    },
    {
      id: "campaigns",
      label: "Campaigns",
      icon: <Megaphone className="h-5 w-5" />
    }
  ];

  return (
    <aside
      aria-label="Primary Navigation"
      className="flex h-full w-[60px] shrink-0 flex-col items-center justify-between border-r border-[#e9edef] bg-[#f0f2f5] py-3 dark:border-[#222e35] dark:bg-[#202c33]"
    >
      <div className="flex flex-col items-center gap-1.5">
        {navItems.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              onClick={() => onSelectSection(item.id)}
              className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                active
                  ? "bg-[#d9fdd3] text-[#008069] dark:bg-[#005c4b] dark:text-[#e9edef]"
                  : "text-[#54656f] hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
              }`}
            >
              {item.icon}
              {item.badge !== undefined && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#00a884] px-1 text-[10px] font-semibold text-white">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          title={themeMode === "light" ? "Switch to dark mode" : "Switch to light mode"}
          aria-label="Toggle theme"
          onClick={onToggleTheme}
          className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] transition-colors hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
        >
          {themeMode === "light" ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
        </button>

        <button
          type="button"
          title="Settings & Data Import"
          aria-label="Settings"
          onClick={() => onSelectSection("settings")}
          className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
            activeSection === "settings"
              ? "bg-[#d9fdd3] text-[#008069] dark:bg-[#005c4b] dark:text-[#e9edef]"
              : "text-[#54656f] hover:bg-[#e4e6e9] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          }`}
        >
          <Settings className="h-5 w-5" />
        </button>

        <div
          title={`${user.name} (${user.role})`}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[#008069] text-xs font-semibold text-white"
        >
          {getInitials(user.name)}
        </div>

        <button
          type="button"
          title="Sign out"
          aria-label="Sign out"
          onClick={onLogout}
          className="flex h-8 w-8 items-center justify-center rounded-full text-[#667781] hover:bg-[#e4e6e9] hover:text-red-600 dark:text-[#8696a0] dark:hover:bg-[#2a3942]"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
