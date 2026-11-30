import { User } from '../models/User.js';

export const requirePrintfulAdmin = async (req, res, next) => {
    res.set('Cache-Control', 'no-store');

    if (!req.user || req.user.rol !== 'admin') {
        return res.status(403).json({
            success: false,
            message: 'Access denied'
        });
    }

    try {
        const user = await User.findOne({
            where: {
                id: req.user.id,
                state: 1
            }
        });

        if (!user || user.rol !== 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Access denied'
            });
        }
    } catch (error) {
        console.error(
            '[Printful authorization]',
            error.name
        );

        return res.status(503).json({
            success: false,
            message: 'Authorization unavailable'
        });
    }

    return next();
};
