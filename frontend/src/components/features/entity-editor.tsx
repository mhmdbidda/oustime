"use client";

import { useForm, type UseFormRegister } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useSuspenseQuery } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useApp } from "@/hooks/use-app";
import { doctorsQuery, useSaveEntityMutation } from "@/hooks/use-timetable-queries";
import type { Entity, EntityKind } from "@/types";

interface EntityFormValues {
  name: string;
  code: string;
  credits: number;
  email: string;
  department: string;
  type: "hall" | "lab";
  capacity: number;
  building: string;
  doctorIds: string[];
}

export function EntityEditor({
  kind,
  entity,
  onClose,
}: {
  kind: EntityKind;
  entity: Entity | null;
  onClose: () => void;
}) {
  const { t } = useApp();
  const schema = z
    .object({
      name: z.string().trim().min(1, t("required")),
      code: z.string(),
      credits: z.number(),
      email: z.string(),
      department: z.string(),
      type: z.enum(["hall", "lab"]),
      capacity: z.number(),
      building: z.string(),
      doctorIds: z.array(z.string()),
    })
    .superRefine((data, ctx) => {
      if (kind === "courses") {
        if (!data.code.trim()) {
          ctx.addIssue({ code: "custom", path: ["code"], message: t("required") });
        }
        if (data.credits <= 0) {
          ctx.addIssue({ code: "custom", path: ["credits"], message: t("positive") });
        }
      }
      if (kind === "doctors" && data.email && !z.email().safeParse(data.email).success) {
        ctx.addIssue({ code: "custom", path: ["email"], message: t("invalidEmail") });
      }
      if (kind === "rooms" && data.capacity <= 0) {
        ctx.addIssue({ code: "custom", path: ["capacity"], message: t("positive") });
      }
    });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EntityFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: entity?.name || "",
      code: entity && "code" in entity ? entity.code : "",
      credits: entity && "credits" in entity ? entity.credits : 3,
      email: entity && "email" in entity ? entity.email : "",
      department: entity && "department" in entity ? entity.department : "",
      type: entity && "type" in entity ? entity.type : "hall",
      capacity: entity && "capacity" in entity ? entity.capacity : 30,
      building: entity && "building" in entity ? entity.building : "",
      doctorIds: entity && "doctorIds" in entity ? entity.doctorIds : [],
    },
  });

  const mutation = useSaveEntityMutation(kind, entity?.id, onClose);

  const onSubmit = (values: EntityFormValues) => {
    const payload =
      kind === "courses"
        ? {
            name: values.name,
            code: values.code,
            credits: values.credits,
            doctorIds: values.doctorIds,
          }
        : kind === "doctors"
          ? { name: values.name, email: values.email, department: values.department }
          : {
              name: values.name,
              type: values.type,
              capacity: values.capacity,
              building: values.building,
            };
    mutation.mutate(payload);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>
          {t(entity ? "edit" : "add")} · {t(kind)}
        </DialogTitle>
        <DialogDescription>{t("adminDescription")}</DialogDescription>
        <form onSubmit={handleSubmit(onSubmit)} className="form-grid">
          <label className="form-field full">
            <span>{t("name")}</span>
            <input autoFocus {...register("name")} aria-invalid={!!errors.name} />
            {errors.name && <span className="form-error">{errors.name.message}</span>}
          </label>
          {kind === "courses" && (
            <>
              <label className="form-field">
                <span>{t("code")}</span>
                <input {...register("code")} aria-invalid={!!errors.code} />
                {errors.code && <span className="form-error">{errors.code.message}</span>}
              </label>
              <label className="form-field">
                <span>{t("credits")}</span>
                <input type="number" min="1" max="30" {...register("credits", { valueAsNumber: true })} />
                {errors.credits && <span className="form-error">{errors.credits.message}</span>}
              </label>
              <CourseDoctorFields register={register} />
            </>
          )}
          {kind === "doctors" && (
            <>
              <label className="form-field">
                <span>{t("email")}</span>
                <input type="email" {...register("email")} />
                {errors.email && <span className="form-error">{errors.email.message}</span>}
              </label>
              <label className="form-field">
                <span>{t("department")}</span>
                <input {...register("department")} />
              </label>
            </>
          )}
          {kind === "rooms" && (
            <>
              <label className="form-field">
                <span>{t("type")}</span>
                <select {...register("type")}>
                  <option value="hall">{t("hall")}</option>
                  <option value="lab">{t("lab")}</option>
                </select>
              </label>
              <label className="form-field">
                <span>{t("capacity")}</span>
                <input type="number" min="1" {...register("capacity", { valueAsNumber: true })} />
                {errors.capacity && <span className="form-error">{errors.capacity.message}</span>}
              </label>
              <label className="form-field full">
                <span>{t("building")}</span>
                <input {...register("building")} />
              </label>
            </>
          )}
          <div className="dialog-actions form-field full">
            <Button variant="outline" type="button" disabled={mutation.isPending} onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <LoaderCircle className="animate-spin" />}
              {t("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CourseDoctorFields({ register }: { register: UseFormRegister<EntityFormValues> }) {
  const { data: doctors } = useSuspenseQuery(doctorsQuery);
  const { t } = useApp();
  return (
    <fieldset className="form-field full doctor-selector">
      <legend>{t("doctors")}</legend>
      {doctors.length ? (
        <div className="doctor-options">
          {doctors.map((doctor) => (
            <label className="doctor-option" key={doctor.id}>
              <input type="checkbox" value={doctor.id} {...register("doctorIds")} />
              <span>
                <strong>{doctor.name}</strong>
                {doctor.department && <small>{doctor.department}</small>}
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">{t("noDoctorsAvailable")}</p>
      )}
    </fieldset>
  );
}

export function ConfirmDialog({
  onConfirm,
  onClose,
  pending,
}: {
  onConfirm: () => void;
  onClose: () => void;
  pending: boolean;
}) {
  const { t } = useApp();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>{t("confirmDelete")}</DialogTitle>
        <DialogDescription>{t("confirmDeleteBody")}</DialogDescription>
        <div className="dialog-actions">
          <Button variant="outline" onClick={onClose} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending && <LoaderCircle className="animate-spin" />}
            {t("delete")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}