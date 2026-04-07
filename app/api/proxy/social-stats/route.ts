import { NextRequest, NextResponse } from "next/server";
import { getInstagramAccount, getTikTokAccount, getYouTubeAccount } from "@/lib/providers";
import type { Platform } from "@/lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const platform = searchParams.get("platform")?.trim() as Platform | undefined;
  const value = searchParams.get("value")?.trim() ?? "";

  if (platform === "youtube") {
    return NextResponse.json({
      refreshedAt: new Date().toISOString(),
      platform,
      account: await getYouTubeAccount(value)
    });
  }

  if (platform === "tiktok") {
    return NextResponse.json({
      refreshedAt: new Date().toISOString(),
      platform,
      account: await getTikTokAccount(value)
    });
  }

  if (platform === "instagram") {
    return NextResponse.json({
      refreshedAt: new Date().toISOString(),
      platform,
      account: await getInstagramAccount(value)
    });
  }

  const youtube = searchParams.get("youtube")?.trim() ?? "";
  const tiktok = searchParams.get("tiktok")?.trim() ?? "";
  const instagram = searchParams.get("instagram")?.trim() ?? "";

  return NextResponse.json({
    refreshedAt: new Date().toISOString(),
    accounts: {
      youtube: await getYouTubeAccount(youtube),
      tiktok: await getTikTokAccount(tiktok),
      instagram: await getInstagramAccount(instagram)
    }
  });
}
