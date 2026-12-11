"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, Copy, Download, ExternalLink, Images, RefreshCw, Save, Search } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { rupees } from "@/lib/utils";
import { formatParcel, type Parcel, type Weight } from "@/lib/parcel";
import type { ImageGallery } from "@/lib/listing-images";
import { saveListing } from "./actions";

export type MasterRow = { code: string; category: string; shopOnly: boolean };

export type ListingRow = {
  sku: string; product_title: string | null; description: string | null; keywords: string | null;
  weight_g: number | null;
  length_cm: number | null; width_cm: number | null; height_cm: number | null;
  meesho_length_cm: number | null; meesho_width_cm: number | null; meesho_height_cm: number | null;
  flipkart_length_cm: number | null; flipkart_width_cm: number | null; flipkart_height_cm: number | null;
};

export type PlatformFacts = { price: number | null; parcel: Parcel | null; weight: Weight | null };

/** Copies the bare value, which is what a marketplace form wants pasted in. */
function CopyButton({ value, label }: { value: string | null; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1400);
    return () => clearTimeout(t);
  }, [done]);

  return (
    <Button
      size="sm"
      disabled={!value}
      title={value ? `Copy ${label}` : `${label} is not worked out yet`}
      onClick={async () => {
        if (!value) return;
        try { await navigator.clipboard.writeText(value); setDone(true); }
        catch { window.prompt(`Copy ${label}`, value); }
      }}
    >
      {done ? <Check className="h-4 w-4 text-ok" strokeWidth={2} /> : <Copy className="h-4 w-4" strokeWidth={1.75} />}
      {done ? "Copied" : "Copy"}
    </Button>
  );
}

function Fact({ label, value, copy, note }: {
  label: string; value: React.ReactNode; copy: string | null; note?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-ink-100 py-2.5 last:border-0">
      <div className="min-w-0">
        <div className="text-[13px] text-ink-500">{label}</div>
        <div className="tabular mt-0.5 text-[15px] font-semibold text-ink-900">{value}</div>
        {note ? <div className="mt-0.5 text-[12px] text-ink-500">{note}</div> : null}
      </div>
      <CopyButton value={copy} label={label} />
    </div>
  );
}

function PlatformCard({ name, facts, priced, hsn, gstPercent }: {
  name: string; facts: PlatformFacts; priced: boolean; hsn: string; gstPercent: number | null;
}) {
  const { price, parcel, weight } = facts;
  return (
    <Card>
      <CardHeader><CardTitle>{name}</CardTitle></CardHeader>
      <CardBody className="py-0">
        <Fact
          label={`${name} selling price`}
          value={price == null ? <span className="text-ink-400">—</span> : rupees(price)}
          copy={price == null ? null : price.toFixed(2)}
          note={priced ? undefined : "No purchase cost saved in Finance yet"}
        />
        <Fact
          label="Shipping material"
          value={parcel?.material ?? <span className="text-ink-400">Not set</span>}
          copy={parcel?.material ?? null}
          note={parcel?.materialSize ?? (parcel ? parcel.from : "Set the packaging recipe on the Packaging screen")}
        />
        <Fact
          label={`${name} parcel size (L × W × H)`}
          value={parcel ? formatParcel(parcel) : <span className="text-ink-400">—</span>}
          copy={parcel ? `${parcel.lengthCm} x ${parcel.widthCm} x ${parcel.heightCm}` : null}
          note={parcel ? parcel.from : "Comes from the packaging recipe, or enter it below"}
        />
        <Fact
          label="Product weight (actual)"
          value={weight?.actualG != null
            ? `${weight.actualG} g`
            : <span className="text-ink-400">Not entered</span>}
          copy={weight?.actualG != null ? String(weight.actualG) : null}
          note={weight?.actualG == null ? "Enter it below; until then the volumetric weight stands alone" : undefined}
        />
        <Fact
          label={`${name} listing weight`}
          value={weight ? `${weight.listingG} g` : <span className="text-ink-400">—</span>}
          copy={weight ? String(weight.listingG) : null}
          note={weight
            ? `${weight.basis === "actual" ? "Actual" : "Volumetric"} is the greater · Volumetric ${weight.volumetricG} g`
            : undefined}
        />
        <Fact label="HSN code" value={hsn || <span className="text-ink-400">—</span>} copy={hsn || null} />
        <Fact
          label="GST %"
          value={gstPercent == null ? <span className="text-ink-400">—</span> : `${gstPercent}%`}
          copy={gstPercent == null ? null : String(gstPercent)}
        />
      </CardBody>
    </Card>
  );
}

