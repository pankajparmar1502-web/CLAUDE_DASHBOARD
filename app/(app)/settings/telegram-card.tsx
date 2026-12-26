"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Link2, RefreshCw, Send, Unlink } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { makeTelegramCode, unlinkTelegram } from "../team-breakdown/actions";
import { useSaveNote } from "@/components/ui/save-note";

export type TelegramMember = { name: string; linked: boolean; code: string | null };

type Status = {
  ready: boolean; username?: string | null; url?: string | null;
  pending?: number; lastError?: string | null;
};

/**
 * Connecting staff phones to the bot.
 *
 * The join is a link, not a typed code: a tap opens Telegram with the code
 * already in it, which is the difference between this being done and being
 * meant to be done.
 */
export function TelegramCard({ members }: { members: TelegramMember[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [note, setNote, flash] = useSaveNote();

  useEffect(() => {
    fetch("/api/telegram/setup")
      .then((r) => r.json())
      .then((s: Status) => setStatus(s))
      .catch(() => setStatus({ ready: false }));
  }, []);

  const connect = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/telegram/setup", { method: "POST" });
      const body = (await r.json()) as Status & { error?: string };
      setNote(r.ok
        ? { ok: true, text: `Connected to @${body.username ?? "the bot"}.` }
        : { ok: false, text: body.error ?? "Telegram refused." });
      if (r.ok) setStatus({ ...body, ready: true });
    } finally { setBusy(false); }
  };

  const after = (r: { ok: boolean; message: string }) => {
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) startTransition(() => router.refresh());
  };

  const joinLink = (code: string) =>
    status?.username ? `https://t.me/${status.username}?start=${code}` : code;

  return (
    <Card>
      {flash}
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>
            <Send className="mr-1.5 inline h-4 w-4 text-brand-700" strokeWidth={1.75} /> Telegram
          </CardTitle>
          <p className="mt-1 text-[12px] text-ink-500">
            Tasks go out to phones, and come back closed. No charge per message.
          </p>
        </div>
        <Button size="sm" onClick={connect} disabled={busy}>
          <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} strokeWidth={2} />
          {status?.url ? "Reconnect" : "Connect bot"}
        </Button>
      </CardHeader>

      <CardBody className="space-y-3">
        {note ? (
          <div className={note.ok
            ? "rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok"
            : "rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>
            {note.text}
          </div>
        ) : null}

        {status && !status.ready ? (
          <div className="rounded-card bg-warn-bg px-3 py-2 text-[12.5px] leading-relaxed text-warn">
            No bot token yet. In Vercel add <strong>TELEGRAM_BOT_TOKEN</strong> (from @BotFather),
            redeploy, then press <strong>Connect bot</strong>.
          </div>
        ) : null}

        {status?.ready ? (
          <p className="text-[12px] text-ink-500">
            {status.username ? <>Bot: <strong>@{status.username}</strong></> : "Bot ready"}
            {status.url ? <> · webhook live</> : <> · webhook not set — press Connect bot</>}
            {status.lastError ? <span className="text-danger"> · {status.lastError}</span> : null}
          </p>
        ) : null}

        <div className="overflow-hidden rounded-card border border-ink-200">
          {members.map((m) => (
            <div key={m.name}
              className="flex flex-wrap items-center gap-2 border-t border-ink-100 px-3 py-2 first:border-t-0">
              <span className="w-24 shrink-0 truncate text-[13px] text-ink-900">{m.name}</span>

              {m.linked ? (
                <>
                  <Badge tone="ok"><Check className="h-3 w-3" strokeWidth={2} /> Connected</Badge>
                  <span className="flex-1" />
                  <Button size="sm" variant="ghost" onClick={() =>
                    startTransition(async () => after(await unlinkTelegram(m.name)))}>
                    <Unlink className="h-4 w-4" strokeWidth={1.75} /> Disconnect
                  </Button>
                </>
              ) : m.code ? (
                <>
                  <code className="rounded bg-ink-100 px-1.5 py-0.5 text-[12px] tracking-[0.1em] text-ink-700">
                    {m.code}
                  </code>
                  <span className="flex-1" />
                  <Button size="sm" variant="ghost"
                    title="Send this link to them on WhatsApp — one tap connects their phone"
                    onClick={async () => {
                      const link = joinLink(m.code as string);
                      try {
                        await navigator.clipboard.writeText(link);
                        setCopied(m.name); setTimeout(() => setCopied(null), 1500);
                      } catch { window.prompt("Copy the link", link); }
                    }}>
                    {copied === m.name
                      ? <><Check className="h-4 w-4 text-ok" strokeWidth={2} /> Copied</>
                      : <><Copy className="h-4 w-4" strokeWidth={1.75} /> Copy link</>}
                  </Button>
                  {/* A new code kills the one already sent, which is how a
                      link someone was given stops working. Worth a question. */}
                  <Button size="sm" variant="ghost" title="Make a new code — the link already sent will stop working"
                    onClick={() => {
                      if (!window.confirm(
                        `Make a new code for ${m.name}?\n\nThe link already sent to them will stop working.`
                      )) return;
                      startTransition(async () => after(await makeTelegramCode(m.name)));
                    }}>
                    <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
                  </Button>
                </>
              ) : (
                <>
                  <span className="text-[12px] text-ink-500">Not connected</span>
                  <span className="flex-1" />
                  <Button size="sm" variant="ghost" onClick={() =>
                    startTransition(async () => after(await makeTelegramCode(m.name)))}>
                    <Link2 className="h-4 w-4" strokeWidth={1.75} /> Make link
                  </Button>
                </>
              )}
            </div>
          ))}
        </div>

        <p className="text-[12px] leading-relaxed text-ink-500">
          Press <strong>Make link</strong>, send the link to that person on WhatsApp, and they tap it
          once. After that their tasks arrive in Telegram with <strong>Done</strong> and{" "}
          <strong>Update</strong> buttons, and whatever they write comes back onto the task here.
        </p>
      </CardBody>
    </Card>
  );
}
