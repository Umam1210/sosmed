"use client";

import { useMemo, useRef, useState } from "react";
import type { DashboardAccounts, Platform, SocialAccount } from "@/lib/types";

const INITIAL_INPUTS = {
  youtube: "GoogleDevelopers",
  tiktok: "tiktok",
  instagram: "instagram"
};

type PlatformKey = keyof typeof INITIAL_INPUTS;

type PlatformResponse = {
  refreshedAt: string;
  platform: PlatformKey;
  account: SocialAccount;
};

function formatNumber(value: number) {
  return new Intl.NumberFormat("id-ID").format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function createIdleAccount(platform: PlatformKey, seed: string): SocialAccount {
  const label = platform === "youtube" ? "YouTube" : platform === "tiktok" ? "TikTok" : "Instagram";

  return {
    platform,
    label,
    usernameLabel: `@${seed.replace(/^@/, "")}`,
    accountName: `${label} siap dicari`,
    avatarUrl: `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(`${platform}-${seed}`)}`,
    totalViews: 0,
    items: [],
    source: "demo",
    note: "Belum ada request. Masukkan username atau channel lalu klik Cari pada card ini."
  };
}

const INITIAL_ACCOUNTS: DashboardAccounts = {
  youtube: createIdleAccount("youtube", INITIAL_INPUTS.youtube),
  tiktok: createIdleAccount("tiktok", INITIAL_INPUTS.tiktok),
  instagram: createIdleAccount("instagram", INITIAL_INPUTS.instagram)
};

function StatusBadge({
  children,
  variant = "default"
}: {
  children: React.ReactNode;
  variant?: "default" | "success" | "warning";
}) {
  return <span className={`badge badge-${variant}`}>{children}</span>;
}

function getSourceMeta(source: SocialAccount["source"]) {
  if (source === "live") {
    return { label: "Live data", variant: "success" as const };
  }

  if (source === "partial") {
    return { label: "Partial live", variant: "default" as const };
  }

  return { label: "Siap dicari", variant: "warning" as const };
}

function SummaryStat({
  label,
  value,
  helper
}: {
  label: string;
  value: string;
  helper: string;
}) {
  return (
    <div className="stat-card">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{helper}</small>
    </div>
  );
}

function ContentPreview({ account, item }: { account: SocialAccount; item: SocialAccount["items"][number] }) {
  if (!item.mediaUrl && !item.thumbnailUrl) {
    return null;
  }

  if (account.platform !== "youtube" && item.mediaType === "video" && item.mediaUrl) {
    return (
      <div className="content-preview">
        <video
          className="content-video"
          controls
          preload="metadata"
          playsInline
          poster={item.thumbnailUrl}
          src={item.mediaUrl}
        />
      </div>
    );
  }

  return (
    <div className="content-preview">
      <img className="content-image" src={item.thumbnailUrl ?? item.mediaUrl} alt={item.title} />
    </div>
  );
}

function getSearchLabel(platform: PlatformKey) {
  if (platform === "youtube") {
    return "YouTube channel";
  }

  if (platform === "tiktok") {
    return "TikTok username";
  }

  return "Instagram username";
}

function getSearchPlaceholder(platform: PlatformKey) {
  if (platform === "youtube") {
    return "contoh: GoogleDevelopers";
  }

  return "contoh: username";
}

function AccountCard({
  account,
  value,
  onChange,
  onSearch,
  isPending
}: {
  account: SocialAccount;
  value: string;
  onChange: (value: string) => void;
  onSearch: () => void;
  isPending: boolean;
}) {
  const sourceMeta = getSourceMeta(account.source);

  return (
    <section className="platform-card">
      <div className="platform-header">
        <div className="platform-header-main">
          <div className={`platform-dot platform-${account.platform}`} />
          <div>
            <p className="platform-label">{account.label}</p>
            <h2>{account.accountName}</h2>
            <div className="platform-badges">
              <StatusBadge variant={sourceMeta.variant}>{sourceMeta.label}</StatusBadge>
              <StatusBadge>{account.usernameLabel}</StatusBadge>
            </div>
          </div>
        </div>
        <img className="avatar" src={account.avatarUrl} alt={account.accountName} />
      </div>

      <div className="card-search">
        <label>
          <span>{getSearchLabel(account.platform)}</span>
          <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={getSearchPlaceholder(account.platform)}
            disabled={isPending}
          />
        </label>
        <button type="button" onClick={onSearch} disabled={isPending}>
          {isPending ? `Memuat ${account.label}...` : `Cari ${account.label}`}
        </button>
      </div>

      {isPending ? (
        <div className="loading-banner" aria-live="polite">
          <span className="loading-spinner" aria-hidden="true" />
          <span>Mengambil data terbaru sambil menjaga request tetap hemat kuota.</span>
        </div>
      ) : null}

      <div className="stats-grid">
        <SummaryStat
          label="Total views"
          value={formatNumber(account.totalViews)}
          helper={account.items.length > 0 ? "Akumulasi akun" : "Belum dimuat"}
        />
        <SummaryStat
          label="Konten terbaru"
          value={formatNumber(account.items.length)}
          helper={account.items.length > 0 ? "5 item terakhir" : "Menunggu pencarian"}
        />
      </div>

      {account.note ? <p className="note">{account.note}</p> : null}

      <div className="content-list">
        {isPending && account.items.length === 0
          ? Array.from({ length: 3 }, (_, index) => (
              <article className="content-item content-item-skeleton" key={`${account.platform}-skeleton-${index}`}>
                <div className="content-rank skeleton-block" />
                <div className="content-preview skeleton-block" />
                <div className="content-body">
                  <div className="skeleton-line skeleton-line-title" />
                  <div className="skeleton-line skeleton-line-text" />
                </div>
                <div className="content-metrics">
                  <div className="skeleton-line skeleton-line-metric" />
                  <div className="skeleton-line skeleton-line-text" />
                </div>
              </article>
            ))
          : account.items.map((item, index) => (
              <article className="content-item" key={item.id}>
                <div className="content-rank">{String(index + 1).padStart(2, "0")}</div>
                <ContentPreview account={account} item={item} />
                <div className="content-body">
                  <h3 className="line-clamp-3">{item.title}</h3>
                  <p>{formatDate(item.publishedAt)}</p>
                </div>
                <div className="content-metrics">
                  <strong>{formatNumber(item.views)}</strong>
                  <span>views</span>
                </div>
              </article>
            ))}
      </div>
    </section>
  );
}

export function SocialDashboard() {
  const [inputs, setInputs] = useState(INITIAL_INPUTS);
  const [accounts, setAccounts] = useState<DashboardAccounts>(INITIAL_ACCOUNTS);
  const [lastSync, setLastSync] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [pendingPlatforms, setPendingPlatforms] = useState<Record<PlatformKey, boolean>>({
    youtube: false,
    tiktok: false,
    instagram: false
  });
  const [loadedPlatforms, setLoadedPlatforms] = useState<Record<PlatformKey, boolean>>({
    youtube: false,
    tiktok: false,
    instagram: false
  });
  const searchedValuesRef = useRef<Record<PlatformKey, string>>({ ...INITIAL_INPUTS });
  const requestControllersRef = useRef<Partial<Record<PlatformKey, AbortController>>>({});

  const accountList = useMemo(() => [accounts.youtube, accounts.tiktok, accounts.instagram], [accounts]);

  async function loadPlatform(platform: PlatformKey, value: string, signal?: AbortSignal) {
    const params = new URLSearchParams({
      platform,
      value
    });
    const response = await fetch(`/api/proxy/social-stats?${params.toString()}`, {
      cache: "no-store",
      signal
    });

    if (!response.ok) {
      throw new Error("Gagal mengambil data dashboard.");
    }

    return (await response.json()) as PlatformResponse;
  }

  function updateInput(key: PlatformKey, value: string) {
    setInputs((current) => ({ ...current, [key]: value }));
  }

  function setPlatformPending(platform: PlatformKey, isPending: boolean) {
    setPendingPlatforms((current) => ({ ...current, [platform]: isPending }));
  }

  async function handleCardSearch(platform: PlatformKey) {
    if (pendingPlatforms[platform]) {
      return;
    }

    requestControllersRef.current[platform]?.abort();
    const controller = new AbortController();
    requestControllersRef.current[platform] = controller;
    setPlatformPending(platform, true);

    try {
      setError("");
      const value = inputs[platform];
      const result = await loadPlatform(platform, value, controller.signal);

      searchedValuesRef.current[platform] = value;
      setAccounts((current) => ({ ...current, [platform]: result.account }));
      setLoadedPlatforms((current) => ({ ...current, [platform]: true }));
      setLastSync(result.refreshedAt);
    } catch (loadError) {
      if (loadError instanceof DOMException && loadError.name === "AbortError") {
        return;
      }

      setError(loadError instanceof Error ? loadError.message : "Terjadi error tidak dikenal.");
    } finally {
      if (requestControllersRef.current[platform] === controller) {
        delete requestControllersRef.current[platform];
      }

      setPlatformPending(platform, false);
    }
  }

  async function handleRefresh() {
    const targets = (Object.keys(loadedPlatforms) as PlatformKey[]).filter((platform) => loadedPlatforms[platform]);

    if (targets.length === 0) {
      return;
    }

    try {
      setError("");

      for (const platform of targets) {
        requestControllersRef.current[platform]?.abort();
        const controller = new AbortController();
        requestControllersRef.current[platform] = controller;
        setPlatformPending(platform, true);

        const result = await loadPlatform(platform, searchedValuesRef.current[platform], controller.signal);
        setAccounts((current) => ({ ...current, [platform]: result.account }));
        setLastSync(result.refreshedAt);

        if (requestControllersRef.current[platform] === controller) {
          delete requestControllersRef.current[platform];
        }

        setPlatformPending(platform, false);
      }
    } catch (loadError) {
      if (!(loadError instanceof DOMException && loadError.name === "AbortError")) {
        setError(loadError instanceof Error ? loadError.message : "Terjadi error tidak dikenal.");
      }

      for (const platform of targets) {
        delete requestControllersRef.current[platform];
        setPlatformPending(platform, false);
      }
    }
  }

  return (
    <main className="page-shell">
      <section className="hero">
        <div className="hero-copy">
          <h1>Pantau views sosial media dari satu antarmuka yang sama.</h1>
        </div>
      </section>
      {error ? <p className="error-banner">{error}</p> : null}

      <section className="dashboard-grid">
        {accountList.map((account) => (
          <AccountCard
            key={account.platform}
            account={account}
            value={inputs[account.platform]}
            onChange={(value) => updateInput(account.platform, value)}
            onSearch={() => void handleCardSearch(account.platform)}
            isPending={pendingPlatforms[account.platform]}
          />
        ))}
      </section>
    </main>
  );
}
