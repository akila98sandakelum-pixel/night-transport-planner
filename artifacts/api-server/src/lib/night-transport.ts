import { randomUUID } from "node:crypto";
import { asc, eq, max, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import {
  GetTransportDashboardResponse,
  type TransportRequestInput,
} from "@workspace/api-zod";
import {
  db,
  transportApplicationsTable,
  transportEmployersTable,
} from "@workspace/db";

const TIME_ZONE = "Asia/Colombo";
const CLEANUP_DELAY_MS = 15 * 60 * 60 * 1000;
const MAX_GROUP_SIZE = 4;
const MAX_GROUP_WINDOW_MINUTES = 30;
const REQUEST_CUTOFF_MINUTES = 21 * 60;
const OVERNIGHT_WINDOW_START_MINUTES = 20 * 60 + 30;
const OVERNIGHT_WINDOW_END_MINUTES = 7 * 60;
const MINUTES_PER_DAY = 24 * 60;

const localDateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function getColomboParts(date: Date) {
  return Object.fromEntries(
    localDateTimeFormatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", string>;
}

function getLocalDate(date: Date): string {
  const parts = getColomboParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function getLocalTime(date: Date): string {
  const parts = getColomboParts(date);
  return `${parts.hour}:${parts.minute}`;
}

function isBeforeCutoff(date: Date): boolean {
  const parts = getColomboParts(date);
  return Number(parts.hour) * 60 + Number(parts.minute) < REQUEST_CUTOFF_MINUTES;
}

function minutesSinceMidnight(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function minutesIntoTransportNight(value: string): number {
  const minutes = minutesSinceMidnight(value);
  return minutes <= OVERNIGHT_WINDOW_END_MINUTES
    ? minutes + MINUTES_PER_DAY
    : minutes;
}

function isValidExpectedOffTime(value: string): boolean {
  const minutes = minutesSinceMidnight(value);
  return (
    minutes % 5 === 0 &&
    (minutes >= OVERNIGHT_WINDOW_START_MINUTES ||
      minutes <= OVERNIGHT_WINDOW_END_MINUTES)
  );
}

function displayTime(value: string): string {
  const [hour, minute] = value.split(":").map(Number);
  const suffix = hour >= 12 ? "PM" : "AM";
  const twelveHour = hour % 12 || 12;
  return `${twelveHour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

async function expireIfNeededInTransaction(
  transaction: Parameters<Parameters<typeof db.transaction>[0]>[0],
  now: Date,
): Promise<boolean> {
  const [latest] = await transaction
    .select({ submittedAt: max(transportApplicationsTable.submittedAt) })
    .from(transportApplicationsTable);
  const latestAt = latest?.submittedAt;
  if (!latestAt || latestAt.getTime() + CLEANUP_DELAY_MS > now.getTime()) {
    return false;
  }

  await transaction.delete(transportApplicationsTable);
  return true;
}

export async function cleanupExpiredTransportData(): Promise<boolean> {
  return db.transaction(async (transaction) => {
    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('night_transport_planner'))`,
    );
    return expireIfNeededInTransaction(transaction, new Date());
  });
}

export async function createTransportRequest(
  input: TransportRequestInput,
): Promise<
  | { closed: true }
  | { conflict: true }
  | {
      closed: false;
      applicationId: string;
      submittedAt: Date;
      applicationDate: string;
      applicationTime: string;
      employerCount: number;
    }
> {
  if (!isValidExpectedOffTime(input.expectedOffTime)) {
    throw new Error(
      "Expected off time must be between 8:30 PM and 7:00 AM in 5-minute intervals.",
    );
  }

  const employers = input.employers.map((name) =>
    name.trim().replace(/\s+/g, " "),
  );
  if (employers.some((name) => name.length === 0)) {
    throw new Error("Every employer name must be provided.");
  }
  const uniqueEmployers = [
    ...new Map(employers.map((name) => [name.toLocaleLowerCase(), name])).values(),
  ];
  if (uniqueEmployers.length === 0) {
    throw new Error("At least one employer name is required.");
  }

  return db.transaction(async (transaction) => {
    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('night_transport_planner'))`,
    );
    const submittedAt = new Date();
    await expireIfNeededInTransaction(transaction, submittedAt);

    const [existing] = await transaction
      .select({
        id: transportApplicationsTable.id,
        applicationDate: transportApplicationsTable.applicationDate,
        applicationTime: transportApplicationsTable.applicationTime,
        account: transportApplicationsTable.account,
        route: transportApplicationsTable.route,
        expectedOffTime: transportApplicationsTable.expectedOffTime,
        submittedAt: transportApplicationsTable.submittedAt,
      })
      .from(transportApplicationsTable)
      .where(
        eq(
          transportApplicationsTable.idempotencyKey,
          input.idempotencyKey,
        ),
      );
    if (existing) {
      const existingEmployers = await transaction
        .select({ employerName: transportEmployersTable.employerName })
        .from(transportEmployersTable)
        .where(eq(transportEmployersTable.applicationId, existing.id))
        .orderBy(asc(transportEmployersTable.createdAt));
      const requestMatches =
        existing.account === input.account &&
        existing.route === input.route &&
        existing.expectedOffTime === input.expectedOffTime &&
        JSON.stringify(
          existingEmployers.map((row) =>
            row.employerName.trim().replace(/\s+/g, " ").toLocaleLowerCase(),
          ).sort(),
        ) ===
          JSON.stringify(
            uniqueEmployers.map((name) => name.toLocaleLowerCase()).sort(),
          );
      if (!requestMatches) return { conflict: true };
      return {
        closed: false,
        applicationId: existing.id,
        submittedAt: existing.submittedAt,
        applicationDate: existing.applicationDate,
        applicationTime: existing.applicationTime,
        employerCount: existingEmployers.length,
      };
    }

    if (!isBeforeCutoff(submittedAt)) {
      return { closed: true };
    }

    const applicationId = randomUUID();
    const applicationDate = getLocalDate(submittedAt);
    const applicationTime = getLocalTime(submittedAt);
    await transaction.insert(transportApplicationsTable).values({
      id: applicationId,
      applicationDate,
      applicationTime,
      account: input.account,
      route: input.route,
      expectedOffTime: input.expectedOffTime,
      submittedAt,
      idempotencyKey: input.idempotencyKey,
    });
    await transaction.insert(transportEmployersTable).values(
      uniqueEmployers.map((employerName) => ({
        id: randomUUID(),
        applicationId,
        employerName,
        status: "pending",
      })),
    );

    return {
      closed: false,
      applicationId,
      submittedAt,
      applicationDate,
      applicationTime,
      employerCount: uniqueEmployers.length,
    };
  });
}

export async function updateTransportEmployerStatus(
  employerId: string,
  status: "pending" | "complete",
): Promise<{ employerId: string; status: "pending" | "complete"; updatedAt: Date } | null> {
  return db.transaction(async (transaction) => {
    await transaction.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('night_transport_planner'))`,
    );
    await expireIfNeededInTransaction(transaction, new Date());
    const [updated] = await transaction
      .update(transportEmployersTable)
      .set({ status, updatedAt: new Date() })
      .where(eq(transportEmployersTable.id, employerId))
      .returning({
        employerId: transportEmployersTable.id,
        status: transportEmployersTable.status,
        updatedAt: transportEmployersTable.updatedAt,
      });
    if (!updated) return null;
    return {
      employerId: updated.employerId,
      status: updated.status as "pending" | "complete",
      updatedAt: updated.updatedAt,
    };
  });
}

