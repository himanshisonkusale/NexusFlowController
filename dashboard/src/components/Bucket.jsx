import { useEffect, useState } from "react";
import { estimateRemaining } from "../api.js";

/** One cell per request in the burst allowance. Cells refill as time passes. */
export default function Bucket({ quota }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!quota) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [quota]);

  if (!quota) {
    return (
      <div className="bucket bucket-unknown">
        <p>Send a request to read your quota.</p>
      </div>
    );
  }

  const left = estimateRemaining(quota, now);

  return (
    <div className="bucket">
      <p className="bucket-count">
        <strong>{left}</strong> of {quota.limit} requests available
      </p>
      <div
        className={quota.limit > 20 ? "cells cells-dense" : "cells"}
        style={{ "--cells": quota.limit > 20 ? 25 : quota.limit }}
        role="meter"
        aria-label="Requests available"
        aria-valuemin={0}
        aria-valuemax={quota.limit}
        aria-valuenow={left}
      >
        {Array.from({ length: quota.limit }, (_, i) => (
          <span key={i} className={i < left ? "full" : ""} />
        ))}
      </div>
      <p className="hint">
        One returns every {(60 / quota.limit).toLocaleString("en-US")} s. Estimated between requests.
      </p>
    </div>
  );
}
