import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Markdown } from "./Messages";

it("integration: renders formatting without active resources", () => {
  const html = renderToStaticMarkup(
    <Markdown text="**bold** <img src=x> ![x](https://example.com) <script>alert()</script>" />,
  );
  expect(html).toContain("<strong>bold</strong>");
  expect(html).not.toMatch(/<(img|script|a)\b/);
});
