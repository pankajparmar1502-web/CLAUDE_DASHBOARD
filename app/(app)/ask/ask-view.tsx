"use client";
import { useRef, useState } from "react";
import { CircleAlert, Send, Sparkles } from "lucide-react";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

type Turn = { role: "user" | "assistant"; content: string };

const EXAMPLES = [
  "Which SKU sold the most units this month, and how many?",
  "How are dispatches split between Meesho, Flipkart and Amazon?",
  "Which firm dispatched the most, and on which days?",
  "How many parcels are waiting for review before packing?",
  "Which states do most of our parcels go to?",
];

export function AskView({ days }: { days: number }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setProblem(null);
    setQuestion("");
    const history = turns;
    setTurns([...history, { role: "user", content: q }]);
    setBusy(true);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: q, history }),
      });
      const body = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || body.error) throw new Error(body.error || "Ask failed");
      setTurns((t) => [...t, { role: "assistant", content: body.answer ?? "" }]);
      requestAnimationFrame(() => box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" }));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Ask failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
      <Card>
        <CardBody className="flex h-[32rem] flex-col gap-3 p-0">
          <div ref={box} className="flex-1 space-y-3 overflow-y-auto p-4">
            {!turns.length ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <Sparkles className="h-7 w-7 text-ink-300" strokeWidth={1.5} />
                <p className="max-w-sm text-[13px] leading-relaxed text-ink-500">
                  Ask about the last {days} days of dispatches. Answers come from the same figures the
                  screens show, so you can always go and check them.
                </p>
              </div>
            ) : null}

            {turns.map((t, i) => (
              <div key={i} className={t.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div className={t.role === "user"
                  ? "max-w-[85%] rounded-card bg-brand-700 px-3 py-2 text-[13px] leading-relaxed text-white"
                  : "max-w-[90%] whitespace-pre-wrap rounded-card bg-ink-50 px-3 py-2 text-[13px] leading-relaxed text-ink-900"}>
                  {t.content}
                </div>
              </div>
            ))}

            {busy ? <p className="text-[13px] text-ink-500">Reading the figures…</p> : null}

            {problem ? (
              <div className="flex items-start gap-2 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>{problem}</span>
              </div>
            ) : null}
          </div>

          <form
            onSubmit={(e) => { e.preventDefault(); void ask(question); }}
            className="flex items-center gap-2 border-t border-ink-200 p-3"
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about dispatches, SKUs, platforms, states…"
              disabled={busy}
              className="h-10 flex-1 rounded-input border border-ink-200 bg-white px-3 text-[13px] text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
            <Button type="submit" variant="primary" disabled={busy || !question.trim()}>
              <Send className="h-4 w-4" strokeWidth={1.75} /> Ask
            </Button>
          </form>
        </CardBody>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardBody className="space-y-2">
            <h3 className="text-[13px] font-medium text-ink-900">Try one of these</h3>
            <ul className="space-y-1.5">
              {EXAMPLES.map((e) => (
                <li key={e}>
                  <button
                    onClick={() => void ask(e)}
                    disabled={busy}
                    className="w-full rounded-card border border-ink-200 bg-white px-3 py-2 text-left text-[13px] text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50 disabled:opacity-50"
                  >{e}</button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="space-y-2 text-[13px] leading-relaxed text-ink-600">
            <h3 className="font-medium text-ink-900">What it can and cannot do</h3>
            <p>
              It reads one snapshot of the last {days} days — the same counting the Dashboard uses, one
              dispatch per tracking number, cancelled parcels out. It has no database access and no way to
              change anything.
            </p>
            <p>
              If a question falls outside that snapshot it will say so and point you to the screen that has
              it, rather than guessing a number.
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
