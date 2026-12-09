// Uploading files (product images, news pictures, attachments): checks before sending, a queue that sends one
// file at a time with progress, the drop zone and the list of running uploads.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { errorText, fieldErrors, formatBytes, type MessageContext } from '../messages';
import { ProgressBar } from '../ui';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',');
export const IMAGE_MAX = 8 * 1024 * 1024;

export const ATTACHMENT_EXTS = ['pdf', 'doc', 'docx'];
export const ATTACHMENT_ACCEPT =
  '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const ATTACHMENT_MAX = 25 * 1024 * 1024;

/** Why this image can't be uploaded, or '' when it can. The server checks the content again. */
export function imageProblem(f: File): string {
  if (!IMAGE_TYPES.includes(f.type)) return 'Use a JPEG, PNG or WebP image.';
  if (f.size > IMAGE_MAX) return `Too large (${formatBytes(f.size)}). The limit is 8 MB.`;
  return '';
}

/**
 * Why this attachment can't be uploaded, or '' when it can. Judged by the name here; the server reads the content
 * (and refuses Word files with macros).
 */
export function attachmentProblem(f: File | null): string {
  if (!f) return 'Choose a file.';
  const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1].toLowerCase() ?? '';
  if (!ATTACHMENT_EXTS.includes(ext)) return 'Use a PDF, DOC or DOCX file.';
  if (f.size > ATTACHMENT_MAX) return `Too large (${formatBytes(f.size)}). The limit is 25 MB.`;
  return '';
}

export interface UploadJob {
  id: number;
  name: string;
  /** 0 to 1. */
  progress: number;
  error?: string;
}

interface QueueOptions<T> {
  /** '' when the file may be sent, else the message to show for it. */
  check: (file: File) => string;
  send: (file: File, onProgress: (p: number) => void) => Promise<T>;
  /** After each successful upload, in the order the files were added. */
  onDone: (result: T, file: File) => void;
  /** The wording of server errors ('news': a post's limits). */
  context?: MessageContext;
}

/**
 * Upload files one at a time, in order, also across several drops: each upload needs the revision the previous one
 * returned. A finished upload leaves the list; a refused one stays with its message until clear(). The latest
 * check, send and onDone are used for every file, so they may read the newest props.
 */
export function useUploadQueue<T>(options: QueueOptions<T>): { jobs: UploadJob[]; add: (files: File[]) => void; clear: () => void } {
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const waiting = useRef<{ id: number; file: File }[]>([]);
  const running = useRef(false);
  const lastId = useRef(0);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (let next = waiting.current.shift(); next; next = waiting.current.shift()) {
        const { id, file } = next;
        const update = (patch: Partial<UploadJob>) => setJobs((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x)));
        let result: T;
        try {
          result = await latest.current.send(file, (p) => update({ progress: p }));
        } catch (e) {
          const ctx = latest.current.context;
          update({ error: fieldErrors(e, ctx).file ?? errorText(e, ctx) });
          continue;
        }
        setJobs((all) => all.filter((x) => x.id !== id));
        latest.current.onDone(result, file);
      }
    } finally {
      running.current = false;
    }
  }, []);

  const add = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      const added = files.map((file) => ({ id: ++lastId.current, file, error: latest.current.check(file) }));
      setJobs((all) => [...all, ...added.map(({ id, file, error }) => ({ id, name: file.name, progress: 0, ...(error ? { error } : {}) }))]);
      waiting.current.push(...added.filter((a) => !a.error).map(({ id, file }) => ({ id, file })));
      void run();
    },
    [run],
  );

  const clear = useCallback(() => setJobs((all) => all.filter((x) => !x.error)), []);
  return { jobs, add, clear };
}

/** Drop files here, or choose them with the button (a hidden file input). `children` explain what may be dropped. */
export function DropZone({
  accept,
  multiple = false,
  onFiles,
  buttonLabel,
  children,
}: {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  buttonLabel: string;
  children?: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      className={`drop ${over ? 'is-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files];
        onFiles(multiple ? files : files.slice(0, 1));
      }}
    >
      {children}
      <button type="button" className="btn btn--primary" onClick={() => input.current?.click()}>
        {buttonLabel}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** The running and refused uploads, read out as they change. */
export function UploadJobs({ jobs, onClear }: { jobs: UploadJob[]; onClear: () => void }) {
  if (!jobs.length) return null;
  return (
    <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-live="polite">
      {jobs.map((j) => (
        <li key={j.id} className="stack" style={{ gap: 4 }}>
          <span>
            {j.name} {j.error ? <span className="field__error">— {j.error}</span> : <span className="muted">— {Math.round(j.progress * 100)}%</span>}
          </span>
          {!j.error ? <ProgressBar value={j.progress} label={`Uploading ${j.name}`} /> : null}
        </li>
      ))}
      {jobs.some((j) => j.error) ? (
        <li>
          <button type="button" className="btn btn--sm" onClick={onClear}>
            Clear messages
          </button>
        </li>
      ) : null}
    </ul>
  );
}
