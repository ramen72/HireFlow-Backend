import crypto from "node:crypto";
import path from "node:path";
import bcrypt from "bcryptjs";
import ejs from "ejs";
import type { TokenPayload } from "google-auth-library";
import httpStatus from "http-status";
import type { JwtPayload, SignOptions } from "jsonwebtoken";

import {
	AuthProvider,
	UserRole,
	UserStatus,
} from "../../../generated/prisma/enums";
import config from "../../config";
import type {
  IForgotPasswordPayload,
  IGoogleLoginPayload,
  ILoginUserPayload,
  IRequestUser,
  IResetPasswordPayload,
  IUserRegisterPayload,
  IVerifyEmailPayload,
} from "../../interfaces";
import { googleClient } from "../../lib/googleAuth";
import { prisma } from "../../lib/prisma";
import { redisClient } from "../../lib/redis";
import { sendEmail } from "../../lib/sendMail";
import { AppError } from "../../utils/AppError";
import { getDateFromDuration } from "../../utils/getDateFromDuration";
import { jwtUtils } from "../../utils/jwt";

const userRegisterService = async (payload: IUserRegisterPayload) => {
	const { name, password, phone, department, designation, profile } = payload;

	const email = payload.email.trim().toLowerCase();

	// Check existing user
	const isUserExists = await prisma.user.findUnique({
		where: {
			email,
		},
	});

	if (isUserExists) {
		throw new AppError(
			httpStatus.CONFLICT,
			"User with this email already exists",
		);
	}

	// Hash password
	const hashedPassword = await bcrypt.hash(
		password,
		Number(config.bcrypt_salt_rounds),
	);

	// OTP expiration: 5 minutes
	const expirationTime = 60 * 5;

	// Generate 6 digit OTP
	const otpValue = crypto.randomInt(100000, 1000000).toString();

	// Store OTP in Redis
	const otpKey = `user-registration-otp:${email}`;

	await redisClient.set(otpKey, otpValue, {
		expiration: {
			type: "EX",
			value: expirationTime,
		},
	});

	// Store Registration Data
	const userRegistrationKey = `user-registration-data:${email}`;

	const redisUserDataPayload = {
		name,
		email,
		password: hashedPassword,
		phone,
		department,
		designation,
		profile: profile ?? null,
	};

	await redisClient.set(
		userRegistrationKey,
		JSON.stringify(redisUserDataPayload),
		{
			expiration: {
				type: "EX",
				value: expirationTime,
			},
		},
	);

	// Email OTP
	const templatePath = path.join(
		process.cwd(),
		"src/app/templates/registrationOTP.ejs",
	);

	const templateData = {
		name,
		expirationTime: expirationTime / 60,
		currentYear: new Date().getFullYear(),
		OTP: otpValue.split(""),
	};

	const html = await ejs.renderFile(templatePath, templateData);

	await sendEmail({
		to: email,
		subject: "Email Verification OTP",
		text: `Your email verification OTP is ${otpValue}`,
		html,
	});

	return {
		message:
			"Registration initiated successfully. Please check your email for the verification OTP.",
	};
};

