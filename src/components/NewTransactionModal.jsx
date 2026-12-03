import { useState, useEffect, useRef } from 'react';
import CustomSelect from './CustomSelect';
import { X, Upload, Calendar } from 'lucide-react';
import { supabase } from '../services/supabase';
import { createPortal } from 'react-dom';
import { toast, Toaster } from 'sonner';

const parseCurrencyInput = (value) => {
    const normalizedValue = String(value)
      .replace(/R\$/gi, "")
      .trim()
      .replace(/\s/g, "");
    if (!normalizedValue) return 0;

    let valueWithDecimalSeparator = normalizedValue;

    if (normalizedValue.includes(",")) {
      valueWithDecimalSeparator = normalizedValue.replace(/\./g, "").replace(",", ".");
    } else if ((normalizedValue.match(/\./g) || []).length > 1) {
      const lastDotIndex = normalizedValue.lastIndexOf(".");
      valueWithDecimalSeparator = `${normalizedValue.slice(0, lastDotIndex).replace(/\./g, "")}${normalizedValue.slice(lastDotIndex)}`;
    } else if (/^\d+\.\d{3}$/.test(normalizedValue)) {
      valueWithDecimalSeparator = normalizedValue.replace(".", "");
    }

    return Number(valueWithDecimalSeparator) || 0;
};

