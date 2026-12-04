import { Router } from "express";
import fs from 'fs';
import auth from '../../../../middlewares/auth.js';
import multer from 'multer';

import {
    list,
    register,
    remove,
} from "../controllers/wishlist.controller.js";

import { listGuest } from "../controllers/wishlist-guest.controller.js";

const router = Router();

router.get("/list", auth.verifyEcommerce, list);
router.get("/guest", listGuest);
router.post("/register", auth.verifyEcommerce, register);
//router.put("/update", auth.verifyEcommerce, update);
router.delete("/delete/:id", auth.verifyEcommerce, remove);

export default router;
