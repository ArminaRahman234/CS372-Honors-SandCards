import express from 'express';
import { OAuth2Client } from 'google-auth-library';
import { PrismaClient } from '@prisma/client';

const router = express.Router();
const prisma = new PrismaClient();
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

router.post('/google', async (req, res) => {
  try {
    const { credential } = req.body || {};

    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Missing Google credential token.',
      });
    }

    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(500).json({
        success: false,
        message: 'Server Google OAuth client ID is not configured.',
      });
    }

    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    const googleSub = payload?.sub;

    if (!googleSub) {
      return res.status(401).json({
        success: false,
        message: 'Invalid Google token payload.',
      });
    }

    const email = payload.email || `${googleSub}@google-oauth.local`;
    const name = payload.name || (payload.email_verified ? payload.email : null) || 'Google Player';
    const avatarUrl = payload.picture || null;

    const user = await prisma.user.upsert({
      where: {
        googleId: googleSub,
      },
      update: {
        email,
        name,
        avatarUrl,
      },
      create: {
        googleId: googleSub,
        email,
        name,
        avatarUrl,
      },
    });

    return res.status(200).json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
      },
    });
  } catch (error) {
    console.error('Google authentication error:', error);
    return res.status(401).json({
      success: false,
      message: 'Failed to verify Google account.',
    });
  }
});

export default router;