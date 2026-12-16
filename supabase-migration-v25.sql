-- ============================================
-- RIKO - Migration V25: CNPJ nunca repete
-- 1) Guarda para sempre todo CNPJ que um operador ja pegou (mesmo que o
--    moderador zere ou apague o site depois).
-- 2) Tira da fila os repetidos que ja estao la (com copia em sites_repetidos).
-- 3) O banco passa a recusar CNPJ repetido na fila e CNPJ ja usado.
-- Execute este SQL inteiro no SQL Editor do Supabase
-- ============================================

BEGIN;

-- Ninguem cadastra nem pega site enquanto a limpeza roda
LOCK TABLE sites IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE IF NOT EXISTS cnpjs_usados (
  cnpj TEXT PRIMARY KEY,
  usado_por UUID,
  usado_em TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE cnpjs_usados ENABLE ROW LEVEL SECURITY;

-- Historico: tudo que ja foi pego ate hoje
INSERT INTO cnpjs_usados (cnpj, usado_por, usado_em)
SELECT DISTINCT ON (cnpj) cnpj, claimed_by, COALESCE(claimed_at, NOW())
FROM sites
WHERE claimed_by IS NOT NULL
ORDER BY cnpj, claimed_at
ON CONFLICT (cnpj) DO NOTHING;

-- Historico: CNPJs das contas que os operadores ja subiram (cobre o que foi
-- usado e depois zerado da lista de sites)
DO $$
BEGIN
  IF to_regclass('public.contas') IS NOT NULL THEN
    INSERT INTO cnpjs_usados (cnpj, usado_por, usado_em)
    SELECT DISTINCT ON (c.d) c.d, c.operador_id, COALESCE(c.created_at, NOW())
    FROM (
      SELECT regexp_replace(cnpj, '\D', '', 'g') AS d, operador_id, created_at
      FROM contas WHERE cnpj IS NOT NULL
    ) c
    WHERE length(c.d) = 14
    ORDER BY c.d, c.created_at
    ON CONFLICT (cnpj) DO NOTHING;
  END IF;
END $$;

-- Copia dos repetidos que vao sair da fila
CREATE TABLE IF NOT EXISTS sites_repetidos (
  id UUID PRIMARY KEY,
  cnpj TEXT,
  url TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ,
  removido_em TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE sites_repetidos ENABLE ROW LEVEL SECURITY;

-- Repetido = CNPJ ja usado, ou segunda vez do mesmo CNPJ na fila (fica o mais antigo)
INSERT INTO sites_repetidos (id, cnpj, url, created_by, created_at)
SELECT id, cnpj, url, created_by, created_at
FROM (
  SELECT s.*, ROW_NUMBER() OVER (PARTITION BY s.cnpj ORDER BY s.created_at, s.id) AS n
  FROM sites s
  WHERE s.claimed_by IS NULL
) f
WHERE f.n > 1 OR EXISTS (SELECT 1 FROM cnpjs_usados u WHERE u.cnpj = f.cnpj)
ON CONFLICT (id) DO NOTHING;

DELETE FROM sites
WHERE claimed_by IS NULL AND id IN (SELECT id FROM sites_repetidos);

-- Na fila, cada CNPJ so uma vez
CREATE UNIQUE INDEX IF NOT EXISTS idx_sites_cnpj_fila ON sites (cnpj) WHERE claimed_by IS NULL;

-- Ao pegar, registra o CNPJ como usado. Se ele ja foi usado, a chave primaria
-- recusa e o "pegar" e desfeito junto (erro 23505, tratado no servidor).
CREATE OR REPLACE FUNCTION registrar_cnpj_usado() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO cnpjs_usados (cnpj, usado_por, usado_em)
  VALUES (NEW.cnpj, NEW.claimed_by, COALESCE(NEW.claimed_at, NOW()));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cnpj_usado ON sites;
CREATE TRIGGER trg_cnpj_usado
  AFTER UPDATE OF claimed_by ON sites
  FOR EACH ROW
  WHEN (OLD.claimed_by IS NULL AND NEW.claimed_by IS NOT NULL)
  EXECUTE FUNCTION registrar_cnpj_usado();

COMMIT;

-- Faz a API enxergar a tabela nova na hora
NOTIFY pgrst, 'reload schema';

-- Conferencia
SELECT
  (SELECT COUNT(*) FROM cnpjs_usados) AS cnpjs_ja_usados,
  (SELECT COUNT(*) FROM sites_repetidos) AS repetidos_tirados_da_fila,
  (SELECT COUNT(*) FROM sites WHERE claimed_by IS NULL) AS na_fila_agora;
