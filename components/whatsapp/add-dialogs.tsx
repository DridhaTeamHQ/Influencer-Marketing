"use client";

import { useActionState, useState } from "react";
import { PlusIcon } from "lucide-react";
import type { FormState } from "@/app/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { addRecipient, addSchedule } from "@/lib/whatsapp/actions";
import { WEEKDAYS, hourLabel } from "@/lib/whatsapp/labels";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/** Submits to `action`, then closes the dialog and says so. */
function useDialogForm(action: Action) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<FormState, FormData>(async (prev, formData) => {
    const result = await action(prev, formData);
    if (result.ok) {
      setOpen(false);
      toast.add({ title: result.message, type: "success" });
    }
    return result;
  }, {});
  const err = (key: string) => state.errors?.[key]?.map((message) => ({ message }));
  return { open, setOpen, state, formAction, pending, err };
}

function Footer({ pending, label }: { pending: boolean; label: string }) {
  return (
    <DialogFooter>
      <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
      <Button type="submit" disabled={pending}>
        {pending && <Spinner />}
        {label}
      </Button>
    </DialogFooter>
  );
}

export function AddRecipientDialog() {
  const { open, setOpen, state, formAction, pending, err } = useDialogForm(addRecipient);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Add number
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add number</DialogTitle>
          <DialogDescription>It gets every report from now on. Add only people who expect these messages.</DialogDescription>
        </DialogHeader>
        <form key={JSON.stringify(state.values ?? {})} action={formAction} className="space-y-6">
          <FieldGroup className="gap-4">
            <Field data-invalid={!!err("number") || undefined}>
              <FieldLabel htmlFor="wa-number">WhatsApp number</FieldLabel>
              <Input
                id="wa-number"
                name="number"
                type="tel"
                defaultValue={state.values?.number}
                placeholder="+91 98765 43210"
                autoComplete="off"
                required
                aria-invalid={!!err("number")}
              />
              <FieldDescription>With the country code. A 10-digit Indian number works too.</FieldDescription>
              <FieldError errors={err("number")} />
            </Field>
            <Field data-invalid={!!err("label") || undefined}>
              <FieldLabel htmlFor="wa-label">Name (optional)</FieldLabel>
              <Input id="wa-label" name="label" defaultValue={state.values?.label} placeholder="Marketing head" maxLength={60} autoComplete="off" />
              <FieldError errors={err("label")} />
            </Field>
          </FieldGroup>
          <Footer pending={pending} label="Add number" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

const FREQUENCIES = [
  { value: "DAILY", label: "Every day" },
  { value: "WEEKLY", label: "Every week" },
];
const HOURS = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: hourLabel(hour) }));
const DAYS = WEEKDAYS.map((label, day) => ({ value: String(day), label }));

function Choice({
  name,
  label,
  items,
  defaultValue,
  onValueChange,
}: {
  name: string;
  label: string;
  items: { value: string; label: string }[];
  defaultValue: string;
  onValueChange?: (value: string) => void;
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select name={name} items={items} defaultValue={defaultValue} onValueChange={(value) => onValueChange?.(String(value))}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function AddScheduleDialog() {
  const { open, setOpen, formAction, pending } = useDialogForm(addSchedule);
  const [frequency, setFrequency] = useState("DAILY");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setFrequency("DAILY");
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Add schedule
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add schedule</DialogTitle>
          <DialogDescription>A time that has already passed today starts from the next one.</DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-6">
          <FieldGroup className="gap-4">
            <Choice name="frequency" label="How often" items={FREQUENCIES} defaultValue="DAILY" onValueChange={setFrequency} />
            {frequency === "WEEKLY" && <Choice name="weekday" label="Day" items={DAYS} defaultValue="1" />}
            <Choice name="hour" label="Time (India)" items={HOURS} defaultValue="11" />
          </FieldGroup>
          <Footer pending={pending} label="Add schedule" />
        </form>
      </DialogContent>
    </Dialog>
  );
}
