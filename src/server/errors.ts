import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function respondError(error: unknown) {
  if (error instanceof HttpError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return Response.json({ error: issue ? [issue.path.join("."), issue.message].filter(Boolean).join(" • ") : "Invalid input." }, { status: 422 });
  }
  if (error && typeof error === "object" && "code" in error) {
    if (error.code === "P2002" || error.code === "P2034") {
      return Response.json({ error: "This operation conflicts with an existing or concurrent change. Refresh and try again." }, { status: 409 });
    }
    if (error.code === "P2025") return Response.json({ error: "Record not found." }, { status: 404 });
  }
  console.error(JSON.stringify({ event: "request_error", type: error instanceof Error ? error.constructor.name : typeof error }));
  return Response.json({ error: "The service could not complete this request." }, { status: 500 });
}
