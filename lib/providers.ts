import type { Platform, SocialAccount, ContentItem } from "@/lib/types";

const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: "YouTube",
  tiktok: "TikTok",
  instagram: "Instagram"
};

const ACCOUNT_CACHE_TTL_MS = 5 * 60 * 1000;
const accountCache = new Map<string, { expiresAt: number; value: SocialAccount }>();
const PROVIDER_RETRY_LIMIT = 2;
const DEFAULT_RETRY_AFTER_MS = 1_500;

class ProviderHttpError extends Error {
  status: number;
  retryAfterMs?: number;

  constructor(message: string, status: number, retryAfterMs?: number) {
    super(message);
    this.name = "ProviderHttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function sanitizeInput(value: string | undefined, fallback: string) {
  const cleaned = (value ?? "").replace(/^@/, "").trim();
  return cleaned || fallback;
}

function buildAccountCacheKey(platform: Platform, rawValue: string, fallback: string) {
  return `${platform}:${sanitizeInput(rawValue, fallback).toLowerCase()}`;
}

function readCachedAccount(cacheKey: string) {
  const entry = accountCache.get(cacheKey);

  if (!entry) {
    return null;
  }

  if (entry.expiresAt <= Date.now()) {
    accountCache.delete(cacheKey);
    return null;
  }

  return entry.value;
}

function writeCachedAccount(cacheKey: string, value: SocialAccount) {
  accountCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + ACCOUNT_CACHE_TTL_MS
  });
}

async function withAccountCache(cacheKey: string, loader: () => Promise<SocialAccount>) {
  const cached = readCachedAccount(cacheKey);

  if (cached) {
    return cached;
  }

  const value = await loader();
  writeCachedAccount(cacheKey, value);
  return value;
}

function buildDemoItems(platform: Platform, username: string): ContentItem[] {
  const seed = [...username].reduce((sum, char) => sum + char.charCodeAt(0), 0);

  return Array.from({ length: 5 }, (_, index) => ({
    id: `${platform}-${username}-${index + 1}`,
    title: `${PLATFORM_LABELS[platform]} post ${index + 1} dari ${username}`,
    views: seed * 150 + (5 - index) * 2121,
    publishedAt: new Date(Date.now() - index * 86_400_000).toISOString()
  }));
}

function buildDemoAccount(platform: Platform, rawUsername: string, note?: string): SocialAccount {
  const username = sanitizeInput(rawUsername, `${platform}_demo`);
  const items = buildDemoItems(platform, username);

  return {
    platform,
    label: PLATFORM_LABELS[platform],
    usernameLabel: `@${username}`,
    accountName: `${PLATFORM_LABELS[platform]} ${username}`,
    avatarUrl: `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(`${platform}-${username}`)}`,
    totalViews: items.reduce((sum, item) => sum + item.views, 0),
    items,
    source: "demo",
    note:
      note ??
      "Proxy provider belum diatur. Dashboard memakai data demo agar alur UI, loading state, dan refresh tetap berjalan."
  };
}

