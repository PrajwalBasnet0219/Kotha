import { useMemo, useRef, useState } from 'react';
import { commandHint, parseCommand, type ParsedCommand } from '../../blueprint/commands';

type CommandLineProps = {
  onRun: (command: ParsedCommand) => void;
};

export function CommandLine({ onRun }: CommandLineProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [cursor, setCursor] = useState(-1);

  const hints = useMemo(() => commandHint(value), [value]);

  const submit = () => {
    const parsed = parseCommand(value);
    if (!parsed) return;
    setHistory((current) => [value, ...current].slice(0, 24));
    setCursor(-1);
    setValue('');
    onRun(parsed);
  };

  return (
    <div className={`bp-cmd ${focused ? 'is-focused' : ''}`}>
      {focused && hints.length ? (
        <ul className="bp-cmd__hints" role="listbox" aria-label="Command suggestions">
          {hints.map((entry) => (
            <li key={entry.name}>
              <button
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  setValue(entry.usage);
                  inputRef.current?.focus();
                }}
              >
                <span className="mono bp-cmd__usage">{entry.usage}</span>
                <span className="bp-cmd__desc">{entry.description}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <label className="bp-cmd__bar">
        <span className="mono bp-cmd__prompt" aria-hidden="true">›</span>
        <input
          ref={inputRef}
          value={value}
          spellCheck={false}
          autoComplete="off"
          placeholder="Type a command — move, copy, rotate, offset, trim, hatch…"
          aria-label="Blueprint command line"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            } else if (event.key === 'Escape') {
              setValue('');
              inputRef.current?.blur();
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              const next = Math.min(history.length - 1, cursor + 1);
              if (next >= 0 && history[next] !== undefined) {
                setCursor(next);
                setValue(history[next]);
              }
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              const next = cursor - 1;
              setCursor(next);
              setValue(next >= 0 ? history[next] ?? '' : '');
            }
          }}
        />
        <kbd className="mono">Enter</kbd>
      </label>
    </div>
  );
}