const verifyUserEmailService = async (payload: IVerifyEmailPayload) => {
  const otp = payload.otp;
  const email = payload.email.trim().toLowerCase();

  // Check user existence
  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser?.emailVerified) {
    throw new AppError(httpStatus.CONFLICT, "Email already verified.");
  }

  if (existingUser?.status === UserStatus.BLOCKED) {
    throw new AppError(httpStatus.FORBIDDEN, "User is Blocked.");
  }

  if (existingUser?.status === UserStatus.DELETED) {
    throw new AppError(httpStatus.GONE, "User is Deleted.");
  }

  // Verify OTP
  const otpKey = `user-registration-otp:${email}`;

  const redisOtp = await redisClient.get(otpKey);

  if (!redisOtp) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Either the OTP was not generated, or it has expired.",
    );
  }

  if (redisOtp !== otp) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid OTP.");
  }

  // Delete OTP after successful verification
  await redisClient.del(otpKey);

  // Get Registration Data
  const userRegistrationKey = `user-registration-data:${email}`;

  const redisUserData = await redisClient.get(userRegistrationKey);

  if (!redisUserData) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "User registration data does not exist.",
    );
  }

  const userPayload: IUserRegisterPayload = JSON.parse(redisUserData);

  // Create User + UserProfile
  const createdUser = await prisma.user.create({
    data: {
      name: userPayload.name,
      email: userPayload.email.trim().toLowerCase(),
      password: userPayload.password,

      // User fields
      phone: userPayload.phone,
      department: userPayload.department,
      designation: userPayload.designation,

      role: UserRole.EMPLOYEE,
      status: UserStatus.ACTIVE,
      authProvider: AuthProvider.EMAIL,

      emailVerified: true,
      isActive: true,
      needPasswordChange: false,
      isDeleted: false,

      // User Profile
      profile: {
        create: {
          bio: userPayload.profile?.bio,
          address: userPayload.profile?.address,
          city: userPayload.profile?.city,
          postalCode: userPayload.profile?.postalCode,
          country: userPayload.profile?.country ?? "Bangladesh",

          dateOfBirth: userPayload.profile?.dateOfBirth
            ? new Date(userPayload.profile.dateOfBirth)
            : undefined,

          emergencyContactName: userPayload.profile?.emergencyContactName,

          emergencyContactPhone: userPayload.profile?.emergencyContactPhone,

          joiningDate: userPayload.profile?.joiningDate
            ? new Date(userPayload.profile.joiningDate)
            : undefined,

          employeeId: userPayload.profile?.employeeId,
        },
      },
    },

    omit: {
      password: true,
    },

    include: {
      profile: true,
    },
  });

  // Delete registration data from Redis
  await redisClient.del(userRegistrationKey);

  // Sending Welcome Email
  const templatePath = path.join(
    process.cwd(),
    "src/app/templates/user-welcome-email.ejs",
  );

  const templateData = {
    userName: userPayload.name,
    email: userPayload.email,
    loginUrl: `${config.frontend_url}/login`,
    supportEmail: "support@gmail.com",
    appName: "Asset Management System",
    currentYear: new Date().getFullYear(),
  };

  const html = await ejs.renderFile(templatePath, templateData);

  sendEmail({
    to: email,
    subject: "Welcome to Asset Management System.",
    text: "Welcome to Asset Management System.",
    html,
  });

  // Generate JWT Tokens
  const { profile, ...user } = createdUser;

  // Return Response
  return {
    user,
    profile,
  };
};

export const googleLoginService = async (payload: IGoogleLoginPayload) => {
  let googleIdTokenPayload: TokenPayload | null | undefined = null;

  // 1. Verify Google ID Token
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: payload.idToken,
      audience: config.google_client_id,
    });

    googleIdTokenPayload = ticket.getPayload();
  } catch (error) {
    console.error("Google ID Token Verification Failed:", error);

    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Invalid or expired Google ID Token.",
    );
  }

  // 2. Validate Google Payload
  if (!googleIdTokenPayload) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Google ID Token payload not found.",
    );
  }

  if (!googleIdTokenPayload.sub) {
    throw new AppError(httpStatus.NOT_FOUND, "Google User ID not found.");
  }

  if (!googleIdTokenPayload.email) {
    throw new AppError(httpStatus.NOT_FOUND, "Google email not found.");
  }

  if (!googleIdTokenPayload.name) {
    throw new AppError(httpStatus.NOT_FOUND, "Google name not found.");
  }

  if (googleIdTokenPayload.email_verified !== true) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Google email is not verified.",
    );
  }

  const email = googleIdTokenPayload.email.trim().toLowerCase();

  const googleId = googleIdTokenPayload.sub;
  const name = googleIdTokenPayload.name;

  // 3. Find Existing User by Email
  const existingUser = await prisma.user.findUnique({
    where: {
      email,
    },
  });
  console.log(existingUser);

  let user: any = null;

  // 4. Existing User

  if (existingUser) {
    // Check Role
    if (existingUser.role !== UserRole.EMPLOYEE) {
      throw new AppError(
        httpStatus.UNAUTHORIZED,
        "This email is not registered as an employee.",
      );
    }

    // Check Deleted
    if (existingUser.isDeleted || existingUser.status === UserStatus.DELETED) {
      throw new AppError(httpStatus.GONE, "User is deleted.");
    }

    // Check Blocked
    if (existingUser.status === UserStatus.BLOCKED) {
      throw new AppError(httpStatus.FORBIDDEN, "User is blocked.");
    }

    // Existing Google User

    if (existingUser.googleId) {
      // Different Google account using same email
      if (existingUser.googleId !== googleId) {
        throw new AppError(
          httpStatus.CONFLICT,
          "This email is already linked with another Google account.",
        );
      }
      user = existingUser;
    } else {
      // Email/password account must be verified
      if (!existingUser.emailVerified) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          "User email is not verified. Please verify your email first.",
        );
      }

      // Link Google account
      user = await prisma.user.update({
        where: {
          id: existingUser.id,
        },
        data: {
          googleId,
        },
      });
    }
  } else {
    // 5. New Google User Registration
    user = await prisma.user.create({
      data: {
        name,
        email,
        emailVerified: true,
        googleId,
        authProvider: AuthProvider.GOOGLE,
        role: UserRole.EMPLOYEE,
        status: UserStatus.ACTIVE,
        profile: {
          create: {
            country: "Bangladesh",
          },
        },
      },
    });

    // Send Welcome Email
    const templatePath = path.join(
      process.cwd(),
      "src/app/templates/user-welcome-email.ejs",
    );

    const templateData = {
      userName: user.name,
      email: user.email,
      loginUrl: `${config.frontend_url}/login`,
      supportEmail: "support@gmail.com",
      appName: "RB Healthcare",
      currentYear: new Date().getFullYear(),
    };

    const html = await ejs.renderFile(templatePath, templateData);

    await sendEmail({
      to: user.email,
      subject: "Welcome to RB Healthcare System",
      text: `Welcome to RB Healthcare System, ${user.name}.`,
      html,
    });
  }

  // 6. Final User Validation
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found.");
  }

  if (user.status === UserStatus.BLOCKED) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User is blocked.");
  }

  if (user.isDeleted || user.status === UserStatus.DELETED) {
    throw new AppError(httpStatus.GONE, "User is deleted.");
  }

  // 7. Create JWT Payload
  const jwtPayload = {
    userId: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    authProvider: user.authProvider,
    googleId: user.googleId,
  };

  // 8. Access Token
  const accessToken = jwtUtils.createToken(
    jwtPayload,
    config.jwt_access_secret,
    config.jwt_access_expires_in as SignOptions,
  );

  // 9. Refresh Token
  const refreshToken = jwtUtils.createToken(
    jwtPayload,
    config.jwt_refresh_secret,
    config.jwt_refresh_expires_in as SignOptions,
  );
  // await prisma.refreshToken.create({
  // 	data: {
  // 		userId: user.id,
  // 		token: refreshToken,
  // 		expiresAt: getDateFromDuration(config.jwt_refresh_expires_in),
  // 		revokedAt: null,
  // 	},
  // });

  // 10. Return Tokens
  return {
    accessToken,
    refreshToken,
  };
};

