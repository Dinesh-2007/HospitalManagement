import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { ValidationError } from "@/lib/api/response";
import { handleInfrastructureGet } from "@/lib/services/infrastructure/queries.service";
import { handleBuilderAction } from "@/lib/services/infrastructure/builder.service";
import { handleOperationsAction } from "@/lib/services/infrastructure/operations.service";
import { publishTenantEvent } from "@/lib/realtime/event-bus";

export { handleInfrastructureGet };

const MAINTENANCE_ACTIONS = new Set(["resetCleaning", "migrateBedIds"]);

function emitInfrastructureEvent(hname: string, action: string): void {
  if (MAINTENANCE_ACTIONS.has(action)) return;
  if (action === "hkClaim" || action === "hkComplete") {
    publishTenantEvent(hname, ["housekeeping", "infrastructure"]);
    return;
  }
  if (action === "discharge") {
    publishTenantEvent(hname, ["infrastructure", "housekeeping", "billing", "consultations"]);
    return;
  }
  if (action === "execute_care_plan") {
    publishTenantEvent(hname, ["care_plans", "vitals"]);
    return;
  }
  publishTenantEvent(hname, ["infrastructure", "housekeeping"]);
}

export async function handleInfrastructurePost(
  hname: string,
  body: Record<string, unknown>,
  performedBy: string,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const action = String(body?.action ?? "generate");

  const builderResult = await handleBuilderAction(pool, action, body);
  if (builderResult) {
    emitInfrastructureEvent(hname, action);
    return builderResult;
  }

  const opsResult = await handleOperationsAction(
    pool,
    hname,
    action,
    body,
    performedBy,
  );
  if (opsResult) {
    emitInfrastructureEvent(hname, action);
    return opsResult;
  }

  throw new ValidationError("Unknown action.");
}