async function fetchJson<T>(url: URL | string, init?: RequestInit): Promise<T> {
  for (let attempt = 0; attempt <= PROVIDER_RETRY_LIMIT; attempt += 1) {
    const response = await fetch(url, init);

    if (!response.ok) {
      const retryAfterHeader = response.headers.get("retry-after");
      const parsedRetryAfter = retryAfterHeader ? Number(retryAfterHeader) : Number.NaN;
      const retryAfterMs = Number.isFinite(parsedRetryAfter) ? parsedRetryAfter * 1000 : undefined;
      const canRetry =
        (response.status === 429 || response.status >= 500) && attempt < PROVIDER_RETRY_LIMIT;

      if (canRetry) {
        await wait(retryAfterMs ?? DEFAULT_RETRY_AFTER_MS * (attempt + 1));
        continue;
      }

      throw new ProviderHttpError(`Request gagal: ${response.status}`, response.status, retryAfterMs);
    }

    const text = await response.text();

    if (!text.trim()) {
      throw new Error("Provider mengembalikan respons kosong.");
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error("Provider mengembalikan JSON yang tidak valid.");
    }
  }

  throw new Error("Provider tidak dapat dihubungi setelah beberapa percobaan.");
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describeProviderError(error: unknown, providerLabel: string) {
  if (error instanceof ProviderHttpError && error.status === 429) {
    const retryInfo = error.retryAfterMs
      ? ` Coba lagi dalam sekitar ${Math.ceil(error.retryAfterMs / 1000)} detik.`
      : "";

    return `Rate limit ${providerLabel} sedang aktif.${retryInfo}`;
  }

  if (error instanceof ProviderHttpError && error.status >= 500) {
    return `${providerLabel} sedang bermasalah di sisi server.`;
  }

  return error instanceof Error ? error.message : `Unknown ${providerLabel} provider error.`;
}

async function resolveYouTubeChannelId(query: string, apiKey: string) {
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.searchParams.set("part", "snippet");
  url.searchParams.set("q", query);
  url.searchParams.set("type", "channel");
  url.searchParams.set("maxResults", "1");
  url.searchParams.set("key", apiKey);

  const search = await fetchJson<{
    items?: Array<{ snippet?: { channelId?: string } }>;
  }>(url);

  const channelId = search.items?.[0]?.snippet?.channelId;

  if (!channelId) {
    throw new Error("Channel YouTube tidak ditemukan.");
  }

  return channelId;
}

async function getYouTubeLiveAccount(rawChannel: string): Promise<SocialAccount> {
  const apiKey = process.env.YOUTUBE_API_KEY;

  if (!apiKey) {
    throw new Error("YOUTUBE_API_KEY belum diatur.");
  }

  const channelQuery = sanitizeInput(rawChannel, "GoogleDevelopers");
  const channelId = await resolveYouTubeChannelId(channelQuery, apiKey);

  const channelUrl = new URL("https://www.googleapis.com/youtube/v3/channels");
  channelUrl.searchParams.set("part", "snippet,statistics");
  channelUrl.searchParams.set("id", channelId);
  channelUrl.searchParams.set("key", apiKey);

  const recentUrl = new URL("https://www.googleapis.com/youtube/v3/search");
  recentUrl.searchParams.set("part", "snippet");
  recentUrl.searchParams.set("channelId", channelId);
  recentUrl.searchParams.set("type", "video");
  recentUrl.searchParams.set("order", "date");
  recentUrl.searchParams.set("maxResults", "5");
  recentUrl.searchParams.set("key", apiKey);

  const [channelData, recentData] = await Promise.all([
    fetchJson<{
      items?: Array<{
        snippet?: {
          title?: string;
          customUrl?: string;
          thumbnails?: { high?: { url?: string }; default?: { url?: string } };
        };
        statistics?: { viewCount?: string };
      }>;
    }>(channelUrl),
    fetchJson<{
      items?: Array<{ id?: { videoId?: string } }>;
    }>(recentUrl)
  ]);

  const channel = channelData.items?.[0];
  const videoIds = recentData.items?.flatMap((item) => (item.id?.videoId ? [item.id.videoId] : [])) ?? [];

  if (!channel || videoIds.length === 0) {
    throw new Error("Data YouTube tidak lengkap.");
  }

  const videosUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
  videosUrl.searchParams.set("part", "snippet,statistics");
  videosUrl.searchParams.set("id", videoIds.join(","));
  videosUrl.searchParams.set("key", apiKey);

  const videosData = await fetchJson<{
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        publishedAt?: string;
        thumbnails?: {
          maxres?: { url?: string };
          standard?: { url?: string };
          high?: { url?: string };
          medium?: { url?: string };
          default?: { url?: string };
        };
      };
      statistics?: { viewCount?: string };
    }>;
  }>(videosUrl);

  return {
    platform: "youtube",
    label: PLATFORM_LABELS.youtube,
    usernameLabel: channel.snippet?.customUrl
      ? `@${channel.snippet.customUrl.replace(/^@/, "")}`
      : `@${channelQuery}`,
    accountName: channel.snippet?.title ?? channelQuery,
    avatarUrl:
      channel.snippet?.thumbnails?.high?.url ??
      channel.snippet?.thumbnails?.default?.url ??
      `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(channelQuery)}`,
    totalViews: Number(channel.statistics?.viewCount ?? 0),
    items: (videosData.items ?? []).map((item) => ({
      id: item.id,
      title: item.snippet?.title ?? "Untitled video",
      views: Number(item.statistics?.viewCount ?? 0),
      publishedAt: item.snippet?.publishedAt ?? new Date().toISOString(),
      mediaType: "image",
      thumbnailUrl:
        item.snippet?.thumbnails?.maxres?.url ??
        item.snippet?.thumbnails?.standard?.url ??
        item.snippet?.thumbnails?.high?.url ??
        item.snippet?.thumbnails?.medium?.url ??
        item.snippet?.thumbnails?.default?.url,
      mediaUrl: `https://www.youtube.com/watch?v=${item.id}`
    })),
    source: "live",
    note: "Data diambil server-side melalui proxy route Next.js."
  };
}

