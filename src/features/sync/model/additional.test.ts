import { expect, it, vi } from "vitest";
import { readChat, route } from "./adapters";
import { branch, geminiAccount, geminiRows } from "./additional";
import { confirmed } from "./session";

function page(chat: string) {
  return {
    querySelector: () => ({ getAttribute: () => `/app/${chat}` }),
    querySelectorAll: (selector: string) =>
      selector.startsWith("a[")
        ? [{ getAttribute: () => "Test (test@example.invalid)" }]
        : ["one", "two"].map((id) => ({
            id,
            querySelector: (tag: string) =>
              tag.startsWith("user") ? { textContent: "Again" } : null,
          })),
  } as unknown as Document;
}
function conversation() {
  return {
    id: "test",
    current_node: "two",
    mapping: Object.fromEntries(
      ["one", "two", "other"].map((id) => [
        id,
        {
          parent: id === "two" ? "one" : null,
          message: { id, author: { role: "user" }, content: { parts: ["Again"] }, create_time: 2 },
        },
      ]),
    ),
  };
}
it.each(["Gemini", "ChatGPT"] as const)(
  "integration: %s keeps repeated prompts and rejects delayed reads after account changes",
  async (service) => {
    const site =
      service === "Gemini" ? "https://gemini.google.com/u/2/app/" : "https://chatgpt.com/c/";
    expect(route(`${site}test`, "")?.chat).toBe("test");
    expect(route(site, "")).toBeUndefined();
    const source = { service, org: "", chat: "test", account: "alice" };
    const read = async () =>
      service === "Gemini" ? geminiRows(page("test"), "test") : branch(conversation(), "test");
    const identify = vi.fn(async () => source);
    const rows = await confirmed(source, read, identify);
    expect(rows.map((row) => row.text)).toEqual(["Again", "Again"]);
    expect(rows[0]?.id).not.toBe(rows[1]?.id);
    identify.mockResolvedValueOnce(source).mockResolvedValueOnce({ ...source, account: "bob" });
    await expect(confirmed(source, read, identify)).rejects.toThrow("Source changed");
  },
);
it("unit: requires the selected Gemini chat and an account", async () => {
  expect(() => geminiRows(page("other"), "test")).toThrow();
  expect(await geminiAccount(page("test"))).toHaveLength(64);
  await expect(
    geminiAccount({ querySelectorAll: () => [] } as unknown as Document),
  ).rejects.toThrow();
});
it("unit: rejects broken ChatGPT branches", () => {
  const data = conversation();
  expect(() => branch(data, "other")).toThrow();
  const node = data.mapping.two;
  if (node) node.parent = "two";
  expect(() => branch(data, "test")).toThrow();
});

it("integration: checks the session before loading a ChatGPT branch", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ user: { id: "other" } }))
    .mockResolvedValueOnce(Response.json({ user: { id: "alice" }, accessToken: "fixture" }))
    .mockResolvedValueOnce(Response.json(conversation()));
  vi.stubGlobal("location", { origin: "https://chatgpt.com" });
  vi.stubGlobal("fetch", fetch);
  try {
    const source = { service: "ChatGPT" as const, org: "", chat: "test", account: "alice" };
    await expect(readChat(source)).rejects.toThrow("Source changed");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await readChat(source)).toHaveLength(2);
    expect(fetch.mock.calls[2]?.[0].href).toBe("https://chatgpt.com/backend-api/conversation/test");
  } finally {
    vi.unstubAllGlobals();
  }
});
