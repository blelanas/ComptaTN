import clsx from 'clsx';
import { forwardRef, useEffect, useState, type KeyboardEvent } from 'react';
import { montantInput, parseMontant, type Millimes } from '@/lib/money';

/**
 * Amount field in TND. Accepts « 1 191,5 », « 1191.5 »… and keeps whole
 * millimes. While the text is not a valid amount, the field turns red and the
 * last valid value is kept.
 */
export const MontantInput = forwardRef<
  HTMLInputElement,
  {
    value: Millimes;
    onChange: (value: Millimes) => void;
    invalid?: boolean;
    className?: string;
    ariaLabel?: string;
    placeholder?: string;
    onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
    disabled?: boolean;
  }
>(function MontantInput({ value, onChange, invalid, className, ariaLabel, placeholder, onKeyDown, disabled }, ref) {
  const [text, setText] = useState(montantInput(value));
  const [bad, setBad] = useState(false);

  // Follow outside changes (balancing line, quick entry…).
  useEffect(() => {
    setText((current) => (parseMontant(current) === value ? current : montantInput(value)));
    setBad(false);
  }, [value]);

  return (
    <input
      ref={ref}
      inputMode="decimal"
      autoComplete="off"
      aria-label={ariaLabel}
      aria-invalid={invalid || bad || undefined}
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      className={clsx('input num text-right', (invalid || bad) && 'border-danger-600 focus:border-danger-600', className)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setText(e.target.value);
        const parsed = parseMontant(e.target.value);
        if (parsed === null || parsed < 0) {
          setBad(true);
          return;
        }
        setBad(false);
        onChange(parsed);
      }}
      onBlur={() => {
        if (!bad) setText(montantInput(value));
      }}
      onKeyDown={onKeyDown}
    />
  );
});