type ProxyEnvConfig = {
  urlEnv: "TIKTOK_PROXY_URL" | "INSTAGRAM_PROXY_URL";
  tokenEnv: "TIKTOK_PROXY_TOKEN" | "INSTAGRAM_PROXY_TOKEN";
  label: string;
};

type ProviderResponse = {
  accountName?: string;
  avatarUrl?: string;
  totalViews?: number;
  items?: Array<{
    id?: string;
    title?: string;
    views?: number;
    publishedAt?: string;
    mediaType?: "image" | "video";
    thumbnailUrl?: string;
    mediaUrl?: string;
  }>;
};

type TikTokOEmbedResponse = {
  author_name?: string;
  author_url?: string;
  html?: string;
  title?: string;
};

type InstagramRapidApiPostNode = {
  id?: string;
  pk?: string;
  code?: string;
  caption?: {
    text?: string;
  };
  taken_at?: number;
  like_count?: number;
  view_count?: number | null;
  image_versions2?: {
    candidates?: Array<{
      url?: string;
      height?: number;
      width?: number;
    }>;
  };
  video_versions?: Array<{
    url?: string;
    height?: number;
    width?: number;
  }> | null;
  media_type?: number;
  owner?: {
    username?: string;
    profile_pic_url?: string;
    full_name?: string;
  };
  user?: {
    username?: string;
    full_name?: string;
    profile_pic_url?: string;
  };
};

type InstagramRapidApiResponse = {
  result?: {
    edges?: Array<{
      node?: InstagramRapidApiPostNode;
      cursor?: string;
    }>;
  };
};

type TikApiProfileResponse = {
  status?: string;
  user?: {
    secUid?: string;
    uniqueId?: string;
    nickname?: string;
    avatarLarger?: string;
    avatarMedium?: string;
    avatarThumb?: string;
  };
  stats?: {
    heart?: number | string;
    heartCount?: number | string;
  };
  userInfo?: {
    user?: {
      secUid?: string;
      uniqueId?: string;
      nickname?: string;
      avatarLarger?: string;
      avatarMedium?: string;
      avatarThumb?: string;
    };
    stats?: {
      heart?: number | string;
      heartCount?: number | string;
    };
  };
};

type TikTokRapidApiInfoResponse = {
  userInfo?: {
    user?: {
      secUid?: string;
      uniqueId?: string;
      nickname?: string;
      avatarLarger?: string;
      avatarMedium?: string;
      avatarThumb?: string;
      signature?: string;
    };
    stats?: {
      followerCount?: number | string;
      heart?: number | string;
      heartCount?: number | string;
      videoCount?: number | string;
    };
  };
};

type TikTokRapidApiPostsResponse = {
  data?: {
    itemList?: Array<{
      id?: string;
      desc?: string;
      createTime?: number | string;
      stats?: {
        playCount?: number | string;
      };
      video?: {
        cover?: string;
        dynamicCover?: string;
        playAddr?: string;
        downloadAddr?: string;
      };
    }>;
  };
};

type TikApiPostsResponse = {
  itemList?: Array<{
    id?: string;
    desc?: string;
    createTime?: number | string;
    stats?: {
      playCount?: number | string;
    };
  }>;
  items?: Array<{
    id?: string;
    desc?: string;
    createTime?: number | string;
    stats?: {
      playCount?: number | string;
    };
  }>;
};

