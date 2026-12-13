import {
  useLayoutEffect,
  useRef,
  type DragEventHandler,
  type FormEventHandler,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { FileCode2, FileSpreadsheet, FileText, X } from "lucide-react";

interface PromptComposerProps {
  children: ReactNode;
  dragging?: boolean;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  onDragOver?: DragEventHandler<HTMLFormElement>;
  onDragLeave?: DragEventHandler<HTMLFormElement>;
  onDrop?: DragEventHandler<HTMLFormElement>;
  className?: string;
}

/**
 * Reusable shadcn/ui Tailwind v4 InputGroup + PromptInput form shell.
 * Moves focus-visible rings onto the outer card container via `:has([data-slot=prompt-composer-control]:focus-visible)`
 * so the inner borderless textarea never renders a colliding inner focus rectangle.
 */
export function PromptComposer({
  children,
  dragging = false,
  onSubmit,
  onDragOver,
  onDragLeave,
  onDrop,
  className = "",
}: PromptComposerProps) {
  return (
    <form
      data-slot="prompt-composer"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.(e);
      }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`rounded-3xl border bg-[var(--bg-surface)] px-3.5 pt-3 pb-2.5 sm:px-4 sm:pt-3.5 sm:pb-3 shadow-[0_8px_30px_rgba(0,0,0,0.05)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.34)] transition-[border-color,box-shadow,background-color] duration-200 ${
        dragging
          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)]/35 ring-4 ring-black/[0.06] dark:ring-white/[0.10]"
          : "border-[var(--border-hairline)] hover:border-[var(--border-strong)] focus-within:border-[var(--border-strong)] has-[[data-slot=prompt-composer-control]:focus-visible]:border-[var(--accent-primary)] has-[[data-slot=prompt-composer-control]:focus-visible]:ring-4 has-[[data-slot=prompt-composer-control]:focus-visible]:ring-black/[0.06] dark:has-[[data-slot=prompt-composer-control]:focus-visible]:ring-white/[0.10]"
      } ${className}`}
    >
      {children}
    </form>
  );
}

interface PromptComposerAttachmentCardProps {
  file: File;
  removeLabel: string;
  onRemove: () => void;
}

/**
 * Compact file attachment pill inspired by ChatGPT / Manus prompt composers,
 * showing extension badge, filename, formatted KB size, and explicit remove trigger.
 */
export function PromptComposerAttachmentCard({
  file,
  removeLabel,
  onRemove,
}: PromptComposerAttachmentCardProps) {
  const ext = (file.name.split(".").pop() || "FILE").toUpperCase().slice(0, 5);
  const Icon =
    ext === "CSV" ? FileSpreadsheet : ext === "XML" || ext === "JSON" || ext === "JSONL" ? FileCode2 : FileText;

  return (
    <div
      data-slot="prompt-composer-attachment"
      className="mb-2 inline-flex items-center gap-2 max-w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/90 px-2.5 py-1.5 text-[13px] text-[var(--text-primary)]"
    >
      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--text-secondary)] shrink-0">
        <Icon className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
        <span>{ext}</span>
      </span>
      <span className="truncate max-w-[240px] font-medium">{file.name}</span>
      <span className="text-xs text-[var(--text-muted)] tabular-nums shrink-0">
        {(file.size / 1024).toFixed(1)} KB
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        title={removeLabel}
        className="pressable p-1 rounded-full hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

interface PromptComposerTextareaProps {
  id: string;
  value: string;
  placeholder: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  clearLabel: string;
  canSubmit: boolean;
  onChange: (value: string) => void;
  onSubmitShortcut: () => void;
  onClear?: () => void;
}

/**
 * Borderless auto-growing textarea replacing raw `<input type="text">` so long video URLs
 * wrap cleanly, Chrome does not obscure the bottom toolbar with URL autofill history menus,
 * and IME composition (`isComposing`) is never interrupted by Enter.
 */
export function PromptComposerTextarea({
  id,
  value,
  placeholder,
  ariaDescribedBy,
  clearLabel,
  canSubmit,
  onChange,
  onSubmitShortcut,
  onClear,
}: PromptComposerTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const clamped = Math.min(Math.max(el.scrollHeight, 44), 112);
    el.style.height = `${clamped}px`;
  }, [value]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter") {
      if (e.nativeEvent.isComposing) return;
      if (e.shiftKey) return;
      e.preventDefault();
      if ((e.ctrlKey || e.metaKey) && canSubmit) {
        onSubmitShortcut();
      } else {
        e.currentTarget.blur();
      }
    }
  };

  return (
    <div className="relative flex items-start gap-1.5">
      <textarea
        ref={textareaRef}
        id={id}
        name="video_source"
        data-slot="prompt-composer-control"
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-describedby={ariaDescribedBy}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="done"
        className="w-full min-h-[44px] max-h-[112px] resize-none overflow-y-auto px-1.5 py-2.5 text-[15px] sm:text-sm leading-relaxed bg-transparent text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus-visible:outline-none"
      />
      {value.length > 0 && (
        <button
          type="button"
          onClick={() => {
            if (onClear) onClear();
            else onChange("");
            textareaRef.current?.focus();
          }}
          aria-label={clearLabel}
          title={clearLabel}
          className="pressable mt-2 p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

interface PromptComposerToolbarProps {
  children: ReactNode;
  ariaLabel?: string;
}

/**
 * Bottom action toolbar (`role="toolbar"`) paired inside PromptComposer without
 * a hard full-width divider cutting the empty prompt surface in half.
 */
export function PromptComposerToolbar({ children, ariaLabel }: PromptComposerToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label={ariaLabel}
      data-slot="prompt-composer-footer"
      className="flex flex-wrap items-center justify-between gap-2 pt-2"
    >
      {children}
    </div>
  );
}
