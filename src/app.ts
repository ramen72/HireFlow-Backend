/* cspell:ignore Bkash, bkash */
import cookieParser from "cookie-parser";
import cors from "cors";
import express, {
	type Application,
	type Request,
	type Response,
} from "express";
import httpStatus from "http-status";

import config from "./app/config";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler";
import { notFound } from "./app/middleware/notFound";
import { AiFeaturesRoutes } from "./app/module/aiFeatures/aiFeatures.route";
import { AiShortlistRoutes } from "./app/module/aiShortlist/aiShortlist.route";
import { AuthRoutes } from "./app/module/auth/auth.route";

const app: Application = express();

app.use(
	cors({
		origin: config.frontend_url,
		credentials: true,
	}),
);

// Enable URL-encoded form data parsing
app.use(express.urlencoded({ extended: true }));

// Middleware to parse JSON bodies
app.use(express.json());
app.use(cookieParser());

// Model Routes
app.use("/api/v1/auth", AuthRoutes);
app.use("/api/v1/ai-shortlist", AiShortlistRoutes);
app.use("/api/v1/ai", AiFeaturesRoutes);


// Basic routes
app.get("/", async (req: Request, res: Response) => {
	res.status(httpStatus.OK).json({
    success: true,
    message: "Hiring Management System Backend",
  });
});

app.use(globalErrorHandler);
app.use(notFound);

export default app;
