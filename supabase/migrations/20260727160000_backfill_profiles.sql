-- ==============================================================================
-- Backfill public.users, and make the signup trigger idempotent
--
-- public.users rows are created only by handle_new_user() on auth.users INSERT
-- (03-Architecture.md §11). That covers every account created after the spine
-- migration ran — and nothing before it. An account that predates the trigger
-- has no profile row, and since trips.owner_id references users(id) NOT NULL,
-- every attempt to create a trip from that account fails on the foreign key
-- rather than on anything the person did.
--
-- Both statements below are safe to run repeatedly.
-- ==============================================================================

-- 1. Give every existing auth user a profile they are missing.
INSERT INTO public.users (id, email, display_name, avatar_url)
SELECT
    u.id,
    u.email,
    COALESCE(
        u.raw_user_meta_data->>'display_name',
        u.raw_user_meta_data->>'full_name',
        split_part(u.email, '@', 1)
    ),
    u.raw_user_meta_data->>'avatar_url'
FROM auth.users u
-- public.users.email is NOT NULL, and auth allows phone-only accounts.
WHERE u.email IS NOT NULL
ON CONFLICT (id) DO NOTHING;

-- 2. Stop the trigger from being able to break signup.
-- Without ON CONFLICT, an id that already has a profile — a backfill racing a
-- signup, or an account recreated with a recycled id — raises inside the
-- trigger, which aborts the auth.users INSERT and fails the registration with
-- an error the person cannot act on.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.users (id, email, display_name, avatar_url)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
        NEW.raw_user_meta_data->>'avatar_url'
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;
