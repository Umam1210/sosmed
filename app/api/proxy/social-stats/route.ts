import { NextRequest, NextResponse } from "next/server";
import { getInstagramAccount, getTikTokAccount, getYouTubeAccount } from "@/lib/providers";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const youtube = searchParams.get("youtube")?.trim() ?? "";
  const tiktok = searchParams.get("tiktok")?.trim() ?? "";
  const instagram = searchParams.get("instagram")?.trim() ?? "";

  const [youtubeAccount, tiktokAccount, instagramAccount] = await Promise.all([
    getYouTubeAccount(youtube),
    getTikTokAccount(tiktok),
    getInstagramAccount(instagram)
  ]);

  return NextResponse.json({
    refreshedAt: new Date().toISOString(),
    accounts: {
      youtube: youtubeAccount,
      tiktok: tiktokAccount,
      instagram: instagramAccount
    }
  });
}
