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

/**
 * A four-box code field drawn like a small blueprint strip: crop marks,
 * dimension ticks and a numbered cell for each digit. It only appears after
 * the person has asked for the code.
 */
export function CodeInput({ value, onChange, disabled = false, error, label = 'Verification code', autoFocus = true }: Props) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const focusAt = (index: number) => {
    const bounded = Math.max(0, Math.min(LENGTH - 1, index));
    refs.current[bounded]?.focus();
    refs.current[bounded]?.select();
  };

  useEffect(() => {
    if (!autoFocus) return;
    const target = refs.current[Math.min(value.length, LENGTH - 1)];
    target?.focus();
    // Run once when the strip appears; later focus is driven by typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus]);

  const commit = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, LENGTH);
    onChange(clean);
    focusAt(clean.length >= LENGTH ? LENGTH - 1 : clean.length);
  };

  /**
   * One cell = one digit. Keep the rest of the code intact when a filled cell
   * is edited, then advance to the next empty box.
   */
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
      if (index < value.length) {
        onChange(value.slice(0, index) + value.slice(index + 1));
        focusAt(index);
      } else if (value.length) {
        onChange(value.slice(0, -1));
        focusAt(Math.max(0, value.length - 2));
      }
      return;
    }
    if (event.key === 'Delete' && index < value.length) {
      event.preventDefault();
      onChange(value.slice(0, index) + value.slice(index + 1));
      focusAt(index);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusAt(index - 1);
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusAt(index + 1);
    }
  };

  const onPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const digits = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, LENGTH);
    if (!digits) return;
    event.preventDefault();
    commit(digits);
  };

  const filled = value.length;

  return (
    <div className={`bp-code ${error ? 'is-error' : ''} ${filled === LENGTH ? 'is-full' : ''}`} aria-label={label}>
      <div className="bp-code__head">
        <span className="mono bp-code__title">{label}</span>
        <span className="mono bp-code__ref">REF · 04 DIGITS</span>
      </div>

      <div className="bp-code__scale" aria-hidden="true">
        <span className="bp-code__scale-line" />
        <span className="mono">0</span>
        <span className="bp-code__scale-line" />
        <span className="mono">4</span>
        <span className="bp-code__scale-line" />
      </div>

      <div className="bp-code__row" role="group" aria-label="Enter the 4-digit code">
        {Array.from({ length: LENGTH }, (_, index) => {
          const digit = value[index] ?? '';
          const active = index === value.length;
          return (
            <label
              key={index}
              className={`bp-code__cell ${digit ? 'is-filled' : ''} ${active ? 'is-next' : ''}`}
              onClick={() => focusAt(Math.min(value.length, index))}
            >
              <span className="mono bp-code__index">0{index + 1}</span>
              <input
                ref={(node) => {
                  refs.current[index] = node;
                }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                maxLength={1}
                value={digit}
                disabled={disabled}
                aria-label={`Digit ${index + 1}`}
                onChange={(event) => onDigit(index, event.target.value)}
                onKeyDown={(event) => onKeyDown(index, event)}
                onPaste={onPaste}
              />
              <span className="bp-code__corner bp-code__corner--tl" aria-hidden="true" />
              <span className="bp-code__corner bp-code__corner--tr" aria-hidden="true" />
              <span className="bp-code__corner bp-code__corner--bl" aria-hidden="true" />
              <span className="bp-code__corner bp-code__corner--br" aria-hidden="true" />
            </label>
          );
        })}
      </div>

      <p className={`mono bp-code__hint ${error ? 'is-error' : ''}`}>
        {error || (disabled ? 'Checking the code…' : 'Type the 4 digits from the email. They expire in 5 minutes.')}
      </p>
    </div>
  );
}
