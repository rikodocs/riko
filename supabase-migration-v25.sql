-- ============================================
-- RIKO - Migration V25: CNH/RG digital passam pelo moderador
-- Execute este SQL no SQL Editor do Supabase
-- SÓ DEPOIS do deploy novo estar no ar.
-- ============================================

-- Devolve pra fila do moderador os digitais que estão no estoque sem CPF
-- conferido e que nenhum operador pegou ainda. Os já baixados não mudam.
UPDATE documents
SET status = 'pending_review', review_claimed_by = NULL, review_claimed_at = NULL
WHERE status = 'available'
  AND assigned_to IS NULL
  AND person_id IS NULL
  AND doc_category IN ('cnh_digital', 'rg_digital');