export function NewTransactionModal({ isOpen, onClose, onSave, categoryOptions, statusOptions, editingTransaction, isEditing, setEditingTransaction, categories, setCategories, handleDeleteCategory, isCategoryModalOpen, setIsCategoryModalOpen, handleCreateCategory, newCategoryName, setNewCategoryName, api_url, selectedAccount, accounts = [] }) {
    const selectRef = useRef(null);
    const inputCalendarRef = useRef(null);
    const paidAtCalendarRef = useRef(null);
    const transactionCategoryOptions = categoryOptions.filter(
      (category) => category !== "Todas as Categorias"
    );
    const [account, setAccount] = useState( selectedAccount ||'Selecione')
    const initialFormState = {
      account_id: account.id || '',
      vencimento: '',
      fornecedor: '',
      descricao: '',
      categoria: '',
      valor: '',
      status: '',
      installment: '1',
      group_id: '',
      file: null,
      paid_at: '',
    };
    const [formData, setFormData] = useState(initialFormState);
    const [categoria, setCategoria] = useState('Selecione');
    const [status, setStatus] = useState('Selecione');
    const [installment, setInstallment] = useState("1");
    const [attachedFiles, setAttachedFiles] = useState([]);
    const [loading, setLoading] = useState(false);
    const [linkInput, setLinkInput] = useState("");

    useEffect(() => {
      if (isOpen && selectedAccount) {
        setAccount(selectedAccount);
        setFormData((prev) => ({
          ...prev,
          account_id: selectedAccount.id || '',
        }));
      }
    }, [isOpen, selectedAccount]);
    
    useEffect(() => {
      function handleClickOutside(event) {
        if(isCategoryModalOpen) return;
        if (event.target.closest("[data-sonner-toaster]")){
          return;
        }
        if (selectRef.current && !selectRef.current.contains(event.target)) {
          resetForm();
          onClose();
          setLoading(false);
        }
      }

      document.addEventListener("mousedown", handleClickOutside);

      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
      };
    }, [isOpen, onClose, isCategoryModalOpen]);

    useEffect(() => {
      async function loadCategories() {
        try{
          const response = await fetch(`${api_url}/api/transactions/categories`);
          if(response.ok) {
            const data = await response.json();
            setCategories(data);
          }
        } catch (error) {
          console.error("Erro ao carregar lista de categorias: ", error);
        }
      }

      loadCategories();
    }, []);
    
    useEffect(() => {
      if(!isOpen) return;
      console.log("2. Transação recebida no Modal:", editingTransaction);
      if (isEditing && editingTransaction) {
        setFormData({
          account_id: editingTransaction.accountId || "",
          fornecedor: editingTransaction.fornecedor || "",
          descricao: editingTransaction.descricao || "",
          valor: editingTransaction.valor || "",
          vencimento: editingTransaction.vencimento || "",
          status: editingTransaction.status || "Pendente",
          installment: editingTransaction.total_installment || 1,
          paid_at: editingTransaction.paid_at ? editingTransaction.paid_at.split('T')[0] : "",
        });

        setCategoria(editingTransaction.categoria);
        setStatus(editingTransaction.status);

        const columnToTypeMap = {
          nfe_url: 'nfe_url',
          xml_url: 'xml_url',
          boleto_url: 'boleto_url',
          receipt_url: 'receipt_url',
          other_url: 'other_url'
        };

        const existingFiles = [];

        ['nfe_url', 'xml_url', 'boleto_url', 'receipt_url', 'other_url'].forEach((column) => {
          if(editingTransaction[column]) {
            const rawFileName = editingTransaction[column].split('/').pop();
            const cleanName = rawFileName.includes('-')
              ? rawFileName.split('-').slice(1).join('-')
              : rawFileName;

              existingFiles.push({
                id: column,
                name: decodeURIComponent(cleanName),
                type: columnToTypeMap[column] || column,
                url: editingTransaction[column],
                isExisting: true
              });
          }
        });

        setAttachedFiles(existingFiles);
      } else {
        resetForm();
        if(typeof setAttachedFiles === 'function') {
          setAttachedFiles([]);
        }
      }
    }, [editingTransaction, isOpen, isEditing]);

    useEffect(() => {
      if (editingTransaction) {
        setFormData({
          ...editingTransaction,
          account_id: editingTransaction.accountId
        });
      }
    }, [editingTransaction]);

    const resetForm = () => {
      setFormData(initialFormState);
      setCategoria('Selecione');
      setStatus('Selecione');
      setInstallment("1");
      setEditingTransaction(null);
      setAttachedFiles([]);
    };
    function handleClose() {
      resetForm();
      onClose();
    }
    
    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({ ...prev, [name]: value}))
    };

    const handleFileTypeChange = (indexToUpdate, newType) => {
      setAttachedFiles((prevFiles) =>
        prevFiles.map((item, index) => {
          if (index === indexToUpdate) {
            return {
              ...item,
              type: newType // Garante que o tipo selecionado no <select> é gravado diretamente
            };
          }
          return item;
        })
      );
    };

    const handleRemoveFile = (indexToRemove) => {
      setAttachedFiles((prev) => prev.filter((_, index) => index !== indexToRemove));
    };

    const handleFileSelect = (e) => {
      const filesList = e.target.files || e.dataTransfer?.files;
      if (!filesList) return;

      const files = Array.from(filesList);

      const newFiles = files.map((file) => {
        const ext = file.name.split('.').pop().toLowerCase();
        const fileNameLower = file.name.toLowerCase();

        // Sugestão automática de tipo
        let defaultType = 'boleto_url';
        if (ext === 'xml') {
          defaultType = 'xml_url';
        } else if (fileNameLower.includes('nfe') || fileNameLower.includes('nota')) {
          defaultType = 'nfe_url';
        } else if (fileNameLower.includes('comprovante') || fileNameLower.includes('recibo')) {
          defaultType = 'receipt_url';
        }

        return {
          id: Math.random().toString(36).substr(2, 9),
          file: file,
          type: defaultType
        };
      });

      setAttachedFiles((prev) => [...prev, ...newFiles]);
    };

    const handleAddLink = () => {
      const trimmedUrl = linkInput.trim();
      if(!trimmedUrl) return;

      const validUrl = /^https?:\/\//i.test(trimmedUrl)
        ? trimmedUrl
        : `https://${trimmedUrl}`;

        setAttachedFiles((prev) => [
          ...prev,
          {
            name: validUrl,
            url: validUrl,
            type: "boleto_url",
            inLink: true,
          }
        ]);
        
        setLinkInput("");
    }

    const selectedAccountObj = accounts.find((acc) => String(acc.id) === String(formData.account_id)) || null;
    
    const handleSubmit = async (e) => {
      e.preventDefault();
      setLoading(true);

      if (!formData.fornecedor || !formData.valor || categoria === "Selecione" ) {
        toast.warning('Por favor, preencha os campos obrigatórios.');
        setLoading(false)
        return;
      }

      const parsedValue = parseCurrencyInput(formData.valor);

      if (parsedValue < 0) {
        toast.warning('Informe um valor válido maior que zero.');
        setLoading(false);
        return;
      }

      try {
        // Objeto inicial zerado
        const uploadedUrls = {
          nfe_url: null,
          xml_url: null,
          boleto_url: null,
          receipt_url: null,
          other_url: null
        };

        const typeToColumnMap = {
          'NF-e': 'nfe_url',
          'nfe': 'nfe_url',
          'nfe_url': 'nfe_url',
          'XML': 'xml_url',
          'xml': 'xml_url',
          'xml_url': 'xml_url',
          'Boleto': 'boleto_url',
          'boleto': 'boleto_url',
          'boleto_url': 'boleto_url',
          'Comprovante': 'receipt_url',
          'comprovante': 'receipt_url',
          'comprovante_url': 'receipt_url',
          'receipt': 'receipt_url',
          'receipt_url': 'receipt_url',
          'Outros': 'other_url',
          'outros': 'other_url',
          'Other': 'other_url',
          'other': 'other_url',
          'other_url': 'other_url'
        };

        const folderMap = {
          nfe_url: 'nfe',
          xml_url: 'xml',
          boleto_url: 'boleto',
          receipt_url: 'receipt'
        };

        if (attachedFiles && attachedFiles.length > 0) {
          for (const item of attachedFiles) {
            if (!item) continue;

            // Identifica para qual coluna do banco esse arquivo deve ir com base no tipo atual
            const targetColumn = typeToColumnMap[item.type] || item.type || typeToColumnMap[item.id];

            // CASO 1: Arquivo JÁ EXISTE no Supabase
            if (item.isExisting || !item.file) {
              if (targetColumn && item.url) {
                uploadedUrls[targetColumn] = item.url;
              }
              continue;
            }

            // CASO 2: É um NOVO ARQUIVO -> faz upload no Supabase
            const year = new Date().getFullYear();
            const month = String(new Date().getMonth() + 1).padStart(2, '0');

            const subFolder = folderMap[targetColumn] || 'geral';

            const originalNameClean = item.file.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9.-]/g, "_")

            const fileName = `${Date.now()}-${originalNameClean}`;
            const filePath = `documents/${year}/${month}/${subFolder}/${fileName}`;

            const { error: uploadError } = await supabase.storage
              .from('transaction_attachments')
              .upload(filePath, item.file);

            if (uploadError) {
              console.error(`Erro ao carregar o ficheiro (${item.type}):`, uploadError.message);
              continue;
            }

            const { data: publicUrlData } = supabase.storage
              .from('transaction_attachments')
              .getPublicUrl(filePath);

            if (targetColumn && uploadedUrls.hasOwnProperty(targetColumn)) {
              uploadedUrls[targetColumn] = publicUrlData.publicUrl;
            }
          }
        }

        const selectedCategoryObject = categories.find(
          (cat) => (typeof cat === 'object' ?  cat.name : cat) === categoria
        );

        const categoryIdToSend = selectedCategoryObject?.id || null;

        const saved = await onSave({
          ...(editingTransaction || {}),
          ...formData,
          ...uploadedUrls,
          account_id: selectedAccountObj.id,
          descricao: formData.descricao?.trim() || "",
          category_id: categoryIdToSend,
          categoria: categoria,
          valor: parsedValue,
          status: status === 'Selecione' || !status ? "Pendente" : status,
          paid_at: (status === "Pago" && formData.paid_at) ? formData.paid_at : null,
          installment: formData.installment || '1',
          group_id: formData.group_id
        });
        
        if (saved === false) return;
        
        if (typeof setAttachedFiles === 'function')setAttachedFiles([]);
        toast.success("Transação salva com sucesso");
        resetForm();
        onClose();

      } catch (error) {
        console.error('Erro ao processar o envio da transação: ', error);
        toast.error('Ocorreu um erro ao salvar a transação com os anexos');
      } finally {
        setLoading(false);
      }
    };

    const handleCalendarClick = () => {
      if(inputCalendarRef.current) {
        if("showPicker" in HTMLInputElement.prototype){
          inputCalendarRef.current.showPicker();
        } else {
          inputCalendarRef.current.focus();
        }
      }
    };



    if(!isOpen) return null;
    return (
      <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
        {/* Container do Modal */}
        <div ref={selectRef} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl transition-all sm:p-6">
          {/* Cabeçalho */}
          <div className="flex items-start justify-between border-b border-gray-100 pb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-800">
                {isEditing ? "Editar Lançamento" : "Nova Transação"}
              </h2>
              <p className="text-sm text-slate-500">
                Preencha os dados abaixo para cadastrar uma nova fatura
              </p>
            </div>
            <button
              onClick={handleClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
            >
              <X size={20} />
            </button>
          </div>

          {/* Formulário */}
          <form onSubmit={handleSubmit} className="mt-6 space-y-4" autoComplete='off'>
            {/* Conta Selecionada */}
            <div>
              <label className="block text-sm font-semibold text-slate-700">
                Conta Selecionada
              </label>
              <CustomSelect
                 options={accounts}
                 selected={selectedAccountObj}
                 onSelect={(acc) => {
                  setAccount(acc);
                  setFormData((prev) => ({
                    ...prev,
                    account_id: acc.id
                  }));
                 }}
              />
            </div>

            {/* Fornecedor / Empresa */}
            <div>
              <label className="block text-sm font-semibold text-slate-700">
                Fornecedor / Empresa
              </label>
              <input
                type="text"
                name="fornecedor"
                value={formData.fornecedor || ""}
                onChange={handleChange}
                placeholder="Digite o fornecedor"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 text-sm text-slate-800 placeholder-slate-400 focus:border-purple-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700">
                Descrição detalhada
              </label>
              <textarea
                name="descricao"
                value={formData.descricao || ""}
                onChange={handleChange}
                rows={3}
                placeholder="Detalhes da transação (opcional)"
                className="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 text-sm text-slate-800 placeholder-slate-400 focus:border-purple-500 focus:bg-white focus:outline-none"
              />
            </div>

            {/* Grid de 2 Colunas: Categoria e Valor */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold text-slate-700">
                  Categoria
                </label>
                <CustomSelect 
                    options={categories.map(cat => typeof cat === 'object' ? cat.name : cat)}
                    selected={categoria}
                    onSelect={setCategoria}
                    onAddNew={() => setIsCategoryModalOpen(true)}
                    addNewLabel="Nova Categoria"
                    onDelete={handleDeleteCategory}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700">
                  Valor (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  name="valor"
                  value={formData.valor || ""}
                  onChange={handleChange}
                  placeholder="Digite o valor"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 text-sm text-slate-800 placeholder-slate-400 focus:border-purple-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {/* Grid de 2 Colunas: Data e Status */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold text-slate-700">
                  Data de Vencimento
                </label>
                <div
                  onClick={handleCalendarClick}
                  className="relative flex w-full cursor-pointer items-center justify-between rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-sm shadow-sm transition-all hover:border-gray-300 focus-within:ring-2 focus-within:ring-purple-500/20"
                >
                  <input
                    ref={inputCalendarRef}
                    type="date"
                    name="vencimento"
                    value={formData.vencimento || ""}
                    onChange={handleChange}
                    className="w-full cursor-pointer bg-transparent text-gray-600 outline-none text-xs sm:text-sm [&::-webkit-calendar-picker-indicator]:hidden"
                  />
                  <Calendar className="pointer-events-none h-4 w-4 shrink-0 text-gray-400" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700">
                  Status Inicial
                </label>
                <CustomSelect 
                    options={statusOptions}
                    selected={status}
                    onSelect={(selectedOption) => {
                      const newStatus = typeof selectedOption === "string"
                        ? selectedOption
                        : selectedOption.id || selectedOption.name;
                      setStatus(newStatus);
                      
                      setFormData((prev) => ({
                        ...prev,
                        status: newStatus,
                        paid_at: newStatus === "Pago" && !prev.paid_at
                          ? new Date().toISOString().split("T")[0]
                          : prev.paid_at,
                      }));
                    }}
                  />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-600">Parcelas</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={formData.installment || ""}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, "");
                    setFormData((prev) => ({
                      ...prev,
                      installment: value,
                    }));
                  }}
                  onBlur={() => {
                    const num = parseInt(formData.installment, 10);
                    if(!formData.installment || isNaN(num) || num < 1) {
                      setFormData((prev) => ({ ...prev, installment: "1"}))
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-sm"
                />
              </div>

              {/* Campo condicional: Aparece logo abaixo quando o status for "Pago" */}
              {formData.status === "Pago" &&(
                <div>
                  <label className="block text-sm font-semibold text-slate-700">
                    Data do Pagamento
                  </label>
                    <div
                    onClick={() => paidAtCalendarRef.current?.showPicker()}
                    className="relative flex w-full cursor-pointer items-center justify-between rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-sm shadow-sm transition-all hover:border-gray-300 focus-within:ring-2 focus-within:ring-purple-500/20"
                  >
                    <input
                      ref={paidAtCalendarRef}
                      type="date"
                      name="paid_at"
                      value={formData.paid_at || ""}
                      onChange={handleChange}
                      className="w-full cursor-pointer bg-transparent text-gray-600 outline-none text-xs sm:text-sm [&::-webkit-calendar-picker-indicator]:hidden"
                    />
                    <Calendar className="pointer-events-none h-4 w-4 shrink-0 text-gray-400" />
                  </div>
                </div>
              )}
            </div>

            {/* Área de Upload */}
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Arquivos (Opcional)
              </label>
              <div className="relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/30 p-6 text-center hover:bg-slate-50 transition-colors">
                <input
                  type="file"
                  id="file-upload"
                  multiple
                  accept=".pdf,.png,.jpg,.jpeg,.xml"
                  onChange={handleFileSelect}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
                <div className="rounded-full bg-slate-100 p-3 mb-2 text-slate-600">
                  <Upload size={24} />
                </div>
                <span className="rounded-md bg-slate-200 px-3 py-1 text-xs font-medium text-slate-700 mb-1">
                  Procurar
                </span>
                <p className="text-xs text-slate-400">
                  Arraste o arquivo aqui ou clique para selecionar <br /> (PDF,
                  PNG, JPG)
                </p>
              </div>
            </div>
            {attachedFiles.length > 0 && (
              <div className="mt-4 space-y-2">
                <label className="text-xs font-semibold text-gray-600 block">
                  Arquivos Selecionados ({attachedFiles.length}):
                </label>

                {attachedFiles && attachedFiles.map((item, index) => {
                  if(!item) return null;

                  const fileName = item.name || item.file?.name || "Arquivo anexado";
                  return (
                    <div 
                      key={item.id || index} 
                      className="flex items-center justify-between p-2.5 bg-gray-50 border border-gray-200 rounded-lg text-sm"
                    >
                      {/* Exibe o link se já tiver URL, ou só o texto se for um novo upload */}
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate max-w-[200px] font-medium text-blue-700 underline" 
                          title={fileName}
                        >
                          {fileName}
                        </a>
                      ) : (
                        <span className="truncate max-w-[200px] font-medium text-gray-700" title={fileName}>
                          {fileName}
                        </span>
                      )}

                      {/* Seleção de Tipo e Exclusão */}
                      <div className="flex items-center gap-2">
                        <select
                          value={item.type || 'boleto_url'}
                          onChange={(e) => handleFileTypeChange(index, e.target.value)}
                          className="text-xs bg-white border border-gray-300 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 text-gray-700"
                        >
                          <option value="boleto_url">Boleto</option>
                          <option value="nfe_url">Nota Fiscal (NF-e)</option>
                          <option value="xml_url">XML</option>
                          <option value="receipt_url">Comprovante</option>
                          <option value="other_url">Outros</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => handleRemoveFile(index)}
                          className="text-gray-400 hover:text-red-500 p-1 font-bold text-xs"
                          title="Remover arquivo"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Campo para adicionar link externo */}
            <div className="mt-3">
              <label className="block text-sm font-semibold text-slate-600 mb-1">
                Ou cole um link (Boleto / NF-e online)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault(); // Evita enviar o formulário inteiro ao apertar Enter
                      handleAddLink();
                    }
                  }}
                  placeholder="https://..."
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
                <button
                  type="button"
                  onClick={handleAddLink}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700 transition-colors"
                >
                  Adicionar
                </button>
              </div>
            </div>

            {/* Botões de Ação */}
            <div className="flex justify-end gap-3 pt-4">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg bg-slate-100 px-5 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-200 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={loading}
                className="h-10 min-w-[140px] flex items-center justify-center gap-2 rounded-lg bg-[#3b233a] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#2b192b] transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg
                      className="h-4 w-4 animate-spin text-white shrink-0"
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                    >
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      ></circle>
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                      ></path>
                    </svg>
                    <span>Aguarde...</span>
                  </span>
                ) : isEditing ? (
                  "Salvar Edição"
                ) : (
                  "Salvar Lançamento"
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
      {isCategoryModalOpen && createPortal(
        <div 
          onClick={(e) => {
            e.stopPropagation();
            setIsCategoryModalOpen(false);
            setNewCategoryName("");
          }}
          className="fixed inset-0 z-[999] flex items-center justify-center bg-black/40 backdrop-blur-sm"
        >
          <div 
          onClick={(e) => {e.stopPropagation()}}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-gray-100"
          >
            <h3 className="text-lg font-bold text-gray-900 mb-1">Nova Categoria</h3>
            <p className="text-xs text-gray-500 mb-4">
              Cadastre uma nova categoria para organizar seus lançamentos.
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Nome da Categoria
                </label>
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  onKeyDown={(e) => {
                    if(e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      if(newCategoryName.trim()) {
                        handleCreateCategory(newCategoryName, e);
                      }
                    }
                  }}
                  placeholder="Ex: Combustível, Alimentação..."
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800 outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsCategoryModalOpen(false);
                    setNewCategoryName("");
                  }}
                  className="rounded-xl px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 transition-colors"
                >
                  Cancelar
                </button>
                
                <button
                  type="submit"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleCreateCategory(newCategoryName, e);
                    setIsCategoryModalOpen(false);
                    setNewCategoryName("");
                  }}
                  disabled={!newCategoryName.trim()}
                  className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-purple-700 transition-colors disabled:opacity-50"
                >
                  Salvar Categoria
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body // Injeta diretamente no body, fora do modal pai
      )}
      </>
    );
}