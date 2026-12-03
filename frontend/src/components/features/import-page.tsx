"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { FileText, LoaderCircle, Upload, UploadCloud, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/state-views";
import { useApp, useErrorText } from "@/hooks/use-app";
import { api } from "@/lib/api";
import type { ImportResult } from "@/types";

const ACCEPTED_TYPES = ["application/pdf", "image/png", "image/jpeg"];
const MAX_FILE_BYTES = 20 * 1024 * 1024;

export function ImportPage() {
  const { t, role } = useApp();
  const errorText = useErrorText();
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragover, setDragover] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const mutation = useMutation({
    mutationFn: api.import,
    onSuccess: (data) => {
      setResult(data);
      setFile(null);
      void client.invalidateQueries();
      toast.success(t("importSuccess"));
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const select = (next: File | undefined) => {
    if (!next) return;
    if (!ACCEPTED_TYPES.includes(next.type) || next.size > MAX_FILE_BYTES) {
      toast.error(t("invalidFile"));
      return;
    }
    setFile(next);
    setResult(null);
  };

  if (role !== "admin") {
    return (
      <EmptyState
        title={t("unavailable")}
        description={t("error401")}
        action={t("goHome")}
        onAction={() => location.assign("/data")}
      />
    );
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{t("importTitle")}</h1>
          <p>{t("importSubtitle")}</p>
        </div>
      </div>
      <div
        className={`import-drop ${dragover ? "dragover" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragover(true);
        }}
        onDragLeave={() => setDragover(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragover(false);
          select(e.dataTransfer.files[0]);
        }}
      >
        <UploadCloud size={42} strokeWidth={1.4} />
        <h2>{t("dropFile")}</h2>
        <p>{t("fileTypes")}</p>
        <input
          ref={input}
          className="sr-only"
          type="file"
          accept="application/pdf,image/png,image/jpeg"
          aria-label={t("chooseFile")}
          onChange={(e) => {
            select(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button
          variant="outline"
          disabled={mutation.isPending}
          onClick={() => input.current?.click()}
        >
          <Upload />
          {t("chooseFile")}
        </Button>
        {file && (
          <div className="file-selected">
            <FileText />
            <span>{file.name}</span>
            <Button
              variant="ghost"
              size="icon"
              disabled={mutation.isPending}
              aria-label={t("clear")}
              onClick={() => setFile(null)}
            >
              <X />
            </Button>
          </div>
        )}
        {file && (
          <Button disabled={mutation.isPending} onClick={() => mutation.mutate(file)}>
            {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <Upload />}
            {t(mutation.isPending ? "processing" : "import")}
          </Button>
        )}
      </div>
      {result && (
        <section className="import-results">
          <h2>
            {t("imported")}: {result.imported}
          </h2>
          {result.warnings.length > 0 && (
            <>
              <h3>{t("warnings")}</h3>
              <ul>
                {result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </>
          )}
          <Button className="mt-4" asChild>
            <Link href="/timetable">{t("timetable")}</Link>
          </Button>
        </section>
      )}
    </>
  );
}