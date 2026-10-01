import { createInsertSchema } from "drizzle-zod";
import {
  date,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export const transportApplicationsTable = pgTable(
  "transport_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationDate: date("application_date", { mode: "string" }).notNull(),
    applicationTime: text("application_time").notNull(),
    account: text("account").notNull(),
    route: text("route").notNull(),
    expectedOffTime: text("expected_off_time").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull(),
    idempotencyKey: uuid("idempotency_key").notNull(),
  },
  (table) => [
    index("transport_applications_submitted_at_idx").on(table.submittedAt),
    index("transport_applications_route_idx").on(table.route),
    index("transport_applications_expected_off_time_idx").on(
      table.expectedOffTime,
    ),
    uniqueIndex("transport_applications_idempotency_key_idx").on(
      table.idempotencyKey,
    ),
  ],
);

export const transportEmployersTable = pgTable(
  "transport_employers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => transportApplicationsTable.id, { onDelete: "cascade" }),
    employerName: text("employer_name").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("transport_employers_application_id_idx").on(table.applicationId),
    index("transport_employers_status_idx").on(table.status),
  ],
);

export const insertTransportApplicationSchema = createInsertSchema(
  transportApplicationsTable,
).omit({ id: true });
export const insertTransportEmployerSchema = createInsertSchema(
  transportEmployersTable,
).omit({ id: true, createdAt: true, updatedAt: true });

export type InsertTransportApplication = z.infer<
  typeof insertTransportApplicationSchema
>;
export type InsertTransportEmployer = z.infer<
  typeof insertTransportEmployerSchema
>;
export type TransportApplication = typeof transportApplicationsTable.$inferSelect;
export type TransportEmployer = typeof transportEmployersTable.$inferSelect;