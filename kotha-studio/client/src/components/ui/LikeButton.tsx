import { useNavigate } from 'react-router-dom';
import { toggleLike } from '../../lib/store';
import { toggleRemoteLike } from '../../lib/studioSync';

export function LikeButton({
  projectId,
  likes,
  userId,
  showCount = true,
}: {
  projectId: string;
  likes?: string[];
  userId: string | null;
  showCount?: boolean;
}) {
  const navigate = useNavigate();
  const count = likes?.length ?? 0;
  const liked = Boolean(userId && likes?.includes(userId));

  return (
    <button
      type="button"
      className={`like ${liked ? 'is-liked' : ''}`}
      aria-pressed={liked}
      aria-label={`${liked ? 'Remove your like from' : 'Like'} this plan · ${count} like${count === 1 ? '' : 's'}`}
      title={userId ? undefined : 'Sign in to like a plan'}
      onClick={(event) => {
        event.stopPropagation();
        if (!userId) {
          navigate('/signin');
          return;
        }
        toggleLike(projectId, userId);
        void toggleRemoteLike(projectId, userId);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20.6S3.8 15.6 2.5 10.4A4.9 4.9 0 0 1 12 6.9a4.9 4.9 0 0 1 9.5 3.5c-1.3 5.2-9.5 10.2-9.5 10.2Z" />
      </svg>
      {showCount ? <span className="mono like__count">{count}</span> : null}
    </button>
  );
}