type FlatRow = {
  employerId: string;
  applicationId: string;
  applicationDate: string;
  applicationTime: string;
  account: string;
  route: string;
  expectedOffTime: string;
  employerName: string;
  status: string;
};

type GroupDraft = {
  groupId: string;
  route: string;
  rows: FlatRow[];
  earliestOffTime: string;
  latestOffTime: string;
};

function buildGroups(rows: FlatRow[]) {
  const groups: GroupDraft[] = [];
  const routes = [...new Set(rows.map((row) => row.route))].sort();

  for (const route of routes) {
    const remaining = rows
      .filter((row) => row.route === route)
      .sort((left, right) => {
        const timeDifference =
          minutesIntoTransportNight(left.expectedOffTime) -
          minutesIntoTransportNight(right.expectedOffTime);
        return (
          timeDifference ||
          left.applicationTime.localeCompare(right.applicationTime) ||
          left.employerName.localeCompare(right.employerName) ||
          left.employerId.localeCompare(right.employerId)
        );
      });

    while (remaining.length > 0) {
      const anchorMinutes = minutesIntoTransportNight(
        remaining[0].expectedOffTime,
      );
      const members = remaining
        .filter(
          (row) =>
            minutesIntoTransportNight(row.expectedOffTime) - anchorMinutes <=
            MAX_GROUP_WINDOW_MINUTES,
        )
        .slice(0, MAX_GROUP_SIZE);
      const memberIds = new Set(members.map((row) => row.employerId));
      for (let index = remaining.length - 1; index >= 0; index -= 1) {
        if (memberIds.has(remaining[index].employerId)) remaining.splice(index, 1);
      }
      const times = members
        .map((row) => row.expectedOffTime)
        .sort(
          (left, right) =>
            minutesIntoTransportNight(left) -
            minutesIntoTransportNight(right),
        );
      const routeSlug = route.toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-");
      groups.push({
        groupId: `${routeSlug}-${members[0].employerId}`,
        route,
        rows: members,
        earliestOffTime: times[0],
        latestOffTime: times[times.length - 1],
      });
    }
  }

  groups.sort(
    (left, right) =>
      minutesIntoTransportNight(left.earliestOffTime) -
        minutesIntoTransportNight(right.earliestOffTime) ||
      left.route.localeCompare(right.route) ||
      left.rows[0].employerName.localeCompare(right.rows[0].employerName) ||
      left.groupId.localeCompare(right.groupId),
  );

  return groups.map((group, index) => {
    const bookingTime = group.latestOffTime;
    return {
      groupId: group.groupId,
      groupNumber: index + 1,
      route: group.route,
      employeeCount: group.rows.length,
      earliestOffTime: group.earliestOffTime,
      latestOffTime: group.latestOffTime,
      bookingTime,
      rows: group.rows.map((row) => ({
        ...row,
        bookingTime,
      })),
    };
  });
}

