import { Router, type IRouter } from "express";
import {
  CreateTransportRequestBody,
  CreateTransportRequestResponse,
  UpdateTransportEmployerStatusBody,
  UpdateTransportEmployerStatusParams,
  UpdateTransportEmployerStatusResponse,
} from "@workspace/api-zod";
import {
  createTransportExcelWorkbook,
  createTransportRequest,
  getTransportDashboard,
  updateTransportEmployerStatus,
} from "../lib/night-transport";

const router: IRouter = Router();

router.get("/transport/requests", async (req, res): Promise<void> => {
  try {
    res.json(await getTransportDashboard());
  } catch (error) {
    req.log.error({ error }, "Unable to load the transport dashboard");
    res.status(500).json({ error: "Unable to load transport requests." });
  }
});

router.post("/transport/requests", async (req, res): Promise<void> => {
  const parsed = CreateTransportRequestBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please check all required request details." });
    return;
  }

  try {
    const result = await createTransportRequest(parsed.data);
    if ("conflict" in result) {
      res.status(409).json({
        error: "This submission key was already used for different request details.",
      });
      return;
    }
    if (result.closed) {
      res.status(403).json({
        error: "Applications for tonight's transport are closed.",
      });
      return;
    }
    res
      .status(201)
      .json(CreateTransportRequestResponse.parse(result));
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "Every employer name must be provided." ||
        error.message === "At least one employer name is required." ||
        error.message ===
          "Expected off time must be between 8:30 PM and 7:00 AM in 5-minute intervals.")
    ) {
      res.status(400).json({ error: error.message });
      return;
    }
    req.log.error({ error }, "Unable to save a transport request");
    res.status(500).json({
      error: "Unable to submit the transport request. Please try again.",
    });
  }
});

router.patch(
  "/transport/employers/:employerId/status",
  async (req, res): Promise<void> => {
    const params = UpdateTransportEmployerStatusParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid employer." });
      return;
    }
    const body = UpdateTransportEmployerStatusBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Choose Pending or Complete." });
      return;
    }

    try {
      const result = await updateTransportEmployerStatus(
        params.data.employerId,
        body.data.status,
      );
      if (!result) {
        res.status(404).json({ error: "Active employer row was not found." });
        return;
      }
      res.json(UpdateTransportEmployerStatusResponse.parse(result));
    } catch (error) {
      req.log.error({ error }, "Unable to update a transport booking status");
      res.status(500).json({ error: "Unable to update booking status." });
    }
  },
);

router.get("/transport/export", async (req, res): Promise<void> => {
  try {
    const { buffer, localDate } = await createTransportExcelWorkbook();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="Night_Transport_${localDate}.xlsx"`,
    );
    res.status(200).send(buffer);
  } catch (error) {
    req.log.error({ error }, "Unable to generate the transport Excel workbook");
    res.status(500).json({
      error: "Excel export could not be generated. Please try again.",
    });
  }
});

export default router;