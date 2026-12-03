import { redirect } from "next/navigation";

import { AccountCard } from "@/components/account/account-card";
import { accountsReady } from "@/lib/member/api";
import { currentMember } from "@/lib/member/members";
import { weatherConfig } from "@/lib/weather-admin/account";
import { listSkills, listTools } from "@/lib/weather-admin/workspace";

export const metadata = { title: "Workspace · Cumulus" };

/** What the Weather Skill can use, read only: skills and tools by name and description. */
export default async function MemberWorkspacePage() {
  if (accountsReady() && !(await currentMember())) {
    redirect("/account/login?next=/account/workspace");
  }
  let skills: Awaited<ReturnType<typeof listSkills>> = [];
  let tools: Awaited<ReturnType<typeof listTools>> = [];
  let failed = false;
  try {
    const config = weatherConfig();
    [skills, tools] = await Promise.all([listSkills(config), listTools(config)]);
  } catch (error) {
    console.error("[account workspace]", error);
    failed = true;
  }
  const shown = skills.filter((skill) => skill.enabled && skill.team);
  return (
    <AccountCard title="Workspace" intro="What the Weather Skill can use when it answers you. Read only.">
      {failed ? (
        <p className="adm-muted">Couldn&apos;t load the workspace. Please try again later.</p>
      ) : (
        <div className="adm-stack">
          <section>
            <h2 style={{ fontSize: 15, margin: "0 0 8px" }}>Skills</h2>
            {shown.length ? (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.5 }}>
                {shown.map((skill) => (
                  <li key={skill.id}>
                    <strong>{skill.name}</strong>
                    {skill.skills.filter((sub) => sub.enabled).length ? (
                      <ul style={{ paddingLeft: 16 }}>
                        {skill.skills
                          .filter((sub) => sub.enabled)
                          .map((sub) => (
                            <li key={sub.name}>
                              {sub.name}
                              {sub.description ? <span className="adm-muted"> · {sub.description}</span> : null}
                            </li>
                          ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="adm-muted">No skills listed.</p>
            )}
          </section>
          <section>
            <h2 style={{ fontSize: 15, margin: "0 0 8px" }}>Tools</h2>
            {tools.length ? (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.5 }}>
                {tools.map((tool) => (
                  <li key={tool.id}>
                    <strong>{tool.name}</strong>
                    {tool.description ? <span className="adm-muted"> · {tool.description}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="adm-muted">No tools listed.</p>
            )}
          </section>
        </div>
      )}
    </AccountCard>
  );
}
