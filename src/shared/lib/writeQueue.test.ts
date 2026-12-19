import { expect, it, vi } from "vitest";
import { writeQueue } from "./writeQueue";

it("unit: serializes writes and hides obsolete failures", async () => {
  const first = Promise.withResolvers<void>();
  const write = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
  const report = vi.fn();
  const queue = writeQueue(write, report);
  queue.submit("A");
  const done = queue.submit("B");
  await Promise.resolve();
  expect(write.mock.calls).toEqual([["A"]]);
  first.reject(new Error());
  await done;
  expect(write.mock.calls).toEqual([["A"], ["B"]]);
  expect(report.mock.calls).toEqual([["pending"], ["pending"], ["saved"]]);
});

it("unit: retries only the latest failed value", async () => {
  const write = vi.fn().mockRejectedValue(new Error());
  const report = vi.fn();
  const queue = writeQueue(write, report);
  queue.submit("A");
  await queue.submit("B");
  expect(report).toHaveBeenLastCalledWith("failed");
  write.mockResolvedValue(undefined);
  await queue.retry();
  expect(write.mock.calls).toEqual([["A"], ["B"], ["B"]]);
  expect(report).toHaveBeenLastCalledWith("saved");
});
