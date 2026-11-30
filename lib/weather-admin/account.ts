import { getChatConfig, type ChatConfig } from "@/lib/chat/server/config";
import { call } from "@/lib/chat/server/upstream";

/**
 * Account features of chat.weather-skills.org for signed-in Cumulus admins. They act as the Weather
 * Skills account in WEATHER_SKILLS_API_KEY (the same one the public chat uses), in its organization.
 * Server only; reached through /api/admin/weather/*, which require a Cumulus admin session.
 */

export function weatherConfig(): ChatConfig {
  const config = getChatConfig();
  if (!config) throw new WeatherAdminError("The Weather Skills connection is not configured.", 503);
  return config;
}

export class WeatherAdminError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type AccountUser = { id: string; name: string };
let me: { user: AccountUser; at: number } | null = null;

/** The Weather Skills user the key belongs to (cached). */
export async function accountUser(config: ChatConfig): Promise<AccountUser> {
  if (me && Date.now() - me.at < 10 * 60 * 1000) return me.user;
  const result = await call<{ id: string; name: string }>(config, "/api/v1/auths/");
  me = { user: { id: result.id, name: result.name }, at: Date.now() };
  return me.user;
}

export type OrgSummary = {
  id: string;
  name: string;
  role: string;
  monthlyLimitUsd: number | null;
  spentUsd: number;
  period: string | null;
};

type RawOrg = {
  id: string;
  name: string;
  role?: string;
  active?: boolean;
  monthly_limit_usd?: number | null;
  usage?: { period?: string; cost_usd?: number } | null;
};

/** The workspace the chat runs in, with this month's spend. */
export async function orgSummary(config: ChatConfig): Promise<OrgSummary | null> {
  const orgs = await call<RawOrg[]>(config, "/api/v1/organizations/");
  const org = orgs.find((item) => item.id === config.organizationId) ?? orgs.find((item) => item.active) ?? null;
  if (!org) return null;
  return {
    id: org.id,
    name: org.name,
    role: org.role ?? "member",
    monthlyLimitUsd: typeof org.monthly_limit_usd === "number" ? org.monthly_limit_usd : null,
    spentUsd: org.usage?.cost_usd ?? 0,
    period: org.usage?.period ?? null,
  };
}

/** One line per change in the server logs: who did what to which item. */
export function audit(user: { email: string }, action: string, id = "") {
  console.info(`[weather-admin] ${user.email} ${action}${id ? ` ${id}` : ""}`);
}
