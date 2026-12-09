import { useEffect, useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { LoaderIcon } from "lucide-react";

// The API runs on Render's free plan, which sleeps after 15 idle minutes and needs
// about a minute to wake up. When a request is still running after a few seconds,
// say why instead of leaving the visitor looking at skeletons.
const SHOW_AFTER_MS = 4000;

export function ServerWakeNotice() {
  const fetching = useIsFetching() > 0;
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!fetching) return undefined;
    const timer = setTimeout(() => setSlow(true), SHOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [fetching]);

  if (!fetching || !slow) return null;

  return (
    <div role="status" className="alert alert-info mb-6">
      <LoaderIcon className="size-5 shrink-0 animate-spin" aria-hidden />
      <span>
        Waking up the server. It runs on a free plan that sleeps when nobody is using it, so the
        first load can take about a minute.
      </span>
    </div>
  );
}