export const forgotPasswordService = async (
  payload: IForgotPasswordPayload,
) => {
  const { email } = payload;

  // Find user
  const user = await prisma.user.findUnique({
    where: {
      email,
    },
  });

  // User does not exist
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User does not exist!");
  }

  // User is blocked
  if (user.status === UserStatus.BLOCKED) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User is blocked!");
  }

  // User is deleted
  if (user.status === UserStatus.DELETED || user.isDeleted) {
    throw new AppError(httpStatus.GONE, "User is deleted!");
  }

  // User is inactive
  if (!user.isActive) {
    throw new AppError(httpStatus.FORBIDDEN, "User account is inactive!");
  }

  // Email is not verified
  if (!user.emailVerified) {
    throw new AppError(httpStatus.FORBIDDEN, "User email is not verified!");
  }

  // Google account cannot use normal password reset
  if (user.googleId || user.authProvider === AuthProvider.GOOGLE) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Password reset is not available for Google accounts!",
    );
  }

  // Generate 6 digit OTP
  const otp = crypto.randomInt(100000, 1000000).toString();

  // Redis key
  const key = `forgot-password-otp:${user.email}`;

  // OTP expiration: 5 minutes
  const expirationTime = 60 * 5;

  // Store OTP in Redis
  await redisClient.set(key, otp, {
    expiration: {
      type: "EX",
      value: expirationTime,
    },
  });

  // Email template path
  const templatePath = path.join(
    process.cwd(),
    "src/app/templates/forgotPassword.ejs",
  );

  // Template data
  const templateData = {
    name: user.name,
    expirationTime: expirationTime / 60,
    currentYear: new Date().getFullYear(),
    OTP: otp.split(""),
  };

  // Render email template
  const html = await ejs.renderFile(templatePath, templateData);

  // Send OTP email
  await sendEmail({
    to: user.email,
    subject: "Forgot Password's OTP",
    text: `Your password reset OTP is ${otp}. It will expire in 5 minutes.`,
    html,
  });
};

