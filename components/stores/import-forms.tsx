"use client";

import { useActionState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import {
  importAppCampaigns,
  importAppReferrers,
  importPlayUninstalls,
  importPlayUtm,
  importReferralCodes,
  importRetention,
  saveAppleDeletions,
  type ImportState,
} from "@/lib/stores/actions";
import type { DeletionsTotal } from "@/lib/stores/stats";

type Action = (prev: ImportState, formData: FormData) => Promise<ImportState>;

/** Runs a save or import, shows a toast when it works and clears the form for the next one. */
function useImport(action: Action, title: string, reset = true) {
  const form = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState<ImportState, FormData>(async (prev, formData) => {
    const result = await action(prev, formData);
    if (result.ok) {
      toast.add({ title, description: result.message, type: "success" });
      if (reset) form.current?.reset();
    }
    return result;
  }, {});
  const error = state.ok === false && state.message ? [{ message: state.message }] : undefined;
  return { form, formAction, pending, error, state };
}

export function RetentionForm() {
  const { form, formAction, pending, error } = useImport(importRetention, "Retention saved");
  return (
    <form ref={form} action={formAction} className="space-y-4">
      <CsvField id="retention" error={error} description="Uploading the same store and date replaces its previous counts." />
      <SubmitButton pending={pending}>Import retention</SubmitButton>
    </form>
  );
}

function SubmitButton({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" disabled={pending}>
      {pending && <Spinner />}
      {children}
    </Button>
  );
}

function CsvField({
  id,
  error,
  description,
  multiple = false,
}: {
  id: string;
  error?: { message: string }[];
  description?: string;
  /** Lets several files be picked at once. */
  multiple?: boolean;
}) {
  return (
    <Field data-invalid={!!error || undefined}>
      <FieldLabel htmlFor={id}>{multiple ? "CSV files" : "CSV file"}</FieldLabel>
      <Input id={id} name="file" type="file" accept=".csv,text/csv" required multiple={multiple} aria-invalid={!!error} />
      {description && <FieldDescription>{description}</FieldDescription>}
      <FieldError errors={error} />
    </Field>
  );
}

/** App Store Connect's all-time deletions; only what Apple's report leaves out is added. */
export function DeletionsTotalForm({ current, yesterday }: { current: DeletionsTotal | null; yesterday: string }) {
  const { form, formAction, pending, error } = useImport(saveAppleDeletions, "Deletions saved", false);
  return (
    <form ref={form} action={formAction} className="space-y-4">
      <FieldGroup className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={!!error || undefined}>
          <FieldLabel htmlFor="deletions-total">Total deletions (all time)</FieldLabel>
          <Input
            id="deletions-total"
            name="total"
            type="number"
            min={0}
            inputMode="numeric"
            defaultValue={current?.total ?? ""}
            placeholder="e.g. 55"
            className="tabular-nums"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="deletions-date">Up to</FieldLabel>
          <Input id="deletions-date" name="date" type="date" max={yesterday} defaultValue={current?.asOf ?? yesterday} />
        </Field>
      </FieldGroup>
      <FieldDescription>
        {current
          ? `Apple’s report has ${current.reported} up to ${current.asOf}, so ${current.leftOut} are added on that day. Leave the total empty and save to remove it.`
          : "The last day App Store Connect’s total includes, usually yesterday."}
      </FieldDescription>
      <FieldError errors={error} />
      <div className="flex justify-end">
        <SubmitButton pending={pending}>Save deletions</SubmitButton>
      </div>
    </form>
  );
}

export function AppReferrerForm() {
  const { form, formAction, pending, error } = useImport(importAppReferrers, "App referrers imported");
  return (
    <form ref={form} action={formAction} className="space-y-4">
      <CsvField
        id="referrer-file"
        error={error}
        description="For the days in the file these replace Apple’s API numbers. Uploading the same days again replaces them."
      />
      <div className="flex justify-end">
        <SubmitButton pending={pending}>Import</SubmitButton>
      </div>
    </form>
  );
}

/** App Store Connect Campaigns page exports, one file per day; each file says its own day. */
export function AppCampaignForm() {
  const { form, formAction, pending, error, state } = useImport(importAppCampaigns, "Campaigns imported");
  return (
    <form ref={form} action={formAction} className="space-y-4">
      <CsvField
        id="campaign-file"
        multiple
        error={error}
        description="Pick one or more files. The days are read from the files themselves, and a day you upload again is replaced."
      />
      {state.ok && state.message && (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground" role="status">
          {state.message}
        </p>
      )}
      <div className="flex justify-end">
        <SubmitButton pending={pending}>Import</SubmitButton>
      </div>
    </form>
  );
}

export function PlayUninstallsForm() {
  const { form, formAction, pending, error } = useImport(importPlayUninstalls, "Uninstalls imported");
  return (
    <form ref={form} action={formAction} className="space-y-4">
      <CsvField
        id="uninstalls-file"
        error={error}
        description="Days in the file replace earlier imports for the same days. Country or source columns are added up."
      />
      <div className="flex justify-end">
        <SubmitButton pending={pending}>Import</SubmitButton>
      </div>
    </form>
  );
}

/** Play Console's Store listing acquisitions CSVs: by UTM source and/or by UTM campaign. */
export function PlayUtmForm() {
  const { form, formAction, pending, error, state } = useImport(importPlayUtm, "UTM numbers imported");
  return (
    <form ref={form} action={formAction} className="space-y-4">
      <FieldGroup className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="utm-source-file">1. File “by UTM source”</FieldLabel>
          <Input id="utm-source-file" name="sourceFile" type="file" accept=".csv,text/csv" />
          <FieldDescription>Shows instagram, meta_ads, linkedin… on the Stores page.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="utm-campaign-file">2. File “by UTM campaign”</FieldLabel>
          <Input id="utm-campaign-file" name="campaignFile" type="file" accept=".csv,text/csv" />
          <FieldDescription>Gives each influencer their exact Android downloads.</FieldDescription>
        </Field>
      </FieldGroup>
      <FieldDescription>
        Upload one or both. Days in a file replace earlier uploads for the same days, so overlapping dates are fine.
      </FieldDescription>
      <FieldError errors={error} />
      {state.ok && state.message && (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground" role="status">
          {state.message}
        </p>
      )}
      <div className="flex justify-end">
        <SubmitButton pending={pending}>Import</SubmitButton>
      </div>
    </form>
  );
}

export function ReferralForm({ today }: { today: string }) {
  const { form, formAction, pending, error } = useImport(importReferralCodes, "Referral usage saved");
  return (
    <form ref={form} action={formAction} className="space-y-4">
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="referral-date">Usage as of</FieldLabel>
          <Input id="referral-date" name="date" type="date" max={today} defaultValue={today} required />
          <FieldDescription>The day you downloaded the CSV. Uploading the same day again replaces it.</FieldDescription>
        </Field>
        <CsvField id="referral-file" error={error} />
      </FieldGroup>
      <div className="flex justify-end">
        <SubmitButton pending={pending}>Upload</SubmitButton>
      </div>
    </form>
  );
}
