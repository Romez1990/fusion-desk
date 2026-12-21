import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import { generateIcons } from "./generate-icons";

it("renders only icon.svg at all manifest sizes with transparent padding", async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(join(tmpdir(), "fusion-desk-icons-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "assets", "other.svg"), "invalid");
  await writeFile(
    join(root, "assets", "icon.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="64" height="32" fill="red"/></svg>',
  );
  await generateIcons(root, join(root, "public"));
  const output = join(root, "public", "icon");
  expect((await readdir(output)).sort()).toEqual(["128.png", "16.png", "32.png", "48.png"]);
  for (const size of [16, 32, 48, 128]) {
    const icon = sharp(join(output, `${size}.png`));
    expect(await icon.metadata()).toMatchObject({ format: "png", width: size, height: size });
    const pixels = await icon.raw().toBuffer();
    expect(pixels[3]).toBe(0);
    expect(pixels[((size * size) / 2 + size / 2) * 4 + 3]).toBe(255);
  }
});