export const resetPasswordService = async (payload: IResetPasswordPayload) => {
  const { email, otp, newPassword } = payload;
  const isUserExist = await prisma.user.findUnique({
    where: {
      email,
    },
  });
  if (!isUserExist) {
    throw new AppError(httpStatus.NOT_FOUND, "User dose not Exist.!");
  }

  if (isUserExist.status === UserStatus.BLOCKED) {
    throw new AppError(httpStatus.FORBIDDEN, "User is Blocked.!");
  }
  if (isUserExist.status === UserStatus.DELETED) {
    throw new AppError(httpStatus.GONE, "User is Deleted.!");
  }
  if (!isUserExist.emailVerified) {
    throw new AppError(httpStatus.FORBIDDEN, "User is not verified.!");
  }

  if (isUserExist.googleId || isUserExist.authProvider === "GOOGLE") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Password reset is not available for Google accounts!",
    );
  }

  const key = `forgot-password-otp:${isUserExist.email}`;
  const redisOtp = await redisClient.get(key);
  if (!redisOtp) {
    throw new Error("Either the OTP was not generated, or it has expired.");
  }
  if (redisOtp !== otp) {
    throw new Error("Invalid OTP.!");
  }

  const hashedNewPassword = await bcrypt.hash(
    newPassword,
    Number(config.bcrypt_salt_rounds),
  );
  await prisma.user.update({
    where: {
      email: isUserExist.email,
    },
    data: {
      password: hashedNewPassword,
    },
  });

  await redisClient.del([key]);

  const templatePath = path.join(
    process.cwd(),
    "src/app/templates/resetPasswordSuccess.ejs",
  );
  const templateData = {
    userName: isUserExist.name,
    loginUrl: `${config.frontend_url}/login`,
    appName: "RB Health Care",
    currentYear: new Date().getFullYear(),
    resetTime: new Date().toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  };

  const html = await ejs.renderFile(templatePath, templateData);

  sendEmail({
    to: isUserExist.email,
    subject: "Password has been reset successful.",
    text: "Text",
    html: html,
  });

  return;
};

const userLoginService = async (payload: ILoginUserPayload) => {
  const { password } = payload;
  const email = payload.email.trim().toLowerCase();

  // 1. Find user
  const user = await prisma.user.findUnique({
    where: {
      email,
    },
  });

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  // 2. Check account status
  if (user.isDeleted || user.status === UserStatus.DELETED) {
    throw new AppError(httpStatus.FORBIDDEN, "User account is deleted");
  }

  if (user.status === UserStatus.BLOCKED) {
    throw new AppError(httpStatus.FORBIDDEN, "User account is blocked");
  }

  // 3. Check authentication provider
  if (!user.password && user.googleId) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "User is registered with Google. Please login with Google.",
    );
  }

  // 4. Make sure password exists
  if (!user.password) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Password authentication is not available for this account",
    );
  }

  // 5. Compare password
  const isPasswordMatched = await bcrypt.compare(password, user.password);

  if (!isPasswordMatched) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password");
  }

  // 6. JWT payload
  const jwtPayload = {
    userId: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };

  // 7. Generate access token
  const accessToken = jwtUtils.createToken(
    jwtPayload,
    config.jwt_access_secret,
    config.jwt_access_expires_in as SignOptions,
  );

  // 8. Generate refresh token
  const refreshToken = jwtUtils.createToken(
    jwtPayload,
    config.jwt_refresh_secret,
    config.jwt_refresh_expires_in as SignOptions,
  );

  // 9. Calculate refresh token expiration
    const refreshTokenExpiresAt = getDateFromDuration(
      config.jwt_refresh_expires_in,
    );

    // 10. Store refresh token in database
    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        token: refreshToken,
        expiresAt: refreshTokenExpiresAt,
      },
    });

  // 11. Return tokens
  return {
    accessToken,
    refreshToken,
  };
};

const userLogoutService = async (refreshToken: string) => {
	console.log("refreshToken---- Server:", refreshToken);
	if (!refreshToken) {
		throw new AppError(httpStatus.BAD_REQUEST, "Refresh token is required");
	}

	// Find the refresh token
	const storedToken = await prisma.refreshToken.findUnique({
		where: {
			token: refreshToken,
		},
	});

	// Token does not exist
	if (!storedToken) {
		throw new AppError(httpStatus.NOT_FOUND, "Refresh token not found");
	}

	// Token is already revoked
	if (storedToken.revokedAt) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Refresh token is already revoked",
		);
	}

	// Token is expired
	if (storedToken.expiresAt <= new Date()) {
		throw new AppError(httpStatus.UNAUTHORIZED, "Refresh token has expired");
	}

	// Revoke refresh token
	await prisma.refreshToken.update({
		where: {
			id: storedToken.id,
		},
		data: {
			revokedAt: new Date(),
		},
	});

	return null;
};

