import { getTenantDB } from "@/lib/db";
import { ensureTenantSchema } from "@/lib/db/schema";
import { ValidationError } from "@/lib/api/response";
import { handleInfrastructureGet } from "@/lib/services/infrastructure/queries.service";
import { handleBuilderAction } from "@/lib/services/infrastructure/builder.service";
import { handleOperationsAction } from "@/lib/services/infrastructure/operations.service";

export { handleInfrastructureGet };

export async function handleInfrastructurePost(
  hname: string,
  body: Record<string, unknown>,
  performedBy: string,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const pool = await getTenantDB(hname);
  await ensureTenantSchema(pool, hname);

  const action = String(body?.action ?? "generate");

  const builderResult = await handleBuilderAction(pool, action, body);
  if (builderResult) return builderResult;

  const opsResult = await handleOperationsAction(
    pool,
    hname,
    action,
    body,
    performedBy,
  );
  if (opsResult) return opsResult;

  throw new ValidationError("Unknown action.");
}
