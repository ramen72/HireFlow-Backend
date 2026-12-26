import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { logger } from "../../config/logger.js";
import { chatGraph } from "./chat.graph.js";

const schema = z.object({
  message: z.string().trim().min(1).max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(["human", "ai"]),
        content: z.string().max(4000),
      }),
    )
    .max(10)
    .default([]),
});

const router = Router();

router.post(
  "/",
  rateLimit({ windowMs: 5 * 60 * 1000, limit: 30 }),
  async (req, res) => {
    const body = schema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ success: false, message: "Invalid chat message" });
      return;
    }
    try {
      const { message, history } = body.data;
      const { answer } = await chatGraph.invoke({ question: message, history });
      res.json({ success: true, data: { answer } });
    } catch (error) {
      logger.error({ err: error }, "Chat failed");
      res
        .status(503)
        .json({ success: false, message: "Chat is temporarily unavailable." });
    }
  },
);

export default router;
