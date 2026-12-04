import { NextResponse } from "next/server";

const noStore = { "Cache-Control": "no-store" };
const githubHandle = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ username: string }> },
) {
  const { username } = await params;
  if (!githubHandle.test(username)) {
    return NextResponse.json({ error: "Invalid handle" }, { status: 400, headers: noStore });
  }

  try {
    const lookup = await fetch(`https://github.com/${username}.png?size=160`, {
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    const location = lookup.headers.get("location");
    if (!location) return new Response(null, { status: 502, headers: noStore });

    const avatarUrl = new URL(location);
    if (avatarUrl.origin !== "https://avatars.githubusercontent.com") {
      return new Response(null, { status: 502, headers: noStore });
    }
    avatarUrl.searchParams.set("refresh", String(Date.now()));

    const avatar = await fetch(avatarUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const contentType = avatar.headers.get("content-type");
    if (!avatar.ok || !contentType?.startsWith("image/")) {
      return new Response(null, { status: 502, headers: noStore });
    }

    return new Response(avatar.body, {
      headers: { ...noStore, "Content-Type": contentType },
    });
  } catch {
    return new Response(null, { status: 502, headers: noStore });
  }
}
