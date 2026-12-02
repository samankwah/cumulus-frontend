import type { ChatConfig } from "@/lib/chat/server/config";
import { call } from "@/lib/chat/server/upstream";

import { accountUser, WeatherAdminError } from "./account";

/**
 * The Cumulus organization's Weather Skills workspace and organization, read only. The Cumulus
 * account is an ordinary member: Weather Skills refuses it creating prompts or knowledge bases
 * (401) and managing members or invitations (403), so Cumulus only shows what it can read.
 * Server only.
 */

const enc = encodeURIComponent;

/* Skills ----------------------------------------------------------------------------------------- */

export type SubSkill = { name: string; description: string; enabled: boolean };
export type Skill = {
  id: string;
  name: string;
  gitUrl: string;
  ref: string;
  commit: string;
  enabled: boolean;
  enabledByDefault: boolean;
  team: boolean;
  mine: boolean;
  skills: SubSkill[];
  updatedAt: number;
};

type RawSkill = {
  id: string;
  user_id?: string;
  name?: string;
  git_url?: string;
  git_ref?: string;
  commit_sha?: string;
  visibility?: string;
  enabled?: boolean;
  enabled_by_default?: boolean;
  updated_at?: number;
  skills?: Array<{ name?: string; description?: string; enabled?: boolean }>;
};

export async function listSkills(config: ChatConfig): Promise<Skill[]> {
  const [me, raw] = await Promise.all([accountUser(config), call<RawSkill[]>(config, "/api/v1/skills/")]);
  return (Array.isArray(raw) ? raw : []).map((skill) => ({
    id: skill.id,
    name: skill.name ?? skill.id,
    gitUrl: skill.git_url ?? "",
    ref: skill.git_ref ?? "",
    commit: (skill.commit_sha ?? "").slice(0, 7),
    enabled: skill.enabled !== false,
    enabledByDefault: !!skill.enabled_by_default,
    team: skill.visibility !== "private",
    mine: skill.user_id === me.id,
    skills: (skill.skills ?? []).map((sub) => ({ name: sub.name ?? "", description: sub.description ?? "", enabled: sub.enabled !== false })),
    updatedAt: skill.updated_at ?? 0,
  }));
}

/* Tools and models (read only) ---------------------------------------------------------------- */

export type Tool = { id: string; name: string; description: string; owner: string };

export async function listTools(config: ChatConfig): Promise<Tool[]> {
  const raw = await call<Array<{ id: string; name?: string; meta?: { description?: string } | null; user?: { name?: string } | null }>>(
    config,
    "/api/v1/tools/",
  );
  return (Array.isArray(raw) ? raw : [])
    .map((tool) => ({ id: tool.id, name: tool.name || tool.id, description: tool.meta?.description ?? "", owner: tool.user?.name ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type Model = { id: string; name: string; description: string; base: string; enabled: boolean; enabledByDefault: boolean; owner: string };

export async function listModels(config: ChatConfig): Promise<Model[]> {
  const raw = await call<
    Array<{
      id: string;
      name?: string;
      base_model_id?: string | null;
      meta?: { description?: string } | null;
      enabled?: boolean;
      enabled_by_default?: boolean;
      user?: { name?: string } | null;
    }>
  >(config, "/api/v1/models/");
  return (Array.isArray(raw) ? raw : []).map((model) => ({
    id: model.id,
    name: model.name || model.id,
    description: model.meta?.description ?? "",
    base: model.base_model_id ?? "",
    enabled: model.enabled !== false,
    enabledByDefault: !!model.enabled_by_default,
    owner: model.user?.name ?? "",
  }));
}

/* Organization (read only: the Cumulus account is an ordinary member) ------------------------ */

export type OrgMember = { name: string; role: string; monthlyLimitUsd: number | null; spentUsd: number; you: boolean };
export type OrgDetails = { name: string; monthlyLimitUsd: number | null; spentUsd: number; period: string | null; members: OrgMember[] };

export async function orgDetails(config: ChatConfig): Promise<OrgDetails> {
  if (!config.organizationId) throw new WeatherAdminError("No Weather Skills organization is configured.", 503);
  const [me, raw] = await Promise.all([
    accountUser(config),
    call<{
      name?: string;
      monthly_limit_usd?: number | null;
      usage?: { cost_usd?: number; period?: string } | null;
      members?: Array<{ user_id: string; name?: string; role?: string; monthly_limit_usd?: number | null; usage?: { cost_usd?: number } | null }>;
    }>(config, `/api/v1/organizations/${enc(config.organizationId)}`),
  ]);
  const order: Record<string, number> = { owner: 0, admin: 1, user: 2 };
  return {
    name: raw.name ?? "",
    monthlyLimitUsd: typeof raw.monthly_limit_usd === "number" ? raw.monthly_limit_usd : null,
    spentUsd: raw.usage?.cost_usd ?? 0,
    period: raw.usage?.period ?? null,
    members: (raw.members ?? [])
      .map((member) => ({
        name: member.name ?? "Member",
        role: member.role ?? "user",
        monthlyLimitUsd: typeof member.monthly_limit_usd === "number" ? member.monthly_limit_usd : null,
        spentUsd: member.usage?.cost_usd ?? 0,
        you: member.user_id === me.id,
      }))
      .sort((a, b) => (order[a.role] ?? 3) - (order[b.role] ?? 3) || b.spentUsd - a.spentUsd),
  };
}
