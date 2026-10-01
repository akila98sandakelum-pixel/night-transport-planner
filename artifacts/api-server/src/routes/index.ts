import { Router, type IRouter } from "express";
import healthRouter from "./health";
import nightTransportRouter from "./night-transport";

const router: IRouter = Router();

router.use(healthRouter);
router.use(nightTransportRouter);

export default router;
