"use client";

import { Paperclip, X } from "lucide-react";
import { useRef } from "react";

import { ALLOWED_EXTENSIONS, fmtBytes, MAX_FILE_MB, MAX_FILES } from "@/lib/format";

/** Returns an error message for an invalid selection, or null. Server re-validates. */
export function validateFiles(files: File[]): string | null {
  if (files.length > MAX_FILES) return `You can attach at most ${MAX_FILES} files`;
  const allowed = ALLOWED_EXTENSIONS.split(",");
  for (const f of files) {
    const ext = f.name.includes(".") ? f.name.slice(f.name.lastIndexOf(".")).toLowerCase() : "";
    if (!allowed.includes(ext)) return `File type '${ext || "unknown"}' is not allowed`;
    if (f.size > MAX_FILE_MB * 1024 * 1024) return `'${f.name}' exceeds ${MAX_FILE_MB} MB`;
    if (f.size === 0) return `'${f.name}' is empty`;
  }
  return null;
}

export function FilePicker({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input
        ref={ref}
        type="file"
        multiple
        accept={ALLOWED_EXTENSIONS}
        className="hidden"
        onChange={(e) => {
          onChange([...files, ...Array.from(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50"
      >
        <Paperclip className="size-4" aria-hidden /> Attach files
      </button>
      <span className="ml-2 text-xs text-slate-500">
        Up to {MAX_FILES} files, {MAX_FILE_MB} MB each (images, PDF, Office, text, CSV, ZIP)
      </span>
      {files.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-xs text-slate-700">
              {f.name} <span className="text-slate-500">({fmtBytes(f.size)})</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
