-- After 00..60 (all numbered files). Select the target database first.
-- Apply with the deployment account. Reapply after rebuilding the schema to restore grants. A local application user
-- is created if missing. MySQL returns its generated password only when the user is created.
-- Keep this password in MYSQL_PWD and set MYSQL_USER=ukus_app in the API environment.
CREATE ROLE IF NOT EXISTS 'ukus_runtime'@'%';
-- E-posta ve hesap türü salt okunur. Parola özetleri account_credential tablosunda güncellenir.
GRANT SELECT, UPDATE (must_change_password,disabled_at,last_login_at,chat_enabled,chat_retention_days,chat_revision) ON account TO 'ukus_runtime'@'%';
GRANT SELECT, UPDATE (password_hash) ON account_credential TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT, DELETE ON chat_session TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT, DELETE ON chat_message TO 'ukus_runtime'@'%';
GRANT SELECT ON customer TO 'ukus_runtime'@'%';
GRANT SELECT, UPDATE (full_name) ON individual_user TO 'ukus_runtime'@'%';
GRANT SELECT, UPDATE (org_name) ON organization TO 'ukus_runtime'@'%';
GRANT SELECT, UPDATE (role,full_name) ON org_user TO 'ukus_runtime'@'%';
GRANT SELECT ON team TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT ON org_user_team TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT (name,customer_id) ON project TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT ON team_project TO 'ukus_runtime'@'%';
GRANT SELECT, UPDATE (name) ON provider TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT, UPDATE (endpoint_url,endpoint_key_encrypted,updated_at), DELETE ON provider_endpoint TO 'ukus_runtime'@'%';
GRANT SELECT ON provider_application TO 'ukus_runtime'@'%';
GRANT SELECT, UPDATE (is_active) ON ai_model TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT ON model_price TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT ON api_key TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT ON api_key_owner TO 'ukus_runtime'@'%';
GRANT SELECT, UPDATE (name,server_url,is_enabled) ON mcp_connection TO 'ukus_runtime'@'%';
GRANT SELECT ON inference_request TO 'ukus_runtime'@'%';
GRANT SELECT ON subscription TO 'ukus_runtime'@'%';
GRANT SELECT, INSERT, UPDATE (name,valid_to) ON discount TO 'ukus_runtime'@'%';
GRANT SELECT ON subscription_discount TO 'ukus_runtime'@'%';
GRANT SELECT ON invoice TO 'ukus_runtime'@'%';
GRANT SELECT ON payment TO 'ukus_runtime'@'%';

GRANT EXECUTE ON PROCEDURE sp_signup_individual TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_signup_organization TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_org_member_add TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_org_member_remove TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_org_team_save TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_org_team_delete TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_provider_account_create TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_provider_application_submit TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_provider_application_decide TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_inference_reserve TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_inference_finish TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_inference_heartbeat TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_inference_reap_stale TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_provider_set_limit TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_api_key_revoke TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_mcp_connection_add TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_ai_model_add_context TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_ai_model_add TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_mcp_connection_delete TO 'ukus_runtime'@'%';
GRANT SELECT ON v_usage_daily TO 'ukus_runtime'@'%';
GRANT SELECT ON v_invoice_balance TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_subscription_change TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_discount_create TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_subscription_discount_add TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_subscription_discount_remove TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_invoice_generate TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_payment_record TO 'ukus_runtime'@'%';
GRANT EXECUTE ON PROCEDURE sp_topup TO 'ukus_runtime'@'%';
GRANT EXECUTE ON FUNCTION fn_inference_cost TO 'ukus_runtime'@'%';
GRANT EXECUTE ON FUNCTION fn_price_id_at TO 'ukus_runtime'@'%';
GRANT EXECUTE ON FUNCTION fn_billing_period_start TO 'ukus_runtime'@'%';
GRANT EXECUTE ON FUNCTION fn_billing_period_end TO 'ukus_runtime'@'%';
GRANT EXECUTE ON FUNCTION fn_customer_available_credit TO 'ukus_runtime'@'%';
GRANT EXECUTE ON FUNCTION fn_invoice_status TO 'ukus_runtime'@'%';

CREATE USER IF NOT EXISTS 'ukus_app'@'localhost' IDENTIFIED BY RANDOM PASSWORD;
GRANT 'ukus_runtime'@'%' TO 'ukus_app'@'localhost';
SET DEFAULT ROLE 'ukus_runtime'@'%' TO 'ukus_app'@'localhost';
