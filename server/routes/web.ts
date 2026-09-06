import { Router } from "express";
import { searchDuckDuckGo } from "../utils/searchDuckDuckGo";

const router = Router();

router.get("/api/web/search", async (req, res) => {
  const query = req.query.q;
  if (!query || typeof query !== "string") {
    return res.status(400).json({ error: "Missing or invalid query parameter" });
  }
  const results = await searchDuckDuckGo(query);
  res.json(results);
});

export default router;

