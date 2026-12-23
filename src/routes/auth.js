import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {z} from 'zod';

import User from '../models/User.js';
import OAuthAttempt  from '../models/OAuthAttempt.js';
import OAuthTicket from '../models/OAuthTicket.js';

const router = express.Router();

const MOBILE_REDIRECT = process.env.MOBILE_REDIRECT_URI;
const GRAPH_VERSION = process.env.FB_GRAPH_VERSION;

const providers = {
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callback: "google",
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token"
  },

  github: {
    clientId: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
    callback: "github",
    authorize: "https://github.com/login/oauth/authorize",
    token: "https://github.com/login/oauth/access_token"
  },

  facebook: {
    clientId: process.env.FACEBOOK_APP_ID,
    clientSecret: process.env.FACEBOOK_APP_SECRET,
    callback: "facebook",
    authorize: `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`,
    token: `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`
  }
};

console.log("Google OAuth:", {
  clientId: Boolean(providers.google.clientId),
  clientSecret: Boolean(providers.google.clientSecret)
});

function createJwt(user){
    return jwt.sign(
        { sub: user._id.toString()},
        process.env.JWT_SECRET,
        {expiresIn: '7d', issuer:'expensemate-api'} 

    );

}

function publicUser(user){
    return {
        id:user._id,
        displayName:user.displayName,
        email: user.email || null,
        avatarUrl: user.avatarUrl || null,
        emailVerified:user.emailVerified
    };
}

function issueSession(user){
    return {
        token: createJwt(user),
        user:publicUser(user)
    };
}

async function fetchJson(url, options ={}){
    const response = await fetch(url, options);
    const data = await response.json();

    if(!response.ok){
        throw new Error(
            data.error_description || data.error || 'Provider request failed'
        );
    }
    return data;
}

function formBody(values){
    return new URLSearchParams(values).toString();
}

function sha256(value){
    return crypto.createHash('sha256').update(value).digest('hex');
}

// --------------------------------------------------
// EMAIL REGISTRATION
// --------------------------------------------------

router.post("/register", async (req, res) => {
  try {
    const input = z.object({
      displayName: z.string().trim().min(2).max(100),
      email: z.string().trim().email(),
      password: z.string().min(8).max(128)
    }).parse(req.body);

    const email = input.email.toLowerCase();

    const existing = await User.findOne({ email });

    if (existing) {
      return res.status(409).json({
        message: "An account with this email already exists."
      });
    }

    const passwordHash = await bcrypt.hash(input.password, 12);

    const user = await User.create({
      displayName: input.displayName,
      email,
      passwordHash,
      emailVerified: false
    });

    return res.status(201).json(issueSession(user));
  } catch (error) {
    if (error.name === "ZodError") {
      return res.status(400).json({
        message: "Please check your registration details."
      });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: "This account already exists."
      });
    }

    console.error(error);
    return res.status(500).json({
      message: "Registration failed."
    });
  }
});


// --------------------------------------------------
// EMAIL LOGIN
// --------------------------------------------------

router.post("/login", async (req, res) => {
  try {
    const input = z.object({
      email: z.string().trim().email(),
      password: z.string().min(1).max(128)
    }).parse(req.body);

    const user = await User.findOne({
      email: input.email.toLowerCase()
    }).select("+passwordHash");

    if (
      !user ||
      !user.passwordHash ||
      !(await bcrypt.compare(input.password, user.passwordHash))
    ) {
      return res.status(401).json({
        message: "Invalid email or password."
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        message: "This account is disabled."
      });
    }

    return res.json(issueSession(user));
  } catch (error) {
    if (error.name === "ZodError") {
      return res.status(400).json({
        message: "Invalid login details."
      });
    }

    console.error(error);
    return res.status(500).json({
      message: "Login failed."
    });
  }
});


// --------------------------------------------------
// OAUTH START
// --------------------------------------------------

