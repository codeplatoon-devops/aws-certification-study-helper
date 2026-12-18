import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb";
import type { BankIdentity } from "../../../shared/bankReview.ts";
import {
  buildCohortReport,
  isCohortReporter,
  projectAttemptRow,
  projectProfileRow,
} from "../../../shared/cohortReport.ts";
import { isOfficialBankAttempt } from "../../../shared/readiness.ts";

type AppSyncEvent = {
  fieldName?: string;
  info?: { fieldName?: string };
  identity?: BankIdentity | null;
};

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));

function fieldName(event: AppSyncEvent): string {
  return event.info?.fieldName ?? event.fieldName ?? "";
}

function tableName(envName: string): string {
  const name = process.env[envName]?.trim();
  if (!name) throw new Error("Cohort report is temporarily unavailable.");
  return name;
}

async function scanAll(
  table: string,
  projection: string,
  names: Record<string, string>,
): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: table,
        ProjectionExpression: projection,
        ExpressionAttributeNames: names,
        ExclusiveStartKey: startKey,
      }),
    );
    for (const item of page.Items ?? []) items.push(item);
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return items;
}

function asPublicError(error: unknown): Error {
  const message =
    error instanceof Error ? error.message : "Cohort report failed";
  if (
    message.includes("not authorized") ||
    message.includes("AccessDenied") ||
    message.includes("arn:aws") ||
    message.includes("TableName")
  ) {
    return new Error("The cohort report is temporarily unavailable.");
  }
  return error instanceof Error ? error : new Error(message);
}

export const handler = async (event: AppSyncEvent) => {
  try {
    const name = fieldName(event);
    if (name !== "cohortProgressReport") {
      throw new Error(`Unsupported field: ${name || "unknown"}`);
    }
    if (!isCohortReporter(event.identity)) {
      throw new Error("Only cohort reporters can view this report.");
    }
    const names = { "#owner": "owner", "#scope": "scope" };
    const [attemptRows, profileRows] = await Promise.all([
      scanAll(
        tableName("ATTEMPT_TABLE_NAME"),
        "#owner, scorePercent, #scope, topicsJson, completedAt, payloadJson",
        names,
      ),
      scanAll(
        tableName("STUDENT_PROFILE_TABLE_NAME"),
        "#owner, preferredName, updatedAt",
        { "#owner": "owner" },
      ),
    ]);
    // Same rule as Progress: only verified-bank attempts count. The payload is
    // read only to decide that and is dropped before projection.
    const attempts = attemptRows.flatMap((row) => {
      const payloadJson =
        typeof row.payloadJson === "string" ? row.payloadJson : null;
      if (!isOfficialBankAttempt({ payloadJson })) return [];
      const fact = projectAttemptRow(row);
      return fact ? [fact] : [];
    });
    const profiles = profileRows.flatMap((row) => {
      const fact = projectProfileRow(row);
      return fact ? [fact] : [];
    });
    return buildCohortReport(attempts, profiles);
  } catch (error) {
    throw asPublicError(error);
  }
};
