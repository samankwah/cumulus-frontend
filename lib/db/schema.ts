import { boolean, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------------------------------
 * Admin database (Neon Postgres). Content is stored as one JSON document per section (see
 * lib/content/documents.ts); every save also lands in content_revisions so any earlier version
 * can be restored. A document whose data is null means "use the built-in defaults".
 * ------------------------------------------------------------------------------------------ */

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** "admin" manages users and content; "editor" manages content only. */
  role: text("role").$type<"admin" | "editor">().notNull().default("editor"),
  active: boolean("active").notNull().default(true),
  /** Bumped on password change or deactivation, which signs the user out everywhere. */
  sessionVersion: integer("session_version").notNull().default(1),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

export const contentDocuments = pgTable("content_documents", {
  key: text("key").primaryKey(),
  data: jsonb("data"),
  version: integer("version").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const contentRevisions = pgTable(
  "content_revisions",
  {
    id: serial("id").primaryKey(),
    key: text("key").notNull(),
    data: jsonb("data"),
    version: integer("version").notNull(),
    updatedBy: text("updated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("content_revisions_key_version").on(table.key, table.version)],
);

/**
 * Weather Skill chats each Cumulus admin started in the map's panel, so their sidebar lists only
 * their own chats (every chat lives in the one shared Weather Skills account).
 */
export const weatherChats = pgTable(
  "weather_chats",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("weather_chats_user_chat").on(table.userId, table.chatId)],
);

/** Scheduled tasks each Cumulus admin made in the panel, so the tasks page lists only theirs. */
export const weatherTasks = pgTable(
  "weather_tasks",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    taskId: text("task_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("weather_tasks_user_task").on(table.userId, table.taskId)],
);

export type UserRow = typeof users.$inferSelect;

/* ------------------------------------------------------------------------------------------
 * Public members: visitors who signed up so their Weather Skill chats follow them across
 * devices. Kept apart from `users` (the admins) so a member can never reach the admin panel.
 * ------------------------------------------------------------------------------------------ */

export const members = pgTable("members", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** Null until the member opens the link in their sign-up email; they cannot sign in before. */
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  /** Bumped on password reset, which signs the member out everywhere. */
  sessionVersion: integer("session_version").notNull().default(1),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
});

/** One-time email links (confirm the address, reset the password). Only a hash is stored. */
export const memberTokens = pgTable("member_tokens", {
  id: serial("id").primaryKey(),
  memberId: integer("member_id")
    .notNull()
    .references(() => members.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"verify" | "reset">().notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Weather Skill chats each member started, so their sidebar lists them on any device. */
export const memberChats = pgTable(
  "member_chats",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(),
    title: text("title").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("member_chats_member_chat").on(table.memberId, table.chatId)],
);

/** Questions each member asked per day (UTC), for their daily cap and the usage row. */
export const memberUsage = pgTable(
  "member_usage",
  {
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    questions: integer("questions").notNull().default(0),
  },
  (table) => [uniqueIndex("member_usage_member_day").on(table.memberId, table.day)],
);

export type MemberRow = typeof members.$inferSelect;
