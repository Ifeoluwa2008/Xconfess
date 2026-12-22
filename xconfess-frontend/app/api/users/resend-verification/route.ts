import { createApiErrorResponse } from "@/lib/apiErrorHandler";
import { methodNotAllowedHandlers, resolveBackendRoute } from "@/app/lib/api/proxy";

export async function POST(request: Request) {
  const correlationId =
    request.headers.get("X-Request-ID") ||
    request.headers.get("X-Correlation-ID") ||
    "unknown";

  try {
    const body = await request.json();
    const backend = resolveBackendRoute(request, "/users/resend-verification");
    const response = await fetch(backend.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Request-ID": backend.requestId,
        "X-Correlation-ID": backend.requestId,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.clone().json().catch(async () => ({
        message: await response.text().catch(() => response.statusText),
      }));
      return createApiErrorResponse(error, {
        status: response.status,
        upstreamResponse: response,
        correlationId: backend.requestId,
        route: "POST /api/users/resend-verification",
      });
    }

    return new Response(await response.text(), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "X-Request-ID": backend.requestId,
      },
    });
  } catch (error) {
    return createApiErrorResponse(error, {
      status:
        error instanceof Error && error.message.includes("BACKEND_API_URL")
          ? 503
          : 500,
      correlationId,
      route: "POST /api/users/resend-verification",
    });
  }
}

export const { GET, PUT, PATCH, DELETE } = methodNotAllowedHandlers(["POST"]);
