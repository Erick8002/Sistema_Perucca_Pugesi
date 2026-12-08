import supabase from "../../services/supabase.js";
import pool from "../db.js";
import crypto from "crypto";

const supabaseClient = supabase?.storage ? supabase : supabase?.storage;

function extractStoragePath(url) {
  if (!url || typeof url !== "string") return null;

  try {
    const decodedUrl = decodeURIComponent(url);
    const parts = decodedUrl.split("/public/");

    if (parts.length > 1) {
      const fullPath = parts[1]; // Ex: transaction_attachments/pasta/arquivo.pdf
      const pathSegments = fullPath.split("/");

      if (pathSegments.length >= 2) {
        const bucketName = pathSegments[0];
        const relativePath = pathSegments.slice(1).join("/");
        return { bucketName, relativePath };
      }
    }
  } catch (err) {
    console.error("Erro ao extrair caminho do storage:", err.message);
  }

  return null;
}


export async function getTransactions(req, res) {
    try {
    const result = await pool.query(`
            SELECT
                a.name AS nome_conta,
                t.id,
                t.account_id AS account_id,
                t.due_date AS data_vencimento,
                t.supplier AS fornecedor,
                t.category AS categoria,
                t.category_id,
                t.descricao,
                t.total_installment AS total_installment,
                t.current_installment AS current_installment,
                t.amount AS valor,
                t.status,
                t.created_at,
                t.group_id,
                t.nfe_url,
                t.xml_url,
                t.boleto_url,
                t.receipt_url,
                t.other_url,
                t.paid_at
            FROM accounts a
            JOIN transactions t
            ON t.account_id = a.id
            ORDER BY t.due_date DESC;
        `);

    return res.json(result.rows);
  } catch (error) {
    console.error("Erro ao buscar contas: ", error.message);
    return res.status(500).json({ error: "Erro ao buscar transações" });
  }
};

export async function createTransaction(req, res) {
    console.log("REQ.BODY RECEBIDO NO BACKEND: ", req.body);
  const {
    account_id,
    due_date,
    dataVencimento,
    supplier,
    fornecedor,
    category,
    categoria,
    category_id,
    descricao,
    amount,
    valor,
    status,
    total_installment,
    nfe_url = null,
    xml_url = null,
    boleto_url = null,
    receipt_url = null,
    other_url = null,
    paid_at
  } = req.body;
  
  try {
    const finalDueDate = due_date || dataVencimento;
    const finalSupplier = supplier || fornecedor || null;
    const finalCategory = category || categoria || null;
    const finalAmount = Number(amount || valor || 0);
    const finalAccountId = account_id ? parseInt(account_id, 10) : null;
    const finalCategoryId = category_id ? parseInt(category_id, 10) : null;

    if (descricao !== undefined && descricao !== null && typeof descricao !== "string") {
      return res.status(400).json({ error: "O campo descricao deve ser um texto." });
    }

    if(!finalDueDate) {
      return res.status(400).json({ error: "A data de vencimento é obrigatória." });
    }

    if (!Number.isInteger(finalAccountId) || finalAccountId <= 0) {
      return res.status(400).json({ error: "A conta é obrigatória." });
    }

    if (!Number.isFinite(finalAmount) || finalAmount < 0) {
      return res.status(400).json({ error: "O valor deve ser um número maior ou igual a zero." });
    }

    const groupId = crypto.randomUUID();
    const total = parseInt(total_installment, 10) || 1;
    const installmentValue = finalAmount / total;
    const createdTransactions = [];

    for (let i = 1; i <= total; i++) {
      const [year, month, day] = finalDueDate.split("-").map(Number);
      const baseDate = new Date(year, month - 1 + (i - 1), day);

      const result = await pool.query(
        `
            INSERT INTO transactions (
                account_id,
                due_date,
                supplier,
                category,
                amount,
                status,
                current_installment,
                total_installment,
                group_id,
                nfe_url,
                xml_url,
                boleto_url,
                receipt_url,
                other_url,
                category_id,
                descricao,
                paid_at
                )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
            RETURNING *
          `,
        [
          finalAccountId,
          baseDate,
          finalSupplier,
          finalCategory,
          installmentValue,
          status || "Pendente",
          i,
          total,
          groupId,
          nfe_url,
          xml_url,
          boleto_url,
          receipt_url,
          other_url,
          finalCategoryId,
          descricao ?? null,
          paid_at
        ]
      );

      createdTransactions.push(result.rows[0]);
    }

    return res.status(201).json(createdTransactions);
  } catch (error) {
    console.error("Erro ao criar transação: ", error.message);
    return res.status(500).json({ error: "Erro interno do servidor" });
  }
}

export async function deleteTransaction(req, res) {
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
}

export async function getCategories(req, res) {
  try {
    const result = await pool.query(`SELECT id, name FROM categories ORDER BY name ASC`);

      return res.json(result.rows);
  } catch (error) {
    console.error("Erro ao buscar categorias: ", error.message);
    return res.status(500).json({ error: "Erro interno ao buscar categorias" });
  }
}

export async function createCategory(req, res) {
  try {
    const { name } = req.body;

    if(!name || !name.trim()) {
      return res.status(400).json({ error: "O nome da categoria é obrigatório." });
    }

    const trimmedName = name.trim();

    const result = await pool.query(
      "INSERT INTO categories (name) VALUES ($1) RETURNING *",
      [trimmedName]
    );
    
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    if(error.code === "23505") {
      return res.status(409).json({ error: "Esta categoria já existe." });
    }

    console.error("Erro ao salvar categoria: ", error.message);
    return res.status(500).json({ error: "Erro interno do servidor ao salvar categoria" });
  }
}

export async function deleteCategory(req, res) {
  try {
    const { name } = req.params;

    if(!name) {
      return res.status(400).json({ error: "O nome da categoria é obrigatório" });
    }

    const result = await pool.query(
      `DELETE FROM categories WHERE LOWER(name) = LOWER($1) RETURNING *`,
      [decodeURIComponent(name)]
    );

    if(result.rowCount === 0) {
      return res.status(404).json({ error: "Categoria não encontrada na tabela" });
    }

    return res.status(200).json({
      message: "Categoria excluída com sucesso",
      deletedCategory: result.rows[0],
    });
  } catch (error) {
    console.error("Erro ao excluir categoria: ", error.message);
    return res.status(500).json({ error: "Erro ao excluir categoria"});
  }
}

export async function updateTransactionStatus(req, res) {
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
}