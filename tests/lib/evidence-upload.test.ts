import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ValidationError } from "@/lib";
import {
  detectImageMimeFromMagicBytes,
  MAX_EVIDENCE_FILE_BYTES,
  readStoredEvidenceImage,
  saveEvidenceImage,
  validateEvidenceImageFile,
} from "@/lib/storage/evidence";

function makeJpegBuffer(): Buffer {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
}

function makePngBuffer(): Buffer {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
}

function makeWebpBuffer(): Buffer {
  return Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
}

describe("Evidence image upload validation & secure storage", () => {
  const tempDirs: string[] = [];
  const originalStorageDir = process.env.EVIDENCE_STORAGE_DIR;

  afterEach(async () => {
    process.env.EVIDENCE_STORAGE_DIR = originalStorageDir;
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("detects JPG, PNG, and WebP magic bytes and rejects spoofed headers", () => {
    expect(detectImageMimeFromMagicBytes(makeJpegBuffer())).toBe("image/jpeg");
    expect(detectImageMimeFromMagicBytes(makePngBuffer())).toBe("image/png");
    expect(detectImageMimeFromMagicBytes(makeWebpBuffer())).toBe("image/webp");
    expect(
      detectImageMimeFromMagicBytes(Buffer.from("<script>alert(1)</script>"))
    ).toBeNull();
  });

  it("validates genuine JPG/PNG/WebP files and rejects spoofed MIME or oversized files", async () => {
    const validPng = new File([new Uint8Array(makePngBuffer())], "road.png", {
      type: "image/png",
    });
    const validated = await validateEvidenceImageFile(validPng);
    expect(validated.mimeType).toBe("image/png");
    expect(validated.extension).toBe("png");
    expect(validated.checksum).toHaveLength(64);

    // Spoofed file claiming image/jpeg but containing plain text
    const spoofed = new File([new Uint8Array(Buffer.from("not-a-real-jpeg-image"))], "fake.jpg", {
      type: "image/jpeg",
    });
    await expect(validateEvidenceImageFile(spoofed)).rejects.toBeInstanceOf(
      ValidationError
    );

    // Unsupported MIME type
    const svg = new File([new Uint8Array(Buffer.from("<svg></svg>"))], "bad.svg", {
      type: "image/svg+xml",
    });
    await expect(validateEvidenceImageFile(svg)).rejects.toBeInstanceOf(
      ValidationError
    );

    // Oversized file (> 5 MB)
    const oversizedBytes = new Uint8Array(MAX_EVIDENCE_FILE_BYTES + 1);
    oversizedBytes.set(makeJpegBuffer(), 0);
    const tooBig = new File([oversizedBytes], "huge.jpg", { type: "image/jpeg" });
    await expect(validateEvidenceImageFile(tooBig)).rejects.toBeInstanceOf(
      ValidationError
    );
  });

  it("stores validated images outside public/ and blocks path traversal", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cp-evidence-"));
    tempDirs.push(tmpDir);
    process.env.EVIDENCE_STORAGE_DIR = tmpDir;

    const validWebp = new File([new Uint8Array(makeWebpBuffer())], "drain.webp", {
      type: "image/webp",
    });
    const validated = await validateEvidenceImageFile(validWebp);
    const saved = await saveEvidenceImage("cmp_12345", validated);

    expect(saved.fileUrl).toBe(`/api/complaints/cmp_12345/media/${saved.mediaId}`);
    expect(saved.storageKey).toBe(`cmp_12345/${saved.mediaId}.webp`);

    const readBack = await readStoredEvidenceImage(saved.storageKey);
    expect(readBack.equals(makeWebpBuffer())).toBe(true);

    await expect(readStoredEvidenceImage("../../etc/passwd")).rejects.toBeInstanceOf(
      ValidationError
    );
  });
});
