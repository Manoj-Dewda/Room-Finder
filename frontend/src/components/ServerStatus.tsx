import type { Status } from '../hooks/useServerStatus';

export function ServerBanner({ status, retry }: { status: Status; retry: () => void }) {
  if (status === 'ready' || status === 'checking') return null;
  return (
    <div className={`banner banner-${status}`} role="status" aria-live="polite">
      {status === 'waking' ? (
        <>
          <span className="spinner" aria-hidden="true" />
          Waking up the server. It sleeps when idle on free hosting, so the first load can take up to a minute.
        </>
      ) : (
        <>
          The server isn't responding right now.{' '}
          <button className="link-button" onClick={retry}>
            Try again
          </button>
        </>
      )}
    </div>
  );
}
