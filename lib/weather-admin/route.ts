import { jsonError } from "@/lib/auth/api";
import { UpstreamError } from "@/lib/chat/server/upstream";

import { WeatherAdminError } from "./account";

/** Turns upstream failures into short messages; the details stay in the server logs. */
export function weatherFailure(error: unknown): Response {
  if (error instanceof WeatherAdminError) return jsonError(error.status, error.message);
  if (error instanceof UpstreamError) {
    if (error.status === 404) return jsonError(404, "Not found in Weather Skills. It may have been deleted.");
    if (error.status === 401 || error.status === 403) return jsonError(502, "Weather Skills refused this for the Cumulus account.");
    return jsonError(502, "Weather Skills didn't answer. Please try again.");
  }
  console.error("[weather-admin]", error);
  return jsonError(502, "Weather Skills didn't answer. Please try again.");
}
