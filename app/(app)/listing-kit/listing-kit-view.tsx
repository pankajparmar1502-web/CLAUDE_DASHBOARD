"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, Copy, Download, ExternalLink, Images, RefreshCw, Save } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SkuPicker } from "@/components/ui/sku-picker";
import { Badge } from "@/components/ui/badge";
import { MARKETPLACE_FEE, forwardShipping, mrpFrom } from "@/lib/pricing";
import { rupees } from "@/lib/utils";
import { formatParcel, type Parcel, type Weight } from "@/lib/parcel";
import type { ImageGallery } from "@/lib/listing-images";
import { saveListing } from "./actions";
import { useSaveNote } from "@/components/ui/save-note";

export type MasterRow = { code: string; category: string; shopOnly: boolean };

export type ListingRow = {
  sku: string; product_title: string | null; description: string | null; keywords: string | null;
  weight_g: number | null;
  meesho_path: string | null; flipkart_path: string | null; amazon_path: string | null;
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

/**
 * A copy link for a field, sized to sit beside its label.
 *
 * Each of these is pasted into a marketplace form one at a time, so copying
 * them needs to be a click rather than a drag across a scrolling box.
 */
function CopyLink({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1400);
    return () => clearTimeout(t);
  }, [done]);

  if (!value.trim()) return null;
  return (
    <button
      type="button"
      title={`Copy ${label}`}
      onClick={async () => {
        try { await navigator.clipboard.writeText(value); setDone(true); }
        catch { window.prompt(`Copy ${label}`, value); }
      }}
      className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-500 hover:text-ink-900"
    >
      {done
        ? <><Check className="h-3.5 w-3.5 text-ok" strokeWidth={2} />Copied</>
        : <><Copy className="h-3.5 w-3.5" strokeWidth={1.75} />Copy</>}
    </button>
  );
}

/**
 * One value in the order a marketplace form asks for it.
 *
 * Meesho's listing form is filled top to bottom, and hunting for each value
 * across three cards is where the mistakes came from.
 */
function CopyRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-ink-100 py-2 last:border-0">
      <span className="min-w-0">
        <span className="block text-[11px] uppercase tracking-wider text-ink-500">{label}</span>
        <span className="sku block truncate text-[13px] font-medium text-ink-900">
          {value || <span className="font-sans text-ink-400">&mdash;</span>}
        </span>
        {hint ? <span className="block text-[11px] text-ink-400">{hint}</span> : null}
      </span>
      <CopyLink value={value} label={label.toLowerCase()} />
    </div>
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

function PlatformCard({ name, title, facts, priced, hsn, gstPercent, brief = false }: {
  /** The marketplace, as the row labels name it. */
  name: string;
  /** The card's heading, which can read longer than the marketplace's name. */
  title?: string;
  facts: PlatformFacts; priced: boolean; hsn: string; gstPercent: number | null;
  /**
   * Leave out what the Listing content card already carries.
   *
   * That card now lists this platform's price, weight, HSN and GST in the
   * order its form asks for them, and the same values twice on one screen is
   * two places to read and one to get wrong.
   */
  brief?: boolean;
}) {
  const { price, parcel, weight } = facts;
  return (
    <Card>
      <CardHeader><CardTitle>{title ?? name}</CardTitle></CardHeader>
      <CardBody className="py-0">
        {brief ? null : <Fact
          label={`${name} selling price`}
          value={price == null ? <span className="text-ink-400">—</span> : rupees(price)}
          copy={price == null ? null : price.toFixed(2)}
          note={priced ? undefined : "No purchase cost saved in Finance yet"}
        />}
        {brief ? null : <Fact
          label="MRP"
          value={mrpFrom(facts.price, weight?.listingG ?? null) ?? <span className="text-ink-400">&mdash;</span>}
          copy={mrpFrom(facts.price, weight?.listingG ?? null)?.toString() ?? null}
          note={facts.price == null
            ? undefined
            : `Price + \u20b9${MARKETPLACE_FEE} fee + \u20b9${forwardShipping(weight?.listingG ?? null)} shipping`}
        />}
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
        {brief ? null : <>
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
            value={weight ? `${weight.listingG} g` : <span className="text-ink-400">&mdash;</span>}
            copy={weight ? String(weight.listingG) : null}
            note={weight
              ? `${weight.basis === "actual" ? "Actual" : "Volumetric"} is the greater \u00b7 Volumetric ${weight.volumetricG} g`
              : undefined}
          />
          <Fact label="HSN code" value={hsn || <span className="text-ink-400">&mdash;</span>} copy={hsn || null} />
          <Fact
            label="GST %"
            value={gstPercent == null ? <span className="text-ink-400">&mdash;</span> : `${gstPercent}%`}
            copy={gstPercent == null ? null : String(gstPercent)}
          />
        </>}
      </CardBody>
    </Card>
  );
}

const TITLE_MAX = 300;

/**
 * The title, with its remaining room in view.
 *
 * Titles were running to nearly four hundred characters and the marketplace
 * refused them on upload, long after the writing was done.
 */
