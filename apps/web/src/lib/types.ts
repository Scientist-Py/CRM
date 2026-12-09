export type NavSection =
  | "chats"
  | "archived"
  | "starred"
  | "contacts"
  | "templates"
  | "campaigns"
  | "settings";

export type ChatFilter =
  | "all"
  | "unread"
  | "personal"
  | "business_inquiry"
  | "orders"
  | "archived"
  | "starred";

export interface AppSettingsDTO {
  id: string;
  businessName: string;
  businessProfile: string;
  timezone: string;
  language: string;
  themeMode: "light" | "dark";
  soundNotifications: boolean;
  desktopNotifications: boolean;
}
