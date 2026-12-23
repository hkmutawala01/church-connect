-- Audit round 3, C8: the PUBLIC accept-invite flow must find and consume
-- an invitation by its exact token hash BEFORE any authenticated context
-- exists. invitations carries tenant RLS (staff routes stay scoped), so
-- the token handshake goes through SECURITY DEFINER functions that:
--   * match the unguessable 256-bit sha256 token hash exactly,
--   * enforce single-use + expiry themselves,
--   * expose nothing else (no enumeration, no tenant browsing).
-- Same trust model as sessions / auth_action_tokens: possession of the
-- token IS the authorization.

CREATE OR REPLACE FUNCTION lookup_invitation_by_token(p_token text)
RETURNS TABLE (id uuid, tenant_id uuid, email text, role_id uuid, expires_at timestamptz)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT i.id, i.tenant_id, i.email, i.role_id, i.expires_at
    FROM invitations i
   WHERE i.token = p_token
     AND i.accepted_at IS NULL
     AND i.expires_at > now()
   LIMIT 1
$$;

-- Atomically consume an invitation: exactly one concurrent accept wins.
CREATE OR REPLACE FUNCTION consume_invitation(p_token text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  consumed boolean := false;
BEGIN
  UPDATE invitations
     SET accepted_at = now()
   WHERE token = p_token
     AND accepted_at IS NULL
     AND expires_at > now()
   RETURNING true INTO consumed;
  RETURN consumed;
END $$;

REVOKE ALL ON FUNCTION lookup_invitation_by_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION consume_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lookup_invitation_by_token(text) TO church_app;
GRANT EXECUTE ON FUNCTION consume_invitation(text) TO church_app;
