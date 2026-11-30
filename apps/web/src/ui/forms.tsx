import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, useId } from 'react';

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  error?: string | undefined;
  hint?: string;
}

export function TextField({ label, error, hint, ...input }: TextFieldProps) {
  const id = useId();
  const describedBy =
    error !== undefined ? `${id}-error` : hint !== undefined ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-concrete-100">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error !== undefined}
        aria-describedby={describedBy}
        className="rounded-lg border border-concrete-700 bg-concrete-900 px-3 py-2.5 text-concrete-100 outline-none placeholder:text-concrete-400 focus:border-neon-cyan focus:ring-2 focus:ring-neon-cyan/30 aria-[invalid=true]:border-neon-magenta"
        {...input}
      />
      {error !== undefined ? (
        <p id={`${id}-error`} className="text-sm text-neon-magenta">
          {error}
        </p>
      ) : (
        hint !== undefined && (
          <p id={`${id}-hint`} className="text-sm text-concrete-400">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  ...props
}: {
  children: ReactNode;
  variant?: 'primary' | 'ghost';
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles =
    variant === 'primary'
      ? 'bg-neon-magenta text-concrete-950 hover:brightness-110'
      : 'border border-concrete-700 text-concrete-100 hover:border-neon-cyan';
  return (
    <button
      type="button"
      className={`rounded-lg px-4 py-2.5 font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon-cyan disabled:cursor-not-allowed disabled:opacity-50 ${styles}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function FormAlert({ tone, children }: { tone: 'error' | 'success'; children: ReactNode }) {
  const styles =
    tone === 'error'
      ? 'border-neon-magenta/50 bg-neon-magenta/10 text-concrete-100'
      : 'border-neon-cyan/50 bg-neon-cyan/10 text-concrete-100';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-lg border px-3 py-2.5 text-sm ${styles}`}
    >
      {children}
    </div>
  );
}

/** Carte centrée des pages de compte. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
      <section className="rounded-2xl border border-concrete-700 bg-concrete-900/80 p-6 shadow-xl sm:p-8">
        <h1 className="mb-6 font-tag text-3xl text-neon-cyan">{title}</h1>
        {children}
      </section>
    </main>
  );
}
