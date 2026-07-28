import type { z } from "zod";

/**
 * The shape every server action returns to `useActionState`.
 *
 * `error` is a sentence shown to the person; `fieldErrors` marks individual
 * inputs. Neither ever carries raw Postgres or Supabase text — PRD §6 requires
 * blocked actions to explain themselves in plain language.
 */
export type FormState = {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  message?: string;
  /**
   * Set when the action stopped to ask for an explicit "yes, do it anyway" —
   * the sentence describes what the person is about to lose. The form resubmits
   * with the same fields plus the action's confirm flag.
   */
  confirm?: string;
};

export const idleState: FormState = { ok: false };

/** Generic failure copy for anything we do not want to describe precisely. */
export const GENERIC_ERROR =
  "Something went wrong. Try again in a moment.";

/**
 * The sentence a person sees, with the real cause kept where a developer can
 * find it.
 *
 * The UI must never show driver text (PRD §6), but discarding it entirely means
 * every failure looks identical in the terminal too — a permission problem, a
 * constraint violation and a typo in an RPC name all render as one sentence.
 * `where` is the action name, so a log line points at a specific call.
 */
export function actionFailed(where: string, cause: unknown): FormState {
  console.error(`[action:${where}]`, describeCause(cause));
  return { ok: false, error: GENERIC_ERROR };
}

/**
 * Pull a failure apart into something that survives being logged.
 *
 * Logging the object directly prints `{}` for anything Error-shaped, because
 * `message` and `stack` are non-enumerable — which is exactly how a real
 * failure managed to reach the terminal saying nothing at all. Supabase
 * returns two different shapes here: a PostgrestError carrying `code`,
 * `details` and `hint`, or a plain Error when the request never got that far.
 */
export function describeCause(cause: unknown): unknown {
  if (typeof cause !== "object" || cause === null) return cause;

  const e = cause as Record<string, unknown>;
  const described: Record<string, unknown> = {
    message: typeof e.message === "string" ? e.message : String(cause),
  };

  for (const key of ["code", "details", "hint", "status", "name"]) {
    if (e[key] !== undefined && e[key] !== null) described[key] = e[key];
  }
  if (e.cause) described.cause = String(e.cause);
  if (typeof e.stack === "string") {
    described.stack = e.stack.split("\n").slice(0, 4).join("\n");
  }
  return described;
}

/** Turn a Zod failure into per-field messages for the form. */
export function toFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    fieldErrors[key] ??= issue.message;
  }
  return fieldErrors;
}

/** Parse FormData with a schema, returning either the data or a FormState. */
export function parseForm<T extends z.ZodType>(
  schema: T,
  formData: FormData,
): { success: true; data: z.infer<T> } | { success: false; state: FormState } {
  const result = schema.safeParse(Object.fromEntries(formData));
  if (!result.success) {
    return {
      success: false,
      state: {
        ok: false,
        error: "Check the highlighted fields.",
        fieldErrors: toFieldErrors(result.error),
      },
    };
  }
  return { success: true, data: result.data };
}

/**
 * Only allow same-origin relative paths as a post-login destination, so
 * `?next=` can never be used to bounce someone to another site.
 */
export function safeRedirect(next: string | null | undefined, fallback = "/dashboard") {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  return next;
}
