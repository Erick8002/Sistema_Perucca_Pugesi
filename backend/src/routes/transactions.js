import supabase from "../../services/supabase.js";
import express from "express";
import pool from "../db.js";
import crypto from "crypto";
import { getTransactions, createTransaction, getCategories, createCategory, deleteCategory } from "../controllers/transactionsController.js";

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

router.put("/group/:groupId", async (req, res) => {
  const { groupId } = req.params;
  const { supplier, category, descricao } = req.body;

  if (descricao !== undefined && descricao !== null && typeof descricao !== "string") {
    return res.status(400).json({ error: "O campo descricao deve ser um texto." });
  }

  try {
    const result = await pool.query(
      `
        UPDATE transactions
        SET
          supplier = $1,
          category = $2,
          descricao = CASE WHEN $3 THEN $4 ELSE descricao END
        WHERE group_id = $5
        RETURNING *;
        `,
      [supplier, category, descricao !== undefined, descricao ?? null, groupId]
    );

    if (result.rows.length === 0) {
      return res
        .status(404)
        .json({ error: "Nenhuma transação encontrada para esse grupo." });
    }

    return res.json(result.rows);
  } catch (error) {
    console.error("Erro ao atualizar grupo de transações: ", error.message);
    return res
      .status(500)
      .json({ error: "Erro interno ao atualizar o grupo." });
  }
});

