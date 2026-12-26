import type { NextFunction, Request, Response } from "express";
import { candidateService } from "./candidate.service.js";
import { success } from "../../utils/response.js";
import { ValidationError } from "../../utils/errors.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const candidate = await candidateService.create(
      req.organizationContext!.organizationId,
      req.body,
      req.auth?.sub
    );
    success(res, "Candidate created", { candidate }, 201);
  } catch (error) { next(error); }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await candidateService.list(req.organizationContext!.organizationId, req.query as never);
    success(res, "Candidates retrieved", data);
  } catch (error) { next(error); }
}

export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const candidate = await candidateService.get(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Candidate retrieved", { candidate });
  } catch (error) { next(error); }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const candidate = await candidateService.update(
      req.organizationContext!.organizationId,
      req.params.id as string,
      req.body
    );
    success(res, "Candidate updated", { candidate });
  } catch (error) { next(error); }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await candidateService.remove(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Candidate deleted", {});
  } catch (error) { next(error); }
}

export async function uploadResume(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const file = req.file;
    if (!file) {
      throw new ValidationError([{ field: "resume", message: "Resume file is required" }]);
    }
    const { resume, parseDraft, parseMessage } = await candidateService.uploadResume(
      req.organizationContext!.organizationId,
      req.params.id as string,
      req.auth!.sub,
      { buffer: file.buffer, originalName: file.originalname }
    );
    success(
      res,
      parseDraft ? "Resume uploaded and suggestions prepared" : "Resume uploaded",
      { resume, parseDraft, parseMessage },
      201
    );
  } catch (error) { next(error); }
}

export async function downloadResume(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { resume, stream } = await candidateService.downloadResume(
      req.organizationContext!.organizationId,
      req.params.id as string,
      req.params.resumeId as string
    );
    const filename = resume.originalName.replace(/["\\\r\n]/g, "_");
    res.setHeader("Content-Type", resume.mimeType);
    res.setHeader("Content-Length", String(resume.sizeBytes));
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    stream.on("error", (error) => next(error));
    stream.pipe(res);
  } catch (error) { next(error); }
}
