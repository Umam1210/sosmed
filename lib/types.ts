export type Platform = "youtube" | "tiktok" | "instagram";

export type ContentItem = {
  id: string;
  title: string;
  views: number;
  publishedAt: string;
  mediaType?: "image" | "video";
  thumbnailUrl?: string;
  mediaUrl?: string;
};

export type SocialAccount = {
  platform: Platform;
  label: string;
  usernameLabel: string;
  accountName: string;
  avatarUrl: string;
  totalViews: number;
  items: ContentItem[];
  source: "live" | "partial" | "demo";
  note: string;
};

export type DashboardAccounts = {
  youtube: SocialAccount;
  tiktok: SocialAccount;
  instagram: SocialAccount;
};

export type DashboardPayload = {
  refreshedAt: string;
  accounts: DashboardAccounts;
};