// 4. Rotas por ID (/:id) - PATCH, DELETE e PUT
router
  .route("/:id")
  .patch(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { status, paid_at } = req.body;

    try {
      const result = await pool.query(
        "UPDATE transactions SET status = $1, paid_at = $2 WHERE id = $3 RETURNING *",
        [status, paid_at, id]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Transação não encontrada" });
      }

      return res.status(200).json({
        message: "Status atualizado com sucesso",
        data: result.rows[0],
      });
    } catch (error) {
      console.error("❌ Erro no PostgreSQL:", error);
      return res.status(500).json({
        error: "Erro interno ao atualizar no banco",
        detail: error.message,
      });
    }
  })
  .delete(async (req, res) => {
    console.log("Supabase inicializado:", !!supabaseClient);
    console.log("Storage disponível:", !!supabaseClient?.storage);

    try {
      const { id } = req.params;

      const selectResult = await pool.query(
        `SELECT nfe_url, xml_url, boleto_url, receipt_url, other_url
        FROM transactions
        WHERE id = $1`,
        [id]
      );

      if (selectResult.rowCount === 0) {
        return res.status(404).json({ error: "Transação não encontrada" });
      }

      const transaction = selectResult.rows[0];

      const fileUrls = [
        transaction.nfe_url,
        transaction.xml_url,
        transaction.boleto_url,
        transaction.receipt_url,
        transaction.other_url
      ].filter(Boolean);

      for (const url of fileUrls) {
        const checkResult = await pool.query(
          `SELECT COUNT(*) FROM transactions
          WHERE (nfe_url = $1 OR xml_url = $1 OR boleto_url = $1 OR receipt_url = $1 OR other_url = $1)
          AND id != $2`,
          [url, id]
        );

        const isUsedElsewhere = parseInt(checkResult.rows[0].count, 10) > 0;

        if (!isUsedElsewhere) {
          // Extrai diretamente o objeto { bucketName, relativePath }
          const storageData = extractStoragePath(url);

          if (storageData) {
            const { bucketName, relativePath } = storageData;

            console.log(`TENTANDO DELETAR DO BUCKET "${bucketName}": ${relativePath}`);

            if (supabaseClient && supabaseClient.storage) {
              const { error: storageError } = await supabaseClient.storage
                .from(bucketName)
                .remove([relativePath]);

              if (storageError) {
                console.error(`Erro ao deletar arquivo (${relativePath}) do Supabase: `, storageError.message);
              } else {
                console.log(`Arquivo ${relativePath} deletado com sucesso do Supabase!`);
              }
            } else {
              console.log("Instância do Supabase ou Storage não está definida.");
            }
          } else {
            console.warn(`Não foi possível extrair caminho do storage da URL: ${url}`);
          }
        }
      }

      const result = await pool.query(
        `DELETE FROM transactions WHERE id = $1 RETURNING id`,
        [id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Transação não encontrada ao deletar do banco." });
      }

      return res.json({
        message: "Transação e arquivos associados excluídos com sucesso",
        id: result.rows[0].id,
      });
    } catch (error) {
      console.error("Erro ao excluir transação: ", error.message);
      return res.status(500).json({ error: "Erro ao excluir transação" });
    }
  })
  .put(async (req, res) => {
    console.log("BODY RECEBIDO NO BACKEND: ", req.body);
    
    const { id } = req.params;
    const { 
      account_id,
      due_date, 
      dataVencimento, 
      supplier, 
      fornecedor, 
      category, 
      categoria, 
      amount, 
      valor, 
      status,
      descricao,
      nfe_url,
      xml_url,
      boleto_url,
      receipt_url,
      other_url,
      paid_at
    } = req.body;

    if (descricao !== undefined && descricao !== null && typeof descricao !== "string") {
      return res.status(400).json({ error: "O campo descricao deve ser um texto." });
    }

    try {
      const numericId = parseInt(id, 10);
      const finalAmount = Number(amount || valor || 0);

      if (!Number.isFinite(finalAmount) || finalAmount < 0) {
        return res.status(400).json({ error: "O valor deve ser um número maior ou igual a zero." });
      }

      // 1. Busca os arquivos atuais salvos no banco ANTES da atualização
      const currentTxResult = await pool.query(
        `SELECT nfe_url, xml_url, boleto_url, receipt_url, other_url FROM transactions WHERE id = $1`,
        [numericId]
      );

      if (currentTxResult.rowCount === 0) {
        return res.status(404).json({ error: "Transação não encontrada" });
      }

      const currentData = currentTxResult.rows[0];
      console.log("ARQUIVOS ATUAIS NO BANCO:", currentData);

      const finalNfeUrl = nfe_url ?? null;
      const finalXmlUrl = xml_url ?? null;
      const finalBoletoUrl = boleto_url ?? null;
      const finalReceiptUrl = receipt_url ?? null;
      const finalOtherUrl = other_url ?? null;

      const fileFields = [
        { oldUrl: currentData.nfe_url, newUrl: finalNfeUrl },
        { oldUrl: currentData.xml_url, newUrl: finalXmlUrl },
        { oldUrl: currentData.boleto_url, newUrl: finalBoletoUrl },
        { oldUrl: currentData.receipt_url, newUrl: finalReceiptUrl },
        { oldUrl: currentData.other_url, newUrl: finalOtherUrl }
      ];

      // 2. Para cada campo, verifica se mudou ou foi removido
      for (const field of fileFields) {
        console.log(`Verificando campo -> Antigo: ${field.oldUrl} | Novo: ${field.newUrl}`);
        
        if (field.oldUrl && field.oldUrl !== field.newUrl) {
          console.log("O arquivo mudou ou foi removido! Verificando se é usado noutro lugar...");

          // Verifica se o arquivo antigo ainda é usado em OUTRA transação
          const checkResult = await pool.query(
            `SELECT COUNT(*) FROM transactions
            WHERE (nfe_url = $1 OR xml_url = $1 OR boleto_url = $1 OR receipt_url = $1 OR other_url = $1)
            AND id != $2`,
            [field.oldUrl, numericId]
          );

          const isUsedElsewhere = parseInt(checkResult.rows[0].count, 10) > 0;
          console.log("É usado noutra transação?", isUsedElsewhere);

          if (!isUsedElsewhere) {
            try {
              // Extração segura do bucket e caminho relativo direto da URL do Supabase
              const urlObj = new URL(field.oldUrl);
              const pathSegments = urlObj.pathname.split('/').filter(Boolean);
              
              // Exemplo de pathname do Supabase: /storage/v1/object/public/transaction_attachments/documents/2026/09/...
              const publicIndex = pathSegments.indexOf('public');
              
              if (publicIndex !== -1 && pathSegments.length > publicIndex + 1) {
                const bucketName = pathSegments[publicIndex + 1];
                const relativePath = pathSegments.slice(publicIndex + 2).join('/');

                console.log(`Bucket identificado: ${bucketName} | Caminho relativo: ${relativePath}`);

                if (typeof supabase !== 'undefined' && supabase && supabase.storage) {
                  const { data, error: storageError } = await supabase.storage
                    .from(bucketName)
                    .remove([relativePath]);

                  if (storageError) {
                    console.error("❌ Erro retornado pelo Supabase Storage:", storageError.message);
                  } else {
                    console.log("✅ Arquivo deletado com sucesso do Supabase!", data);
                  }
                } else {
                  console.error("❌ ERRO: A variável 'supabase' não está definida ou importada neste ficheiro de rotas!");
                }
              } else {
                console.error("❌ Não foi possível encontrar o segmento 'public' na URL:", field.oldUrl);
              }
            } catch (urlErr) {
              console.error("❌ Erro ao fazer parsing da URL do Supabase:", urlErr.message);
            }
          }
        }
      }

      // 3. Executa o UPDATE no PostgreSQL
      const finalDueDate = due_date || dataVencimento;
      const finalSupplier = supplier || fornecedor;
      const finalCategory = category || categoria;

      const result = await pool.query(
        `
        UPDATE transactions
        SET 
          account_id = $1,
          due_date = $2,
          supplier = $3,
          category = $4,
          amount = $5,
          status = $6,
          nfe_url = $7,
          xml_url = $8,
          boleto_url = $9, 
          receipt_url = $10,
          other_url = $11,
          paid_at = $12,
          descricao = CASE WHEN $13 THEN $14 ELSE descricao END
        WHERE id = $15
        RETURNING *;
        `, 
        [
          account_id,
          finalDueDate, 
          finalSupplier, 
          finalCategory, 
          finalAmount, 
          status || "Pendente", 
          finalNfeUrl, 
          finalXmlUrl, 
          finalBoletoUrl, 
          finalReceiptUrl,
          finalOtherUrl,
          paid_at,
          descricao !== undefined,
          descricao ?? null,
          numericId
        ]
      );

      console.log("RESULTADO DO BANCO (RETURNING):", result.rows[0]);

      if (result.rows.length === 0) {
        return res.status(404).json({ error: "Transação não encontrada" });
      }

      return res.json(result.rows[0]);
    } catch (error) {
      console.error("Erro no PUT individual: ", error.message);
      return res
        .status(500)
        .json({ error: "Erro interno ao atualizar transação" });
    }
  });

export default router;