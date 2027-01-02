"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, LogIn, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Card, CardBody } from "@/components/ui/card";

type Reply = { ok?: boolean; error?: string; action?: "in" | "out"; at?: string; distance?: number };

function position(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("This phone cannot share its location.")); return; }
    navigator.geolocation.getCurrentPosition(resolve, (e) => {
      reject(new Error(e.code === e.PERMISSION_DENIED
        ? "Location is blocked for this page. Allow it in your browser settings and try again."
        : "Could not get your location. Step outside or near a window and try again."));
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });

export function PunchForm() {
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState<"in" | "out" | null>(null);
  /*
   * Which punch is waiting to be confirmed.
   *
   * A phone in a pocket presses these buttons by itself, and a stray punch-out
   * at eleven in the morning reads as the person having gone home. One tap no
   * longer records anything: it asks.
   */
  const [asking, setAsking] = useState<"in" | "out" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void fetch("/api/punch")
      .then((r) => r.json() as Promise<{ names?: string[] }>)
      .then((b) => { if (live) setNames(b.names ?? []); })
      .catch(() => { /* the name can still be typed */ });
    return () => { live = false; };
  }, []);

  async function punch(action: "in" | "out") {
    setBusy(action);
    setProblem(null);
    setDone(null);
    try {
      const pos = await position();
      const res = await fetch("/api/punch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, pin, action, lat: pos.coords.latitude, lng: pos.coords.longitude }),
      });
      const body = (await res.json()) as Reply;
      if (!res.ok || body.error) throw new Error(body.error || "That did not save.");
      setDone(`${action === "in" ? "Punched in" : "Punched out"} at ${clock(body.at ?? new Date().toISOString())}.`);
      setPin("");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That did not save.");
    } finally {
      setBusy(null);
    }
  }

  const ready = name.trim().length > 0 && /^\d{4}$/.test(pin);

  return (
    <Card>
      <CardBody className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-600">Your name</span>
          {names.length ? (
            <Select value={name} onChange={(e) => setName(e.target.value)} className="h-11 w-full text-[15px]">
              <option value="">Choose your name</option>
              {names.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          ) : (
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="h-11 text-[15px]" />
          )}
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-600">Your 4-digit PIN</span>
          <Input
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            inputMode="numeric"
            autoComplete="off"
            type="password"
            placeholder="••••"
            className="h-11 text-center text-[20px] tracking-[0.4em]"
          />
        </label>

        {asking === null ? (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="primary" className="h-11 justify-center" disabled={!ready || busy !== null}
              onClick={() => setAsking("in")}>
              <LogIn className="h-4 w-4" strokeWidth={1.75} />
              {busy === "in" ? "Punching…" : "Punch In"}
            </Button>
            <Button className="h-11 justify-center" disabled={!ready || busy !== null}
              onClick={() => setAsking("out")}>
              <LogOut className="h-4 w-4" strokeWidth={1.75} />
              {busy === "out" ? "Punching…" : "Punch Out"}
            </Button>
          </div>
        ) : (
          <div className="rounded-card border border-ink-200 bg-ink-50 p-3">
            <p className="text-center text-[13.5px] font-medium text-ink-800">
              Punch {asking === "in" ? "in" : "out"} now?
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <Button className="h-11 justify-center" disabled={busy !== null}
                onClick={() => setAsking(null)}>
                No, go back
              </Button>
              <Button variant="primary" className="h-11 justify-center" disabled={busy !== null}
                onClick={() => { const a = asking; setAsking(null); void punch(a); }}>
                {asking === "in"
                  ? <LogIn className="h-4 w-4" strokeWidth={1.75} />
                  : <LogOut className="h-4 w-4" strokeWidth={1.75} />}
                {busy !== null ? "Punching…" : `Yes, punch ${asking === "in" ? "in" : "out"}`}
              </Button>
            </div>
          </div>
        )}

        {done ? (
          <div className="flex items-start gap-2 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{done}</span>
          </div>
        ) : null}

        {problem ? (
          <div className="flex items-start gap-2 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{problem}</span>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
