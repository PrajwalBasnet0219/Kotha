import { useEffect, useRef, useState } from 'react';
import ThoughtLine from '../reactbits/ThoughtLine';
import '../reactbits/ThoughtLine.css';
import type { ProjectState } from '../../lib/store';

const STEPS = [
  'Checking rooms and openings',
  'Measuring walls and floors',
  'Stacking the 3D preview',
  'Sending to admin review',
];

export function PublishButton({
  status,
  onPublish,
  onSettled,
}: {
  status: ProjectState;
  onPublish: () => void;
  onSettled?: () => void;
}) {
  const [working, setWorking] = useState(false);
  const [started, setStarted] = useState(false);
  const [progress, setProgress] = useState(0);
  const done = useRef(false);
  const publishRef = useRef(onPublish);
  const settledRef = useRef(onSettled);
  publishRef.current = onPublish;
  settledRef.current = onSettled;

  useEffect(() => {
    if (!working) return;
    done.current = false;
    const begun = performance.now();
    const ticker = window.setInterval(() => {
      setProgress(Math.min(100, ((performance.now() - begun) / 2400) * 100));
    }, 60);
    const timer = window.setTimeout(() => {
      setProgress(100);
      setWorking(false);
      window.clearInterval(ticker);
      if (!done.current) {
        done.current = true;
        publishRef.current();
        settledRef.current?.();
      }
    }, 2400);
    return () => {
      window.clearInterval(ticker);
      window.clearTimeout(timer);
    };
  }, [working]);

  if (status === 'in-review') {
    return <p className="mono publish-action__note">With admin · awaiting approval</p>;
  }
  if (status === 'ready') {
    return <p className="mono publish-action__note">Published · ready for handover</p>;
  }

  return (
    <div className="publish-action">
      <button
        type="button"
        className={`liquid-publish ${working ? 'is-busy' : ''}`}
        disabled={working}
        onClick={() => {
          setStarted(true);
          setProgress(0);
          setWorking(true);
        }}
      >
        <span className="liquid-publish__fill" style={{ width: `${progress}%` }} />
        <span className="liquid-publish__label mono">
          {working ? `Publishing · ${Math.round(progress)}%` : 'Publish design'}
        </span>
      </button>
      {started ? (
        <ThoughtLine
          label="Publishing design"
          doneLabel="Sent for review"
          glyph="dot"
          steps={STEPS}
          working={working}
          settleAfter={2.1}
          fontSize={11}
          color="var(--ink)"
          glyphColor="var(--ink)"
          showTimer={false}
          className="publish-action__line"
        />
      ) : null}
    </div>
  );
}
