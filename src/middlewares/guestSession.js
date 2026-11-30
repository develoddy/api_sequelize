import { Guest } from '../models/Guest.js';

export const requireGuestSession = async (req, res, next) => {
    res.set('Cache-Control', 'no-store');

    const sessionId = req.get('X-Guest-Session');

    if (
        typeof sessionId !== 'string' ||
        !/^[a-f0-9]{32}$/.test(sessionId)
    ) {
        return res.status(401).json({
            success: false,
            code: 'GUEST_SESSION_REQUIRED'
        });
    }

    try {
        const guest = await Guest.findOne({
            where: {
                session_id: sessionId,
                state: 1
            },
            attributes: ['id'],
            raw: true
        });

        if (!guest) {
            return res.status(401).json({
                success: false,
                code: 'GUEST_SESSION_INVALID'
            });
        }

        req.guestId = guest.id;

        return next();

    } catch (error) {
        console.error(
            '[GuestSession] Session validation failed'
        );

        return res.status(503).json({
            success: false,
            code: 'GUEST_SESSION_UNAVAILABLE'
        });
    }
};
