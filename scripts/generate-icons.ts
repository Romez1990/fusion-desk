import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

// Extension icon sizes (docs/architecture.md, build section).
const ICON_SIZES = [16, 32, 48, 128];

/** Generates icons before WXT scans public files. */
export async function generateIcons(root: string, publicDir: string): Promise<void> {
  const output = join(publicDir, "icon");
  await mkdir(output, { recursive: true });
  const source = sharp(join(root, "assets", "icon.svg"));
  for (const size of ICON_SIZES) {
    await source
      .clone()
      .resize(size, size, { fit: "contain", background: "transparent" })
      .png()
      .toFile(join(output, `${size}.png`));
  }
}
