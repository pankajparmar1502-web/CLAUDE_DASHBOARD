import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { SYSTEM_PROMPT, buildSnapshot } from "@/lib/assistant";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Turn = { role: "user" | "assistant"; content: string };

/**
 * Read-only. The model gets one snapshot of the business and no tools, so it
 * cannot reach the database, change anything, or see a figure that is not in
 * the snapshot the server built for this request.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return NextResponse.json(
      { error: "Ask AI is not set up yet: add OPENAI_API_KEY to the project in Vercel, then redeploy." },
      { status: 400 },
    );
  }

  const body = (await request.json().catch(() => null)) as { question?: string; history?: Turn[] } | null;
  const question = body?.question?.trim();
  if (!question) return NextResponse.json({ error: "Ask a question." }, { status: 400 });

  let snapshot: unknown;
  try {
    snapshot = await buildSnapshot();
  } catch (e) {
    return NextResponse.json({ error: `Could not read the data: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }

  // Only the last few turns travel, so a long conversation cannot quietly grow
  // the request past what the model will take.
  const history = (body?.history ?? []).slice(-6).map((t) => ({ role: t.role, content: t.content.slice(0, 4000) }));

  try {
    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-5",
        store: false,
        instructions: SYSTEM_PROMPT,
        input: [
          { role: "user", content: `Snapshot of the business:\n\n${JSON.stringify(snapshot)}` },
          ...history,
          { role: "user", content: question },
        ],
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const why = res.status === 401 ? "the OpenAI key was rejected"
        : res.status === 429 ? "OpenAI rate limited this account, try again shortly"
        : `OpenAI returned ${res.status}`;
      return NextResponse.json({ error: `${why}: ${text.slice(0, 200)}` }, { status: 502 });
    }

    const out = (await res.json()) as {
      output_text?: string;
      output?: { content?: { type: string; text?: string }[] }[];
    };
    let answer = out.output_text ?? "";
    if (!answer) {
      for (const item of out.output ?? []) {
        for (const c of item.content ?? []) if (c.type === "output_text" && c.text) answer += c.text;
      }
    }
    if (!answer.trim()) return NextResponse.json({ error: "The model returned nothing." }, { status: 502 });

    return NextResponse.json({ ok: true, answer });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ask failed" }, { status: 502 });
  }
}
