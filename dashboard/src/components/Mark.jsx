/** Three lanes converging through one gate: many requests, one shared limit. */
export default function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M2 7h7c6 0 6 9 12 9h9M2 16h28M2 25h7c6 0 6-9 12-9" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <rect x="20" y="9" width="4" height="14" rx="1" className="mark-gate" />
    </svg>
  );
}
