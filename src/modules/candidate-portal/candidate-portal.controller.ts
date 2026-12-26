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
    const { resume, parseDraft, parseMessage } = await candidatePortalService.uploadResume(
      req.auth!.sub,
      req.params.id as string,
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

export async function createExperience(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const experience = await candidatePortalService.createExperience(
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Work experience added", { experience }, 201);
  } catch (error) { next(error); }
}

export async function updateExperience(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const experience = await candidatePortalService.updateExperience(
      req.auth!.sub,
      req.params.id as string,
      req.params.experienceId as string,
      req.body
    );
    success(res, "Work experience updated", { experience });
  } catch (error) { next(error); }
}

export async function deleteExperience(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await candidatePortalService.deleteExperience(
      req.auth!.sub,
      req.params.id as string,
      req.params.experienceId as string
    );
    success(res, "Work experience removed", {});
  } catch (error) { next(error); }
}

export async function createEducation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const education = await candidatePortalService.createEducation(
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Education added", { education }, 201);
  } catch (error) { next(error); }
}

export async function updateEducation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const education = await candidatePortalService.updateEducation(
      req.auth!.sub,
      req.params.id as string,
      req.params.educationId as string,
      req.body
    );
    success(res, "Education updated", { education });
  } catch (error) { next(error); }
}

export async function deleteEducation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await candidatePortalService.deleteEducation(
      req.auth!.sub,
      req.params.id as string,
      req.params.educationId as string
    );
    success(res, "Education removed", {});
  } catch (error) { next(error); }
}

export async function applyParseDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await candidatePortalService.applyParseDraft(
      req.auth!.sub,
      req.params.id as string,
      req.params.draftId as string,
      req.body
    );
    success(res, "Profile suggestions applied", data);
  } catch (error) { next(error); }
}

export async function dismissParseDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await candidatePortalService.dismissParseDraft(
      req.auth!.sub,
      req.params.id as string,
      req.params.draftId as string
    );
    success(res, "Resume suggestions dismissed", data);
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
