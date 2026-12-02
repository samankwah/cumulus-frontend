"use client";

import { useEffect, useState } from "react";

import { Badge, PageHeader, Skeleton } from "@/components/admin/ui";

import { WEATHER_SKILLS_URL } from "./workspace-view";

/** The Cumulus organization in Weather Skills, read only: its limit, this month's spend, its members. */

type Member = { name: string; role: string; monthlyLimitUsd: number | null; spentUsd: number; you: boolean };
type Org = { name: string; monthlyLimitUsd: number | null; spentUsd: number; period: string | null; members: Member[] };

const usd = (value: number) => `US$${value.toLocaleString("en-GB", { minimumFractionDigits: value < 100 ? 2 : 0, maximumFractionDigits: value < 100 ? 2 : 0 })}`;

const ROLE_TONE: Record<string, "accent" | "warning" | "neutral"> = { owner: "warning", admin: "accent" };

function monthLabel(period: string | null): string {
  if (!period || !/^\d{4}-\d{2}$/.test(period)) return "this month";
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export default function OrganizationView() {
  const [org, setOrg] = useState<Org | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/weather/organization", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as Partial<Org> & { error?: string };
        if (!live) return;
        if (!response.ok || !body.members) setError(body.error ?? "Couldn't load the organization.");
        else setOrg(body as Org);
      })
      .catch(() => live && setError("No connection. Check your internet and reload the page."));
    return () => {
      live = false;
    };
  }, []);

  const share = org?.monthlyLimitUsd ? Math.min(1, org.spentUsd / org.monthlyLimitUsd) : null;

  return (
    <div className="adm-main-inner">
      <PageHeader
        title="Organization"
        description={org ? `${org.name} in Weather Skills: what the Weather Skill chat spends and who is in it.` : "The Cumulus organization in Weather Skills."}
      />
      <div className="adm-banner tone-info" role="note">
        Read only. Members, roles, limits and invitations are managed on{" "}
        <a href={`${WEATHER_SKILLS_URL}`} target="_blank" rel="noopener noreferrer">
          chat.weather-skills.org
        </a>{" "}
        by the organization&apos;s admins.
      </div>
      {error ? (
        <div className="adm-banner tone-danger" role="alert">
          {error}
        </div>
      ) : null}
      {!org && !error ? <Skeleton rows={6} /> : null}

      {org ? (
        <>
          <section className="adm-card adm-section">
            <div className="adm-section-head">
              <div>
                <h2>Spend, {monthLabel(org.period)}</h2>
                <p>Every Weather Skill answer on Cumulus, from visitors and admins alike, is paid from this organization.</p>
              </div>
            </div>
            <p className="adm-ws-spend">
              <strong>{usd(org.spentUsd)}</strong>
              {org.monthlyLimitUsd ? <span className="adm-muted"> of {usd(org.monthlyLimitUsd)} monthly limit</span> : <span className="adm-muted"> (no monthly limit)</span>}
            </p>
            {share !== null ? (
              <div className={`adm-ws-bar${share >= 0.9 ? " is-high" : ""}`} role="img" aria-label={`${Math.round(share * 100)}% of the monthly limit used`}>
                <span style={{ width: `${Math.round(share * 100)}%` }} />
              </div>
            ) : null}
          </section>

          <section className="adm-card adm-section">
            <div className="adm-section-head">
              <div>
                <h2>Members</h2>
                <p>{org.members.length} people. Spend is for {monthLabel(org.period)}.</p>
              </div>
            </div>
            <div className="adm-ws-table">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Role</th>
                    <th scope="col">Monthly limit</th>
                    <th scope="col">Spent</th>
                  </tr>
                </thead>
                <tbody>
                  {org.members.map((member, index) => (
                    <tr key={`${member.name}-${index}`}>
                      <td>
                        {member.name}
                        {member.you ? <span className="adm-muted"> (the Cumulus account)</span> : null}
                      </td>
                      <td>
                        <Badge tone={ROLE_TONE[member.role] ?? "neutral"}>{member.role}</Badge>
                      </td>
                      <td className="adm-muted">{member.monthlyLimitUsd !== null ? usd(member.monthlyLimitUsd) : "Organization limit"}</td>
                      <td>{usd(member.spentUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