export function ListingKitView({
  masters, sku, listing, hsn, gstPercent, priced, meesho, flipkart,
}: {
  masters: MasterRow[]; sku: string; listing: ListingRow | null;
  hsn: string; gstPercent: number | null; priced: boolean; marginPercent: number;
  meesho: PlatformFacts; flipkart: PlatformFacts;
}) {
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

  async function sync() {
    setSyncing(true);
    setPhotoNote("Checking Drive…");
    try {
      const res = await fetch("/api/listing-images", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sku }),
      });
      const body = (await res.json()) as { error?: string; counts?: { added: number; updated: number; unchanged: number; missing: number } };
      if (!res.ok || body.error) throw new Error(body.error || "Sync failed");
      const c = body.counts;
      setPhotoNote(c ? `${c.added} new, ${c.updated} changed, ${c.unchanged} unchanged${c.missing ? `, ${c.missing} no longer in Drive` : ""}.` : "Done.");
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
        <SkuPicker masters={masters} sku={sku} onPick={(code) => router.push(`/listing-kit?sku=${encodeURIComponent(code)}`)} />
        {photos ? <Badge tone="ok">{photos} photos</Badge> : <Badge tone="warn">No photos</Badge>}
        {priced ? null : <Badge tone="warn">No price in Finance</Badge>}
      </div>

      {note ? (
        <div className={note.ok ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div>
      ) : null}

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <PlatformCard name="Meesho" facts={meesho} priced={priced} hsn={hsn} gstPercent={gstPercent} />
        <PlatformCard name="Flipkart" facts={flipkart} priced={priced} hsn={hsn} gstPercent={gstPercent} />
      </div>

      <p className="mb-4 text-xs leading-relaxed text-ink-500">
        Price, HSN and GST come from the Finance pricing breakdown. The shipping material and its size come
        from the packaging recipe — the box if one is packed, otherwise that marketplace&rsquo;s courier bag,
        converted from the inches it is bought in. Listing weight is the greater of the actual weight and the
        volumetric weight (L × W × H ÷ 5000 × 1000), which is what both marketplaces charge on. The price here
        leaves out the return burden, which the Finance screen works out against real dispatches.
      </p>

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

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-600">Product title</span>
                <Input name="product_title" defaultValue={listing?.product_title ?? ""} placeholder="What a buyer sees first" />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-600">Description</span>
                <textarea name="description" defaultValue={listing?.description ?? ""} rows={7}
                  placeholder="What it is, what it does, how to use it, what arrives in the box."
                  className="w-full rounded-input border border-ink-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-600">Keywords</span>
                <textarea name="keywords" defaultValue={listing?.keywords ?? ""} rows={3}
                  placeholder="The words a buyer would actually search for, separated by commas."
                  className="w-full rounded-input border border-ink-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
              </label>

              <div>
                <span className="mb-1 block text-xs font-medium text-ink-600">Actual product weight</span>
                <Input name="weight_g" type="number" step="1" min="0" defaultValue={listing?.weight_g ?? ""} placeholder="grams" className="w-40" />
                <p className="mt-1 text-xs text-ink-500">
                  Leave it empty and the volumetric weight stands alone, and the cards say so.
                </p>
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
            {photoNote ? <p className="text-[13px] text-ink-700">{photoNote}</p> : null}

            {gallery?.sets.map((set) => (
              <div key={`${set.firm}-${set.name}`}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-ink-900">
                    {set.firm} <span className="text-ink-400">·</span> {set.name}
                    <span className="ml-2 text-xs font-normal text-ink-500">{set.images.length} own + {gallery.common.length} shared</span>
                  </h3>
                  {set.images.length || gallery.common.length ? (
                    <a href={`/api/listing-images/zip?sku=${encodeURIComponent(sku)}&firm=${encodeURIComponent(set.firm)}&catalog=${encodeURIComponent(set.name)}`}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-brand-700 hover:underline">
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

/**
 * Typing filters the list, which beats scrolling a dropdown of a few hundred
 * Master SKUs. The box shows the SKU currently open and clears to a search the
 * moment it is focused.
 */
function SkuPicker({ masters, sku, onPick }: {
  masters: MasterRow[]; sku: string; onPick: (code: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const q = query.trim().toLowerCase();
  const matches = q
    ? masters.filter((m) => m.code.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)).slice(0, 40)
    : masters.slice(0, 40);

  return (
    <div className="relative w-80">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <Input
        value={open ? query : sku}
        placeholder="Search Master SKU"
        className="h-9 pl-9 text-[13px]"
        onFocus={() => { setOpen(true); setQuery(""); }}
        // A click lands before the list can be used, so closing waits a moment.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && matches[0]) { e.preventDefault(); onPick(matches[0].code); setOpen(false); }
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {open ? (
        <ul className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-card border border-ink-200 bg-white py-1 shadow-lg">
          {matches.map((m) => (
            <li key={m.code}>
              <button
                className={m.code === sku
                  ? "flex w-full items-center justify-between gap-2 bg-brand-50 px-3 py-1.5 text-left text-[13px] text-ink-900"
                  : "flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] text-ink-700 hover:bg-ink-100"}
                onMouseDown={(e) => { e.preventDefault(); onPick(m.code); setOpen(false); }}
              >
                <span className="sku truncate">{m.code}</span>
                <span className="shrink-0 text-[11px] text-ink-400">{m.category}</span>
              </button>
            </li>
          ))}
          {!matches.length ? <li className="px-3 py-2 text-[13px] text-ink-500">No Master SKU matches that.</li> : null}
        </ul>
      ) : null}
    </div>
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
