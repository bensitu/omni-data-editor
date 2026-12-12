CREATE TABLE orders (
  tenant text NOT NULL,
  id text NOT NULL,
  reference text NOT NULL CHECK (length(reference) BETWEEN 1 AND 200),
  quantity integer NOT NULL CHECK (quantity > 0),
  status text NOT NULL CHECK (status IN ('draft','approved','on-hold')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  PRIMARY KEY (tenant, id)
);

CREATE TABLE order_mutations (
  tenant text NOT NULL,
  actor text NOT NULL,
  id uuid NOT NULL,
  requests jsonb NOT NULL,
  closed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, actor, id)
);

CREATE TABLE order_receipts (
  tenant text NOT NULL,
  actor text NOT NULL,
  mutation_id uuid NOT NULL,
  target text NOT NULL,
  items jsonb NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, actor, mutation_id, target),
  FOREIGN KEY (tenant, actor, mutation_id) REFERENCES order_mutations
);

CREATE TABLE order_attempts (
  tenant text NOT NULL,
  actor text NOT NULL,
  mutation_id uuid NOT NULL,
  target text NOT NULL,
  operation_id uuid NOT NULL,
  result text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, actor, mutation_id, target, operation_id),
  FOREIGN KEY (tenant, actor, mutation_id) REFERENCES order_mutations
);
