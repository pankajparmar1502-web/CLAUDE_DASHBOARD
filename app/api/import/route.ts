import { NextResponse, type NextRequest } from "next/server";
import { getStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = { table?: string; columns?: string[]; rows?: (string | null)[][] };

/**
 * Bulk import used by the admin Import screen.
 *
 * The browser unzips the backup and streams batches here. Values arrive as
 * plain text and public.import_rows casts each one to its real column type,
 * so numbers, dates, booleans and jsonb all land correctly. Rows that already
 * exist are skipped, which makes a re-run safe.
 */
export async function POST(request: NextRequest) {
  const staff = await getStaff();
  if (!staff?.isAdmin) {
    return NextResponse.json({ error: "Only an administrator can import data." }, { status: 403 });
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Could not read the batch." }, { status: 400 });
  }

  const { table, columns, rows } = body;
  if (!table || !Array.isArray(columns) || !columns.length || !Array.isArray(rows)) {
    return NextResponse.json({ error: "A table, its columns and some rows are required." }, { status: 400 });
  }
  if (!/^[a-z_][a-z0-9_]*$/.test(table) || !columns.every((c) => /^[a-z_][a-z0-9_]*$/.test(c))) {
    return NextResponse.json({ error: `Unexpected table or column name in "${table}".` }, { status: 400 });
  }
  if (!rows.length) return NextResponse.json({ ok: true, inserted: 0 });

  // import_rows was added after the types were generated, so call it through
  // a narrow shape rather than widening the whole client.
  const admin = createAdminClient() as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await admin.rpc("import_rows", {
    _table: table, _cols: columns, _rows: rows,
  });

  if (error) {
    return NextResponse.json({ error: `${table}: ${error.message}` }, { status: 400 });
  }
  return NextResponse.json({ ok: true, inserted: Number(data ?? 0) });
}