function TitleField({ value }: { value: string }) {
  const [title, setTitle] = useState(value);
  const left = TITLE_MAX - title.length;

  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between gap-3 text-xs font-medium text-ink-600">
        <span>Product title</span>
        <span className="flex items-center gap-3">
          <span className={left < 0 ? "tabular text-danger" : "tabular text-ink-400"}>
            {title.length} / {TITLE_MAX}
            {left < 0 ? ` \u2014 cut ${-left}` : null}
          </span>
          <CopyLink value={title} label="the title" />
        </span>
      </span>
      <Input name="product_title" value={title} onChange={(e) => setTitle(e.target.value)}
        placeholder="What a buyer sees first"
        className={left < 0 ? "border-danger" : undefined} />
    </label>
  );
}

/** The last name in a browse path, which is what a seller hub searches by. */
const leafOf = (path: string) => path.split("/").pop()?.trim() ?? "";

export function ListingKitView({
  masters, sku, listing, hsn, gstPercent, priced, meesho, flipkart, categoryPaths,
}: {
  masters: MasterRow[]; sku: string; listing: ListingRow | null;
  /** The branch each category sits in, used when a SKU has none of its own. */
  categoryPaths: { category: string; marketplace: string; path: string }[];
  hsn: string; gstPercent: number | null; priced: boolean; marginPercent: number;
  meesho: PlatformFacts; flipkart: PlatformFacts;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [note, setNote, flash] = useSaveNote();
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
  const master = masters.find((m) => m.code === sku);
  const shopOnly = master?.shopOnly ?? false;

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
        <SkuPicker
          className="w-full sm:w-80"
          // Shop-only SKUs sink to the bottom and say why they are there, so
          // a catch-all like MISLENIOUS stops reading as a listing that is
          // short of its title and photos.
          options={[...masters]
            .sort((a, b) => Number(a.shopOnly) - Number(b.shopOnly) || a.code.localeCompare(b.code))
            .map((m) => ({ code: m.code, hint: m.shopOnly ? "Shop only — not listed" : m.category }))}
          value={sku}
          onPick={(code) => router.push(`/listing-kit?sku=${encodeURIComponent(code)}`)}
        />
        {shopOnly ? (
          <Badge tone="neutral">Shop only — not listed on a marketplace</Badge>
        ) : (
          <>
            {photos ? <Badge tone="ok">{photos} photos</Badge> : <Badge tone="warn">No photos</Badge>}
            {priced ? null : <Badge tone="warn">No price in Finance</Badge>}
          </>
        )}
      </div>

      {flash}
      {note ? (
        <div className={note.ok ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div>
      ) : null}

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Meesho listing content</CardTitle>
              <p className="mt-0.5 text-[12px] text-ink-500">
                In the order Meesho&rsquo;s listing form asks for it
              </p>
            </div>
          </CardHeader>
          <CardBody>
            {/*
              Keyed on the SKU so every field is built afresh when the SKU
              changes. These inputs are uncontrolled, and React keeps the DOM
              node it already has: without this, switching SKU left the last
              SKU's description and keywords sitting under the new title.
            */}
            <form
              key={sku}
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

              {/* GST, HSN and weight come before the SKU because that is the
                  order Meesho's own form asks for them. */}
              <div className="rounded-card border border-ink-200 bg-paper px-3 py-1">
                <CopyRow label="GST %" value={gstPercent == null ? "" : String(gstPercent)} />
                <CopyRow label="HSN code" value={hsn} />
                {/*
                  The dead weight, never the volumetric one. Meesho asks for
                  what the parcel actually weighs; the volumetric figure is the
                  courier's billing basis and putting it here overstated the
                  weight of anything bulky and light.
                */}
                <CopyRow
                  label="Weight"
                  value={meesho.weight?.actualG != null ? String(meesho.weight.actualG) : ""}
                  hint={meesho.weight?.actualG != null
                    ? "grams \u00b7 actual weight of the parcel"
                    : "Not weighed yet \u2014 enter it below"}
                />
                <CopyRow label="SKU" value={sku} />
              </div>

              <TitleField value={listing?.product_title ?? ""} />

              <div className="rounded-card border border-ink-200 bg-paper px-3 py-1">
                <CopyRow
                  label="Meesho selling price"
                  value={meesho.price == null ? "" : meesho.price.toFixed(2)}
                  hint={priced ? undefined : "No purchase cost saved in Finance yet"}
                />
                <CopyRow
                  label="MRP"
                  value={mrpFrom(meesho.price, meesho.weight?.listingG ?? null)?.toString() ?? ""}
                  hint={meesho.price == null
                    ? undefined
                    : `price + \u20b9${MARKETPLACE_FEE} fee + \u20b9${forwardShipping(meesho.weight?.listingG ?? null)} shipping, rounded up to the next 9`}
                />
              </div>

              <label className="block">
                <span className="mb-1 flex items-center justify-between text-xs font-medium text-ink-600">
                  <span>Description</span>
                  <CopyLink value={listing?.description ?? ""} label="the description" />
                </span>
                <textarea name="description" defaultValue={listing?.description ?? ""} rows={7}
                  placeholder="What it is, what it does, how to use it, what arrives in the box."
                  className="w-full rounded-input border border-ink-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
              </label>

              <label className="block">
                <span className="mb-1 flex items-center justify-between text-xs font-medium text-ink-600">
                  <span>Keywords</span>
                  <CopyLink value={listing?.keywords ?? ""} label="the keywords" />
                </span>
                <textarea name="keywords" defaultValue={listing?.keywords ?? ""} rows={3}
                  placeholder="The words a buyer would actually search for, separated by commas."
                  className="w-full rounded-input border border-ink-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
              </label>

              {/*
                * Which branch this product is listed under.
                *
                * Most products sit where their category sits, so the category
                * path is shown as the placeholder and saving nothing keeps it.
                * A product that belongs somewhere else gets its own path here,
                * since the branch decides both where it is found and the fee
                * slab it is charged under.
                */}
              <div>
                <span className="mb-1 block text-xs font-medium text-ink-600">Listing path</span>
                <div className="space-y-1.5">
                  {([
                    ["meesho_path", "Meesho", listing?.meesho_path],
                    ["flipkart_path", "Flipkart", listing?.flipkart_path],
                    ["amazon_path", "Amazon", listing?.amazon_path],
                  ] as const).map(([field, market, saved]) => {
                    const fallback = categoryPaths
                      .find((p) => p.category === master?.category && p.marketplace === market)?.path ?? "";
                    return (
                      <label key={field} className="flex items-center gap-2">
                        <span className="w-16 shrink-0 text-xs text-ink-500">{market}</span>
                        <input name={field} defaultValue={saved ?? ""}
                          placeholder={fallback || "Not set for this category"}
                          className="min-w-0 flex-1 rounded-input border border-ink-200 bg-white px-2.5 py-1.5 text-[12.5px] text-ink-900 outline-none placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
                        {/*
                          * The seller hubs search their category tree by the
                          * last name only — pasting a whole path finds
                          * nothing — so that is what the copy hands over,
                          * while the full branch stays on screen to check
                          * the dropdown against.
                          */}
                        <CopyLink value={leafOf(saved || fallback)} label={`the ${market} vertical`} />
                      </label>
                    );
                  })}
                </div>
                <p className="mt-1 text-xs text-ink-500">
                  Left empty, this product follows its category&rsquo;s path, shown in grey.
                  Copy gives the last name only &mdash; that is what the seller hub&rsquo;s
                  search box matches; the dropdown then shows the whole branch.
                </p>
              </div>

              <div>
                <span className="mb-1 block text-xs font-medium text-ink-600">Actual product weight</span>
                <Input name="weight_g" type="number" step="1" min="0" defaultValue={listing?.weight_g ?? ""} placeholder="grams" className="w-40" />
                <p className="mt-1 text-xs text-ink-500">
                  Leave it empty and the volumetric weight stands alone, and the cards say so.
                </p>
              </div>

              {/* What the parcel is packed in, kept with the rest of the
                  Meesho values rather than in a card of its own. */}
              <div className="rounded-card border border-ink-200 bg-paper px-3 py-1">
                <CopyRow
                  label="Shipping material"
                  value={meesho.parcel?.material ?? ""}
                  hint={meesho.parcel?.materialSize
                    ?? (meesho.parcel ? meesho.parcel.from : "Set the packaging recipe on the Packaging screen")}
                />
                <CopyRow
                  label="Meesho parcel size (L \u00d7 W \u00d7 H)"
                  value={meesho.parcel
                    ? `${meesho.parcel.lengthCm} x ${meesho.parcel.widthCm} x ${meesho.parcel.heightCm}`
                    : ""}
                  hint={meesho.parcel ? `cm \u00b7 ${meesho.parcel.from}` : undefined}
                />
              </div>

              <Button type="submit" variant="primary" disabled={saving}>
                <Save className="h-4 w-4" strokeWidth={1.75} />
                {saving ? "Saving…" : "Save listing content"}
              </Button>
            </form>
          </CardBody>
        </Card>

        <PlatformCard name="Flipkart" title="Flipkart listing content" facts={flipkart} priced={priced} hsn={hsn} gstPercent={gstPercent} />
      </div>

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

      <p className="mb-4 text-xs leading-relaxed text-ink-500">
        Price, HSN and GST come from the Finance pricing breakdown. The shipping material and its size come
        from the packaging recipe — the box if one is packed, otherwise that marketplace&rsquo;s courier bag,
        converted from the inches it is bought in. Listing weight is the greater of the actual weight and the
        volumetric weight (L × W × H ÷ 5000 × 1000), which is what both marketplaces charge on. The price here
        leaves out the return burden, which the Finance screen works out against real dispatches.
      </p>


    </>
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