const userLogoutFromAllDevicesService = async (userId: string) => {
	const result = await prisma.refreshToken.updateMany({
		where: {
			userId,
			revokedAt: null,
		},
		data: {
			revokedAt: new Date(),
		},
	});

	return {
		revokedTokens: result.count,
	};
};

const refreshTokenService = async (token: string) => {
	// 1. Verify refresh token JWT
	const verifiedRefreshToken = jwtUtils.verifyToken(
		token,
		config.jwt_refresh_secret,
	);

	if (!verifiedRefreshToken.success || !verifiedRefreshToken.data) {
		throw new Error(
			config.node_env === "development"
				? verifiedRefreshToken.error
				: "Invalid refresh token",
		);
	}

	const data = verifiedRefreshToken.data as JwtPayload;

	// 2. Check refresh token in database
	const storedRefreshToken = await prisma.refreshToken.findUnique({
		where: {
			token,
		},
	});

	if (!storedRefreshToken) {
		throw new Error("Refresh token not found");
	}

	// 3. Check if token is already revoked
	if (storedRefreshToken.revokedAt) {
		throw new Error("Refresh token has been revoked");
	}

	// 4. Check if token is expired in database
	if (storedRefreshToken.expiresAt <= new Date()) {
		throw new Error("Refresh token has expired");
	}

	// 5. Check user
	const user = await prisma.user.findUnique({
		where: {
			id: data.userId,
		},
	});

	if (
		!user ||
		user.isDeleted ||
		!user.isActive ||
		user.status !== UserStatus.ACTIVE
	) {
		throw new Error("User is inactive or not found");
	}

	// 6. Create JWT payload
	const jwtPayload = {
		userId: user.id,
		name: user.name,
		email: user.email,
		role: user.role,
	};

	// 7. Create new access token
	const accessToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_access_secret,
		config.jwt_access_expires_in as SignOptions,
	);

	// 8. Create new refresh token
	const newRefreshToken = jwtUtils.createToken(
		jwtPayload,
		config.jwt_refresh_secret,
		config.jwt_refresh_expires_in as SignOptions,
	);

	// 9. Calculate new refresh token expiry
	const refreshTokenExpiresAt = getDateFromDuration(
		config.jwt_refresh_expires_in,
	);

	// 10. Rotate refresh token
	await prisma.$transaction([
		// Revoke old refresh token
		prisma.refreshToken.update({
			where: {
				id: storedRefreshToken.id,
			},
			data: {
				revokedAt: new Date(),
			},
		}),

		// Store new refresh token
		prisma.refreshToken.create({
			data: {
				userId: user.id,
				token: newRefreshToken,
				expiresAt: refreshTokenExpiresAt,
			},
		}),
	]);

	return {
		accessToken,
		refreshToken: newRefreshToken,
	};
};

const getAllUserService = async () => {
	
	const result = await prisma.user.findMany({
		omit:{
			password:true
		},
		include:{
			profile: true,
			assetAssignments:true,
			assignedAssets:true,
			assetRequests:true,
			reviewedAssetRequests:true,
			assetPurchases:true,
			maintenanceRecordsReported:true,
			notifications:true,
			auditLogs:true,
			payments:true,
		}
	});
	return result;
};

const getMeService = async (user: IRequestUser | undefined) => {
	if (!user) {
		throw new AppError(httpStatus.UNAUTHORIZED, "User information is missing.");
	}

	const result = await prisma.user.findUnique({
		where: {
			id: user.userId,
		},
		select: {
			id: true,
			name: true,
			email: true,
			emailVerified: true,
			profileImage: true,
			phone: true,
			department: true,
			designation: true,
			role: true,
			status: true,
			authProvider: true,
			isActive: true,
			needPasswordChange: true,
			createdAt: true,
			updatedAt: true,

			profile: {
				select: {
					id: true,
					bio: true,
					address: true,
					city: true,
					postalCode: true,
					country: true,
					dateOfBirth: true,
					emergencyContactName: true,
					emergencyContactPhone: true,
					joiningDate: true,
					employeeId: true,
				},
			},
		},
	});

	if (!result) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found.");
	}

	return result;
};

export const AuthService = {
	userRegisterService,
	verifyUserEmailService,
	googleLoginService,
	forgotPasswordService,
	resetPasswordService,
	userLoginService,
	userLogoutService,
	userLogoutFromAllDevicesService,
	refreshTokenService,
	getAllUserService,
	getMeService,
};
