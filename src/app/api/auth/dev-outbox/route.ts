import { NextResponse } from "next/server";
import { getDevEmailOutbox } from "@/lib/auth";

/**
 * Development-only email outbox endpoint for local testing when SMTP credentials are unavailable.
 * Strictly disabled (returns 404) in production.
 */
export async function GET(request: Request): Promise<NextResponse> {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const { searchParams } = new URL(request.url);
  const email = searchParams.get("email") ?? undefined;

  return NextResponse.json(
    {
      success: true,
      data: {
        items: getDevEmailOutbox(email),
      },
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
