import type { NextFunction, Request, Response } from "express";
import { candidatePortalService } from "./candidate-portal.service.js";
import { success } from "../../utils/response.js";
import { ValidationError } from "../../utils/errors.js";
export async function listProfiles(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await candidatePortalService.listProfiles(req.auth!.sub, req.query as never);
    success(res, "Candidate profiles retrieved", data);
  } catch (error) { next(error); }
}

export async function getProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const profile = await candidatePortalService.getProfile(req.auth!.sub, req.params.id as string);
    success(res, "Candidate profile retrieved", { profile });
  } catch (error) { next(error); }
}

export async function updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const profile = await candidatePortalService.updateProfile(
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Candidate profile updated", { profile });
  } catch (error) { next(error); }
}

export async function uploadResume(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const file = req.file;
    if (!file) {
      throw new ValidationError([{ field: "resume", message: "Resume file is required" }]);
    }
    const resume = await candidatePortalService.uploadResume(
      req.auth!.sub,
      req.params.id as string,
      { buffer: file.buffer, originalName: file.originalname }
    );
    success(res, "Resume uploaded", { resume }, 201);
  } catch (error) { next(error); }
}

export async function downloadResume(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { resume, stream } = await candidatePortalService.downloadResume(
      req.auth!.sub,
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

export async function apply(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const application = await candidatePortalService.apply(req.auth!.sub, req.body);
    success(res, "Application submitted", { application }, 201);
  } catch (error) { next(error); }
}

export async function applyPublicBySlug(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const application = await candidatePortalService.applyPublicBySlug(
      req.params.slug as string,
      req.body
    );
    success(res, "Application submitted", { application }, 201);
  } catch (error) { next(error); }
}

export async function listApplications(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await candidatePortalService.listApplications(req.auth!.sub, req.query as never);
    success(res, "Applications retrieved", data);
  } catch (error) { next(error); }
}

export async function getApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const application = await candidatePortalService.getApplication(
      req.auth!.sub,
      req.params.id as string
    );
    success(res, "Application retrieved", { application });
  } catch (error) { next(error); }
}

export async function withdrawApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const application = await candidatePortalService.withdrawApplication(
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Application withdrawn", { application });
  } catch (error) { next(error); }
}

export async function listInterviews(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await candidatePortalService.listInterviews(req.auth!.sub, req.query as never);
    success(res, "Interviews retrieved", data);
  } catch (error) { next(error); }
}

export async function respondInterview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const interview = await candidatePortalService.respondInterview(
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Interview response recorded", { interview });
  } catch (error) { next(error); }
}

export async function requestInterviewReschedule(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rescheduleRequest = await candidatePortalService.requestInterviewReschedule(
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Reschedule request submitted", { rescheduleRequest }, 201);
  } catch (error) { next(error); }
}

export async function listOffers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await candidatePortalService.listOffers(req.auth!.sub, req.query as never);
    success(res, "Offers retrieved", data);
  } catch (error) { next(error); }
}

export async function getOffer(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const offer = await candidatePortalService.getOffer(req.auth!.sub, req.params.id as string);
    success(res, "Offer retrieved", { offer });
  } catch (error) { next(error); }
}

export async function acceptOffer(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const offer = await candidatePortalService.acceptOffer(req.auth!.sub, req.params.id as string);
    success(res, "Offer accepted", { offer });
  } catch (error) { next(error); }
}

export async function declineOffer(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const offer = await candidatePortalService.declineOffer(
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Offer declined", { offer });
  } catch (error) { next(error); }
}
