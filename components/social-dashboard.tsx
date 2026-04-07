"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { DashboardPayload, SocialAccount } from "@/lib/types";

const INITIAL_INPUTS = {
  youtube: "GoogleDevelopers",
  tiktok: "tiktok",
  instagram: "instagram"
};

type PlatformKey = keyof typeof INITIAL_INPUTS;

const REFRESH_INTERVAL_MS = 60_000;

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
    return { label: "Live via proxy", variant: "success" as const };
  }

  if (source === "partial") {
    return { label: "Partial live", variant: "default" as const };
  }

  return { label: "Demo fallback", variant: "warning" as const };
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
      <img
        className="content-image"
        src={item.thumbnailUrl ?? item.mediaUrl}
        alt={item.title}
      />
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
          />
        </label>
        <button type="button" onClick={onSearch} disabled={isPending}>
          Cari {account.label}
        </button>
      </div>

      <div className="stats-grid">
        <SummaryStat
          label="Total views"
          value={formatNumber(account.totalViews)}
          helper="Akumulasi akun"
        />
        <SummaryStat
          label="Konten terbaru"
          value={formatNumber(account.items.length)}
          helper="5 item terakhir"
        />
      </div>

      {account.note ? <p className="note">{account.note}</p> : null}

      <div className="content-list">
        {account.items.map((item, index) => (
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
  const [query, setQuery] = useState(INITIAL_INPUTS);
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [error, setError] = useState<string>("");
  const [isPending, startTransition] = useTransition();
  const intervalRef = useRef<number | null>(null);

  const accounts = useMemo(() => {
    if (!payload) {
      return [];
    }

    return [payload.accounts.youtube, payload.accounts.tiktok, payload.accounts.instagram];
  }, [payload]);

  useEffect(() => {
    const controller = new AbortController();

    async function load(signal: AbortSignal) {
      try {
        setError("");
        const params = new URLSearchParams(query);
        const response = await fetch(`/api/proxy/social-stats?${params.toString()}`, {
          cache: "no-store",
          signal
        });

        if (!response.ok) {
          throw new Error("Gagal mengambil data dashboard.");
        }

        const nextPayload = (await response.json()) as DashboardPayload;
        setPayload(nextPayload);
      } catch (loadError) {
        if (!(loadError instanceof DOMException && loadError.name === "AbortError")) {
          setError(loadError instanceof Error ? loadError.message : "Terjadi error tidak dikenal.");
        }
      }
    }

    void load(controller.signal);

    intervalRef.current = window.setInterval(() => {
      void load(controller.signal);
    }, REFRESH_INTERVAL_MS);

    return () => {
      controller.abort();

      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
      }
    };
  }, [query]);

  function updateInput(key: PlatformKey, value: string) {
    setInputs((current) => ({ ...current, [key]: value }));
  }

  function handleCardSearch(platform: PlatformKey) {
    startTransition(() =>
      setQuery((current) => ({
        ...current,
        [platform]: inputs[platform]
      }))
    );
  }

  function handleRefresh() {
    startTransition(() => setQuery((current) => ({ ...current })));
  }

  return (
    <main className="page-shell">
      <section className="hero">
        <div className="hero-copy">
          <h1>Pantau views sosial media dari satu antarmuka yang sama.</h1>
        </div>
      </section>

      <section className="meta-strip">
        <div>
          <span>Status</span>
          <strong>{isPending ? "Memuat..." : "Aktif"}</strong>
        </div>
        <div>
          <span>Mode akses</span>
          <strong>Server proxy</strong>
        </div>
        <div>
          <span>Aksi</span>
          <button type="button" className="meta-refresh" onClick={handleRefresh} disabled={isPending}>
            Refresh Semua
          </button>
        </div>
      </section>

      {error ? <p className="error-banner">{error}</p> : null}

      <section className="dashboard-grid">
        {accounts.map((account) => (
          <AccountCard
            key={account.platform}
            account={account}
            value={inputs[account.platform]}
            onChange={(value) => updateInput(account.platform, value)}
            onSearch={() => handleCardSearch(account.platform)}
            isPending={isPending}
          />
        ))}
      </section>
    </main>
  );
}
