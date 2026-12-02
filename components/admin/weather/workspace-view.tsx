"use client";

import { useEffect, useMemo, useState } from "react";

import { TextInput } from "@/components/admin/fields";
import { Badge, EmptyState, PageHeader, Skeleton } from "@/components/admin/ui";

/**
 * The Cumulus organization's Weather Skills workspace, read only: the Cumulus account is an
 * ordinary member, so changes are made on chat.weather-skills.org by the organization's admins.
 */

type SubSkill = { name: string; description: string; enabled: boolean };
type Skill = { id: string; name: string; gitUrl: string; ref: string; commit: string; enabled: boolean; enabledByDefault: boolean; team: boolean; skills: SubSkill[] };
type Tool = { id: string; name: string; description: string; owner: string };
type Model = { id: string; name: string; description: string; base: string; enabled: boolean; enabledByDefault: boolean; owner: string };
type Data = { skills: Skill[]; tools: Tool[]; models: Model[] };

const TABS = [
  { key: "skills", title: "Skills", about: "Skill packages installed from git. Each brings a set of sub-skills the agent can call." },
  { key: "tools", title: "Tools", about: "Every tool the agent can call in this organization's chats." },
  { key: "models", title: "Models", about: "The agents people choose from in Weather Skills." },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export const WEATHER_SKILLS_URL = "https://chat.weather-skills.org";

export function ReadOnlyNote() {
  return (
    <div className="adm-banner tone-info" role="note">
      Read only. The Cumulus account is an ordinary member of the Weather Skills organization, so changes are made on{" "}
      <a href={`${WEATHER_SKILLS_URL}/workspace`} target="_blank" rel="noopener noreferrer">
        chat.weather-skills.org
      </a>{" "}
      by its admins.
    </div>
  );
}

export default function WorkspaceView() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("skills");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let live = true;
    fetch("/api/admin/weather/workspace", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as Partial<Data> & { error?: string };
        if (!live) return;
        if (!response.ok || !body.skills) setError(body.error ?? "Couldn't load the workspace.");
        else setData(body as Data);
      })
      .catch(() => live && setError("No connection. Check your internet and reload the page."));
    return () => {
      live = false;
    };
  }, []);

  const needle = query.trim().toLowerCase();
  const match = (...fields: string[]) => !needle || fields.some((field) => field.toLowerCase().includes(needle));
  const lists = useMemo(
    () => ({
      skills: (data?.skills ?? []).filter((skill) => match(skill.name, skill.gitUrl, ...skill.skills.map((sub) => sub.name))),
      tools: (data?.tools ?? []).filter((tool) => match(tool.name, tool.id, tool.description, tool.owner)),
      models: (data?.models ?? []).filter((model) => match(model.name, model.id, model.description)),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, needle],
  );
  const current = TABS.find((item) => item.key === tab)!;

  return (
    <div className="adm-main-inner">
      <PageHeader title="Workspace" description="The Weather Skill chat's skills, tools and models in the Cumulus organization." />
      <ReadOnlyNote />
      {error ? (
        <div className="adm-banner tone-danger" role="alert">
          {error}
        </div>
      ) : null}

      <div className="adm-tabs" role="tablist" aria-label="Workspace">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`adm-tab${tab === item.key ? " on" : ""}`}
            onClick={() => setTab(item.key)}
          >
            {item.title}
            {data ? <span className="adm-muted"> {data[item.key].length}</span> : null}
          </button>
        ))}
      </div>

      <section className="adm-card adm-section" role="tabpanel" aria-label={current.title}>
        <div className="adm-section-head">
          <div>
            <h2>{current.title}</h2>
            <p>{current.about}</p>
          </div>
        </div>
        <TextInput label="Search" value={query} onChange={setQuery} placeholder={`Find ${current.title.toLowerCase()}`} />

        {!data && !error ? <Skeleton rows={5} /> : null}
        {data && lists[tab].length === 0 ? (
          <EmptyState icon="search" title={needle ? "Nothing matches." : `No ${current.title.toLowerCase()} yet.`} />
        ) : null}

        {data && tab === "skills" && lists.skills.length ? (
          <ul className="adm-list adm-ws-list">
            {lists.skills.map((skill) => (
              <li key={skill.id}>
                <div className="adm-ws-main">
                  <div className="adm-ws-title">
                    <strong>{skill.name}</strong>
                    {skill.enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
                    {skill.enabledByDefault ? <Badge tone="accent">On by default</Badge> : null}
                    {!skill.team ? <Badge>Private</Badge> : null}
                  </div>
                  <span className="adm-muted adm-small">
                    {skill.gitUrl.replace(/^https?:\/\//, "")} · {skill.ref}
                    {skill.commit ? ` @ ${skill.commit}` : ""}
                  </span>
                  {skill.skills.length ? (
                    <details className="adm-ws-subs">
                      <summary>{skill.skills.length} sub-skills</summary>
                      <ul>
                        {skill.skills.map((sub) => (
                          <li key={sub.name}>
                            <code>{sub.name}</code>
                            {!sub.enabled ? <Badge>Off</Badge> : null}
                            {sub.description ? <span className="adm-muted"> {sub.description}</span> : null}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {data && tab === "tools" && lists.tools.length ? (
          <div className="adm-ws-table">
            <table className="adm-table">
              <thead>
                <tr>
                  <th scope="col">Tool</th>
                  <th scope="col">What it does</th>
                  <th scope="col">Added by</th>
                </tr>
              </thead>
              <tbody>
                {lists.tools.map((tool) => (
                  <tr key={tool.id}>
                    <td>
                      <code>{tool.name}</code>
                    </td>
                    <td className="adm-muted">{tool.description}</td>
                    <td className="adm-muted">{tool.owner}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {data && tab === "models" && lists.models.length ? (
          <ul className="adm-list adm-ws-list">
            {lists.models.map((model) => (
              <li key={model.id}>
                <div className="adm-ws-main">
                  <div className="adm-ws-title">
                    <strong>{model.name}</strong>
                    {model.enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
                    {model.enabledByDefault ? <Badge tone="accent">On by default</Badge> : null}
                  </div>
                  <span className="adm-muted adm-small">
                    <code>{model.id}</code>
                    {model.base ? ` · based on ${model.base}` : ""}
                    {model.owner ? ` · by ${model.owner}` : ""}
                  </span>
                  {model.description ? <span className="adm-muted">{model.description}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
