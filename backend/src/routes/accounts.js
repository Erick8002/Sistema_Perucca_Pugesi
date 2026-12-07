import express from 'express';
import pool from '../db.js';
const router = express.Router();
import { getAccounts, createAccount, deleteAccount } from '../controllers/accountsController.js';

router.get('/', getAccounts);

router.post('/', createAccount);

router.delete("/:id", deleteAccount);

export default router;