function toNumber(value: number | string | undefined) {
  if (typeof value === "number") {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  return 0;
}

function toIsoDate(value: number | string | undefined) {
  if (typeof value === "number") {
    return new Date(value * 1000).toISOString();
  }

  if (typeof value === "string") {
    const numeric = Number(value);

    if (Number.isFinite(numeric)) {
      return new Date(numeric * 1000).toISOString();
    }

    const parsed = Date.parse(value);

    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  return new Date().toISOString();
}

function pickInstagramImage(node: InstagramRapidApiPostNode) {
  const candidates = node.image_versions2?.candidates ?? [];

  return (
    [...candidates]
      .sort((left, right) => (right.width ?? 0) * (right.height ?? 0) - (left.width ?? 0) * (left.height ?? 0))
      .find((candidate) => candidate.url)?.url ?? ""
  );
}

function pickInstagramVideo(node: InstagramRapidApiPostNode) {
  const versions = node.video_versions ?? [];

  return (
    [...versions]
      .sort((left, right) => (right.width ?? 0) * (right.height ?? 0) - (left.width ?? 0) * (left.height ?? 0))
      .find((version) => version.url)?.url ?? ""
  );
}

async function getProxyBackedAccount(
  platform: Platform,
  rawUsername: string,
  env: ProxyEnvConfig
): Promise<SocialAccount> {
  const username = sanitizeInput(rawUsername, `${platform}_demo`);
  const proxyUrl = process.env[env.urlEnv];
  const proxyToken = process.env[env.tokenEnv];

  if (!proxyUrl || !proxyToken) {
    return buildDemoAccount(platform, username);
  }

  try {
    const url = new URL(proxyUrl);
    url.searchParams.set("username", username);

    const data = await fetchJson<ProviderResponse>(url, {
      headers: {
        Authorization: `Bearer ${proxyToken}`
      },
      next: { revalidate: 0 }
    });

    if (!data.items?.length) {
      throw new Error("Proxy tidak mengembalikan item.");
    }

    return {
      platform,
      label: PLATFORM_LABELS[platform],
      usernameLabel: `@${username}`,
      accountName: data.accountName ?? `${PLATFORM_LABELS[platform]} ${username}`,
      avatarUrl:
        data.avatarUrl ??
        `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(`${platform}-${username}`)}`,
      totalViews: Number(data.totalViews ?? 0),
      items: data.items.slice(0, 5).map((item, index) => ({
        id: item.id ?? `${platform}-${username}-${index}`,
        title: item.title ?? `${PLATFORM_LABELS[platform]} post ${index + 1}`,
        views: Number(item.views ?? 0),
        publishedAt: item.publishedAt ?? new Date().toISOString(),
        mediaType: item.mediaType,
        thumbnailUrl: item.thumbnailUrl,
        mediaUrl: item.mediaUrl
      })),
      source: "live",
      note: `Data ${PLATFORM_LABELS[platform]} diteruskan lewat proxy server-side.`
    };
  } catch (error) {
    const message = describeProviderError(error, env.label);
    return buildDemoAccount(platform, username, `Fallback demo aktif. ${message}`);
  }
}

async function getTikTokOEmbedAccount(rawUsername: string): Promise<SocialAccount> {
  const username = sanitizeInput(rawUsername, "tiktok");
  const profileUrl = `https://www.tiktok.com/@${username}`;
  const url = new URL("https://www.tiktok.com/oembed");
  url.searchParams.set("url", profileUrl);

  const data = await fetchJson<TikTokOEmbedResponse>(url, {
    next: { revalidate: 0 }
  });

  const accountName =
    data.author_name?.trim() ||
    data.title?.replace(/'s Creator Profile$/i, "").trim() ||
    `TikTok ${username}`;

  const usernameLabel =
    data.author_url?.match(/@([A-Za-z0-9._]+)/)?.[0] ??
    `@${username}`;

  const items = buildDemoItems("tiktok", username);

  return {
    platform: "tiktok",
    label: PLATFORM_LABELS.tiktok,
    usernameLabel,
    accountName,
    avatarUrl: `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(`tiktok-${username}`)}`,
    totalViews: items.reduce((sum, item) => sum + item.views, 0),
    items,
    source: "partial",
    note:
      "Nama akun diambil dari oEmbed resmi TikTok melalui proxy server-side. Total views dan daftar konten masih memakai fallback terstruktur sampai provider TikTok penuh tersedia."
  };
}

async function getTikApiAccount(rawUsername: string): Promise<SocialAccount> {
  const username = sanitizeInput(rawUsername, "tiktok");
  const apiKey = process.env.TIKTOK_API_KEY;
  const country = process.env.TIKTOK_COUNTRY || "us";

  if (!apiKey) {
    throw new Error("TIKTOK_API_KEY belum diatur.");
  }

  const profileUrl = new URL("https://api.tikapi.io/public/check");
  profileUrl.searchParams.set("username", username);
  profileUrl.searchParams.set("country", country);

  const profile = await fetchJson<TikApiProfileResponse>(profileUrl, {
    headers: {
      Authorization: `Bearer ${apiKey}`
    },
    next: { revalidate: 0 }
  });

  const profileUser = profile.user ?? profile.userInfo?.user;
  const profileStats = profile.stats ?? profile.userInfo?.stats;
  const secUid = profileUser?.secUid;

  if (!secUid) {
    throw new Error("TikAPI tidak mengembalikan secUid.");
  }

  const postsUrl = new URL("https://api.tikapi.io/public/posts");
  postsUrl.searchParams.set("secUid", secUid);
  postsUrl.searchParams.set("count", "5");
  postsUrl.searchParams.set("country", country);

  const posts = await fetchJson<TikApiPostsResponse>(postsUrl, {
    headers: {
      Authorization: `Bearer ${apiKey}`
    },
    next: { revalidate: 0 }
  });

  const postItems = (posts.itemList ?? posts.items ?? []).slice(0, 5);

  if (postItems.length === 0) {
    throw new Error("TikAPI tidak mengembalikan daftar video.");
  }

  return {
    platform: "tiktok",
    label: PLATFORM_LABELS.tiktok,
    usernameLabel: `@${profileUser?.uniqueId ?? username}`,
    accountName: profileUser?.nickname ?? `TikTok ${username}`,
    avatarUrl:
      profileUser?.avatarLarger ??
      profileUser?.avatarMedium ??
      profileUser?.avatarThumb ??
      `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(`tiktok-${username}`)}`,
    totalViews: toNumber(profileStats?.heartCount ?? profileStats?.heart),
    items: postItems.map((item, index) => ({
      id: item.id ?? `tiktok-${username}-${index}`,
      title: item.desc?.trim() || `TikTok post ${index + 1} dari ${username}`,
      views: toNumber(item.stats?.playCount),
      publishedAt: toIsoDate(item.createTime)
    })),
    source: "live",
    note:
      "Data TikTok diambil server-side dari provider TikAPI. Mapping field mengikuti struktur respons publik provider tersebut."
  };
}

async function getTikTokRapidApiAccount(rawUsername: string): Promise<SocialAccount> {
  const username = sanitizeInput(rawUsername, "tiktok");
  const rapidApiKey = process.env.RAPIDAPI_KEY?.trim();
  const rapidApiHost = process.env.TIKTOK_RAPIDAPI_HOST?.trim() || "tiktok-api23.p.rapidapi.com";
  const infoBaseUrl =
    process.env.TIKTOK_RAPIDAPI_INFO_URL?.trim() || `https://${rapidApiHost}/api/user/info`;
  const postsBaseUrl =
    process.env.TIKTOK_RAPIDAPI_POSTS_URL?.trim() || `https://${rapidApiHost}/api/user/posts`;

  if (!rapidApiKey) {
    throw new Error("RAPIDAPI_KEY belum diatur.");
  }

  const infoUrl = new URL(infoBaseUrl);
  infoUrl.searchParams.set("uniqueId", username);

  const info = await fetchJson<TikTokRapidApiInfoResponse>(infoUrl, {
    headers: {
      "Content-Type": "application/json",
      "x-rapidapi-host": rapidApiHost,
      "x-rapidapi-key": rapidApiKey
    },
    next: { revalidate: 0 }
  });

  const user = info.userInfo?.user;
  const stats = info.userInfo?.stats;
  const secUid = user?.secUid;

  if (!secUid) {
    throw new Error("RapidAPI TikTok tidak mengembalikan secUid.");
  }

  const postsUrl = new URL(postsBaseUrl);
  postsUrl.searchParams.set("secUid", secUid);
  postsUrl.searchParams.set("count", "5");
  postsUrl.searchParams.set("cursor", "0");

  const posts = await fetchJson<TikTokRapidApiPostsResponse>(postsUrl, {
    headers: {
      "Content-Type": "application/json",
      "x-rapidapi-host": rapidApiHost,
      "x-rapidapi-key": rapidApiKey
    },
    next: { revalidate: 0 }
  });

  const postItems = (posts.data?.itemList ?? []).slice(0, 5);

  if (postItems.length === 0) {
    throw new Error("RapidAPI TikTok tidak mengembalikan daftar video.");
  }

  return {
    platform: "tiktok",
    label: PLATFORM_LABELS.tiktok,
    usernameLabel: `@${user?.uniqueId ?? username}`,
    accountName: user?.nickname ?? `TikTok ${username}`,
    avatarUrl:
      user?.avatarLarger ??
      user?.avatarMedium ??
      user?.avatarThumb ??
      `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(`tiktok-${username}`)}`,
    totalViews: toNumber(stats?.heartCount ?? stats?.heart),
    items: postItems.map((item, index) => ({
      id: item.id ?? `tiktok-${username}-${index}`,
      title: item.desc?.trim() || `TikTok post ${index + 1} dari ${user?.uniqueId ?? username}`,
      views: toNumber(item.stats?.playCount),
      publishedAt: toIsoDate(item.createTime),
      mediaType: "video",
      thumbnailUrl: item.video?.dynamicCover ?? item.video?.cover,
      mediaUrl: item.video?.playAddr ?? item.video?.downloadAddr
    })),
    source: "live",
    note:
      "Data TikTok diambil server-side dari RapidAPI, termasuk thumbnail dan video post terbaru."
  };
}

export async function getYouTubeAccount(rawChannel: string): Promise<SocialAccount> {
  return withAccountCache(buildAccountCacheKey("youtube", rawChannel, "GoogleDevelopers"), async () => {
    try {
      return await getYouTubeLiveAccount(rawChannel);
    } catch (error) {
      const message = describeProviderError(error, "YouTube");
      return buildDemoAccount("youtube", rawChannel, `Fallback demo aktif. ${message}`);
    }
  });
}

export async function getTikTokAccount(rawUsername: string): Promise<SocialAccount> {
  return withAccountCache(buildAccountCacheKey("tiktok", rawUsername, "tiktok"), async () => {
    const provider = process.env.TIKTOK_PROVIDER?.trim().toLowerCase();
    const proxyUrl = process.env.TIKTOK_PROXY_URL;
    const proxyToken = process.env.TIKTOK_PROXY_TOKEN;

    if (provider === "rapidapi") {
      try {
        return await getTikTokRapidApiAccount(rawUsername);
      } catch (error) {
        try {
          const partial = await getTikTokOEmbedAccount(rawUsername);
          return {
            ...partial,
            note: `RapidAPI TikTok belum berhasil dipakai. ${describeProviderError(error, "RapidAPI TikTok")} Profil publik tetap diambil dari TikTok.`
          };
        } catch (oembedError) {
          const message = describeProviderError(error, "RapidAPI TikTok");
          const fallbackMessage = describeProviderError(oembedError, "TikTok fallback");
          return buildDemoAccount("tiktok", rawUsername, `Fallback demo aktif. ${message} ${fallbackMessage}`);
        }
      }
    }

    if (provider === "tikapi") {
      try {
        return await getTikApiAccount(rawUsername);
      } catch (error) {
        try {
          const partial = await getTikTokOEmbedAccount(rawUsername);
          return {
            ...partial,
            note: `TikAPI belum berhasil dipakai. ${describeProviderError(error, "TikAPI")} Profil publik tetap diambil dari TikTok.`
          };
        } catch (oembedError) {
          const message = describeProviderError(error, "TikAPI");
          const fallbackMessage = describeProviderError(oembedError, "TikTok fallback");
          return buildDemoAccount("tiktok", rawUsername, `Fallback demo aktif. ${message} ${fallbackMessage}`);
        }
      }
    }

    if (proxyUrl && proxyToken) {
      return getProxyBackedAccount("tiktok", rawUsername, {
        urlEnv: "TIKTOK_PROXY_URL",
        tokenEnv: "TIKTOK_PROXY_TOKEN",
        label: "TikTok proxy"
      });
    }

    try {
      return await getTikTokOEmbedAccount(rawUsername);
    } catch (error) {
      const message = describeProviderError(error, "TikTok");
      return buildDemoAccount("tiktok", rawUsername, `Fallback demo aktif. ${message}`);
    }
  });
}

export async function getInstagramAccount(rawUsername: string): Promise<SocialAccount> {
  return withAccountCache(buildAccountCacheKey("instagram", rawUsername, "instagram"), async () => {
    const username = sanitizeInput(rawUsername, "instagram");
    const rapidApiKey = process.env.RAPIDAPI_KEY?.trim();
    const rapidApiHost = process.env.INSTAGRAM_RAPIDAPI_HOST?.trim() || "instagram120.p.rapidapi.com";
    const rapidApiUrl =
      process.env.INSTAGRAM_RAPIDAPI_URL?.trim() || `https://${rapidApiHost}/api/instagram/posts`;

    if (rapidApiKey) {
      try {
        const data = await fetchJson<InstagramRapidApiResponse>(rapidApiUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-rapidapi-host": rapidApiHost,
            "x-rapidapi-key": rapidApiKey
          },
          body: JSON.stringify({
            username,
            maxId: ""
          }),
          next: { revalidate: 0 }
        });

        const nodes = (data.result?.edges ?? []).flatMap((edge) => (edge.node ? [edge.node] : [])).slice(0, 5);

        if (nodes.length === 0) {
          throw new Error("RapidAPI Instagram tidak mengembalikan post.");
        }

        const firstNode = nodes[0];
        const owner = firstNode.owner ?? firstNode.user;
        const items = nodes.map((node, index) => {
          const videoUrl = pickInstagramVideo(node);
          const imageUrl = pickInstagramImage(node);

          return {
            id: node.id ?? node.pk ?? node.code ?? `instagram-${username}-${index}`,
            title:
              node.caption?.text?.trim() ||
              `Instagram post ${index + 1} dari ${owner?.username ?? username}`,
            views: toNumber(node.view_count ?? node.like_count),
            publishedAt: toIsoDate(node.taken_at),
            mediaType: videoUrl ? ("video" as const) : ("image" as const),
            thumbnailUrl: imageUrl,
            mediaUrl: videoUrl || imageUrl
          };
        });

        return {
          platform: "instagram",
          label: PLATFORM_LABELS.instagram,
          usernameLabel: `@${owner?.username ?? username}`,
          accountName: owner?.full_name?.trim() || `Instagram ${owner?.username ?? username}`,
          avatarUrl:
            owner?.profile_pic_url ||
            pickInstagramImage(firstNode) ||
            `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(`instagram-${username}`)}`,
          totalViews: items.reduce((sum, item) => sum + item.views, 0),
          items,
          source: "live",
          note:
            "Data Instagram diambil server-side dari RapidAPI. Nilai total memakai akumulasi view_count, dan jika kosong memakai like_count per post."
        };
      } catch (error) {
        const message = describeProviderError(error, "Instagram RapidAPI");
        return buildDemoAccount("instagram", rawUsername, `Fallback demo aktif. ${message}`);
      }
    }

    return getProxyBackedAccount("instagram", rawUsername, {
      urlEnv: "INSTAGRAM_PROXY_URL",
      tokenEnv: "INSTAGRAM_PROXY_TOKEN",
      label: "Instagram proxy"
    });
  });
}
