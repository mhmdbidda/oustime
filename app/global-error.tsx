'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: 'system-ui, sans-serif',
          display: 'flex',
          minHeight: '100vh',
          alignItems: 'center',
          justifyContent: 'center',
          margin: 0,
          background: '#f8fafc',
          color: '#0f172a',
        }}
      >
        <main style={{ textAlign: 'center', padding: '2rem', maxWidth: '32rem' }}>
          <h1 style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>Something went wrong</h1>
          <p style={{ color: '#475569', marginBottom: '0.25rem' }}>
            An unexpected error interrupted the application.
          </p>
          <p style={{ color: '#475569', marginBottom: '1.5rem' }}>
            حدث خطأ غير متوقع. حاول مرة أخرى.
          </p>
          {error.digest ? (
            <p style={{ color: '#94a3b8', fontSize: '0.75rem', marginBottom: '1rem' }}>
              {error.digest}
            </p>
          ) : null}
          <button
            type="button"
            onClick={reset}
            style={{
              borderRadius: '0.5rem',
              border: 'none',
              background: '#4f46e5',
              color: '#fff',
              padding: '0.625rem 1rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Try again / إعادة المحاولة
          </button>
        </main>
      </body>
    </html>
  );
}