router.get("/:provider/start", async (req, res) => {
  try {
    const providerName = req.params.provider;
    const provider = providers[providerName];

    if (!provider || !provider.clientId || !provider.clientSecret) {
      return res.status(400).send("Provider is not configured.");
    }

    const state = crypto.randomBytes(32).toString("hex");

    // PKCE for Google and GitHub.
    // Facebook uses the one-time state check.
    let codeVerifier;

    if (providerName === "google" || providerName === "github") {
      codeVerifier = crypto.randomBytes(32).toString("base64url");
    }

    const callbackUrl =
      `${process.env.API_PUBLIC_URL}/auth/${providerName}/callback`;

    await OAuthAttempt.create({
      state,
      provider: providerName,
      redirectUri: MOBILE_REDIRECT,
      codeVerifier,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000)
    });

    const url = new URL(provider.authorize);

    url.searchParams.set("client_id", provider.clientId);
    url.searchParams.set("redirect_uri", callbackUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", state);

    if (providerName === "google") {
      url.searchParams.set("scope", "openid email profile");
      url.searchParams.set("code_challenge_method", "S256");

      if (codeVerifier) {
        url.searchParams.set(
          "code_challenge",
          crypto.createHash("sha256")
            .update(codeVerifier)
            .digest("base64url")
        );
      }

      url.searchParams.set("prompt", "select_account");
    }

    if (providerName === "github") {
      url.searchParams.set("scope", "read:user user:email");
      url.searchParams.set("code_challenge_method", "S256");

      url.searchParams.set(
        "code_challenge",
        crypto.createHash("sha256")
          .update(codeVerifier)
          .digest("base64url")
      );
    }

    if (providerName === "facebook") {
      url.searchParams.set("scope", "email,public_profile");
    }

    return res.redirect(url.toString());
  } catch (error) {
    console.error(error);
    return res.status(500).send("Unable to start authentication.");
  }
});

// --------------------------------------------------
// OAUTH CODE EXCHANGE
// --------------------------------------------------

async function exchangeCode(providerName, code, callbackUrl, attempt) {
  const provider = providers[providerName];

  const body = {
    client_id: provider.clientId,
    client_secret: provider.clientSecret,
    code,
    redirect_uri: callbackUrl
  };

  // Google requires parameter.
  if(providerName === 'google'){
    body.grant_type = 'authorization_code';
  }

  if (attempt.codeVerifier) {
    body.code_verifier = attempt.codeVerifier;
  }

  const options = {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json"
    },
    body: formBody(body)
  };

  const result = await fetchJson(provider.token, options);

  if (!result.access_token) {
    throw new Error("Provider did not return an access token.");
  }

  return result.access_token;
}


// --------------------------------------------------
// GET PROVIDER PROFILE
// --------------------------------------------------

async function getProviderProfile(providerName, accessToken) {
  if (providerName === "google") {
    const profile = await fetchJson(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );

    return {
      id: String(profile.sub),
      displayName: profile.name,
      email: profile.email?.toLowerCase(),
      emailVerified: profile.email_verified === true,
      avatarUrl: profile.picture
    };
  }

  if (providerName === "facebook") {
    const url = new URL(
      `https://graph.facebook.com/${GRAPH_VERSION}/me`
    );

    url.searchParams.set(
      "fields",
      "id,name,email,picture.type(large)"
    );
    url.searchParams.set("access_token", accessToken);

    const profile = await fetchJson(url.toString());

    return {
      id: String(profile.id),
      displayName: profile.name,
      email: profile.email?.toLowerCase(),
      emailVerified: false,
      avatarUrl: profile.picture?.data?.url
    };
  }

  if (providerName === "github") {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    const profile = await fetchJson(
      "https://api.github.com/user",
      { headers }
    );

    let email = profile.email?.toLowerCase();
    let emailVerified = false;

    if (!email) {
      const emails = await fetchJson(
        "https://api.github.com/user/emails",
        { headers }
      );

      const primary = emails.find(
        item => item.primary && item.verified
      );

      if (primary) {
        email = primary.email.toLowerCase();
        emailVerified = true;
      }
    } else {
      const emails = await fetchJson(
        "https://api.github.com/user/emails",
        { headers }
      );

      emailVerified = emails.some(
        item =>
          item.primary &&
          item.verified &&
          item.email.toLowerCase() === email
      );
    }

    return {
      id: String(profile.id),
      displayName: profile.name || profile.login,
      email,
      emailVerified,
      avatarUrl: profile.avatar_url
    };
  }

  throw new Error("Unsupported provider.");
}


// --------------------------------------------------
// FIND OR CREATE EXPENSEMATE USER
// --------------------------------------------------

