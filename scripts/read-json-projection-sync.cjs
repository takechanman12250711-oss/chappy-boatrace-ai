"use strict";

const fs = require("node:fs");
const crypto = require("node:crypto");
const { TextDecoder } = require("node:util");
const {
  ProjectionParser,
  normalizeLimits
} = require("./excel-csv-stream-source.cjs");

// Keep the existing synchronous collectors synchronous without retaining a full
// daily JSON string. This reader accepts the bounded parser's object/UTF8 domain.
module.exports = function readJsonProjectionSync(file, options = {}) {
  const limits = normalizeLimits(options.limits);
  const parser = new ProjectionParser(options);
  const decoder = new TextDecoder("utf-8", {
    fatal: true,
    ignoreBOM: true
  });
  const buffer = Buffer.alloc(64 * 1024);
  const hash = crypto.createHash("sha256");
  let sourceBytes = 0;
  const fd = fs.openSync(file, "r");

  try {
    let count;
    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      sourceBytes += count;
      if (sourceBytes > limits.sourceBytes) {
        throw new Error("stream_source_bytes_limit");
      }
      const chunk = buffer.subarray(0, count);
      hash.update(chunk);
      parser.feed(decoder.decode(chunk, { stream: true }));
    }
    parser.feed(decoder.decode());
  } finally {
    fs.closeSync(fd);
  }

  const sourceSha256 = hash.digest("hex");
  if (options.metadata && (
    sourceBytes !== options.metadata.sourceBytes ||
    sourceSha256 !== options.metadata.sourceSha256
  )) {
    throw new Error("stream_source_fingerprint_mismatch");
  }
  return { ...parser.finish(), sourceBytes, sourceSha256 };
};
