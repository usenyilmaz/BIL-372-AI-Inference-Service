def test_optional_information_has_required_columns_when_present(sql):
    columns = sql(
        "SELECT TABLE_NAME AS name, COLUMN_NAME AS field, IS_NULLABLE AS nullable "
        "FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() "
        "AND COLUMN_NAME IN ('password_hash', 'owner_user_id') ORDER BY TABLE_NAME"
    )
    assert columns == [
        {"name": "account_credential", "field": "password_hash", "nullable": "NO"},
        {"name": "api_key_owner", "field": "owner_user_id", "nullable": "NO"},
    ]
    catalog_only = sql(
        "SELECT a.account_id FROM account a LEFT JOIN account_credential c USING (account_id) "
        "WHERE a.email='partners@google.example.com' AND c.account_id IS NULL"
    )
    assert len(catalog_only) == 1
    assert not sql("SELECT key_id FROM api_key_owner WHERE key_id IN (1, 2, 3)")