async function findOrCreateUser(providerName, profile) {
  const providerField = `${providerName}Id`;

  let user = await User.findOne({
    [providerField]: profile.id
  });

  if (user) {
    if (!user.isActive) {
      throw new Error("This account is disabled.");
    }

    return user;
  }

  if (profile.email) {
    const existingEmail = await User.findOne({
      email: profile.email
    });

    if (existingEmail) {
      throw new Error(
        "EMAIL_ALREADY_REGISTERED"
      );
    }
  }

  return User.create({
    [providerField]: profile.id,
    displayName: profile.displayName || "ExpenseMate User",
    email: profile.email,
    emailVerified: profile.emailVerified,
    avatarUrl: profile.avatarUrl
  });
}

// --------------------------------------------------
// OAUTH CALLBACK
// --------------------------------------------------

router.get("/:provider/callback", async (req, res) => {
  try {
    const providerName = req.params.provider;
    const { code, state, error } = req.query;

    const attempt = await OAuthAttempt.findOneAndDelete({
      state,
      provider: providerName,
      expiresAt: { $gt: new Date() }
    });

    console.log("OAuth callback received:", {
      provider: providerName,
      hasCode: Boolean(code),
      hasState: Boolean(state),
      hasError: Boolean(error),
      attemptFound: Boolean(attempt)
    });

    if (!attempt) {
      return res.status(400).send("Invalid or expired login attempt.");
    }

    if (error || !code) {
      const redirect = new URL(attempt.redirectUri);
      redirect.searchParams.set("error", "LOGIN_CANCELLED");
      return res.redirect(redirect.toString());
    }

    const callbackUrl =
      `${process.env.API_PUBLIC_URL}/auth/${providerName}/callback`;

    const accessToken = await exchangeCode(
      providerName,
      code,
      callbackUrl,
      attempt
    );

    const profile = await getProviderProfile(
      providerName,
      accessToken
    );
    console.log("Google profile retrieved successfully",profile);

    const user = await findOrCreateUser(
      providerName,
      profile
    );

    const rawTicket = crypto.randomBytes(32).toString("base64url");
    console.log("OAuth ticket created successfully",rawTicket);

    await OAuthTicket.create({
      ticketHash: sha256(rawTicket),
      userId: user._id,
      expiresAt: new Date(Date.now() + 60 * 1000)
    });


    console.log("Redirecting to mobile application:", {
      redirectUri: attempt.redirectUri,
      hasTicket: true
    });
    const redirect = new URL(attempt.redirectUri);
    redirect.searchParams.set("ticket", rawTicket);

    return res.redirect(redirect.toString());
  } catch (error) {
    console.error(error);

    const message =
      error.message === "EMAIL_ALREADY_REGISTERED"
        ? "ACCOUNT_EXISTS"
        : "OAUTH_FAILED";

    return res.status(400).send(message);
  }
});

// --------------------------------------------------
// EXCHANGE ONE-TIME TICKET FOR APP JWT
// --------------------------------------------------

router.post("/oauth/exchange", async (req, res) => {
  try {
    const ticket = req.body.ticket;

    if (!ticket || typeof ticket !== "string") {
      return res.status(400).json({
        message: "Invalid login ticket."
      });
    }

    const ticketRecord = await OAuthTicket.findOneAndDelete({
      ticketHash: sha256(ticket),
      expiresAt: { $gt: new Date() }
    });

    if (!ticketRecord) {
      return res.status(401).json({
        message: "Login ticket expired or already used."
      });
    }

    const user = await User.findById(ticketRecord.userId);

    if (!user || !user.isActive) {
      return res.status(401).json({
        message: "User account unavailable."
      });
    }

    return res.json(issueSession(user));
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "Authentication failed."
    });
  }
});

// --------------------------------------------------
// JWT AUTHENTICATION MIDDLEWARE
// --------------------------------------------------

async function authenticate(req, res, next) {
  try {
    const authorization = req.headers.authorization || "";

    const [scheme, token] = authorization.split(" ");

    if (scheme !== "Bearer" || !token) {
      return res.status(401).json({
        message: "Authentication required."
      });
    }

    const payload = jwt.verify(
      token,
      process.env.JWT_SECRET,
      { issuer: "expensemate-api" }
    );

    const user = await User.findById(payload.sub);

    if (!user || !user.isActive) {
      return res.status(401).json({
        message: "Invalid session."
      });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({
      message: "Session expired or invalid."
    });
  }
}

// --------------------------------------------------
// CURRENT USER
// --------------------------------------------------

router.get("/me", authenticate, (req, res) => {
  return res.json({
    user: publicUser(req.user)
  });
});


export default router;