-- v26: Caixa de sugestões dos moderadores
-- Tabela onde as sugestões ficam salvas com o texto original e a versão melhorada pela IA.

CREATE TABLE IF NOT EXISTS sugestoes (
  id          UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
  moderador_id UUID       REFERENCES viewer_users(id) ON DELETE SET NULL,
  moderador_name TEXT,
  texto_original TEXT     NOT NULL,
  texto_ia    TEXT,
  lido        BOOLEAN     NOT NULL DEFAULT FALSE,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sugestoes_lido ON sugestoes(lido) WHERE lido = FALSE;

-- RLS ligado sem política: só o service role (API routes) acessa.
ALTER TABLE sugestoes ENABLE ROW LEVEL SECURITY;

-- Conferência
SELECT
  (SELECT COUNT(*) FROM sugestoes) AS total_sugestoes;
