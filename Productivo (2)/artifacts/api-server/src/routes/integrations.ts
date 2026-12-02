import { Router, type IRouter, type Request } from "express";
import { getAuth } from "@clerk/express";
import {
  PlannerValidationError,
  loadPlanner,
  parsePlannerInput,
  savePlanner,
} from "../lib/planner-store";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const requireUserId = (req: Request) => getAuth(req).userId ?? null;

router.get("/planner", async (req, res) => {
  const userId = requireUserId(req);
  if (!userId) {
    res.status(401).json({ error: "sign_in_required" });
    return;
  }
  const loaded = await loadPlanner(userId);
  res.json({ exists: loaded.exists, revision: loaded.revision, planner: loaded.data });
});

router.put("/planner", async (req, res) => {
  const userId = requireUserId(req);
  if (!userId) {
    res.status(401).json({ error: "sign_in_required" });
    return;
  }
  try {
    const planner = parsePlannerInput((req.body as { planner?: unknown } | undefined)?.planner);
    const saved = await savePlanner(userId, planner);
    res.json({ revision: saved.revision, planner: saved.data });
  } catch (error) {
    if (error instanceof PlannerValidationError) {
      res.status(400).json({ error: "invalid_planner", message: error.message });
      return;
    }
    logger.error({ err: error, userId }, "Failed to save planner");
    res.status(500).json({ error: "save_failed", message: "The planner could not be saved." });
  }
});

export default router;
