import { resolveBackendRoute } from "@/app/lib/api/proxy";
import { createApiErrorResponse } from "@/lib/apiErrorHandler";
import {
  getOrCreateRequestId,
  requestIdResponseHeaders,
} from "@/app/lib/utils/requestId";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  const backend = resolveBackendRoute(
    request,
    "/confessions/search/discovery/facets?limit=8",
  );

  try {
    const response = await fetch(backend.url, {
      method: "GET",
      headers: { "x-request-id": requestId },
      cache: "no-store",
    });

    if (!response.ok) {
      return createApiErrorResponse(undefined, {
        status: response.status,
        upstreamResponse: response,
        correlationId: requestId,
        fallbackMessage: "Topic suggestions are temporarily unavailable.",
        route: "GET /api/confessions/search/discovery/facets",
      });
    }

    const facets: unknown = await response.json();
    if (!Array.isArray(facets)) {
      return createApiErrorResponse("Invalid topic facets response", {
        status: 502,
        correlationId: requestId,
        fallbackMessage: "Topic suggestions are temporarily unavailable.",
        route: "GET /api/confessions/search/discovery/facets",
      });
    }

    return Response.json(facets, {
      headers: {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=30",
        ...requestIdResponseHeaders(requestId),
      },
    });
  } catch (error) {
    return createApiErrorResponse(error, {
      status: 503,
      correlationId: requestId,
      fallbackMessage: "Topic suggestions are temporarily unavailable.",
      route: "GET /api/confessions/search/discovery/facets",
    });
  }
}
