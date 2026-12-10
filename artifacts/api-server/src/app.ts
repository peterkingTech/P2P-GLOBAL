import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { gzipJson } from "./lib/gzipJson";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
// Compressed JSON answers (2026-12-10): much smaller downloads on phones.
app.use(gzipJson());
// Drawings (up to 2 MB of strokes) are saved through the API body; every other route keeps the default limit.
app.use("/api/learning/attachments/handwriting", express.json({ limit: "3mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (_req, res) => {
  res.json({ status: "ok", message: "P2P Global API server is running.", health: "/api/healthz" });
});

app.use("/api", router);

export default app;
