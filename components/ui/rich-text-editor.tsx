"use client";

import { useEffect, useRef } from "react";
import { Bold, Italic, Link2, List, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { sanitizeBookingHtml } from "@/lib/sanitize-html";

interface RichTextEditorProps {
  value?: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export function RichTextEditor({
  value = "",
  onChange,
  placeholder = "Digite a mensagem exibida após o agendamento...",
  className,
  disabled = false,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastExternalValueRef = useRef<string>(value);

  useEffect(() => {
    if (!editorRef.current) return;
    if (value !== lastExternalValueRef.current && value !== editorRef.current.innerHTML) {
      editorRef.current.innerHTML = sanitizeBookingHtml(value);
      lastExternalValueRef.current = value;
    }
  }, [value]);

  useEffect(() => {
    if (editorRef.current && value && !editorRef.current.innerHTML) {
      editorRef.current.innerHTML = sanitizeBookingHtml(value);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emitChange = () => {
    if (!editorRef.current) return;
    const raw = editorRef.current.innerHTML;
    const plain = editorRef.current.textContent?.trim() || "";
    const clean = plain.length === 0 && !raw.includes("<li") ? "" : sanitizeBookingHtml(raw);
    lastExternalValueRef.current = clean;
    onChange(clean);
  };

  const execCommand = (command: string, commandValue?: string) => {
    if (disabled) return;
    editorRef.current?.focus();
    document.execCommand(command, false, commandValue);
    emitChange();
  };

  const handleAddLink = () => {
    if (disabled) return;
    const url = window.prompt("Informe o link (ex: https://...)");
    if (!url) return;
    const safeUrl = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
    execCommand("createLink", safeUrl);
  };

  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-background text-foreground overflow-hidden focus-within:ring-2 focus-within:ring-ring/40",
        disabled && "opacity-60 pointer-events-none",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-1 border-b border-border/60 bg-muted/40 px-2 py-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("bold")}
          className="h-7 w-7 p-0"
          title="Negrito"
        >
          <Bold className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("italic")}
          className="h-7 w-7 p-0"
          title="Itálico"
        >
          <Italic className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleAddLink}
          className="h-7 w-7 p-0"
          title="Inserir link"
        >
          <Link2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("insertUnorderedList")}
          className="h-7 w-7 p-0"
          title="Lista com marcadores"
        >
          <List className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("insertOrderedList")}
          className="h-7 w-7 p-0"
          title="Lista numerada"
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="relative">
        <div
          ref={editorRef}
          contentEditable={!disabled}
          suppressContentEditableWarning
          onInput={emitChange}
          onBlur={emitChange}
          data-placeholder={placeholder}
          className={cn(
            "min-h-[110px] px-3 py-2.5 text-sm leading-relaxed outline-none text-foreground",
            "[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:underline [&_a]:text-primary",
            "empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground empty:before:pointer-events-none",
          )}
        />
      </div>
    </div>
  );
}
