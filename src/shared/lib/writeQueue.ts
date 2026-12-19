type Status = "pending" | "failed" | "saved";

// docs/architecture.md — Storage. Only the newest submission owns the status.
export function writeQueue<T>(
  write: (value: T) => Promise<void>,
  report: (status: Status) => void,
) {
  let tail = Promise.resolve();
  let latest: { value: T } | undefined;

  function submit(value: T) {
    const request = { value };
    latest = request;
    report("pending");
    tail = tail.then(async () => {
      try {
        await write(value);
      } catch {
        if (latest === request) report("failed");
        return;
      }
      if (latest === request) {
        latest = undefined;
        report("saved");
      }
    });
    return tail;
  }

  return {
    submit,
    retry: () => {
      if (latest) return submit(latest.value);
    },
  };
}
