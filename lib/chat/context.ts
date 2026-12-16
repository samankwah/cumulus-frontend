import { z } from "zod";

import type { ChatContext } from "./types";

/**
 * Weather Skills ignores a per-request system prompt, so Cumulus' guidance travels as a marked
 * block in front of the visitor's question. The block is built on the server from validated
 * fields only, and stripped again before a stored question is shown back to the visitor.
 */

const OPEN = "[Cumulus context]";
const CLOSE = "[/Cumulus context]";

const safeText = (max: number) =>
  z
    .string()
    .max(200)
    .transform((value) => value.replace(/[\[\]\r\n<>`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max))
    .optional();

export const chatContextSchema = z
  .object({
    areaName: safeText(80),
    regionName: safeText(80),
    level: z.enum(["district", "region"]).optional(),
    // Ghana and its neighbours, generously.
    latitude: z.number().min(2).max(14).optional(),
    longitude: z.number().min(-6).max(4).optional(),
    runDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}/)
      .transform((value) => value.slice(0, 10))
      .optional(),
    modelLabel: safeText(60),
    layerLabel: safeText(60),
  })
  .strict();

function describe(context: ChatContext | undefined): string | null {
  if (!context) return null;
  const bits: string[] = [];
  if (context.areaName) {
    const level = context.level ? `${context.level}` : "area";
    const region = context.regionName && context.regionName !== context.areaName ? `, ${context.regionName} region` : "";
    bits.push(`${context.areaName} (${level}${region})`);
  }
  if (context.latitude !== undefined && context.longitude !== undefined) {
    const lat = `${Math.abs(context.latitude).toFixed(2)}°${context.latitude >= 0 ? "N" : "S"}`;
    const lon = `${Math.abs(context.longitude).toFixed(2)}°${context.longitude >= 0 ? "E" : "W"}`;
    bits.push(context.areaName ? `centre ${lat}, ${lon}` : `the point ${lat}, ${lon}`);
  }
  if (context.runDate) {
    bits.push(`Cumulus forecast run of ${context.runDate}${context.modelLabel ? ` (${context.modelLabel} model)` : ""}`);
  }
  if (context.layerLabel) bits.push(`map layer "${context.layerLabel}"`);
  if (!bits.length) return null;
  const lines = [`The visitor is looking at: ${bits.join("; ")}.`];
  if (context.runDate) {
    // Answers drifted to another downscaler or an older run while claiming it was "the same one".
    lines.push(
      `Use this forecast unless the visitor asks for another: ${context.modelLabel ? `${context.modelLabel}, ` : ""}issued ${context.runDate}. If you can only load a different model or run, say which in a few words (for example "using the 16 Nov run, the latest I can load"); never say it is the one on the map when it is not.`,
    );
  }
  return lines.join(" ");
}

/** Ghana keeps UTC all year, so the UTC date is the visitor's date. */
function todayLine(now: Date): string {
  return `Today is ${now.toISOString().slice(0, 10)}. "Next 7 days", "this week" and similar mean the days starting today, not the forecast's first days.`;
}

const GUIDANCE = [
  "You are answering inside Cumulus, Ghana's sub-seasonal rainfall forecast website. Visitors include farmers, agricultural extension officers and forecasters.",
  "When a sensible default exists, go ahead with it instead of asking to confirm.",
  "Use sources that cover Ghana well (IMERG, CHIRPS, RFE2, TAHMO, ECMWF) and use Ghanaian place names.",
  "If the visitor names no place, use the place they are looking at, if given.",
  "Name data sources in plain words (for example \"NASA IMERG satellite rainfall\"), not internal skill or tool names, unless the visitor asks how it was done.",
].join(" ");

/** How every answer reads; sent with every question, because follow-ups drift too. */
const STYLE = [
  "Write for a farmer or extension officer reading on a phone, in plain English.",
  "Shape every answer the same way: one or two sentences that answer the question; then at most four short bullets on what it means (where it is wettest or driest, what to do); then one short line starting \"Based on:\" naming the forecast model, its issue date and the period covered.",
  "Do not add a \"Settings I chose\" list or other headings.",
  "Do not mention model versions, checkpoints, which variant you picked, or how the numbers might differ from other map layers, unless the visitor asks how it was made.",
  "Do not add disclaimers such as plotting being hard or the answer possibly being wrong. If something actually failed, say what in one sentence.",
  "End with at most one short follow-up suggestion, phrased as a question, or none.",
].join(" ");

/** Sent with every question, not only the first: follow-ups must stay in scope too. */
const SCOPE = [
  "Cumulus covers Ghana only. Answer only about weather, climate and farming in Ghana.",
  "Mention neighbouring countries only for how they affect Ghana (for example rain moving in from Togo, or harmattan dust).",
  "If the question is about somewhere else or something unrelated, do not fetch data or run any tools: reply in one or two sentences that Weather Skill covers Ghana only, and suggest a similar question about a place in Ghana.",
  // Visitors are the public: they can't fix a missing or expired token, and must never see the workspace's settings.
  "If a data source fails or needs a token, key, secret or other setup you don't have, never ask the visitor to add or paste one and never link to workspace, settings or secrets pages. Say briefly that this forecast can't be loaded in chat right now and that the visitor can see it on the Cumulus map. If you answer from another source instead, name that source plainly.",
].join(" ");

/** Names the files the visitor attached to this question (already in the chat's workspace). */
function attachedLine(paths: string[]): string | null {
  if (!paths.length) return null;
  const names = paths.map((path) => `"${path.replace(/["\r\n]/g, "")}"`).join(", ");
  return `The visitor attached ${paths.length === 1 ? "this file" : "these files"} to the question; they are in this chat's files: ${names}. Read ${paths.length === 1 ? "it" : "them"} when answering. ${FILE_LAYOUT}`;
}

/**
 * Station sheets often carry extra rows above the data (GMet's own put LON and LAT under the
 * station names, with dates as YYYYMMDD), which break a plain table load.
 */
const FILE_LAYOUT = [
  "Before loading a table, look at its first 10 lines and its last few lines to learn the layout.",
  "Rows such as station positions (LON, LAT, elevation) or notes above the data are not readings: use them as metadata and skip them when loading the readings.",
  "Dates may be written as YYYYMMDD. Trailing rows that are all blank are days not yet filled in, not missing reports: say up to which date the data runs.",
].join(" ");

/** The text actually sent upstream for one question. */
export function buildUpstreamQuestion(
  question: string,
  context: ChatContext | undefined,
  firstTurn: boolean,
  now: Date = new Date(),
  attachments: string[] = [],
): string {
  const looking = describe(context);
  const lines = [...(firstTurn ? [GUIDANCE] : []), STYLE, SCOPE, todayLine(now), looking, attachedLine(attachments)];
  const body = lines.filter(Boolean).join("\n");
  return body ? `${OPEN}\n${body}\n${CLOSE}\n\n${question}` : question;
}

/** Removes the context block from a stored question. */
export function stripContextBlock(text: string): string {
  const start = text.indexOf(OPEN);
  if (start !== 0) return text;
  const end = text.indexOf(CLOSE);
  return end === -1 ? text : text.slice(end + CLOSE.length).trimStart();
}