export async function getTransportDashboard() {
  await cleanupExpiredTransportData();
  const now = new Date();
  const [latest] = await db
    .select({ submittedAt: max(transportApplicationsTable.submittedAt) })
    .from(transportApplicationsTable);
  const records = await db
    .select({
      employerId: transportEmployersTable.id,
      applicationId: transportApplicationsTable.id,
      applicationDate: transportApplicationsTable.applicationDate,
      applicationTime: transportApplicationsTable.applicationTime,
      account: transportApplicationsTable.account,
      route: transportApplicationsTable.route,
      expectedOffTime: transportApplicationsTable.expectedOffTime,
      employerName: transportEmployersTable.employerName,
      status: transportEmployersTable.status,
    })
    .from(transportEmployersTable)
    .innerJoin(
      transportApplicationsTable,
      eq(transportApplicationsTable.id, transportEmployersTable.applicationId),
    )
    .orderBy(
      asc(transportApplicationsTable.expectedOffTime),
      asc(transportEmployersTable.employerName),
    );

  const groups = buildGroups(records);
  const allRows = groups.flatMap((group) => group.rows);
  const pending = allRows.filter((row) => row.status === "pending").length;
  const latestSubmissionAt = latest?.submittedAt ?? null;
  const parts = getColomboParts(now);
  const dashboard = {
    serverNow: now.toISOString(),
    localDate: getLocalDate(now),
    localTime: `${parts.hour}:${parts.minute}:${parts.second}`,
    cutoffTime: "21:00",
    acceptingRequests: isBeforeCutoff(now),
    latestSubmissionAt: latestSubmissionAt?.toISOString() ?? null,
    cleanupAt: latestSubmissionAt
      ? new Date(latestSubmissionAt.getTime() + CLEANUP_DELAY_MS).toISOString()
      : null,
    summary: {
      totalEmployees: allRows.length,
      pending,
      completed: allRows.length - pending,
      transportGroups: groups.length,
    },
    groups,
  };
  return GetTransportDashboardResponse.parse(dashboard);
}

export async function createTransportExcelWorkbook(): Promise<{
  buffer: Buffer;
  localDate: string;
}> {
  const dashboard = await getTransportDashboard();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Night Transport Planner";
  workbook.subject = "Active night transport schedule";
  workbook.created = dashboard.serverNow;
  const worksheet = workbook.addWorksheet("Night Transport", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  worksheet.columns = [
    { header: "Application Date", key: "applicationDate", width: 20 },
    { header: "Application Time", key: "applicationTime", width: 19 },
    { header: "Account", key: "account", width: 18 },
    { header: "Travel Route & Destination", key: "route", width: 28 },
    { header: "Expected Off Time", key: "expectedOffTime", width: 20 },
    { header: "Employer Name", key: "employerName", width: 24 },
    { header: "Booking Time", key: "bookingTime", width: 19 },
    { header: "Status", key: "status", width: 17 },
  ];
  worksheet.autoFilter = { from: "A1", to: "H1" };
  worksheet.getRow(1).height = 28;
  worksheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF183B56" },
    };
    cell.alignment = { vertical: "middle", wrapText: true };
  });

  dashboard.groups.forEach((group, groupIndex) => {
    group.rows.forEach((row, rowIndex) => {
      const exportRow = worksheet.addRow({
        applicationDate: new Date(`${row.applicationDate}T00:00:00`).toLocaleDateString(
          "en-GB",
          { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric" },
        ),
        applicationTime: displayTime(row.applicationTime),
        account: row.account,
        route: row.route,
        expectedOffTime: displayTime(row.expectedOffTime),
        employerName: row.employerName,
        bookingTime: displayTime(row.bookingTime),
        status: row.status === "complete" ? "Complete" : "Pending",
      });
      exportRow.height = 23;
      exportRow.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: {
            argb: groupIndex % 2 === 0 ? "FFEAF2F8" : "FFF4F6F8",
          },
        };
        cell.alignment = { vertical: "middle" };
        cell.border = {
          bottom: { style: "hair", color: { argb: "FFD7E0E8" } },
          ...(rowIndex === 0
            ? { top: { style: "medium", color: { argb: "FF95AABD" } } }
            : {}),
        };
      });
      exportRow.getCell("bookingTime").font = {
        bold: true,
        color: { argb: "FF183B56" },
      };
      const statusCell = exportRow.getCell("status");
      statusCell.font = {
        bold: true,
        color: {
          argb: row.status === "complete" ? "FF17633A" : "FFA12B2B",
        },
      };
      statusCell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: {
          argb: row.status === "complete" ? "FFE4F3E9" : "FFFCE8E6",
        },
      };
    });
  });

  const output = await workbook.xlsx.writeBuffer();
  return { buffer: Buffer.from(output), localDate: dashboard.localDate };
}
