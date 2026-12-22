import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { resolveBackendRoute } from "@/app/lib/api/proxy";

const SESSION_COOKIE_NAME = "xconfess_session";

/** GET /api/data-export/preview - metadata-only authenticated export preview. */
export async function GET(req: NextRequest) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  try {
    const backend = resolveBackendRoute(req, "/data-export/preview");
    const response = await fetch(backend.url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    const data = await response.json().catch(() => ({}));
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json(
      { error: "Backend service unreachable" },
      { status: 503 },
    );
  }
}
