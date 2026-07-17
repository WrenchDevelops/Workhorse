export function SplashScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div
        className="flex h-7 w-[min(220px,70vw)] items-center justify-center gap-2.5"
        aria-label="Loading"
        role="status"
        aria-live="polite"
      >
        {Array.from({ length: 5 }, (_, index) => (
          <span
            key={index}
            className="boot-splash-ball size-2.5 rounded-full bg-primary"
            style={{ animationDelay: `${index * 120}ms` }}
          />
        ))}
      </div>
    </div>
  );
}
