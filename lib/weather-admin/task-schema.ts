import { z } from "zod";

/** The task form, as the panel sends it. Unknown fields are refused. */
export const taskInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    prompt: z.string().trim().min(1).max(20_000),
    schedule: z.string().trim().max(200),
    team: z.boolean(),
    toolIds: z.array(z.string().min(1).max(200)).max(200).nullable(),
    webSearch: z.boolean(),
    fileReading: z.boolean(),
    email: z.boolean(),
    timeoutMinutes: z.number().int().min(1).max(1440).nullable(),
    runnerType: z.string().max(40).regex(/^[a-z0-9_-]*$/),
  })
  .strict();
