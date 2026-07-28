"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { parseForm, safeRedirect, type FormState } from "@/lib/forms";

/**
 * Authentication actions — fully wired against Supabase.
 *
 * config.toml sets minimum_password_length = 6 and enable_confirmations =
 * false, so a new account is signed in immediately. The public.users profile
 * row is created by the handle_new_user() trigger, not by this code.
 */

const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
  next: z.string().optional(),
});

const signUpSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Tell us what to call you.")
    .max(60, "That name is too long."),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(6, "Use at least 6 characters."),
  next: z.string().optional(),
});

export async function signIn(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(signInSchema, formData);
  if (!parsed.success) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    // The one exception to the generic message below: someone who never
    // confirmed their address is stuck forever unless we say so.
    if (error.code === "email_not_confirmed") {
      return {
        ok: false,
        error:
          "Confirm your email address first — check your inbox for the link we sent.",
      };
    }
    // Otherwise one generic message, deliberately — naming which half was
    // wrong tells an attacker which emails are registered (BRD UC-02).
    return { ok: false, error: "That email and password don't match." };
  }

  revalidatePath("/", "layout");
  redirect(safeRedirect(parsed.data.next));
}

export async function signUp(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(signUpSchema, formData);
  if (!parsed.success) return parsed.state;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      // handle_new_user() reads display_name out of raw_user_meta_data.
      data: { display_name: parsed.data.displayName },
    },
  });

  if (error) {
    if (/already registered|already exists/i.test(error.message)) {
      return {
        ok: false,
        error: "That email already has an account. Sign in instead.",
        fieldErrors: { email: "Already registered." },
      };
    }
    if (/password/i.test(error.message)) {
      return {
        ok: false,
        error: "That password is too weak.",
        fieldErrors: { password: "Use at least 6 characters." },
      };
    }
    return { ok: false, error: "We couldn't create that account. Try again." };
  }

  // The cloud project requires email confirmation (Auth -> Providers -> Email),
  // even though supabase/config.toml disables it for the local stack. When it
  // is on, signUp returns no session — redirecting here would bounce straight
  // back to /login with no explanation.
  if (!data.session) {
    return {
      ok: true,
      message: "confirm-email",
    };
  }

  revalidatePath("/", "layout");
  redirect(safeRedirect(parsed.data.next));
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
