import { NextResponse } from "next/server";

export class ApiError extends Error {
  status: number;
  code: string;
  nextAction?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    nextAction?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.nextAction = nextAction;
  }
}

export interface ErrorPayload {
  error: {
    code: string;
    message: string;
    next_action?: string;
  };
}

export function formatErrorBody(error: unknown): {
  status: number;
  body: ErrorPayload;
} {
  if (error instanceof ApiError) {
    const inner: ErrorPayload["error"] = {
      code: error.code,
      message: error.message,
    };
    if (error.nextAction !== undefined) {
      inner.next_action = error.nextAction;
    }
    return { status: error.status, body: { error: inner } };
  }

  return {
    status: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred.",
      },
    },
  };
}

export function errorResponse(error: unknown): NextResponse<ErrorPayload> {
  const { status, body } = formatErrorBody(error);
  return NextResponse.json(body, { status });
}
