import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/lib/database.types";

/**
 * The cookie interface in @supabase/ssr is a union of the old and new shapes,
 * so an inline callback gets no contextual type. Naming it keeps the build
 * honest under `strict`.
 */
type CookieRecord = { name: string; value: string; options?: Record<string, unknown> };
type CookieWriter = { set: (name: string, value: string, options?: Record<string, unknown>) => void };

/** Request-scoped client that carries the signed-in user, so RLS applies. */
export async function createClient() {
  const store = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => store.getAll().map(({ name, value }) => ({ name, value })),
        setAll: (list: CookieRecord[]) => {
          try {
            const writer = store as unknown as CookieWriter;
            for (const { name, value, options } of list) writer.set(name, value, options);
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // The middleware refreshes the session instead.
          }
        },
      },
    },
  );
}
