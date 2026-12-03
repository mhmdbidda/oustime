"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, CalendarDays, LoaderCircle, MessageSquare, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useApp, useErrorText } from "@/hooks/use-app";

export function CommandPanel() {
  const { t } = useApp();
  const client = useQueryClient();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const [command, setCommand] = useState("");
  const [result, setResult] = useState<{ command: string; reply: string } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const mutation = useMutation({
    mutationFn: api.command,
    onSuccess: (data, text) => {
      setResult({ command: text, reply: data.reply });
      setCommand("");
      if (data.changed) {
        void client.invalidateQueries();
        toast.success(t("timetableUpdated"));
      }
      input.current?.focus();
    },
    onError: (error) => {
      toast.error(errorText(error));
      input.current?.focus();
    },
  });

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  return (
    <>
      <Button
        className="assistant-launcher"
        size="icon"
        title={t("assistant")}
        aria-label={t("assistant")}
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <MessageSquare />}
      </Button>
      {open && (
        <section className="command-panel" aria-label={t("assistant")}>
          <header>
            <span>
              <CalendarDays />
              {t("assistant")}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("close")}
              onClick={() => setOpen(false)}
            >
              <X />
            </Button>
          </header>
          <div className="command-transcript" aria-live="polite">
            {result ? (
              <>
                <p className="user-message">{result.command}</p>
                <div className="markdown-response">
                  <ReactMarkdown>{result.reply}</ReactMarkdown>
                </div>
              </>
            ) : (
              <div className="command-empty">
                <CalendarDays size={28} />
                <h3>{t("commandEmpty")}</h3>
              </div>
            )}
            {mutation.isPending && (
              <p className="typing-indicator">
                <LoaderCircle className="animate-spin" size={16} />
                {t("processing")}
              </p>
            )}
            {mutation.isError && <p className="text-destructive">{t("commandFailed")}</p>}
          </div>
          <form
            className="command-composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (command.trim() && !mutation.isPending) mutation.mutate(command.trim());
            }}
          >
            <textarea
              ref={input}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={t("commandPlaceholder")}
              aria-label={t("commandPlaceholder")}
              rows={2}
            />
            <Button
              size="icon"
              type="submit"
              disabled={!command.trim() || mutation.isPending}
              aria-label={t("send")}
            >
              {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <ArrowUp />}
            </Button>
          </form>
        </section>
      )}
    </>
  );
}