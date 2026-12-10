import zlib from "node:zlib";
import type { NextFunction, Request, Response } from "express";

// Speed (owner 2026-12-10 "we want everything to load fast"): JSON answers were sent uncompressed — /api/plans alone
// was 911 KB on every Learning screen. Answers of 1 KB or more are gzipped when the caller accepts it (phones and
// browsers always do and unpack it themselves), typically 80–90% smaller. Node's own zlib, no new dependency.
// Only res.json is touched: files, streams and other responses are sent exactly as before; a compression error
// falls back to the normal uncompressed answer.
export function gzipJson(minBytes = 1024) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!/\bgzip\b/i.test(String(req.headers["accept-encoding"] ?? ""))) return next();
    const plainJson = res.json.bind(res);
    res.json = ((body?: unknown) => {
      if (res.headersSent) return plainJson(body);
      const text = body === undefined ? undefined : JSON.stringify(body);
      if (text === undefined || Buffer.byteLength(text) < minBytes) return plainJson(body);
      zlib.gzip(text, { level: 6 }, (err, buf) => {
        if (res.headersSent) return;
        if (err) { plainJson(body); return; }
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Encoding", "gzip");
        res.append("Vary", "Accept-Encoding");
        res.setHeader("Content-Length", String(buf.length));
        res.end(buf);
      });
      return res;
    }) as Response["json"];
    next();
  };
}
