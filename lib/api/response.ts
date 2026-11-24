import { NextResponse } from "next/server";

export class AppError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required.") {
    super(message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden.") {
    super(message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found.") {
    super(message, 404);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource conflict.") {
    super(message, 409);
  }
}

export function handleApiError(
  error: unknown,
  context: string,
  fallbackMessage = "Internal server error.",
  fallbackStatus = 500,
): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }

  console.error(`[${context}]`, error);
  const message =
    process.env.NODE_ENV === "production"
      ? fallbackMessage
      : error instanceof Error
        ? error.message
        : fallbackMessage;

  return NextResponse.json({ error: message }, { status: fallbackStatus });
}
