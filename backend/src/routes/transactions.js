import supabase from "../../services/supabase.js";
import express from "express";
import pool from "../db.js";
import crypto from "crypto";
import { getTransactions, createTransaction, getCategories, createCategory, deleteCategory, updateTransactionStatus, deleteTransaction, updateTransaction } from "../controllers/transactionsController.js";

const router = express.Router();
const supabaseClient = supabase?.storage ? supabase : supabase?.storage;

console.log("OBJETO SUPABASE IMPORTADO: ", !!supabaseClient?.storage);

// 1. GET / - Listar transações
router.get("/", getTransactions);

// 2. POST / - Criação de transações e parcelas
router.post("/", createTransaction);

// rota listar categoria
router.get("/categories", getCategories);

// rota adicionar categoria
router.post("/categories", createCategory);

// rota deletar categoria 
router.delete("/categories/:name", deleteCategory);

// 4. Rotas por ID (/:id) - PATCH, DELETE e PUT
router
  .route("/:id")
  .patch(updateTransactionStatus)
  .delete(deleteTransaction)
  .put(updateTransaction);

export default router;