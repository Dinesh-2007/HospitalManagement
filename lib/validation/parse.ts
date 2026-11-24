import type { z } from "zod";
import { ValidationError } from "@/lib/api/response";

export function parseBody<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const path = firstIssue?.path?.length
      ? `${firstIssue.path.join(".")}: `
      : "";
    const message = firstIssue?.message ?? "Invalid request payload.";
    throw new ValidationError(`${path}${message}`);
  }
  return result.data;
}

export type PaginationParams = {
  limit: number;
  offset: number;
  page: number;
  pageSize: number;
};

export function parsePagination(
  searchParams: URLSearchParams,
  options?: { defaultLimit?: number; maxLimit?: number },
): PaginationParams {
  const defaultLimit = options?.defaultLimit ?? 100;
  const maxLimit = options?.maxLimit ?? 500;

  const rawLimit = searchParams.get("limit") ?? searchParams.get("pageSize");
  const parsedLimit = rawLimit !== null ? Number(rawLimit) : defaultLimit;
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.min(Math.floor(parsedLimit), maxLimit)
      : defaultLimit;

  const rawPage = searchParams.get("page");
  const parsedPage = rawPage !== null ? Number(rawPage) : 1;
  const page =
    Number.isFinite(parsedPage) && parsedPage > 0 ? Math.floor(parsedPage) : 1;

  const rawOffset = searchParams.get("offset");
  const parsedOffset =
    rawOffset !== null ? Number(rawOffset) : (page - 1) * limit;
  const offset =
    Number.isFinite(parsedOffset) && parsedOffset >= 0
      ? Math.floor(parsedOffset)
      : 0;

  return { limit, offset, page, pageSize: limit };
}
