import { useEffect, useRef } from 'react';

type Props = {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  error?: string;
  label?: string;
  autoFocus?: boolean;
};

const LENGTH = 4;

/** Four-digit verification field, remade to match the site sheet design.
 *
 *  One box per digit; `inputMode="numeric"`, `autoComplete="one-time-code"` on
 *  the first cell, arrow/backspace/delete navigation, paste-a-code, and a live
 *  `aria-label`. Inside the sign-up code sheet it sits on the same paper,
 *  hairlines and type as the rest of the auth sheet. */
export function CodeInput({ value, onChange, disabled = false, error, label = 'Verification code', autoFocus = true }: Props) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  const focusAt = (index: number) => {
    const bounded = Math.max(0, Math.min(LENGTH - 1, index));
    refs.current[bounded]?.focus();
    refs.current[bounded]?.select();
  };

  useEffect(() => {
    if (!autoFocus) return;
    refs.current[Math.min(value.length, LENGTH - 1)]?.focus();
    // run once when it appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus]);

  const commit = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, LENGTH);
    onChange(clean);
    focusAt(clean.length >= LENGTH ? LENGTH - 1 : clean.length);
  };

  const onDigit = (index: number, raw: string) => {
    const digit = raw.replace(/\D/g, '').slice(-1);
    if (!digit) {
      onChange(value.slice(0, index) + value.slice(index + 1));
      return;
    }
    const next = (value.slice(0, index) + digit + value.slice(index + 1)).slice(0, LENGTH);
    onChange(next);
    focusAt(Math.min(next.length, LENGTH - 1));
  };

  const onKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      event.preventDefault();
      if (index < value.length) onChange(value.slice(0, index) + value.slice(index + 1));
      else if (value.length) onChange(value.slice(0, -1));
      focusAt(index < value.length ? index : Math.max(0, value.length - 1));
      return;
    }
    if (event.key === 'Delete' && index < value.length) {
      event.preventDefault();
      onChange(value.slice(0, index) + value.slice(index + 1));
      focusAt(index);
      return;
    }
    if (event.key === 'ArrowLeft') { event.preventDefault(); focusAt(index - 1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); focusAt(index + 1); }
  };

  const onPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const digits = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, LENGTH);
    if (!digits) return;
    event.preventDefault();
    commit(digits);
  };

  const filled = value.length;

  return (
    <div
      className={`otp ${error ? 'is-error' : ''} ${filled === LENGTH ? 'is-full' : ''}`}
      aria-label={label}
    >
      <div className="otp__label" aria-hidden="true">
        <span className="mono">{label}</span>
        <span className="mono otp__meta">4-digit code</span>
      </div>

      <div className="otp__row" role="group" aria-label="Enter the 4-digit code">
        {Array.from({ length: LENGTH }, (_, index) => {
          const digit = value[index] ?? '';
          const active = index === value.length;
          return (
            <span key={index} className={`otp__cell ${digit ? 'is-filled' : ''} ${active ? 'is-next' : ''}`}>
              <input
                ref={(node) => { refs.current[index] = node; }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                maxLength={1}
                value={digit}
                disabled={disabled}
                aria-label={`Digit ${index + 1} of ${LENGTH}`}
                onChange={(event) => onDigit(index, event.target.value)}
                onKeyDown={(event) => onKeyDown(index, event)}
                onPaste={onPaste}
                onClick={() => focusAt(Math.min(value.length, index))}
              />
            </span>
          );
        })}
      </div>

      <p className={`mono otp__hint ${error ? 'is-error' : ''}`} role="status">
        {error || (disabled ? 'Checking…' : 'Type the 4 digits from the email · expires in 5 minutes')}
      </p>
    </div>
  );
}
