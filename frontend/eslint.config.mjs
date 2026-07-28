import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Where the Supabase client is allowed to be imported.
 *
 * docs/03-Architecture.md §5.0: server actions are the only writer, and RLS is
 * a backstop rather than the primary gate. That trust model only holds while
 * the database client stays on the server — a component that imports it puts a
 * writable connection in the browser and quietly invalidates the whole model.
 *
 * It is also what keeps leaving Supabase a contained job: these four
 * directories are the blast radius, not the app.
 */
const SUPABASE_LAYER = [
  "lib/supabase/**",
  "lib/data/**",
  "lib/auth/**",
  "app/actions/**",
  "proxy.ts",
];

const SUPABASE_IMPORT_MESSAGE =
  "Import Supabase only from lib/supabase, lib/data, lib/auth, app/actions or proxy.ts. " +
  "Reads belong in lib/data, writes in app/actions — see docs/03-Architecture.md §5.0. " +
  "A client component must never hold a database client.";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    ignores: SUPABASE_LAYER,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@supabase/*", "@/lib/supabase", "@/lib/supabase/*"],
              message: SUPABASE_IMPORT_MESSAGE,
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
