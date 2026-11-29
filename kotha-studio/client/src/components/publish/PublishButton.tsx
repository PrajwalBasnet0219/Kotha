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
}: {
  status: ProjectState;
  onPublish: () => void;
}) {
  const [working, setWorking] = useState(false);
  const [started, setStarted] = useState(false);
  const done = useRef(false);
  const publishRef = useRef(onPublish);
  publishRef.current = onPublish;

  useEffect(() => {
    if (!working) return;
    done.current = false;
    const timer = window.setTimeout(() => {
      setWorking(false);
      if (!done.current) {
        done.current = true;
        publishRef.current();
      }
    }, 2400);
    return () => window.clearTimeout(timer);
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
        className="btn btn--solid btn--sm"
        disabled={working}
        onClick={() => {
          setStarted(true);
          setWorking(true);
        }}
      >
        {working ? 'Publishing…' : 'Publish design'}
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
