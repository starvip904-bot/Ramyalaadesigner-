
BEGIN;

-- Secure private store PIN tables.
ALTER TABLE private.dokkan_store_section_pin
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE private.dokkan_store_section_pin_sessions
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  private.dokkan_store_section_pin,
  private.dokkan_store_section_pin_sessions
FROM PUBLIC, anon, authenticated;

COMMIT;
