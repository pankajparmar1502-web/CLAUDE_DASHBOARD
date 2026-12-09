"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Download, ExternalLink, Images, RefreshCw, Save } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { listingGaps } from "@/lib/listing-kit";
import type { ImageGallery } from "@/lib/listing-images";
import { saveListing } from "./actions";

export type MasterRow = { code: string; category: string | null; shop_only: boolean | null };
export type ListingRow = {
  sku: string; product_title: string | null; description: string | null; keywords: string | null;
  listing_category: string | null;
  length_cm: number | null; width_cm: number | null; height_cm: number | null; weight_g: number | null;
};

type SyncReply = {
  ok?: boolean; error?: string;
  counts?: { added: number; updated: number; unchanged: number; missing: number };
  withoutFolder?: string[];
};

export function ListingKitView({ masters, listing, sku }: { masters: MasterRow[]; listing: ListingRow | null; sku: string }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const [gallery, setGallery] = useState<ImageGallery | null>(null);
  const [photoNote, setPhotoNote] = useState<string | null>("Loading photos from Drive…");
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let live = true;
    setGallery(null);
    setPhotoNote("Loading photos from Drive…");
    void fetch(`/api/listing-images?sku=${encodeURIComponent(sku)}`)
      .then(async (r) => ({ ok: r.ok, body: (await r.json()) as { gallery?: ImageGallery; error?: string } }))
      .then(({ ok, body }) => {
        if (!live) return;
        if (!ok || body.error) { setPhotoNote(body.error ?? "Could not read Drive."); return; }
        setGallery(body.gallery ?? null);
        setPhotoNote(null);
      })
      .catch(() => { if (live) setPhotoNote("Could not reach Drive."); });
    return () => { live = false; };
  }, [sku]);

  const photos = gallery ? gallery.sets.reduce((n, s) => n + s.images.length, 0) + gallery.common.length : 0;
  const gaps = listingGaps({
    sku,
    product_title: listing?.product_title ?? null,
    description: listing?.description ?? null,
    keywords: listing?.keywords ?? null,
    length_cm: listing?.length_cm ?? null,
    width_cm: listing?.width_cm ?? null,
    height_cm: listing?.height_cm ?? null,
    weight_g: listing?.weight_g ?? null,
  }, photos);

  async function sync() {
    setSyncing(true);
    setPhotoNote("Checking Drive…");
    try {
      const res = await fetch("/api/listing-images", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sku }),
      });
      const body = (await res.json()) as SyncReply;
      if (!res.ok || body.error) throw new Error(body.error || "Sync failed");
      const c = body.counts;
      setPhotoNote(c
        ? `${c.added} new, ${c.updated} changed, ${c.unchanged} unchanged${c.missing ? `, ${c.missing} no longer in Drive` : ""}.`
        : "Done.");
      startTransition(() => router.refresh());
    } catch (e) {
      setPhotoNote(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          value={sku}
          onChange={(e) => router.push(`/listing-kit?sku=${encodeURIComponent(e.target.value)}`)}
          className="h-9 w-72 text-[13px]"
        >
          {masters.map((m) => <option key={m.code} value={m.code}>{m.code}</option>)}
        </Select>
        {gaps.length === 0
          ? <Badge tone="ok">Ready to list</Badge>
          : <span className="flex flex-wrap gap-1">{gaps.map((g) => <Badge key={g} tone="warn">{g}</Badge>)}</span>}
      </div>

      {note ? (
        <div className={note.ok ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <Card>
          <CardHeader><CardTitle>Listing content</CardTitle></CardHeader>
          <CardBody>
            <form
              action={async (form) => {
                setSaving(true);
                const r = await saveListing(form);
                setNote({ ok: r.ok, text: r.message });
                setSaving(false);
                if (r.ok) startTransition(() => router.refresh());
              }}
              className="space-y-3"
            >
              <input type="hidden" name="sku" value={sku} />

              <Field label="Product title">
                <Input name="product_title" defaultValue={listing?.product_title ?? ""} placeholder="What a buyer sees first" />
              </Field>

              <Field label="Listing category">
                <Input name="listing_category" defaultValue={listing?.listing_category ?? ""} placeholder="e.g. Seeds, Plants, Tools" />
              </Field>

              <Field label="Description">
                <textarea
                  name="description"
                  defaultValue={listing?.description ?? ""}
                  rows={7}
                  placeholder="What it is, what it does, how to use it, what arrives in the box."
                  className="w-full rounded-input border border-ink-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                />
              </Field>

              <Field label="Keywords">
                <textarea
                  name="keywords"
                  defaultValue={listing?.keywords ?? ""}
                  rows={3}
                  placeholder="The words a buyer would actually search for, separated by commas."
                  className="w-full rounded-input border border-ink-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                />
              </Field>

              <div>
                <span className="mb-1 block text-xs font-medium text-ink-600">Shipping box</span>
                <div className="grid grid-cols-4 gap-2">
                  <Input name="length_cm" type="number" step="0.1" min="0" defaultValue={listing?.length_cm ?? ""} placeholder="L cm" />
                  <Input name="width_cm" type="number" step="0.1" min="0" defaultValue={listing?.width_cm ?? ""} placeholder="W cm" />
                  <Input name="height_cm" type="number" step="0.1" min="0" defaultValue={listing?.height_cm ?? ""} placeholder="H cm" />
                  <Input name="weight_g" type="number" step="1" min="0" defaultValue={listing?.weight_g ?? ""} placeholder="g" />
                </div>
                <p className="mt-1 text-xs text-ink-500">Centimetres and grams, as the parcel actually ships.</p>
              </div>

              <Button type="submit" variant="primary" disabled={saving}>
                <Save className="h-4 w-4" strokeWidth={1.75} />
                {saving ? "Saving…" : "Save listing content"}
              </Button>
            </form>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Product photos</CardTitle>
            <Button size="sm" onClick={() => void sync()} disabled={syncing}>
              <RefreshCw className={syncing ? "h-4 w-4 animate-spin" : "h-4 w-4"} strokeWidth={1.75} />
              {syncing ? "Checking…" : "Sync photos"}
            </Button>
          </CardHeader>
          <CardBody className="space-y-4">
            <p className="text-[13px] leading-relaxed text-ink-600">
              The photos stay in Drive. This screen reads them live and keeps a register of which file belongs
              to this SKU, so the counts on the SKUs screen are right. Nothing here copies, moves or deletes a
              file in Drive.
            </p>

            {photoNote ? <p className="text-[13px] text-ink-700">{photoNote}</p> : null}

            {gallery?.sets.map((set) => (
              <div key={`${set.firm}-${set.name}`}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-ink-900">
                    {set.firm} <span className="text-ink-400">·</span> {set.name}
                    <span className="ml-2 text-xs font-normal text-ink-500">{set.images.length} own + {gallery.common.length} shared</span>
                  </h3>
                  {set.images.length || gallery.common.length ? (
                    <a
                      href={`/api/listing-images/zip?sku=${encodeURIComponent(sku)}&firm=${encodeURIComponent(set.firm)}&catalog=${encodeURIComponent(set.name)}`}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-brand-700 hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.75} /> ZIP
                    </a>
                  ) : null}
                </div>
                <Thumbs images={set.images} />
              </div>
            ))}

            {gallery?.common.length ? (
              <div>
                <h3 className="mb-2 text-[13px] font-medium text-ink-900">
                  Shared photos <span className="ml-1 text-xs font-normal text-ink-500">used by every firm</span>
                </h3>
                <Thumbs images={gallery.common} />
              </div>
            ) : null}

            {gallery?.withoutFolder.length ? (
              <div className="flex items-start gap-2 rounded-card bg-warn-bg px-3 py-2 text-[13px] text-warn">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>
                  No folder named <span className="sku">{sku}</span> inside {gallery.withoutFolder.join(", ")}.
                  Create it in Drive and press Sync photos.
                </span>
              </div>
            ) : null}

            {gallery && !photos ? (
              <p className="flex items-center gap-2 text-[13px] text-ink-500">
                <Images className="h-4 w-4" strokeWidth={1.75} /> No photos in Drive for this SKU yet.
              </p>
            ) : null}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-ink-600">{label}</span>
      {children}
    </label>
  );
}

function Thumbs({ images }: { images: { id: string; name: string; thumbnail: string | null; viewUrl: string }[] }) {
  if (!images.length) return <p className="text-[13px] text-ink-500">None in this folder.</p>;
  return (
    <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
      {images.map((image) => (
        <li key={image.id}>
          <a href={image.viewUrl} target="_blank" rel="noreferrer" title={image.name}
            className="group block overflow-hidden rounded-card border border-ink-200 bg-ink-50">
            {image.thumbnail ? (
              // Drive thumbnails are short-lived signed URLs, so they are shown
              // as they come rather than run through the image optimiser.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image.thumbnail} alt={image.name} className="aspect-square w-full object-cover" loading="lazy" />
            ) : (
              <span className="flex aspect-square w-full items-center justify-center text-ink-400">
                <ExternalLink className="h-4 w-4" strokeWidth={1.75} />
              </span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}
