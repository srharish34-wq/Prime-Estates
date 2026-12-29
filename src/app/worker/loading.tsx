// src/app/worker/loading.tsx
export default function WorkerLoading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="skeleton h-9 w-64" />
      <div className="skeleton mt-3 h-4 w-96 max-w-full" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (<div key={i} className="skeleton h-28 rounded-2xl" />))}
      </div>
      <div className="skeleton mt-6 h-64 rounded-2xl" />
    </div>
  );
}