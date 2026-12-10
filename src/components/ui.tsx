import { AnimatePresence, motion } from "framer-motion";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
export { cx };

type Variant = "primary" | "secondary" | "ghost" | "danger" | "accent";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm",
  accent: "bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm",
  secondary: "bg-white text-gray-800 border border-gray-300 hover:bg-gray-50 shadow-sm",
  ghost: "bg-transparent text-gray-700 hover:bg-gray-100",
  danger: "bg-white text-red-700 border border-red-200 hover:bg-red-50",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg" }) {
  const sizes = { sm: "px-3 py-1.5 text-sm", md: "px-4 py-2 text-base", lg: "px-6 py-3 text-lg" };
  return (
    <button
      type="button"
      {...props}
      className={cx("rounded-xl font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]", VARIANTS[variant], sizes[size], className)}
    />
  );
}

export function Card({ className, children, "data-testid": testId }: { className?: string; children: ReactNode; "data-testid"?: string }) {
  return (
    <section data-testid={testId} className={cx("bg-white/90 backdrop-blur border border-gray-100 shadow-sm rounded-2xl p-5", className)}>
      {children}
    </section>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-3">
      <h2 className="text-lg font-semibold text-slate-800">{children}</h2>
      {aside}
    </div>
  );
}

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="mb-4">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-700 mb-1">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-600 mt-1">
          {error}
        </p>
      )}
    </div>
  );
}

const TONES = {
  gray: "bg-gray-100 text-gray-700",
  green: "bg-emerald-100 text-emerald-800",
  indigo: "bg-indigo-100 text-indigo-800",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-800",
};

export function Badge({ tone = "gray", children, className }: { tone?: keyof typeof TONES; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium", TONES[tone], className)}>{children}</span>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; badge?: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-gray-200 mb-5 -mx-1 px-1">
      {tabs.map((t) => (
        <button type="button"
          key={t.id}
          role="tab"
          aria-selected={t.id === value}
          onClick={() => onChange(t.id)}
          className={cx(
            "px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px rounded-t-lg",
            t.id === value ? "border-emerald-600 text-emerald-700" : "border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50",
          )}
        >
          {t.label}
          {t.badge && <span className="ml-1.5 rounded-full bg-gray-100 text-gray-600 px-1.5 text-xs">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1">
      {options.map((o) => (
        <button type="button"
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cx("px-3 py-1.5 rounded-lg text-sm font-medium", o.value === value ? "bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-300" : "text-gray-600 hover:text-gray-900")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Choice({
  selected,
  onClick,
  emoji,
  title,
  description,
  disabled,
  badge,
}: {
  selected?: boolean;
  onClick?: () => void;
  emoji?: string;
  title: string;
  description?: string;
  disabled?: boolean;
  badge?: ReactNode;
}) {
  return (
    <button type="button"
      role="radio"
      aria-checked={!!selected}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "text-left rounded-2xl border p-4 w-full h-full flex gap-3 items-start",
        selected ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200" : "border-gray-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/40",
      )}
    >
      {emoji && <span className="text-2xl leading-none mt-0.5">{emoji}</span>}
      <span className="min-w-0">
        <span className="font-semibold text-slate-800 flex items-center gap-2 flex-wrap">
          {title}
          {badge}
        </span>
        {description && <span className="block text-sm text-gray-500 mt-0.5">{description}</span>}
      </span>
    </button>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  // Escape closes the dialog; the page behind doesn't scroll meanwhile.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={cx("relative w-full bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92vh] flex flex-col", wide ? "sm:max-w-2xl" : "sm:max-w-md")}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
          >
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-gray-100">
              <h3 className="text-lg font-semibold text-slate-800">{title}</h3>
              <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg px-2 py-1 text-gray-500 hover:bg-gray-100">
                ✕
              </button>
            </div>
            <div className="px-5 py-4 overflow-y-auto">{children}</div>
            {footer && <div className="px-5 py-3 border-t border-gray-100 flex flex-wrap justify-end gap-2">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function EmptyState({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return (
    <div className="text-center py-10 px-4">
      <div className="text-4xl mb-2">{emoji}</div>
      <p className="font-semibold text-slate-700">{title}</p>
      {children && <div className="text-sm text-gray-500 mt-1 max-w-md mx-auto">{children}</div>}
    </div>
  );
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-16 text-gray-500">
      <span className="h-5 w-5 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
      {label}
    </div>
  );
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-2 mb-6 overflow-x-auto" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2 shrink-0" aria-current={i === current ? "step" : undefined}>
          <span
            className={cx(
              "h-7 w-7 rounded-full grid place-items-center text-sm font-semibold",
              i < current ? "bg-emerald-600 text-white" : i === current ? "bg-indigo-600 text-white" : "bg-gray-200 text-gray-500",
            )}
          >
            {i < current ? "✓" : i + 1}
          </span>
          <span className={cx("text-sm", i === current ? "font-semibold text-slate-800" : "text-gray-500")}>{s}</span>
          {i < steps.length - 1 && <span className="w-6 h-px bg-gray-300" />}
        </li>
      ))}
    </ol>
  );
}

export function Toasts({ items, onDismiss }: { items: { id: number; kind: string; text: string }[]; onDismiss: (id: number) => void }) {
  return (
    // Phones: top of the screen, so toasts never cover a bottom sheet's buttons. Larger screens: bottom right.
    <div
      aria-live="polite"
      data-testid="toasts"
      className="fixed z-[60] flex flex-col gap-2 top-3 inset-x-3 pt-[env(safe-area-inset-top)] sm:pt-0 sm:inset-x-auto sm:top-auto sm:bottom-4 sm:right-4 sm:max-w-sm"
    >
      <AnimatePresence>
        {items.map((t) => (
          <motion.div
            key={t.id}
            role={t.kind === "error" ? "alert" : "status"}
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8 }}
            className={cx(
              "rounded-xl px-4 py-3 shadow-lg text-sm flex gap-3 items-start",
              t.kind === "error" ? "bg-red-600 text-white" : t.kind === "success" ? "bg-emerald-600 text-white" : "bg-slate-800 text-white",
            )}
          >
            <span className="flex-1">{t.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => onDismiss(t.id)} className="opacity-70 hover:opacity-100">
              ✕
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** A password box with a Show/Hide toggle, so people can check what they typed. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={shown ? "text" : "password"} className={cx("pr-12", props.className)} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        title={shown ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-1 my-1 px-2.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-100 grid place-items-center"
      >
        {shown ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
      </button>
    </div>
  );
}
