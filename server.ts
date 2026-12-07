import express from "express";
import path from "path";


import configRoutes from "./server/routes/config";
import systemRoutes from "./server/routes/system";
import filesRoutes from "./server/routes/files";
import webRoutes from "./server/routes/web";
import jarvisRoutes from "./server/routes/jarvis";

process.on("uncaughtException", (err) => {
  console.error("[SERVER UNCAUGHT]", err?.message);
});

process.on("unhandledRejection", (reason) => {
  console.error("[SERVER UNHANDLED REJECTION]", reason);
});

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || "3000", 10);

  const hosts = new Set(["localhost", "127.0.0.1"].map(host => host + ":" + PORT));
  app.use((req, res, next) => {
    const host = req.headers.host || "";
    if (!hosts.has(host) || (req.headers.origin && req.headers.origin !== "http://" + host)) {
      return res.status(403).json({ error: "Local client required." });
    }
    if (req.path.startsWith("/api/") && req.method === "POST" &&
        !req.is("application/json") && !(req.path === "/api/transcribe" && req.is("multipart/form-data"))) {
      return res.sendStatus(415);
    }
    next();
  });
  app.use(express.json({ limit: "2mb" }));

  // Health endpoint for Electron startup wait-on check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Mount API routes
  app.use(configRoutes);
  app.use(systemRoutes);
  app.use(filesRoutes);
  app.use(webRoutes);
  app.use(jarvisRoutes);

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = process.env.JARVIS_DIST_DIR || path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.use((err: any, req: any, res: any, next: any) => {
    const msg = err?.message || err?.toString() || "Unknown error";
    console.error("[SERVER ROUTE ERROR]", msg);
    res.status(500).json({ error: "Internal server error" });
  });

  app.listen(PORT, "127.0.0.1", () => {
    console.log(`Server running on http://127.0.0.1:${PORT}`);
  });
}

startServer();
